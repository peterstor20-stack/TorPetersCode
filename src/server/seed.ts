import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  comments,
  dashboardWidgets,
  dashboards,
  dataForms,
  datasetColumns,
  datasetRecords,
  datasets,
  importHistory,
  notifications,
  organizations,
  projectMembers,
  projects,
  recordVersions,
  reports,
  tasks,
  users,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import { DEFAULT_ROLE_PERMISSIONS } from '../types/datasphere.ts';
import {
  computeDatasetQualityScore,
  computeNumericStatsMap,
  evaluateRecordQuality,
} from './quality.ts';

export async function ensureStarterWorkspaceForUser(user: {
  id: number;
  uid: string;
  email: string;
  displayName: string;
}) {
  // Check if user already belongs to any workspace
  const existingMembership = await db
    .select()
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, user.id))
    .limit(1);

  if (existingMembership.length > 0) {
    return existingMembership[0].workspaceId;
  }

  // Create demo collaborator teammates so multi-user collaboration, reviews, @mentions, and leaderboards work out of the box
  const demoTeammates = [
    {
      uid: `demo-analyst-${user.id}`,
      email: 'elena.vance@datasphere.demo',
      displayName: 'Elena Vance',
      avatarUrl: '/src/assets/images/avatar_lead_analyst_1797151197113.jpg',
      jobTitle: 'Lead Data Analyst',
      role: 'Data Analyst',
    },
    {
      uid: `demo-pm-${user.id}`,
      email: 'marcus.chen@datasphere.demo',
      displayName: 'Marcus Chen',
      avatarUrl: '/src/assets/images/avatar_project_manager_1797151198268.jpg',
      jobTitle: 'Operations Project Manager',
      role: 'Project Manager',
    },
    {
      uid: `demo-reviewer-${user.id}`,
      email: 'claire.patel@datasphere.demo',
      displayName: 'Claire Patel',
      avatarUrl: '/src/assets/images/avatar_data_reviewer_1797151196664.jpg',
      jobTitle: 'Data Quality Reviewer',
      role: 'Reviewer',
    },
  ];

  const teammateRecords: { id: number; displayName: string; role: string }[] = [];
  for (const tm of demoTeammates) {
    const [inserted] = await db
      .insert(users)
      .values({
        uid: tm.uid,
        email: tm.email,
        displayName: tm.displayName,
        avatarUrl: tm.avatarUrl,
        jobTitle: tm.jobTitle,
        bio: 'DataSphere collaborative operations teammate.',
        mfaEnabled: true,
        emailVerified: true,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { displayName: tm.displayName, avatarUrl: tm.avatarUrl },
      })
      .returning();
    teammateRecords.push({ id: inserted.id, displayName: inserted.displayName, role: tm.role });
  }

  const slugBase = `org-${user.id}-${Date.now().toString(36)}`;
  const [org] = await db
    .insert(organizations)
    .values({
      name: `${user.displayName.split(' ')[0]}'s Data Organization`,
      slug: slugBase,
      ownerId: user.id,
      rolePermissions: DEFAULT_ROLE_PERMISSIONS,
      retentionDays: 365,
    })
    .returning();

  const [ws1] = await db
    .insert(workspaces)
    .values({
      orgId: org.id,
      name: 'Global Operations & Revenue',
      description:
        'Cross-regional commercial telemetry, quarterly branch submissions, and supplier compliance tracking.',
      templateType: 'retail_operations',
      createdBy: user.id,
    })
    .returning();

  const [ws2] = await db
    .insert(workspaces)
    .values({
      orgId: org.id,
      name: 'Clinical & Field Research',
      description: 'Multi-site field survey collection, validation workflows, and environmental metrics.',
      templateType: 'clinical_research',
      createdBy: user.id,
    })
    .returning();

  // Add owner & teammates to workspaces
  await db.insert(workspaceMembers).values([
    { workspaceId: ws1.id, userId: user.id, role: 'Organization Owner' },
    { workspaceId: ws2.id, userId: user.id, role: 'Organization Owner' },
    ...teammateRecords.map((tm) => ({ workspaceId: ws1.id, userId: tm.id, role: tm.role })),
    ...teammateRecords.map((tm) => ({ workspaceId: ws2.id, userId: tm.id, role: tm.role })),
  ]);

  // Projects
  const [proj1, proj2] = await db
    .insert(projects)
    .values([
      {
        workspaceId: ws1.id,
        name: 'Q4 Regional Branch Performance',
        description: 'Collect verified weekly revenue, customer NPS, and fulfillment metrics across 6 regions.',
        ownerId: user.id,
        status: 'active',
        deadline: '2026-12-31',
        targetRecords: 30,
      },
      {
        workspaceId: ws1.id,
        name: 'Supplier ESG & Lead-Time Audit',
        description: 'Vendor compliance intake, delivery SLA tracking, and anomaly verification.',
        ownerId: teammateRecords[1].id,
        status: 'active',
        deadline: '2027-01-15',
        targetRecords: 20,
      },
    ])
    .returning();

  await db.insert(projectMembers).values([
    { projectId: proj1.id, userId: user.id, role: 'Organization Owner' },
    ...teammateRecords.map((tm) => ({ projectId: proj1.id, userId: tm.id, role: tm.role })),
    { projectId: proj2.id, userId: user.id, role: 'Organization Owner' },
    { projectId: proj2.id, userId: teammateRecords[1].id, role: 'Project Manager' },
    { projectId: proj2.id, userId: teammateRecords[2].id, role: 'Reviewer' },
  ]);

  // Dataset 1: Regional Sales & Field Operations
  const [ds1] = await db
    .insert(datasets)
    .values({
      workspaceId: ws1.id,
      projectId: proj1.id,
      name: 'Regional Branch Metrics 2026',
      description: 'Monthly verified branch sales, operating margin, fulfillment rate, and regional lead contact.',
      sourceType: 'manual',
      qualityScore: 92,
      createdBy: user.id,
    })
    .returning();

  const ds1ColsSpec = [
    { name: 'Report Date', key: 'report_date', fieldType: 'date', required: true, options: [], sortOrder: 0 },
    {
      name: 'Region',
      key: 'region',
      fieldType: 'dropdown',
      required: true,
      options: ['North America', 'Europe', 'Asia Pacific', 'Latin America'],
      sortOrder: 1,
    },
    {
      name: 'Channel',
      key: 'channel',
      fieldType: 'dropdown',
      required: true,
      options: ['Enterprise Direct', 'Partner Network', 'Self-Serve Web', 'Retail Flagship'],
      sortOrder: 2,
    },
    { name: 'Revenue', key: 'revenue', fieldType: 'currency', required: true, options: [], validationRules: { min: 0 }, sortOrder: 3 },
    { name: 'Operating Margin', key: 'margin_pct', fieldType: 'percentage', required: true, options: [], validationRules: { min: 0, max: 100 }, sortOrder: 4 },
    { name: 'Units Fulfilled', key: 'units', fieldType: 'number', required: true, options: [], validationRules: { min: 0 }, sortOrder: 5 },
    { name: 'Lead Email', key: 'lead_email', fieldType: 'email', required: true, options: [], sortOrder: 6 },
    { name: 'Audit Verified', key: 'verified', fieldType: 'checkbox', required: false, options: [], sortOrder: 7 },
  ];

  const insertedDs1Cols = await db
    .insert(datasetColumns)
    .values(ds1ColsSpec.map((c) => ({ datasetId: ds1.id, validationRules: {}, ...c })))
    .returning();

  const ds1RawRows: {
    data: Record<string, unknown>;
    status: string;
    submittedBy: number;
    submitterName: string;
    notes?: string;
  }[] = [
    {
      data: {
        report_date: '2026-07-15',
        region: 'North America',
        channel: 'Enterprise Direct',
        revenue: 148200,
        margin_pct: 28.4,
        units: 412,
        lead_email: 'na-ops@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: teammateRecords[0].id,
      submitterName: teammateRecords[0].displayName,
      notes: 'Confirmed against Q3 ERP ledger.',
    },
    {
      data: {
        report_date: '2026-08-15',
        region: 'Europe',
        channel: 'Partner Network',
        revenue: 112400,
        margin_pct: 24.1,
        units: 328,
        lead_email: 'eu-west@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: teammateRecords[1].id,
      submitterName: teammateRecords[1].displayName,
    },
    {
      data: {
        report_date: '2026-09-15',
        region: 'Asia Pacific',
        channel: 'Enterprise Direct',
        revenue: 164900,
        margin_pct: 31.2,
        units: 495,
        lead_email: 'apac-hub@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: user.id,
      submitterName: user.displayName,
    },
    {
      data: {
        report_date: '10/14/2026', // intentional non-ISO date format for cleaning engine demo
        region: 'europe', // intentional lowercase for normalization suggestion
        channel: 'Self-Serve Web',
        revenue: '$98,500', // intentional currency formatting string
        margin_pct: 22.8,
        units: 284,
        lead_email: 'EU-DIGITAL@DATASPHERE.DEMO',
        verified: false,
      },
      status: 'flagged',
      submittedBy: teammateRecords[1].id,
      submitterName: teammateRecords[1].displayName,
      notes: 'Imported from legacy regional sheet; needs standardization.',
    },
    {
      data: {
        report_date: '2026-10-20',
        region: 'Latin America',
        channel: 'Partner Network',
        revenue: 74300,
        margin_pct: 19.6,
        units: 215,
        lead_email: 'latam-desk@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: teammateRecords[0].id,
      submitterName: teammateRecords[0].displayName,
    },
    {
      data: {
        report_date: '2026-11-12',
        region: 'North America',
        channel: 'Retail Flagship',
        revenue: 189400,
        margin_pct: 29.8,
        units: 530,
        lead_email: 'retail-na@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: user.id,
      submitterName: user.displayName,
    },
    {
      data: {
        report_date: '2026-11-18',
        region: 'Europe',
        channel: 'Enterprise Direct',
        revenue: 175600,
        margin_pct: 27.5,
        units: 468,
        lead_email: 'eu-enterprise@datasphere.demo',
        verified: false,
      },
      status: 'pending',
      submittedBy: teammateRecords[1].id,
      submitterName: teammateRecords[1].displayName,
      notes: 'Awaiting Claire review for November close.',
    },
    {
      data: {
        report_date: '2026-11-24',
        region: 'Asia Pacific',
        channel: 'Self-Serve Web',
        revenue: 132100,
        margin_pct: 33.4,
        units: 390,
        lead_email: 'apac-selfserve@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: teammateRecords[0].id,
      submitterName: teammateRecords[0].displayName,
    },
    {
      data: {
        report_date: '2026-12-01',
        region: 'North America',
        channel: 'Enterprise Direct',
        revenue: 214000,
        margin_pct: 32.1,
        units: 604,
        lead_email: 'na-ops@datasphere.demo',
        verified: false,
      },
      status: 'pending',
      submittedBy: user.id,
      submitterName: user.displayName,
    },
    {
      data: {
        report_date: '2026-12-05',
        region: 'Latin America',
        channel: 'Self-Serve Web',
        revenue: 86200,
        margin_pct: 21.3,
        units: 256,
        lead_email: 'invalid-email-format', // intentional validation error
        verified: false,
      },
      status: 'flagged',
      submittedBy: teammateRecords[1].id,
      submitterName: teammateRecords[1].displayName,
      notes: 'Contact email needs correction before approval.',
    },
    {
      data: {
        report_date: '2026-12-08',
        region: 'Europe',
        channel: 'Retail Flagship',
        revenue: 141800,
        margin_pct: 26.4,
        units: 382,
        lead_email: 'eu-retail@datasphere.demo',
        verified: true,
      },
      status: 'approved',
      submittedBy: teammateRecords[2].id,
      submitterName: teammateRecords[2].displayName,
    },
    {
      data: {
        report_date: '2026-12-10',
        region: 'Asia Pacific',
        channel: 'Partner Network',
        revenue: 158700,
        margin_pct: 30.2,
        units: 448,
        lead_email: 'apac-partners@datasphere.demo',
        verified: false,
      },
      status: 'pending',
      submittedBy: teammateRecords[0].id,
      submitterName: teammateRecords[0].displayName,
    },
  ];

  const colDTO1 = insertedDs1Cols.map((c) => ({
    key: c.key,
    name: c.name,
    fieldType: c.fieldType as any,
    required: c.required,
    options: (c.options as string[]) || [],
    validationRules: (c.validationRules as any) || {},
  }));

  const statsMap1 = computeNumericStatsMap(ds1RawRows, colDTO1);
  const insertedRecords1: { id: number; qualityIssues: any[] }[] = [];

  for (const row of ds1RawRows) {
    const issues = evaluateRecordQuality(row.data, colDTO1, [], undefined, statsMap1);
    const [rec] = await db
      .insert(datasetRecords)
      .values({
        datasetId: ds1.id,
        data: row.data,
        status: row.status,
        qualityIssues: issues,
        notes: row.notes || null,
        submittedBy: row.submittedBy,
        submitterName: row.submitterName,
        updatedBy: row.submittedBy,
        version: 1,
      })
      .returning();
    insertedRecords1.push({ id: rec.id, qualityIssues: issues });
    await db.insert(recordVersions).values({
      recordId: rec.id,
      datasetId: ds1.id,
      version: 1,
      data: row.data,
      changedBy: row.submittedBy,
      changedByName: row.submitterName,
      changeSummary: 'Initial baseline submission',
    });
  }

  const ds1Score = computeDatasetQualityScore(insertedRecords1, colDTO1.length);
  await db.update(datasets).set({ qualityScore: ds1Score }).where(eq(datasets.id, ds1.id));

  // Dataset 2: Supplier ESG & Delivery SLA
  const [ds2] = await db
    .insert(datasets)
    .values({
      workspaceId: ws1.id,
      projectId: proj2.id,
      name: 'Supplier SLA & Sustainability Ledger',
      description: 'Supplier on-time delivery, defect rates, carbon tier, and audit scores.',
      sourceType: 'spreadsheet',
      qualityScore: 95,
      createdBy: teammateRecords[1].id,
    })
    .returning();

  const ds2ColsSpec = [
    { name: 'Supplier Name', key: 'supplier', fieldType: 'text', required: true, options: [], sortOrder: 0 },
    {
      name: 'Category',
      key: 'category',
      fieldType: 'dropdown',
      required: true,
      options: ['Hardware', 'Packaging', 'Logistics', 'Cloud Infra'],
      sortOrder: 1,
    },
    { name: 'Region', key: 'region', fieldType: 'dropdown', required: true, options: ['North America', 'Europe', 'Asia Pacific', 'Latin America'], sortOrder: 2 },
    { name: 'On-Time SLA', key: 'on_time_pct', fieldType: 'percentage', required: true, options: [], validationRules: { min: 0, max: 100 }, sortOrder: 3 },
    { name: 'Annual Spend', key: 'annual_spend', fieldType: 'currency', required: true, options: [], validationRules: { min: 0 }, sortOrder: 4 },
    { name: 'Lead Time (Days)', key: 'lead_days', fieldType: 'number', required: true, options: [], validationRules: { min: 1 }, sortOrder: 5 },
    { name: 'Audit Date', key: 'audit_date', fieldType: 'date', required: true, options: [], sortOrder: 6 },
  ];

  const insertedDs2Cols = await db
    .insert(datasetColumns)
    .values(ds2ColsSpec.map((c) => ({ datasetId: ds2.id, validationRules: {}, ...c })))
    .returning();

  const colDTO2 = insertedDs2Cols.map((c) => ({
    key: c.key,
    name: c.name,
    fieldType: c.fieldType as any,
    required: c.required,
    options: (c.options as string[]) || [],
    validationRules: (c.validationRules as any) || {},
  }));

  const ds2RawRows = [
    {
      data: {
        supplier: 'Nordic Pack Systems',
        category: 'Packaging',
        region: 'Europe',
        on_time_pct: 97.2,
        annual_spend: 420000,
        lead_days: 6,
        audit_date: '2026-10-05',
      },
      status: 'approved',
      submittedBy: teammateRecords[2].id,
      submitterName: teammateRecords[2].displayName,
    },
    {
      data: {
        supplier: 'Pacific Precision Components',
        category: 'Hardware',
        region: 'Asia Pacific',
        on_time_pct: 94.8,
        annual_spend: 890000,
        lead_days: 14,
        audit_date: '2026-10-18',
      },
      status: 'approved',
      submittedBy: teammateRecords[1].id,
      submitterName: teammateRecords[1].displayName,
    },
    {
      data: {
        supplier: 'Atlas Freight Partners',
        category: 'Logistics',
        region: 'North America',
        on_time_pct: 91.5,
        annual_spend: 615000,
        lead_days: 4,
        audit_date: '2026-11-02',
      },
      status: 'approved',
      submittedBy: user.id,
      submitterName: user.displayName,
    },
    {
      data: {
        supplier: 'Helios Compute Grid',
        category: 'Cloud Infra',
        region: 'Europe',
        on_time_pct: 99.6,
        annual_spend: 530000,
        lead_days: 1,
        audit_date: '2026-11-19',
      },
      status: 'approved',
      submittedBy: teammateRecords[0].id,
      submitterName: teammateRecords[0].displayName,
    },
    {
      data: {
        supplier: 'Andes Raw Materials',
        category: 'Packaging',
        region: 'Latin America',
        on_time_pct: 88.4,
        annual_spend: 245000,
        lead_days: 11,
        audit_date: '2026-11-28',
      },
      status: 'pending',
      submittedBy: teammateRecords[1].id,
      submitterName: teammateRecords[1].displayName,
    },
  ];

  for (const row of ds2RawRows) {
    const issues = evaluateRecordQuality(row.data, colDTO2);
    const [rec] = await db
      .insert(datasetRecords)
      .values({
        datasetId: ds2.id,
        data: row.data,
        status: row.status,
        qualityIssues: issues,
        submittedBy: row.submittedBy,
        submitterName: row.submitterName,
        updatedBy: row.submittedBy,
        version: 1,
      })
      .returning();
    await db.insert(recordVersions).values({
      recordId: rec.id,
      datasetId: ds2.id,
      version: 1,
      data: row.data,
      changedBy: row.submittedBy,
      changedByName: row.submitterName,
      changeSummary: 'Imported from Q4 Vendor Audit spreadsheet',
    });
  }

  await db.insert(importHistory).values({
    datasetId: ds2.id,
    fileName: 'q4_supplier_esg_audit.xlsx',
    fileType: 'xlsx',
    totalRows: 5,
    importedRows: 5,
    duplicateRows: 0,
    errorRows: 0,
    errorReport: [],
    importedBy: teammateRecords[1].id,
  });

  // Public & Internal Forms
  const formSlug1 = `branch-intake-${ds1.id}-${Date.now().toString(36).slice(-4)}`;
  await db.insert(dataForms).values([
    {
      datasetId: ds1.id,
      projectId: proj1.id,
      title: 'Regional Branch Weekly Submission Form',
      description: 'Submit verified weekly branch revenue, margin, and fulfillment counts.',
      slug: formSlug1,
      isPublic: true,
      allowAnonymous: true,
      fieldsConfig: insertedDs1Cols.map((c) => ({
        key: c.key,
        name: c.name,
        fieldType: c.fieldType,
        required: c.required,
        options: c.options,
        helpText: `Enter ${c.name.toLowerCase()}`,
      })),
      createdBy: user.id,
    },
  ]);

  // Tasks
  await db.insert(tasks).values([
    {
      projectId: proj1.id,
      datasetId: ds1.id,
      title: 'Validate flagged October regional entries',
      description: 'Standardize non-ISO dates and verify email formatting on flagged submissions.',
      assigneeId: teammateRecords[2].id,
      assignedBy: user.id,
      status: 'in_progress',
      dueDate: '2026-12-20',
      targetCount: 5,
    },
    {
      projectId: proj1.id,
      datasetId: ds1.id,
      title: 'Collect December closing branch metrics',
      description: 'Ensure all 4 regions have at least 3 verified channel entries before month-end.',
      assigneeId: user.id,
      assignedBy: teammateRecords[1].id,
      status: 'todo',
      dueDate: '2026-12-28',
      targetCount: 12,
    },
    {
      projectId: proj2.id,
      datasetId: ds2.id,
      title: 'Review Latin America supplier SLA variance',
      description: 'Verify lead time logs for Andes Raw Materials.',
      assigneeId: teammateRecords[0].id,
      assignedBy: teammateRecords[1].id,
      status: 'review',
      dueDate: '2026-12-22',
      targetCount: 4,
    },
  ]);

  // Comments with @mentions
  await db.insert(comments).values([
    {
      datasetId: ds1.id,
      projectId: proj1.id,
      authorId: teammateRecords[0].id,
      content: `Hi @${user.displayName.split(' ')[0]}, APAC Enterprise Direct margin climbed to 31.2% in Q4. Flagged the legacy October import for cleanup.`,
      mentions: [user.displayName],
    },
    {
      datasetId: ds1.id,
      recordId: insertedRecords1[3]?.id,
      projectId: proj1.id,
      authorId: teammateRecords[2].id,
      content: '@Marcus Chen please confirm if the $98,500 Europe self-serve entry uses net or gross revenue before approval.',
      mentions: ['Marcus Chen'],
    },
  ]);

  // Notifications
  await db.insert(notifications).values([
    {
      userId: user.id,
      type: 'mention',
      title: 'Elena Vance mentioned you',
      message: 'Commented on Regional Branch Metrics 2026 regarding APAC Q4 margins.',
      linkTab: 'datasets',
      linkId: ds1.id,
      isRead: false,
    },
    {
      userId: user.id,
      type: 'review_needed',
      title: '3 records awaiting review',
      message: 'Regional Branch Metrics 2026 has pending and flagged records ready for validation.',
      linkTab: 'datasets',
      linkId: ds1.id,
      isRead: false,
    },
    {
      userId: user.id,
      type: 'task_assigned',
      title: 'Task assigned: Collect December closing branch metrics',
      message: 'Marcus Chen assigned a collection milestone (Target: 12 records).',
      linkTab: 'projects',
      linkId: proj1.id,
      isRead: false,
    },
  ]);

  // Interactive BI Dashboard + Widgets
  const [dash1] = await db
    .insert(dashboards)
    .values({
      workspaceId: ws1.id,
      projectId: proj1.id,
      name: 'Executive Revenue & Operations Intelligence',
      description: 'Live interactive KPIs, regional breakdown, monthly trends, and geographic performance.',
      isShared: true,
      createdBy: user.id,
    })
    .returning();

  await db.insert(dashboardWidgets).values([
    {
      dashboardId: dash1.id,
      datasetId: ds1.id,
      title: 'Total Verified Revenue',
      chartType: 'kpi',
      config: { yKey: 'revenue', aggregation: 'sum', prefix: '$', subtitle: 'Across all active channels' },
      sortOrder: 0,
    },
    {
      dashboardId: dash1.id,
      datasetId: ds1.id,
      title: 'Average Operating Margin',
      chartType: 'kpi',
      config: { yKey: 'margin_pct', aggregation: 'avg', suffix: '%', subtitle: 'Target benchmark: 25.0%' },
      sortOrder: 1,
    },
    {
      dashboardId: dash1.id,
      datasetId: ds1.id,
      title: 'Revenue by Region',
      chartType: 'bar',
      config: { xKey: 'region', yKey: 'revenue', aggregation: 'sum', color: '#2563EB' },
      sortOrder: 2,
    },
    {
      dashboardId: dash1.id,
      datasetId: ds1.id,
      title: 'Monthly Revenue Trajectory',
      chartType: 'area',
      config: { xKey: 'report_date', yKey: 'revenue', aggregation: 'sum', color: '#0EA5E9' },
      sortOrder: 3,
    },
    {
      dashboardId: dash1.id,
      datasetId: ds1.id,
      title: 'Channel Share Distribution',
      chartType: 'doughnut',
      config: { xKey: 'channel', yKey: 'revenue', aggregation: 'sum' },
      sortOrder: 4,
    },
    {
      dashboardId: dash1.id,
      datasetId: ds1.id,
      title: 'Geographic Revenue Concentration',
      chartType: 'geomap',
      config: { xKey: 'region', yKey: 'revenue', aggregation: 'sum' },
      sortOrder: 5,
    },
  ]);

  // Initial Executive Report
  await db.insert(reports).values({
    workspaceId: ws1.id,
    projectId: proj1.id,
    datasetId: ds1.id,
    title: 'Q4 Global Operations Executive Summary',
    reportType: 'executive',
    summary:
      'Consolidated regional sales performance, data quality audit status, and contributor velocity across 12 branch entries.',
    content: {
      highlights: [
        'Total recorded revenue across 12 submissions exceeds $1.67M.',
        'North America and Asia Pacific account for the highest enterprise contract density.',
        'Two legacy records flagged for date and email standardization.',
      ],
    },
    shareToken: `rpt-${Date.now().toString(36)}-${user.id}`,
    schedule: 'weekly',
    createdBy: user.id,
  });

  // Initial Audit Log
  await db.insert(auditLogs).values([
    {
      workspaceId: ws1.id,
      userId: user.id,
      userName: user.displayName,
      action: 'WORKSPACE_INITIALIZED',
      entityType: 'workspace',
      entityId: ws1.id,
      details: { datasetsCreated: 2, projectsCreated: 2 },
    },
    {
      workspaceId: ws1.id,
      userId: teammateRecords[1].id,
      userName: teammateRecords[1].displayName,
      action: 'SPREADSHEET_IMPORTED',
      entityType: 'dataset',
      entityId: ds2.id,
      details: { fileName: 'q4_supplier_esg_audit.xlsx', rows: 5 },
    },
  ]);

  return ws1.id;
}
