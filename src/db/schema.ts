import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  jobTitle: text('job_title').default('Team Member'),
  bio: text('bio').default(''),
  mfaEnabled: boolean('mfa_enabled').default(false).notNull(),
  emailVerified: boolean('email_verified').default(true).notNull(),
  lastActiveAt: timestamp('last_active_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userSessions = pgTable('user_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  deviceLabel: text('device_label').notNull(),
  ipHint: text('ip_hint').default('Session active'),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  ownerId: integer('owner_id')
    .references(() => users.id)
    .notNull(),
  rolePermissions: jsonb('role_permissions').notNull(),
  retentionDays: integer('retention_days').default(365).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaces = pgTable('workspaces', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  templateType: text('template_type').default('general').notNull(),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: integer('workspace_id')
      .references(() => workspaces.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').default('Contributor').notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [index('ws_member_idx').on(table.workspaceId, table.userId)],
);

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  ownerId: integer('owner_id')
    .references(() => users.id)
    .notNull(),
  status: text('status').default('active').notNull(),
  deadline: text('deadline'),
  targetRecords: integer('target_records').default(100).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projectMembers = pgTable('project_members', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').default('Contributor').notNull(),
  assignedAt: timestamp('assigned_at').defaultNow().notNull(),
});

export const datasets = pgTable('datasets', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => projects.id, {
    onDelete: 'set null',
  }),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  sourceType: text('source_type').default('manual').notNull(),
  qualityScore: integer('quality_score').default(100).notNull(),
  webhookUrl: text('webhook_url'),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const datasetColumns = pgTable(
  'dataset_columns',
  {
    id: serial('id').primaryKey(),
    datasetId: integer('dataset_id')
      .references(() => datasets.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    key: text('key').notNull(),
    fieldType: text('field_type').default('text').notNull(),
    required: boolean('required').default(false).notNull(),
    options: jsonb('options').default([]).notNull(),
    validationRules: jsonb('validation_rules').default({}).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
  },
  (table) => [index('ds_col_idx').on(table.datasetId, table.sortOrder)],
);

export const datasetRecords = pgTable(
  'dataset_records',
  {
    id: serial('id').primaryKey(),
    datasetId: integer('dataset_id')
      .references(() => datasets.id, { onDelete: 'cascade' })
      .notNull(),
    data: jsonb('data').notNull(),
    cleanedData: jsonb('cleaned_data'),
    status: text('status').default('pending').notNull(),
    qualityIssues: jsonb('quality_issues').default([]).notNull(),
    notes: text('notes'),
    submittedBy: integer('submitted_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    submitterName: text('submitter_name').default('Collaborator').notNull(),
    updatedBy: integer('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    lockedBy: integer('locked_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    lockedAt: timestamp('locked_at'),
    version: integer('version').default(1).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('ds_rec_idx').on(table.datasetId, table.status)],
);

export const recordVersions = pgTable('record_versions', {
  id: serial('id').primaryKey(),
  recordId: integer('record_id')
    .references(() => datasetRecords.id, { onDelete: 'cascade' })
    .notNull(),
  datasetId: integer('dataset_id')
    .references(() => datasets.id, { onDelete: 'cascade' })
    .notNull(),
  version: integer('version').notNull(),
  data: jsonb('data').notNull(),
  changedBy: integer('changed_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  changedByName: text('changed_by_name').default('System').notNull(),
  changeSummary: text('change_summary').default('Record saved').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dataForms = pgTable('data_forms', {
  id: serial('id').primaryKey(),
  datasetId: integer('dataset_id')
    .references(() => datasets.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => projects.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  description: text('description').default('').notNull(),
  slug: text('slug').notNull().unique(),
  isPublic: boolean('is_public').default(true).notNull(),
  allowAnonymous: boolean('allow_anonymous').default(true).notNull(),
  fieldsConfig: jsonb('fields_config').default([]).notNull(),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const formSubmissions = pgTable('form_submissions', {
  id: serial('id').primaryKey(),
  formId: integer('form_id')
    .references(() => dataForms.id, { onDelete: 'cascade' })
    .notNull(),
  recordId: integer('record_id')
    .references(() => datasetRecords.id, { onDelete: 'cascade' })
    .notNull(),
  submittedByEmail: text('submitted_by_email'),
  isAnonymous: boolean('is_anonymous').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const importHistory = pgTable('import_history', {
  id: serial('id').primaryKey(),
  datasetId: integer('dataset_id')
    .references(() => datasets.id, { onDelete: 'cascade' })
    .notNull(),
  fileName: text('file_name').notNull(),
  fileType: text('file_type').notNull(),
  totalRows: integer('total_rows').notNull(),
  importedRows: integer('imported_rows').notNull(),
  duplicateRows: integer('duplicate_rows').default(0).notNull(),
  errorRows: integer('error_rows').default(0).notNull(),
  errorReport: jsonb('error_report').default([]).notNull(),
  importedBy: integer('imported_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  datasetId: integer('dataset_id').references(() => datasets.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  description: text('description').default('').notNull(),
  assigneeId: integer('assignee_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  assignedBy: integer('assigned_by')
    .references(() => users.id)
    .notNull(),
  status: text('status').default('todo').notNull(),
  dueDate: text('due_date'),
  targetCount: integer('target_count').default(10).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const comments = pgTable('comments', {
  id: serial('id').primaryKey(),
  datasetId: integer('dataset_id').references(() => datasets.id, {
    onDelete: 'cascade',
  }),
  recordId: integer('record_id').references(() => datasetRecords.id, {
    onDelete: 'cascade',
  }),
  projectId: integer('project_id').references(() => projects.id, {
    onDelete: 'cascade',
  }),
  authorId: integer('author_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  mentions: jsonb('mentions').default([]).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    linkTab: text('link_tab'),
    linkId: integer('link_id'),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notif_user_idx').on(table.userId, table.isRead)],
);

export const dashboards = pgTable('dashboards', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => projects.id, {
    onDelete: 'set null',
  }),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  isShared: boolean('is_shared').default(true).notNull(),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dashboardWidgets = pgTable('dashboard_widgets', {
  id: serial('id').primaryKey(),
  dashboardId: integer('dashboard_id')
    .references(() => dashboards.id, { onDelete: 'cascade' })
    .notNull(),
  datasetId: integer('dataset_id')
    .references(() => datasets.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  chartType: text('chart_type').notNull(),
  config: jsonb('config').default({}).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
});

export const reports = pgTable('reports', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => projects.id, {
    onDelete: 'set null',
  }),
  datasetId: integer('dataset_id').references(() => datasets.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  reportType: text('report_type').default('executive').notNull(),
  summary: text('summary').default('').notNull(),
  content: jsonb('content').default({}).notNull(),
  shareToken: text('share_token').notNull().unique(),
  schedule: text('schedule').default('none').notNull(),
  createdBy: integer('created_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invitations = pgTable('invitations', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id')
    .references(() => workspaces.id, { onDelete: 'cascade' })
    .notNull(),
  email: text('email').notNull(),
  role: text('role').default('Contributor').notNull(),
  token: text('token').notNull().unique(),
  status: text('status').default('pending').notNull(),
  invitedBy: integer('invited_by')
    .references(() => users.id)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  workspaceId: integer('workspace_id').references(() => workspaces.id, {
    onDelete: 'cascade',
  }),
  userId: integer('user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  userName: text('user_name').default('System').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  details: jsonb('details').default({}).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
