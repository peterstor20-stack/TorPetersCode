import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  comments,
  dashboardWidgets,
  dashboards,
  dataForms,
  datasetColumns,
  datasetRecords,
  datasets,
  formSubmissions,
  importHistory,
  invitations,
  notifications,
  organizations,
  projectMembers,
  projects,
  recordVersions,
  reports,
  tasks,
  userSessions,
  users,
  workspaceMembers,
  workspaces,
} from './src/db/schema.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  ALL_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  type DatasetColumnDTO,
  type RoleName,
  type RolePermissionsMap,
} from './src/types/datasphere.ts';
import {
  applySuggestedCleaning,
  computeDatasetQualityScore,
  computeDescriptiveAnalytics,
  computeNumericStatsMap,
  evaluateRecordQuality,
} from './src/server/quality.ts';
import { realtimeHub } from './src/server/realtime.ts';
import { ensureStarterWorkspaceForUser } from './src/server/seed.ts';
import { analyzeDatasetWithGemini } from './src/server/ai.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function getDbUserFromAuth(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = (req.user!.email || '').toLowerCase();
  const displayName =
    req.user!.name || (email ? email.split('@')[0] : 'DataSphere User');
  const avatarUrl = req.user!.picture || null;

  const [userRow] = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName,
      avatarUrl,
      emailVerified: Boolean(req.user!.email_verified ?? true),
      lastActiveAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email,
        lastActiveAt: new Date(),
      },
    })
    .returning();

  return userRow;
}

async function getUserWorkspaceRole(
  userId: number,
  workspaceId: number,
): Promise<{ role: RoleName; orgId: number; permissions: RolePermissionsMap } | null> {
  const rows = await db
    .select({
      role: workspaceMembers.role,
      orgId: workspaces.orgId,
      rolePermissions: organizations.rolePermissions,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .innerJoin(organizations, eq(workspaces.orgId, organizations.id))
    .where(
      and(
        eq(workspaceMembers.userId, userId),
        eq(workspaceMembers.workspaceId, workspaceId),
      ),
    )
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    role: r.role as RoleName,
    orgId: r.orgId,
    permissions: (r.rolePermissions as RolePermissionsMap) || DEFAULT_ROLE_PERMISSIONS,
  };
}

function canPerform(
  membership: { role: RoleName; permissions: RolePermissionsMap },
  permKey: keyof RolePermissionsMap[string],
): boolean {
  if (membership.role === 'Organization Owner') return true;
  const roleMap = membership.permissions[membership.role] || DEFAULT_ROLE_PERMISSIONS[membership.role];
  return Boolean(roleMap?.[permKey]);
}

async function recomputeAndSaveDatasetQuality(datasetId: number) {
  const cols = await db
    .select()
    .from(datasetColumns)
    .where(eq(datasetColumns.datasetId, datasetId))
    .orderBy(datasetColumns.sortOrder);

  const recs = await db
    .select()
    .from(datasetRecords)
    .where(eq(datasetRecords.datasetId, datasetId));

  const colDTOs: DatasetColumnDTO[] = cols.map((c) => ({
    id: c.id,
    datasetId: c.datasetId,
    name: c.name,
    key: c.key,
    fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
    required: c.required,
    options: (c.options as string[]) || [],
    validationRules: (c.validationRules as DatasetColumnDTO['validationRules']) || {},
    sortOrder: c.sortOrder,
  }));

  const normalizedRecs = recs.map((r) => ({
    id: r.id,
    data: (r.cleanedData ?? r.data) as Record<string, unknown>,
  }));
  const statsMap = computeNumericStatsMap(normalizedRecs, colDTOs);

  const updatedQualityList: { qualityIssues: any[] }[] = [];
  for (const r of recs) {
    const activeData = (r.cleanedData ?? r.data) as Record<string, unknown>;
    const issues = evaluateRecordQuality(activeData, colDTOs, normalizedRecs, r.id, statsMap);
    updatedQualityList.push({ qualityIssues: issues });
    await db
      .update(datasetRecords)
      .set({ qualityIssues: issues })
      .where(eq(datasetRecords.id, r.id));
  }

  const score = computeDatasetQualityScore(updatedQualityList, colDTOs.length);
  await db
    .update(datasets)
    .set({ qualityScore: score, updatedAt: new Date() })
    .where(eq(datasets.id, datasetId));

  return score;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  realtimeHub.attach(server);

  app.use(express.json({ limit: '10mb' }));

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'DataSphere' });
  });

  // =========================================================================
  // AUTH SYNC, SESSION & PROFILE
  // =========================================================================
  app.post('/api/auth/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { deviceLabel, inviteToken } = req.body || {};

      // Accept pending invitations matching user's email or explicit token
      const pendingInvites = await db
        .select()
        .from(invitations)
        .where(
          inviteToken
            ? and(eq(invitations.token, String(inviteToken)), eq(invitations.status, 'pending'))
            : and(eq(invitations.email, dbUser.email), eq(invitations.status, 'pending')),
        );

      for (const inv of pendingInvites) {
        const existing = await db
          .select()
          .from(workspaceMembers)
          .where(
            and(
              eq(workspaceMembers.workspaceId, inv.workspaceId),
              eq(workspaceMembers.userId, dbUser.id),
            ),
          )
          .limit(1);
        if (existing.length === 0) {
          await db.insert(workspaceMembers).values({
            workspaceId: inv.workspaceId,
            userId: dbUser.id,
            role: inv.role,
          });
        }
        await db
          .update(invitations)
          .set({ status: 'accepted' })
          .where(eq(invitations.id, inv.id));
      }

      // Seed starter workspaces if user has none
      await ensureStarterWorkspaceForUser({
        id: dbUser.id,
        uid: dbUser.uid,
        email: dbUser.email,
        displayName: dbUser.displayName,
      });

      // Record active session
      await db.insert(userSessions).values({
        userId: dbUser.id,
        deviceLabel: String(deviceLabel || req.headers['user-agent']?.slice(0, 60) || 'Web Browser'),
        ipHint: 'Authenticated session',
      });

      // Load workspaces & orgs
      const memberWorkspaces = await db
        .select({
          id: workspaces.id,
          orgId: workspaces.orgId,
          name: workspaces.name,
          description: workspaces.description,
          templateType: workspaces.templateType,
          createdAt: workspaces.createdAt,
          role: workspaceMembers.role,
          orgName: organizations.name,
          rolePermissions: organizations.rolePermissions,
          retentionDays: organizations.retentionDays,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .innerJoin(organizations, eq(workspaces.orgId, organizations.id))
        .where(eq(workspaceMembers.userId, dbUser.id));

      res.json({
        user: dbUser,
        workspaces: memberWorkspaces,
      });
    } catch (error) {
      console.error('Auth sync error:', error);
      res.status(500).json({ error: 'Failed to synchronize account.' });
    }
  });

  app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { displayName, jobTitle, bio, avatarUrl, mfaEnabled } = req.body || {};
      const [updated] = await db
        .update(users)
        .set({
          displayName: displayName ? String(displayName).trim() : dbUser.displayName,
          jobTitle: jobTitle !== undefined ? String(jobTitle).trim() : dbUser.jobTitle,
          bio: bio !== undefined ? String(bio).trim() : dbUser.bio,
          avatarUrl: avatarUrl !== undefined ? (avatarUrl ? String(avatarUrl) : null) : dbUser.avatarUrl,
          mfaEnabled: mfaEnabled !== undefined ? Boolean(mfaEnabled) : dbUser.mfaEnabled,
        })
        .where(eq(users.id, dbUser.id))
        .returning();
      res.json({ user: updated });
    } catch (error) {
      console.error('Profile update failed:', error);
      res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  app.get('/api/sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const rows = await db
        .select()
        .from(userSessions)
        .where(eq(userSessions.userId, dbUser.id))
        .orderBy(desc(userSessions.lastSeenAt))
        .limit(10);
      res.json({ sessions: rows });
    } catch (error) {
      console.error('Sessions fetch failed:', error);
      res.status(500).json({ error: 'Failed to load sessions.' });
    }
  });

  app.delete('/api/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const sessionId = Number(req.params.id);
      await db
        .delete(userSessions)
        .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, dbUser.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Session revoke failed:', error);
      res.status(500).json({ error: 'Failed to revoke session.' });
    }
  });

  // =========================================================================
  // WORKSPACES & ORGANIZATION PERMISSIONS
  // =========================================================================
  app.get('/api/workspaces', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const rows = await db
        .select({
          id: workspaces.id,
          orgId: workspaces.orgId,
          name: workspaces.name,
          description: workspaces.description,
          templateType: workspaces.templateType,
          createdAt: workspaces.createdAt,
          role: workspaceMembers.role,
          orgName: organizations.name,
          rolePermissions: organizations.rolePermissions,
          retentionDays: organizations.retentionDays,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .innerJoin(organizations, eq(workspaces.orgId, organizations.id))
        .where(eq(workspaceMembers.userId, dbUser.id));

      const enriched = await Promise.all(
        rows.map(async (ws) => {
          const [projCount] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(projects)
            .where(eq(projects.workspaceId, ws.id));
          const [dsCount] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(datasets)
            .where(eq(datasets.workspaceId, ws.id));
          const [memCount] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(workspaceMembers)
            .where(eq(workspaceMembers.workspaceId, ws.id));
          return {
            ...ws,
            projectCount: projCount?.count ?? 0,
            datasetCount: dsCount?.count ?? 0,
            memberCount: memCount?.count ?? 0,
          };
        }),
      );

      res.json({ workspaces: enriched });
    } catch (error) {
      console.error('Workspaces fetch failed:', error);
      res.status(500).json({ error: 'Failed to load workspaces.' });
    }
  });

  app.post('/api/workspaces', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { name, description, templateType, orgId } = req.body || {};
      if (!name || !String(name).trim()) {
        res.status(400).json({ error: 'Workspace name is required.' });
        return;
      }

      let targetOrgId = orgId ? Number(orgId) : null;
      if (!targetOrgId) {
        const orgRow = await db
          .select({ orgId: workspaces.orgId })
          .from(workspaceMembers)
          .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
          .where(eq(workspaceMembers.userId, dbUser.id))
          .limit(1);
        targetOrgId = orgRow[0]?.orgId ?? null;
      }
      if (!targetOrgId) {
        res.status(400).json({ error: 'No organization found for user.' });
        return;
      }

      const [ws] = await db
        .insert(workspaces)
        .values({
          orgId: targetOrgId,
          name: String(name).trim(),
          description: String(description || '').trim(),
          templateType: String(templateType || 'general'),
          createdBy: dbUser.id,
        })
        .returning();

      await db.insert(workspaceMembers).values({
        workspaceId: ws.id,
        userId: dbUser.id,
        role: 'Organization Owner',
      });

      await db.insert(auditLogs).values({
        workspaceId: ws.id,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'WORKSPACE_CREATED',
        entityType: 'workspace',
        entityId: ws.id,
        details: { name: ws.name, templateType: ws.templateType },
      });

      res.status(201).json({ workspace: ws });
    } catch (error) {
      console.error('Create workspace failed:', error);
      res.status(500).json({ error: 'Failed to create workspace.' });
    }
  });

  app.post('/api/workspaces/:id/duplicate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const wsId = Number(req.params.id);
      const membership = await getUserWorkspaceRole(dbUser.id, wsId);
      if (!membership) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const [source] = await db.select().from(workspaces).where(eq(workspaces.id, wsId));
      if (!source) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      const [copy] = await db
        .insert(workspaces)
        .values({
          orgId: source.orgId,
          name: `${source.name} (Copy)`,
          description: source.description,
          templateType: source.templateType,
          createdBy: dbUser.id,
        })
        .returning();

      await db.insert(workspaceMembers).values({
        workspaceId: copy.id,
        userId: dbUser.id,
        role: 'Organization Owner',
      });

      // Copy dataset schemas
      const sourceDatasets = await db.select().from(datasets).where(eq(datasets.workspaceId, wsId));
      for (const ds of sourceDatasets) {
        const [dsCopy] = await db
          .insert(datasets)
          .values({
            workspaceId: copy.id,
            name: ds.name,
            description: ds.description,
            sourceType: ds.sourceType,
            qualityScore: 100,
            createdBy: dbUser.id,
          })
          .returning();
        const cols = await db
          .select()
          .from(datasetColumns)
          .where(eq(datasetColumns.datasetId, ds.id));
        if (cols.length > 0) {
          await db.insert(datasetColumns).values(
            cols.map((c) => ({
              datasetId: dsCopy.id,
              name: c.name,
              key: c.key,
              fieldType: c.fieldType,
              required: c.required,
              options: c.options,
              validationRules: c.validationRules,
              sortOrder: c.sortOrder,
            })),
          );
        }
      }

      res.status(201).json({ workspace: copy });
    } catch (error) {
      console.error('Duplicate workspace failed:', error);
      res.status(500).json({ error: 'Failed to duplicate workspace.' });
    }
  });

  app.patch('/api/organization/permissions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { workspaceId, rolePermissions, retentionDays } = req.body || {};
      const membership = await getUserWorkspaceRole(dbUser.id, Number(workspaceId));
      if (!membership || (!canPerform(membership, 'manageOrg') && membership.role !== 'Administrator')) {
        res.status(403).json({ error: 'Insufficient permissions to modify organization policy.' });
        return;
      }

      const [updated] = await db
        .update(organizations)
        .set({
          ...(rolePermissions ? { rolePermissions } : {}),
          ...(retentionDays ? { retentionDays: Number(retentionDays) } : {}),
        })
        .where(eq(organizations.id, membership.orgId))
        .returning();

      await db.insert(auditLogs).values({
        workspaceId: Number(workspaceId),
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'PERMISSIONS_UPDATED',
        entityType: 'organization',
        entityId: membership.orgId,
        details: { retentionDays: updated.retentionDays },
      });

      res.json({ organization: updated });
    } catch (error) {
      console.error('Update org permissions failed:', error);
      res.status(500).json({ error: 'Failed to update organization permissions.' });
    }
  });

  // =========================================================================
  // OVERVIEW & AGGREGATE WORKSPACE SUMMARY
  // =========================================================================
  app.get('/api/overview', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const wsDatasets = await db
        .select()
        .from(datasets)
        .where(eq(datasets.workspaceId, workspaceId))
        .orderBy(desc(datasets.updatedAt));

      const wsProjects = await db
        .select()
        .from(projects)
        .where(eq(projects.workspaceId, workspaceId))
        .orderBy(desc(projects.createdAt));

      const wsMembers = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          email: users.email,
          avatarUrl: users.avatarUrl,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, workspaceId));

      const dsIds = wsDatasets.map((d) => d.id);
      let allRecords: {
        id: number;
        datasetId: number;
        status: string;
        submitterName: string;
        createdAt: Date;
      }[] = [];

      if (dsIds.length > 0) {
        allRecords = await db
          .select({
            id: datasetRecords.id,
            datasetId: datasetRecords.datasetId,
            status: datasetRecords.status,
            submitterName: datasetRecords.submitterName,
            createdAt: datasetRecords.createdAt,
          })
          .from(datasetRecords)
          .where(inArray(datasetRecords.datasetId, dsIds));
      }

      const recentLogs = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.workspaceId, workspaceId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(12);

      const pendingReviews = allRecords.filter(
        (r) => r.status === 'pending' || r.status === 'flagged',
      ).length;

      const avgQuality =
        wsDatasets.length === 0
          ? 100
          : Math.round(
              wsDatasets.reduce((sum, d) => sum + d.qualityScore, 0) / wsDatasets.length,
            );

      // Build collection velocity chart by date from real records
      const dateBuckets = new Map<string, { date: string; total: number; approved: number; pending: number }>();
      for (const rec of allRecords) {
        const d = rec.createdAt.toISOString().slice(0, 10);
        const existing = dateBuckets.get(d) || { date: d, total: 0, approved: 0, pending: 0 };
        existing.total += 1;
        if (rec.status === 'approved') existing.approved += 1;
        else existing.pending += 1;
        dateBuckets.set(d, existing);
      }
      const collectionSeries = Array.from(dateBuckets.values()).sort((a, b) =>
        a.date.localeCompare(b.date),
      );

      const datasetsWithStats = wsDatasets.map((ds) => {
        const recs = allRecords.filter((r) => r.datasetId === ds.id);
        return {
          ...ds,
          recordCount: recs.length,
          pendingCount: recs.filter((r) => r.status === 'pending' || r.status === 'flagged').length,
        };
      });

      res.json({
        kpis: {
          totalDatasets: wsDatasets.length,
          totalRecords: allRecords.length,
          activeProjects: wsProjects.filter((p) => p.status === 'active').length,
          activeCollaborators: wsMembers.length,
          onlineCollaborators: realtimeHub.getActiveCollaborators(workspaceId).length,
          pendingReviews,
          dataQualityScore: avgQuality,
        },
        collectionSeries,
        recentDatasets: datasetsWithStats.slice(0, 6),
        recentActivities: recentLogs,
        members: wsMembers,
      });
    } catch (error) {
      console.error('Overview failed:', error);
      res.status(500).json({ error: 'Failed to load workspace overview.' });
    }
  });

  // =========================================================================
  // PROJECTS & TASKS
  // =========================================================================
  app.get('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const projRows = await db
        .select()
        .from(projects)
        .where(eq(projects.workspaceId, workspaceId))
        .orderBy(desc(projects.createdAt));

      const taskRows = projRows.length
        ? await db
            .select()
            .from(tasks)
            .where(
              inArray(
                tasks.projectId,
                projRows.map((p) => p.id),
              ),
            )
            .orderBy(desc(tasks.createdAt))
        : [];

      const dsRows = await db
        .select()
        .from(datasets)
        .where(eq(datasets.workspaceId, workspaceId));

      const dsIds = dsRows.map((d) => d.id);
      const recRows = dsIds.length
        ? await db
            .select({
              id: datasetRecords.id,
              datasetId: datasetRecords.datasetId,
              status: datasetRecords.status,
              submittedBy: datasetRecords.submittedBy,
            })
            .from(datasetRecords)
            .where(inArray(datasetRecords.datasetId, dsIds))
        : [];

      const enriched = projRows.map((p) => {
        const pDatasets = dsRows.filter((d) => d.projectId === p.id);
        const pDsIds = new Set(pDatasets.map((d) => d.id));
        const pRecords = recRows.filter((r) => pDsIds.has(r.datasetId));
        const pendingReviews = pRecords.filter(
          (r) => r.status === 'pending' || r.status === 'flagged',
        ).length;
        const contributors = new Set(pRecords.map((r) => r.submittedBy).filter(Boolean)).size;
        const avgQuality = pDatasets.length
          ? Math.round(pDatasets.reduce((s, d) => s + d.qualityScore, 0) / pDatasets.length)
          : 100;
        const pTasks = taskRows.filter((t) => t.projectId === p.id);
        return {
          ...p,
          datasetCount: pDatasets.length,
          totalRecords: pRecords.length,
          pendingReviews,
          activeContributors: contributors,
          qualityScore: avgQuality,
          completionPct: Math.min(
            100,
            Math.round((pRecords.length / Math.max(p.targetRecords, 1)) * 100),
          ),
          tasks: pTasks,
          datasets: pDatasets,
        };
      });

      res.json({ projects: enriched });
    } catch (error) {
      console.error('Projects load failed:', error);
      res.status(500).json({ error: 'Failed to load projects.' });
    }
  });

  app.post('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { workspaceId, name, description, deadline, targetRecords } = req.body || {};
      const wsId = Number(workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, wsId);
      if (!membership || !canPerform(membership, 'createProjects')) {
        res.status(403).json({ error: 'Insufficient permissions to create projects.' });
        return;
      }

      const [proj] = await db
        .insert(projects)
        .values({
          workspaceId: wsId,
          name: String(name || 'Untitled Project').trim(),
          description: String(description || '').trim(),
          ownerId: dbUser.id,
          status: 'active',
          deadline: deadline ? String(deadline) : null,
          targetRecords: Number(targetRecords || 50),
        })
        .returning();

      await db.insert(projectMembers).values({
        projectId: proj.id,
        userId: dbUser.id,
        role: membership.role,
      });

      await db.insert(auditLogs).values({
        workspaceId: wsId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'PROJECT_CREATED',
        entityType: 'project',
        entityId: proj.id,
        details: { name: proj.name },
      });

      res.status(201).json({ project: proj });
    } catch (error) {
      console.error('Project create failed:', error);
      res.status(500).json({ error: 'Failed to create project.' });
    }
  });

  app.post('/api/projects/:id/duplicate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const projectId = Number(req.params.id);
      const [source] = await db.select().from(projects).where(eq(projects.id, projectId));
      if (!source) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, source.workspaceId);
      if (!membership || !canPerform(membership, 'createProjects')) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }

      const [copy] = await db
        .insert(projects)
        .values({
          workspaceId: source.workspaceId,
          name: `${source.name} (Copy)`,
          description: source.description,
          ownerId: dbUser.id,
          status: 'active',
          deadline: source.deadline,
          targetRecords: source.targetRecords,
        })
        .returning();

      res.status(201).json({ project: copy });
    } catch (error) {
      console.error('Project duplicate failed:', error);
      res.status(500).json({ error: 'Failed to duplicate project.' });
    }
  });

  app.post('/api/tasks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { projectId, datasetId, title, description, assigneeId, dueDate, targetCount } =
        req.body || {};
      const [proj] = await db.select().from(projects).where(eq(projects.id, Number(projectId)));
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, proj.workspaceId);
      if (!membership || !canPerform(membership, 'createProjects')) {
        res.status(403).json({ error: 'Insufficient permissions to assign tasks.' });
        return;
      }

      const [task] = await db
        .insert(tasks)
        .values({
          projectId: proj.id,
          datasetId: datasetId ? Number(datasetId) : null,
          title: String(title || 'Collection Task').trim(),
          description: String(description || '').trim(),
          assigneeId: assigneeId ? Number(assigneeId) : null,
          assignedBy: dbUser.id,
          status: 'todo',
          dueDate: dueDate ? String(dueDate) : null,
          targetCount: Number(targetCount || 10),
        })
        .returning();

      if (task.assigneeId) {
        const [notif] = await db
          .insert(notifications)
          .values({
            userId: task.assigneeId,
            type: 'task_assigned',
            title: `New task: ${task.title}`,
            message: `${dbUser.displayName} assigned a task in ${proj.name}.`,
            linkTab: 'projects',
            linkId: proj.id,
          })
          .returning();
        realtimeHub.broadcastToWorkspace(proj.workspaceId, 'notification:new', { notification: notif });
      }

      realtimeHub.broadcastToWorkspace(proj.workspaceId, 'task:updated', { task });
      res.status(201).json({ task });
    } catch (error) {
      console.error('Task create failed:', error);
      res.status(500).json({ error: 'Failed to assign task.' });
    }
  });

  app.patch('/api/tasks/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const taskId = Number(req.params.id);
      const [existing] = await db.select().from(tasks).where(eq(tasks.id, taskId));
      if (!existing) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      const [proj] = await db.select().from(projects).where(eq(projects.id, existing.projectId));
      if (!proj) {
        res.status(404).json({ error: 'Project not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, proj.workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const [updated] = await db
        .update(tasks)
        .set({
          status: req.body?.status ? String(req.body.status) : existing.status,
        })
        .where(eq(tasks.id, taskId))
        .returning();

      realtimeHub.broadcastToWorkspace(proj.workspaceId, 'task:updated', { task: updated });
      res.json({ task: updated });
    } catch (error) {
      console.error('Task update failed:', error);
      res.status(500).json({ error: 'Failed to update task.' });
    }
  });

  // =========================================================================
  // DATASETS, COLUMNS, RECORDS, LOCKING, VERSIONING & CLEANING
  // =========================================================================
  app.get('/api/datasets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const dsList = await db
        .select()
        .from(datasets)
        .where(eq(datasets.workspaceId, workspaceId))
        .orderBy(desc(datasets.updatedAt));

      const enriched = await Promise.all(
        dsList.map(async (ds) => {
          const cols = await db
            .select()
            .from(datasetColumns)
            .where(eq(datasetColumns.datasetId, ds.id))
            .orderBy(datasetColumns.sortOrder);
          const recs = await db
            .select({
              id: datasetRecords.id,
              status: datasetRecords.status,
            })
            .from(datasetRecords)
            .where(eq(datasetRecords.datasetId, ds.id));
          return {
            ...ds,
            columns: cols,
            recordCount: recs.length,
            approvedCount: recs.filter((r) => r.status === 'approved').length,
            pendingCount: recs.filter((r) => r.status === 'pending' || r.status === 'flagged').length,
          };
        }),
      );

      res.json({ datasets: enriched });
    } catch (error) {
      console.error('Datasets list failed:', error);
      res.status(500).json({ error: 'Failed to load datasets.' });
    }
  });

  app.post('/api/datasets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { workspaceId, projectId, name, description, sourceType, webhookUrl, columns } =
        req.body || {};
      const wsId = Number(workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, wsId);
      if (!membership || !canPerform(membership, 'createDatasets')) {
        res.status(403).json({ error: 'Insufficient permissions to create datasets.' });
        return;
      }

      if (webhookUrl && !isSafeWebhookUrl(String(webhookUrl))) {
        res.status(400).json({ error: 'Webhook URL must be a valid public HTTP/HTTPS endpoint.' });
        return;
      }

      const [ds] = await db
        .insert(datasets)
        .values({
          workspaceId: wsId,
          projectId: projectId ? Number(projectId) : null,
          name: String(name || 'Untitled Dataset').trim(),
          description: String(description || '').trim(),
          sourceType: String(sourceType || 'manual'),
          webhookUrl: webhookUrl ? String(webhookUrl).trim() : null,
          qualityScore: 100,
          createdBy: dbUser.id,
        })
        .returning();

      const colSpecs: any[] = Array.isArray(columns) && columns.length > 0
        ? columns
        : [
            { name: 'Title', key: 'title', fieldType: 'text', required: true },
            { name: 'Category', key: 'category', fieldType: 'dropdown', required: false, options: ['General', 'Operations', 'Finance'] },
            { name: 'Value', key: 'value', fieldType: 'number', required: false },
            { name: 'Entry Date', key: 'entry_date', fieldType: 'date', required: false },
          ];

      const insertedCols = await db
        .insert(datasetColumns)
        .values(
          colSpecs.map((c, idx) => ({
            datasetId: ds.id,
            name: String(c.name).trim(),
            key: String(c.key || c.name)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_|_$/g, '') || `col_${idx}`,
            fieldType: String(c.fieldType || 'text'),
            required: Boolean(c.required),
            options: Array.isArray(c.options) ? c.options : [],
            validationRules: c.validationRules || {},
            sortOrder: idx,
          })),
        )
        .returning();

      await db.insert(auditLogs).values({
        workspaceId: wsId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'DATASET_CREATED',
        entityType: 'dataset',
        entityId: ds.id,
        details: { name: ds.name, columnCount: insertedCols.length },
      });

      res.status(201).json({ dataset: { ...ds, columns: insertedCols } });
    } catch (error) {
      console.error('Create dataset failed:', error);
      res.status(500).json({ error: 'Failed to create dataset.' });
    }
  });

  app.get('/api/datasets/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const datasetId = Number(req.params.id);
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const cols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, datasetId))
        .orderBy(datasetColumns.sortOrder);

      const recs = await db
        .select()
        .from(datasetRecords)
        .where(eq(datasetRecords.datasetId, datasetId))
        .orderBy(desc(datasetRecords.updatedAt));

      const allUsers = await db
        .select({ id: users.id, displayName: users.displayName, avatarUrl: users.avatarUrl })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, ds.workspaceId));

      const userMap = new Map(allUsers.map((u) => [u.id, u]));

      const now = Date.now();
      const enrichedRecords = recs.map((r) => {
        const lockExpired =
          r.lockedAt && now - new Date(r.lockedAt).getTime() > 5 * 60 * 1000;
        const effectiveLockedBy = lockExpired ? null : r.lockedBy;
        return {
          ...r,
          lockedBy: effectiveLockedBy,
          lockedByName: effectiveLockedBy ? userMap.get(effectiveLockedBy)?.displayName || 'Collaborator' : null,
        };
      });

      const dsComments = await db
        .select({
          id: comments.id,
          datasetId: comments.datasetId,
          recordId: comments.recordId,
          authorId: comments.authorId,
          content: comments.content,
          mentions: comments.mentions,
          createdAt: comments.createdAt,
          authorName: users.displayName,
          authorAvatar: users.avatarUrl,
        })
        .from(comments)
        .innerJoin(users, eq(comments.authorId, users.id))
        .where(eq(comments.datasetId, datasetId))
        .orderBy(desc(comments.createdAt));

      const imports = await db
        .select()
        .from(importHistory)
        .where(eq(importHistory.datasetId, datasetId))
        .orderBy(desc(importHistory.createdAt));

      const colDTOs: DatasetColumnDTO[] = cols.map((c) => ({
        id: c.id,
        datasetId: c.datasetId,
        name: c.name,
        key: c.key,
        fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
        required: c.required,
        options: (c.options as string[]) || [],
        validationRules: (c.validationRules as DatasetColumnDTO['validationRules']) || {},
        sortOrder: c.sortOrder,
      }));

      const analytics = computeDescriptiveAnalytics(
        enrichedRecords.map((r) => ({
          id: r.id,
          data: (r.cleanedData ?? r.data) as Record<string, unknown>,
          status: r.status,
          submitterName: r.submitterName,
          createdAt: r.createdAt.toISOString(),
        })),
        colDTOs,
      );

      res.json({
        dataset: ds,
        columns: cols,
        records: enrichedRecords,
        comments: dsComments,
        importHistory: imports,
        analytics,
      });
    } catch (error) {
      console.error('Get dataset failed:', error);
      res.status(500).json({ error: 'Failed to load dataset details.' });
    }
  });

  app.post('/api/datasets/:id/columns', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const datasetId = Number(req.params.id);
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'createDatasets')) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }

      const existingCols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, datasetId));

      const { name, fieldType, required, options, validationRules } = req.body || {};
      const key =
        String(name || 'field')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '') + `_${existingCols.length}`;

      const [col] = await db
        .insert(datasetColumns)
        .values({
          datasetId,
          name: String(name || 'New Field').trim(),
          key,
          fieldType: String(fieldType || 'text'),
          required: Boolean(required),
          options: Array.isArray(options) ? options : [],
          validationRules: validationRules || {},
          sortOrder: existingCols.length,
        })
        .returning();

      await recomputeAndSaveDatasetQuality(datasetId);
      res.status(201).json({ column: col });
    } catch (error) {
      console.error('Add column failed:', error);
      res.status(500).json({ error: 'Failed to add column.' });
    }
  });

  app.delete('/api/datasets/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const datasetId = Number(req.params.id);
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'createDatasets')) {
        res.status(403).json({ error: 'Insufficient permissions to delete dataset.' });
        return;
      }
      await db.delete(datasets).where(eq(datasets.id, datasetId));
      await db.insert(auditLogs).values({
        workspaceId: ds.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'DATASET_DELETED',
        entityType: 'dataset',
        entityId: datasetId,
        details: { name: ds.name },
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete dataset failed:', error);
      res.status(500).json({ error: 'Failed to delete dataset.' });
    }
  });

  // Create single or bulk records
  app.post('/api/datasets/:id/records', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const datasetId = Number(req.params.id);
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'submitRecords')) {
        res.status(403).json({ error: 'Insufficient permissions to submit records.' });
        return;
      }

      const cols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, datasetId))
        .orderBy(datasetColumns.sortOrder);

      const existingRecs = await db
        .select({ id: datasetRecords.id, data: datasetRecords.data })
        .from(datasetRecords)
        .where(eq(datasetRecords.datasetId, datasetId));

      const colDTOs: DatasetColumnDTO[] = cols.map((c) => ({
        id: c.id,
        datasetId: c.datasetId,
        name: c.name,
        key: c.key,
        fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
        required: c.required,
        options: (c.options as string[]) || [],
        validationRules: (c.validationRules as DatasetColumnDTO['validationRules']) || {},
        sortOrder: c.sortOrder,
      }));

      const incomingRows: { data: Record<string, unknown>; notes?: string }[] = Array.isArray(
        req.body?.records,
      )
        ? req.body.records
        : [{ data: req.body?.data || {}, notes: req.body?.notes }];

      const insertedRecords: any[] = [];
      for (const row of incomingRows) {
        const issues = evaluateRecordQuality(
          row.data,
          colDTOs,
          existingRecs.map((r) => ({ id: r.id, data: r.data as Record<string, unknown> })),
        );
        const hasError = issues.some((i) => i.severity === 'error');
        const [rec] = await db
          .insert(datasetRecords)
          .values({
            datasetId,
            data: row.data,
            status: hasError ? 'flagged' : 'pending',
            qualityIssues: issues,
            notes: row.notes ? String(row.notes) : null,
            submittedBy: dbUser.id,
            submitterName: dbUser.displayName,
            updatedBy: dbUser.id,
            version: 1,
          })
          .returning();

        await db.insert(recordVersions).values({
          recordId: rec.id,
          datasetId,
          version: 1,
          data: row.data,
          changedBy: dbUser.id,
          changedByName: dbUser.displayName,
          changeSummary: 'Created record',
        });

        existingRecs.push({ id: rec.id, data: row.data });
        insertedRecords.push(rec);
      }

      const newScore = await recomputeAndSaveDatasetQuality(datasetId);

      await db.insert(auditLogs).values({
        workspaceId: ds.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'RECORDS_SUBMITTED',
        entityType: 'dataset',
        entityId: datasetId,
        details: { count: insertedRecords.length },
      });

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:created', {
        datasetId,
        records: insertedRecords,
        qualityScore: newScore,
      });

      // Fire SSRF-safe webhook if configured
      if (ds.webhookUrl && isSafeWebhookUrl(ds.webhookUrl)) {
        fetch(ds.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event: 'record.created',
            datasetId,
            datasetName: ds.name,
            count: insertedRecords.length,
          }),
        }).catch(() => {});
      }

      res.status(201).json({ records: insertedRecords, qualityScore: newScore });
    } catch (error) {
      console.error('Insert record failed:', error);
      res.status(500).json({ error: 'Failed to submit record.' });
    }
  });

  app.post('/api/records/:id/lock', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const recordId = Number(req.params.id);
      const [rec] = await db.select().from(datasetRecords).where(eq(datasetRecords.id, recordId));
      if (!rec) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, rec.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }

      const now = Date.now();
      const isLockedByOther =
        rec.lockedBy &&
        rec.lockedBy !== dbUser.id &&
        rec.lockedAt &&
        now - new Date(rec.lockedAt).getTime() < 5 * 60 * 1000;

      if (isLockedByOther) {
        res.status(409).json({ error: 'Record is currently locked by another collaborator.' });
        return;
      }

      const [updated] = await db
        .update(datasetRecords)
        .set({ lockedBy: dbUser.id, lockedAt: new Date() })
        .where(eq(datasetRecords.id, recordId))
        .returning();

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:locked', {
        datasetId: ds.id,
        recordId,
        lockedBy: dbUser.id,
        lockedByName: dbUser.displayName,
      });

      res.json({ record: updated });
    } catch (error) {
      console.error('Lock record failed:', error);
      res.status(500).json({ error: 'Failed to lock record.' });
    }
  });

  app.post('/api/records/:id/unlock', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const recordId = Number(req.params.id);
      const [rec] = await db.select().from(datasetRecords).where(eq(datasetRecords.id, recordId));
      if (!rec) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, rec.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      if (rec.lockedBy && rec.lockedBy !== dbUser.id) {
        const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
        if (!membership || !canPerform(membership, 'editAnyRecord')) {
          res.status(403).json({ error: 'Only the lock holder or an admin can unlock this record.' });
          return;
        }
      }

      await db
        .update(datasetRecords)
        .set({ lockedBy: null, lockedAt: null })
        .where(eq(datasetRecords.id, recordId));

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:unlocked', {
        datasetId: ds.id,
        recordId,
      });

      res.json({ ok: true });
    } catch (error) {
      console.error('Unlock record failed:', error);
      res.status(500).json({ error: 'Failed to unlock record.' });
    }
  });

  app.patch('/api/records/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const recordId = Number(req.params.id);
      const [rec] = await db.select().from(datasetRecords).where(eq(datasetRecords.id, recordId));
      if (!rec) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, rec.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      const isOwner = rec.submittedBy === dbUser.id;
      if (!membership || (!isOwner && !canPerform(membership, 'editAnyRecord'))) {
        res.status(403).json({ error: 'Insufficient permissions to edit this record.' });
        return;
      }

      // Optimistic conflict / lock check
      const now = Date.now();
      if (
        rec.lockedBy &&
        rec.lockedBy !== dbUser.id &&
        rec.lockedAt &&
        now - new Date(rec.lockedAt).getTime() < 5 * 60 * 1000
      ) {
        res.status(409).json({ error: 'Record is currently being edited by another collaborator.' });
        return;
      }
      if (req.body?.expectedVersion && Number(req.body.expectedVersion) !== rec.version) {
        res.status(409).json({
          error: 'Version conflict detected. Refresh to see the latest collaborative changes.',
        });
        return;
      }

      const nextData = req.body?.data ?? rec.data;
      const nextNotes = req.body?.notes !== undefined ? req.body.notes : rec.notes;
      const nextVersion = rec.version + 1;

      const [updated] = await db
        .update(datasetRecords)
        .set({
          data: nextData,
          cleanedData: null,
          notes: nextNotes,
          updatedBy: dbUser.id,
          lockedBy: null,
          lockedAt: null,
          version: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(datasetRecords.id, recordId))
        .returning();

      await db.insert(recordVersions).values({
        recordId,
        datasetId: ds.id,
        version: nextVersion,
        data: nextData,
        changedBy: dbUser.id,
        changedByName: dbUser.displayName,
        changeSummary: String(req.body?.changeSummary || 'Updated field values'),
      });

      const score = await recomputeAndSaveDatasetQuality(ds.id);

      await db.insert(auditLogs).values({
        workspaceId: ds.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'RECORD_UPDATED',
        entityType: 'record',
        entityId: recordId,
        details: { version: nextVersion },
      });

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:updated', {
        datasetId: ds.id,
        recordId,
        qualityScore: score,
      });

      res.json({ record: updated, qualityScore: score });
    } catch (error) {
      console.error('Update record failed:', error);
      res.status(500).json({ error: 'Failed to update record.' });
    }
  });

  app.post('/api/records/:id/review', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const recordId = Number(req.params.id);
      const [rec] = await db.select().from(datasetRecords).where(eq(datasetRecords.id, recordId));
      if (!rec) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, rec.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'reviewRecords')) {
        res.status(403).json({ error: 'Only Reviewers, Project Managers, or Admins can review records.' });
        return;
      }

      const status = String(req.body?.status || 'approved');
      if (!['approved', 'rejected', 'flagged', 'pending'].includes(status)) {
        res.status(400).json({ error: 'Invalid review status.' });
        return;
      }

      const [updated] = await db
        .update(datasetRecords)
        .set({
          status,
          notes: req.body?.notes !== undefined ? String(req.body.notes) : rec.notes,
          updatedBy: dbUser.id,
          updatedAt: new Date(),
        })
        .where(eq(datasetRecords.id, recordId))
        .returning();

      if (rec.submittedBy && rec.submittedBy !== dbUser.id) {
        const [notif] = await db
          .insert(notifications)
          .values({
            userId: rec.submittedBy,
            type: 'record_reviewed',
            title: `Record #${recordId} ${status}`,
            message: `${dbUser.displayName} marked your submission in ${ds.name} as ${status}.`,
            linkTab: 'datasets',
            linkId: ds.id,
          })
          .returning();
        realtimeHub.broadcastToWorkspace(ds.workspaceId, 'notification:new', { notification: notif });
      }

      await db.insert(auditLogs).values({
        workspaceId: ds.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: `RECORD_${status.toUpperCase()}`,
        entityType: 'record',
        entityId: recordId,
        details: { datasetId: ds.id },
      });

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:updated', {
        datasetId: ds.id,
        recordId,
      });

      res.json({ record: updated });
    } catch (error) {
      console.error('Review record failed:', error);
      res.status(500).json({ error: 'Failed to review record.' });
    }
  });

  app.delete('/api/records/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const recordId = Number(req.params.id);
      const [rec] = await db.select().from(datasetRecords).where(eq(datasetRecords.id, recordId));
      if (!rec) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, rec.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      const isOwner = rec.submittedBy === dbUser.id;
      if (!membership || (!isOwner && !canPerform(membership, 'editAnyRecord'))) {
        res.status(403).json({ error: 'Insufficient permissions to delete record.' });
        return;
      }

      await db.delete(datasetRecords).where(eq(datasetRecords.id, recordId));
      const score = await recomputeAndSaveDatasetQuality(ds.id);

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:deleted', {
        datasetId: ds.id,
        recordId,
        qualityScore: score,
      });

      res.json({ ok: true, qualityScore: score });
    } catch (error) {
      console.error('Delete record failed:', error);
      res.status(500).json({ error: 'Failed to delete record.' });
    }
  });

  app.get('/api/records/:id/versions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const recordId = Number(req.params.id);
      const versions = await db
        .select()
        .from(recordVersions)
        .where(eq(recordVersions.recordId, recordId))
        .orderBy(desc(recordVersions.version));
      res.json({ versions });
    } catch (error) {
      console.error('Fetch record versions failed:', error);
      res.status(500).json({ error: 'Failed to fetch record versions.' });
    }
  });

  // Data cleaning engine (apply suggested corrections while keeping original data reference)
  app.post('/api/datasets/:id/clean', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const datasetId = Number(req.params.id);
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'editAnyRecord')) {
        res.status(403).json({ error: 'Insufficient permissions to run data cleaning.' });
        return;
      }

      const { recordId, applyAll } = req.body || {};
      const targetRecs = recordId
        ? await db
            .select()
            .from(datasetRecords)
            .where(and(eq(datasetRecords.id, Number(recordId)), eq(datasetRecords.datasetId, datasetId)))
        : applyAll
          ? await db.select().from(datasetRecords).where(eq(datasetRecords.datasetId, datasetId))
          : [];

      let cleanedCount = 0;
      for (const rec of targetRecs) {
        const issues = (rec.qualityIssues as any[]) || [];
        const hasSuggestions = issues.some(
          (i) => i.suggestedValue !== undefined && i.suggestedValue !== null,
        );
        if (!hasSuggestions) continue;

        const baseData = (rec.cleanedData ?? rec.data) as Record<string, unknown>;
        const cleaned = applySuggestedCleaning(baseData, issues);
        const nextVer = rec.version + 1;

        await db
          .update(datasetRecords)
          .set({
            cleanedData: cleaned,
            version: nextVer,
            updatedBy: dbUser.id,
            updatedAt: new Date(),
          })
          .where(eq(datasetRecords.id, rec.id));

        await db.insert(recordVersions).values({
          recordId: rec.id,
          datasetId,
          version: nextVer,
          data: cleaned,
          changedBy: dbUser.id,
          changedByName: dbUser.displayName,
          changeSummary: 'Applied automated data quality standardization',
        });

        cleanedCount++;
      }

      const score = await recomputeAndSaveDatasetQuality(datasetId);

      await db.insert(auditLogs).values({
        workspaceId: ds.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'DATASET_CLEANED',
        entityType: 'dataset',
        entityId: datasetId,
        details: { cleanedCount, newQualityScore: score },
      });

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:updated', {
        datasetId,
        qualityScore: score,
      });

      res.json({ cleanedCount, qualityScore: score });
    } catch (error) {
      console.error('Data cleaning failed:', error);
      res.status(500).json({ error: 'Failed to clean dataset records.' });
    }
  });

  // Spreadsheet / CSV / JSON Import
  app.post('/api/datasets/:id/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const datasetId = Number(req.params.id);
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'submitRecords')) {
        res.status(403).json({ error: 'Insufficient permissions to import data.' });
        return;
      }

      const { fileName, fileType, rows, skipDuplicates } = req.body || {};
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'No rows provided for import.' });
        return;
      }

      const cols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, datasetId))
        .orderBy(datasetColumns.sortOrder);

      const colDTOs: DatasetColumnDTO[] = cols.map((c) => ({
        id: c.id,
        datasetId: c.datasetId,
        name: c.name,
        key: c.key,
        fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
        required: c.required,
        options: (c.options as string[]) || [],
        validationRules: (c.validationRules as DatasetColumnDTO['validationRules']) || {},
        sortOrder: c.sortOrder,
      }));

      const existingRecs = await db
        .select({ id: datasetRecords.id, data: datasetRecords.data })
        .from(datasetRecords)
        .where(eq(datasetRecords.datasetId, datasetId));

      let importedRows = 0;
      let duplicateRows = 0;
      let errorRows = 0;
      const errorReport: { rowIndex: number; messages: string[] }[] = [];

      for (let i = 0; i < rows.length; i++) {
        const rowData = rows[i] as Record<string, unknown>;
        const issues = evaluateRecordQuality(
          rowData,
          colDTOs,
          existingRecs.map((r) => ({ id: r.id, data: r.data as Record<string, unknown> })),
        );
        const isDup = issues.some((x) => x.type === 'duplicate');
        const hasErr = issues.some((x) => x.severity === 'error');

        if (isDup) {
          duplicateRows++;
          if (skipDuplicates) {
            errorReport.push({ rowIndex: i + 1, messages: ['Skipped duplicate row'] });
            continue;
          }
        }
        if (hasErr) {
          errorRows++;
          errorReport.push({
            rowIndex: i + 1,
            messages: issues.filter((x) => x.severity === 'error').map((x) => x.message),
          });
        }

        const [rec] = await db
          .insert(datasetRecords)
          .values({
            datasetId,
            data: rowData,
            status: hasErr || isDup ? 'flagged' : 'pending',
            qualityIssues: issues,
            notes: `Imported from ${String(fileName || 'file')}`,
            submittedBy: dbUser.id,
            submitterName: dbUser.displayName,
            updatedBy: dbUser.id,
            version: 1,
          })
          .returning();

        await db.insert(recordVersions).values({
          recordId: rec.id,
          datasetId,
          version: 1,
          data: rowData,
          changedBy: dbUser.id,
          changedByName: dbUser.displayName,
          changeSummary: `Imported via ${String(fileName || 'spreadsheet')}`,
        });

        existingRecs.push({ id: rec.id, data: rowData });
        importedRows++;
      }

      const [hist] = await db
        .insert(importHistory)
        .values({
          datasetId,
          fileName: String(fileName || 'upload.csv'),
          fileType: String(fileType || 'csv'),
          totalRows: rows.length,
          importedRows,
          duplicateRows,
          errorRows,
          errorReport: errorReport.slice(0, 50),
          importedBy: dbUser.id,
        })
        .returning();

      const qualityScore = await recomputeAndSaveDatasetQuality(datasetId);

      await db.insert(auditLogs).values({
        workspaceId: ds.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'SPREADSHEET_IMPORTED',
        entityType: 'dataset',
        entityId: datasetId,
        details: { fileName: hist.fileName, importedRows, duplicateRows, errorRows },
      });

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:created', {
        datasetId,
        qualityScore,
      });

      res.status(201).json({ importRecord: hist, qualityScore });
    } catch (error) {
      console.error('Import failed:', error);
      res.status(500).json({ error: 'Failed to import dataset rows.' });
    }
  });

  // =========================================================================
  // FORMS (AUTHENTICATED MANAGEMENT + PUBLIC ANONYMOUS SUBMISSION)
  // =========================================================================
  app.get('/api/forms', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const wsDatasets = await db
        .select()
        .from(datasets)
        .where(eq(datasets.workspaceId, workspaceId));

      if (wsDatasets.length === 0) {
        res.json({ forms: [] });
        return;
      }

      const forms = await db
        .select()
        .from(dataForms)
        .where(
          inArray(
            dataForms.datasetId,
            wsDatasets.map((d) => d.id),
          ),
        )
        .orderBy(desc(dataForms.createdAt));

      const enriched = await Promise.all(
        forms.map(async (f) => {
          const [subCount] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(formSubmissions)
            .where(eq(formSubmissions.formId, f.id));
          const ds = wsDatasets.find((d) => d.id === f.datasetId);
          return {
            ...f,
            datasetName: ds?.name || 'Dataset',
            submissionCount: subCount?.count ?? 0,
          };
        }),
      );

      res.json({ forms: enriched });
    } catch (error) {
      console.error('Forms fetch failed:', error);
      res.status(500).json({ error: 'Failed to load forms.' });
    }
  });

  app.post('/api/forms', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { datasetId, title, description, isPublic, allowAnonymous, fieldsConfig } = req.body || {};
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, Number(datasetId)));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'createDatasets')) {
        res.status(403).json({ error: 'Insufficient permissions to create forms.' });
        return;
      }

      const cols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, ds.id))
        .orderBy(datasetColumns.sortOrder);

      const slug = `form-${ds.id}-${crypto.randomBytes(4).toString('hex')}`;
      const [form] = await db
        .insert(dataForms)
        .values({
          datasetId: ds.id,
          projectId: ds.projectId,
          title: String(title || `${ds.name} Form`).trim(),
          description: String(description || '').trim(),
          slug,
          isPublic: isPublic !== undefined ? Boolean(isPublic) : true,
          allowAnonymous: allowAnonymous !== undefined ? Boolean(allowAnonymous) : true,
          fieldsConfig:
            Array.isArray(fieldsConfig) && fieldsConfig.length > 0
              ? fieldsConfig
              : cols.map((c) => ({
                  key: c.key,
                  name: c.name,
                  fieldType: c.fieldType,
                  required: c.required,
                  options: c.options,
                })),
          createdBy: dbUser.id,
        })
        .returning();

      res.status(201).json({ form });
    } catch (error) {
      console.error('Create form failed:', error);
      res.status(500).json({ error: 'Failed to create form.' });
    }
  });

  app.patch('/api/forms/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const formId = Number(req.params.id);
      const [form] = await db.select().from(dataForms).where(eq(dataForms.id, formId));
      if (!form) {
        res.status(404).json({ error: 'Form not found.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, form.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership || !canPerform(membership, 'createDatasets')) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }

      const [updated] = await db
        .update(dataForms)
        .set({
          isPublic: req.body?.isPublic !== undefined ? Boolean(req.body.isPublic) : form.isPublic,
          allowAnonymous:
            req.body?.allowAnonymous !== undefined
              ? Boolean(req.body.allowAnonymous)
              : form.allowAnonymous,
          title: req.body?.title ? String(req.body.title).trim() : form.title,
        })
        .where(eq(dataForms.id, formId))
        .returning();

      res.json({ form: updated });
    } catch (error) {
      console.error('Update form failed:', error);
      res.status(500).json({ error: 'Failed to update form.' });
    }
  });

  // Public Form View & Submission
  app.get('/api/public/forms/:slug', async (req, res) => {
    try {
      const [form] = await db
        .select()
        .from(dataForms)
        .where(eq(dataForms.slug, String(req.params.slug)));
      if (!form || !form.isPublic) {
        res.status(404).json({ error: 'Public form not found or disabled.' });
        return;
      }
      res.json({ form });
    } catch (error) {
      console.error('Load public form failed:', error);
      res.status(500).json({ error: 'Failed to load public form.' });
    }
  });

  app.post('/api/public/forms/:slug/submit', async (req, res) => {
    try {
      const [form] = await db
        .select()
        .from(dataForms)
        .where(eq(dataForms.slug, String(req.params.slug)));
      if (!form || !form.isPublic) {
        res.status(404).json({ error: 'Public form not found or disabled.' });
        return;
      }

      const { data, submitterEmail, notes } = req.body || {};
      if (!form.allowAnonymous && !submitterEmail) {
        res.status(400).json({ error: 'Email is required for this form.' });
        return;
      }

      const [ds] = await db.select().from(datasets).where(eq(datasets.id, form.datasetId));
      if (!ds) {
        res.status(404).json({ error: 'Target dataset missing.' });
        return;
      }

      const cols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, ds.id));

      const colDTOs: DatasetColumnDTO[] = cols.map((c) => ({
        id: c.id,
        datasetId: c.datasetId,
        name: c.name,
        key: c.key,
        fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
        required: c.required,
        options: (c.options as string[]) || [],
        validationRules: (c.validationRules as DatasetColumnDTO['validationRules']) || {},
        sortOrder: c.sortOrder,
      }));

      const issues = evaluateRecordQuality(data || {}, colDTOs);
      const submitterLabel = submitterEmail ? String(submitterEmail) : 'Anonymous Form Respondent';

      const [rec] = await db
        .insert(datasetRecords)
        .values({
          datasetId: ds.id,
          data: data || {},
          status: issues.some((i) => i.severity === 'error') ? 'flagged' : 'pending',
          qualityIssues: issues,
          notes: notes ? String(notes) : `Submitted via form: ${form.title}`,
          submitterName: submitterLabel,
          version: 1,
        })
        .returning();

      await db.insert(formSubmissions).values({
        formId: form.id,
        recordId: rec.id,
        submittedByEmail: submitterEmail ? String(submitterEmail) : null,
        isAnonymous: !submitterEmail,
      });

      await db.insert(recordVersions).values({
        recordId: rec.id,
        datasetId: ds.id,
        version: 1,
        data: data || {},
        changedByName: submitterLabel,
        changeSummary: `Public form submission (${form.title})`,
      });

      const score = await recomputeAndSaveDatasetQuality(ds.id);

      const [notif] = await db
        .insert(notifications)
        .values({
          userId: ds.createdBy,
          type: 'form_submission',
          title: `New form submission: ${form.title}`,
          message: `${submitterLabel} submitted a record to ${ds.name}.`,
          linkTab: 'datasets',
          linkId: ds.id,
        })
        .returning();

      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'record:created', {
        datasetId: ds.id,
        records: [rec],
        qualityScore: score,
      });
      realtimeHub.broadcastToWorkspace(ds.workspaceId, 'notification:new', { notification: notif });

      res.status(201).json({ ok: true, recordId: rec.id });
    } catch (error) {
      console.error('Public form submit failed:', error);
      res.status(500).json({ error: 'Failed to submit form response.' });
    }
  });

  // =========================================================================
  // COLLABORATORS, INVITATIONS, COMMENTS, NOTIFICATIONS & AUDIT LOGS
  // =========================================================================
  app.get('/api/collaborators', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const members = await db
        .select({
          memberId: workspaceMembers.id,
          userId: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          jobTitle: users.jobTitle,
          role: workspaceMembers.role,
          joinedAt: workspaceMembers.joinedAt,
        })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(eq(workspaceMembers.workspaceId, workspaceId));

      const wsDatasets = await db
        .select({ id: datasets.id })
        .from(datasets)
        .where(eq(datasets.workspaceId, workspaceId));
      const dsIds = wsDatasets.map((d) => d.id);

      const recs = dsIds.length
        ? await db
            .select({
              submittedBy: datasetRecords.submittedBy,
              status: datasetRecords.status,
            })
            .from(datasetRecords)
            .where(inArray(datasetRecords.datasetId, dsIds))
        : [];

      const membersWithStats = members.map((m) => {
        const userRecs = recs.filter((r) => r.submittedBy === m.userId);
        return {
          ...m,
          recordsSubmitted: userRecs.length,
          approvedRecords: userRecs.filter((r) => r.status === 'approved').length,
        };
      });

      const pendingInvites = await db
        .select()
        .from(invitations)
        .where(eq(invitations.workspaceId, workspaceId))
        .orderBy(desc(invitations.createdAt));

      const online = realtimeHub.getActiveCollaborators(workspaceId);

      res.json({
        members: membersWithStats,
        invitations: pendingInvites,
        onlineCollaborators: online,
      });
    } catch (error) {
      console.error('Collaborators load failed:', error);
      res.status(500).json({ error: 'Failed to load collaborators.' });
    }
  });

  app.post('/api/invitations', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { workspaceId, email, role } = req.body || {};
      const wsId = Number(workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, wsId);
      if (!membership || !canPerform(membership, 'manageUsers')) {
        res.status(403).json({ error: 'Only Administrators or Owners can invite collaborators.' });
        return;
      }

      const validRole = ALL_ROLES.includes(role) ? role : 'Contributor';
      const token = crypto.randomBytes(12).toString('hex');
      const [inv] = await db
        .insert(invitations)
        .values({
          workspaceId: wsId,
          email: String(email || '').trim().toLowerCase(),
          role: validRole,
          token,
          status: 'pending',
          invitedBy: dbUser.id,
        })
        .returning();

      await db.insert(auditLogs).values({
        workspaceId: wsId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'INVITATION_SENT',
        entityType: 'invitation',
        entityId: inv.id,
        details: { email: inv.email, role: inv.role },
      });

      res.status(201).json({ invitation: inv });
    } catch (error) {
      console.error('Invitation create failed:', error);
      res.status(500).json({ error: 'Failed to send invitation.' });
    }
  });

  app.patch('/api/members/:memberId/role', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const memberId = Number(req.params.memberId);
      const [target] = await db
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.id, memberId));
      if (!target) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, target.workspaceId);
      if (!membership || !canPerform(membership, 'manageUsers')) {
        res.status(403).json({ error: 'Insufficient permissions to modify roles.' });
        return;
      }

      const nextRole = String(req.body?.role || 'Contributor');
      if (!ALL_ROLES.includes(nextRole as RoleName)) {
        res.status(400).json({ error: 'Invalid role.' });
        return;
      }

      const [updated] = await db
        .update(workspaceMembers)
        .set({ role: nextRole })
        .where(eq(workspaceMembers.id, memberId))
        .returning();

      await db.insert(auditLogs).values({
        workspaceId: target.workspaceId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'ROLE_UPDATED',
        entityType: 'workspace_member',
        entityId: memberId,
        details: { newRole: nextRole },
      });

      res.json({ member: updated });
    } catch (error) {
      console.error('Role update failed:', error);
      res.status(500).json({ error: 'Failed to update role.' });
    }
  });

  app.post('/api/comments', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { datasetId, recordId, projectId, content } = req.body || {};
      if (!content || !String(content).trim()) {
        res.status(400).json({ error: 'Comment content cannot be empty.' });
        return;
      }

      let workspaceId: number | null = null;
      if (datasetId) {
        const [ds] = await db.select().from(datasets).where(eq(datasets.id, Number(datasetId)));
        workspaceId = ds?.workspaceId ?? null;
      } else if (projectId) {
        const [proj] = await db.select().from(projects).where(eq(projects.id, Number(projectId)));
        workspaceId = proj?.workspaceId ?? null;
      }
      if (!workspaceId) {
        res.status(400).json({ error: 'Target dataset or project not found.' });
        return;
      }

      const text = String(content).trim();
      const mentionMatches = Array.from(text.matchAll(/@([A-Za-z0-9._-]+)/g)).map((m) => m[1]);

      const [comment] = await db
        .insert(comments)
        .values({
          datasetId: datasetId ? Number(datasetId) : null,
          recordId: recordId ? Number(recordId) : null,
          projectId: projectId ? Number(projectId) : null,
          authorId: dbUser.id,
          content: text,
          mentions: mentionMatches,
        })
        .returning();

      // Notify mentioned teammates
      if (mentionMatches.length > 0) {
        const wsUsers = await db
          .select({ id: users.id, displayName: users.displayName })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(eq(workspaceMembers.workspaceId, workspaceId));

        for (const u of wsUsers) {
          if (u.id === dbUser.id) continue;
          const firstName = u.displayName.split(' ')[0].toLowerCase();
          if (
            mentionMatches.some(
              (m) => m.toLowerCase() === firstName || m.toLowerCase() === u.displayName.toLowerCase(),
            )
          ) {
            const [notif] = await db
              .insert(notifications)
              .values({
                userId: u.id,
                type: 'mention',
                title: `${dbUser.displayName} mentioned you`,
                message: text.slice(0, 140),
                linkTab: datasetId ? 'datasets' : 'projects',
                linkId: datasetId ? Number(datasetId) : Number(projectId),
              })
              .returning();
            realtimeHub.broadcastToWorkspace(workspaceId, 'notification:new', { notification: notif });
          }
        }
      }

      const payload = {
        ...comment,
        authorName: dbUser.displayName,
        authorAvatar: dbUser.avatarUrl,
      };
      realtimeHub.broadcastToWorkspace(workspaceId, 'comment:created', { comment: payload });
      res.status(201).json({ comment: payload });
    } catch (error) {
      console.error('Comment post failed:', error);
      res.status(500).json({ error: 'Failed to post comment.' });
    }
  });

  app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, dbUser.id))
        .orderBy(desc(notifications.createdAt))
        .limit(40);
      res.json({ notifications: rows });
    } catch (error) {
      console.error('Notifications fetch failed:', error);
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  });

  app.patch('/api/notifications/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { notificationId } = req.body || {};
      if (notificationId) {
        await db
          .update(notifications)
          .set({ isRead: true })
          .where(
            and(
              eq(notifications.id, Number(notificationId)),
              eq(notifications.userId, dbUser.id),
            ),
          );
      } else {
        await db
          .update(notifications)
          .set({ isRead: true })
          .where(eq(notifications.userId, dbUser.id));
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark notification read failed:', error);
      res.status(500).json({ error: 'Failed to update notifications.' });
    }
  });

  app.get('/api/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const logs = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.workspaceId, workspaceId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50);
      res.json({ auditLogs: logs });
    } catch (error) {
      console.error('Audit logs fetch failed:', error);
      res.status(500).json({ error: 'Failed to load audit logs.' });
    }
  });

  // =========================================================================
  // DASHBOARDS, WIDGETS, REPORTS & AI DATA ASSISTANT
  // =========================================================================
  app.get('/api/dashboards', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const dashList = await db
        .select()
        .from(dashboards)
        .where(eq(dashboards.workspaceId, workspaceId))
        .orderBy(desc(dashboards.createdAt));

      const enriched = await Promise.all(
        dashList.map(async (d) => {
          const widgets = await db
            .select()
            .from(dashboardWidgets)
            .where(eq(dashboardWidgets.dashboardId, d.id))
            .orderBy(dashboardWidgets.sortOrder);
          return { ...d, widgets };
        }),
      );

      res.json({ dashboards: enriched });
    } catch (error) {
      console.error('Dashboards load failed:', error);
      res.status(500).json({ error: 'Failed to load dashboards.' });
    }
  });

  app.post('/api/dashboards', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { workspaceId, projectId, name, description, isShared } = req.body || {};
      const wsId = Number(workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, wsId);
      if (!membership || !canPerform(membership, 'buildDashboards')) {
        res.status(403).json({ error: 'Insufficient permissions to create dashboards.' });
        return;
      }

      const [dash] = await db
        .insert(dashboards)
        .values({
          workspaceId: wsId,
          projectId: projectId ? Number(projectId) : null,
          name: String(name || 'Custom Dashboard').trim(),
          description: String(description || '').trim(),
          isShared: isShared !== undefined ? Boolean(isShared) : true,
          createdBy: dbUser.id,
        })
        .returning();

      res.status(201).json({ dashboard: { ...dash, widgets: [] } });
    } catch (error) {
      console.error('Create dashboard failed:', error);
      res.status(500).json({ error: 'Failed to create dashboard.' });
    }
  });

  app.post('/api/dashboards/:id/widgets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const dashboardId = Number(req.params.id);
      const [dash] = await db.select().from(dashboards).where(eq(dashboards.id, dashboardId));
      if (!dash) {
        res.status(404).json({ error: 'Dashboard not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, dash.workspaceId);
      if (!membership || !canPerform(membership, 'buildDashboards')) {
        res.status(403).json({ error: 'Insufficient permissions.' });
        return;
      }

      const existing = await db
        .select()
        .from(dashboardWidgets)
        .where(eq(dashboardWidgets.dashboardId, dashboardId));

      const { datasetId, title, chartType, config } = req.body || {};
      const [widget] = await db
        .insert(dashboardWidgets)
        .values({
          dashboardId,
          datasetId: Number(datasetId),
          title: String(title || 'Chart Widget').trim(),
          chartType: String(chartType || 'bar'),
          config: config || {},
          sortOrder: existing.length,
        })
        .returning();

      res.status(201).json({ widget });
    } catch (error) {
      console.error('Add widget failed:', error);
      res.status(500).json({ error: 'Failed to add widget.' });
    }
  });

  app.patch('/api/widgets/reorder', requireAuth, async (req: AuthRequest, res) => {
    try {
      const { orderedIds } = req.body || {};
      if (!Array.isArray(orderedIds)) {
        res.status(400).json({ error: 'orderedIds array required.' });
        return;
      }
      for (let i = 0; i < orderedIds.length; i++) {
        await db
          .update(dashboardWidgets)
          .set({ sortOrder: i })
          .where(eq(dashboardWidgets.id, Number(orderedIds[i])));
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Reorder widgets failed:', error);
      res.status(500).json({ error: 'Failed to reorder widgets.' });
    }
  });

  app.delete('/api/widgets/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await db.delete(dashboardWidgets).where(eq(dashboardWidgets.id, Number(req.params.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete widget failed:', error);
      res.status(500).json({ error: 'Failed to delete widget.' });
    }
  });

  app.get('/api/reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const workspaceId = Number(req.query.workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const rows = await db
        .select()
        .from(reports)
        .where(eq(reports.workspaceId, workspaceId))
        .orderBy(desc(reports.createdAt));

      res.json({ reports: rows });
    } catch (error) {
      console.error('Reports load failed:', error);
      res.status(500).json({ error: 'Failed to load reports.' });
    }
  });

  app.post('/api/reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { workspaceId, projectId, datasetId, title, reportType, schedule } = req.body || {};
      const wsId = Number(workspaceId);
      const membership = await getUserWorkspaceRole(dbUser.id, wsId);
      if (!membership || !canPerform(membership, 'exportData')) {
        res.status(403).json({ error: 'Insufficient permissions to generate reports.' });
        return;
      }

      let summary = 'Workspace summary report generated from verified PostgreSQL records.';
      const highlights: string[] = [];
      let analyticsSnapshot: any = null;

      if (datasetId) {
        const [ds] = await db.select().from(datasets).where(eq(datasets.id, Number(datasetId)));
        if (ds) {
          const cols = await db
            .select()
            .from(datasetColumns)
            .where(eq(datasetColumns.datasetId, ds.id));
          const recs = await db
            .select()
            .from(datasetRecords)
            .where(eq(datasetRecords.datasetId, ds.id));
          const colDTOs: DatasetColumnDTO[] = cols.map((c) => ({
            id: c.id,
            datasetId: c.datasetId,
            name: c.name,
            key: c.key,
            fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
            required: c.required,
            options: (c.options as string[]) || [],
            validationRules: (c.validationRules as DatasetColumnDTO['validationRules']) || {},
            sortOrder: c.sortOrder,
          }));
          analyticsSnapshot = computeDescriptiveAnalytics(
            recs.map((r) => ({
              id: r.id,
              data: (r.cleanedData ?? r.data) as Record<string, unknown>,
              status: r.status,
              submitterName: r.submitterName,
              createdAt: r.createdAt.toISOString(),
            })),
            colDTOs,
          );
          summary = `Automated ${String(reportType || 'executive')} analysis for "${ds.name}" covering ${recs.length} records (Quality Score: ${ds.qualityScore}%, Completeness: ${analyticsSnapshot.completenessPct}%).`;
          for (const ns of analyticsSnapshot.numericSummaries.slice(0, 3)) {
            highlights.push(
              `${ns.name}: Total ${ns.sum.toLocaleString()}, Mean ${ns.mean.toLocaleString()}, Range ${ns.min.toLocaleString()}–${ns.max.toLocaleString()}.`,
            );
          }
          if (analyticsSnapshot.contributorCounts.length > 0) {
            const top = analyticsSnapshot.contributorCounts[0];
            highlights.push(`Top contributor: ${top.name} with ${top.count} submitted records.`);
          }
        }
      }

      const [rpt] = await db
        .insert(reports)
        .values({
          workspaceId: wsId,
          projectId: projectId ? Number(projectId) : null,
          datasetId: datasetId ? Number(datasetId) : null,
          title: String(title || 'Automated Analytical Report').trim(),
          reportType: String(reportType || 'executive'),
          summary,
          content: { highlights, analyticsSnapshot },
          shareToken: `rpt-${crypto.randomBytes(6).toString('hex')}`,
          schedule: String(schedule || 'none'),
          createdBy: dbUser.id,
        })
        .returning();

      await db.insert(auditLogs).values({
        workspaceId: wsId,
        userId: dbUser.id,
        userName: dbUser.displayName,
        action: 'REPORT_GENERATED',
        entityType: 'report',
        entityId: rpt.id,
        details: { title: rpt.title, reportType: rpt.reportType },
      });

      res.status(201).json({ report: rpt });
    } catch (error) {
      console.error('Generate report failed:', error);
      res.status(500).json({ error: 'Failed to generate report.' });
    }
  });

  app.get('/api/public/reports/:token', async (req, res) => {
    try {
      const [rpt] = await db
        .select()
        .from(reports)
        .where(eq(reports.shareToken, String(req.params.token)));
      if (!rpt) {
        res.status(404).json({ error: 'Shared report not found.' });
        return;
      }
      res.json({ report: rpt });
    } catch (error) {
      console.error('Load shared report failed:', error);
      res.status(500).json({ error: 'Failed to load shared report.' });
    }
  });

  // Server-Side Gemini AI Data Assistant
  app.post('/api/ai/analyze', requireAuth, async (req: AuthRequest, res) => {
    try {
      const dbUser = await getDbUserFromAuth(req);
      const { datasetId, question } = req.body || {};
      if (!datasetId || !question) {
        res.status(400).json({ error: 'datasetId and question are required.' });
        return;
      }
      const [ds] = await db.select().from(datasets).where(eq(datasets.id, Number(datasetId)));
      if (!ds) {
        res.status(404).json({ error: 'Dataset not found.' });
        return;
      }
      const membership = await getUserWorkspaceRole(dbUser.id, ds.workspaceId);
      if (!membership) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }

      const cols = await db
        .select()
        .from(datasetColumns)
        .where(eq(datasetColumns.datasetId, ds.id))
        .orderBy(datasetColumns.sortOrder);

      const recs = await db
        .select()
        .from(datasetRecords)
        .where(eq(datasetRecords.datasetId, ds.id))
        .orderBy(desc(datasetRecords.createdAt));

      const result = await analyzeDatasetWithGemini({
        datasetName: ds.name,
        datasetDescription: ds.description,
        qualityScore: ds.qualityScore,
        columns: cols.map((c) => ({
          key: c.key,
          name: c.name,
          fieldType: c.fieldType as DatasetColumnDTO['fieldType'],
          required: c.required,
        })),
        records: recs.map((r) => ({
          id: r.id,
          data: (r.cleanedData ?? r.data) as Record<string, unknown>,
          status: r.status,
          submitterName: r.submitterName,
          qualityIssues: (r.qualityIssues as unknown[]) || [],
          createdAt: r.createdAt.toISOString(),
        })),
        question: String(question),
      });

      res.json({ analysis: result });
    } catch (error: any) {
      console.error('AI analysis failed:', error);
      const msg = error?.message || 'AI analysis failed.';
      res.status(500).json({ error: msg });
    }
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE OR PRODUCTION STATIC ASSETS
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`DataSphere server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
