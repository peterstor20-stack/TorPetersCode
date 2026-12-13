export type RoleName =
  | 'Organization Owner'
  | 'Administrator'
  | 'Project Manager'
  | 'Data Analyst'
  | 'Contributor'
  | 'Reviewer'
  | 'Viewer';

export type FieldType =
  | 'text'
  | 'number'
  | 'date'
  | 'currency'
  | 'percentage'
  | 'dropdown'
  | 'checkbox'
  | 'email'
  | 'phone';

export type RecordStatus = 'pending' | 'approved' | 'rejected' | 'flagged';

export type ChartType =
  | 'bar'
  | 'line'
  | 'pie'
  | 'doughnut'
  | 'area'
  | 'scatter'
  | 'histogram'
  | 'heatmap'
  | 'geomap'
  | 'kpi'
  | 'pivot';

export interface QualityIssue {
  field: string;
  severity: 'error' | 'warning';
  type: 'missing' | 'invalid_type' | 'format' | 'duplicate' | 'outlier';
  message: string;
  suggestedValue?: string | number | boolean | null;
}

export interface ValidationRule {
  min?: number;
  max?: number;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
}

export interface DatasetColumnDTO {
  id: number;
  datasetId: number;
  name: string;
  key: string;
  fieldType: FieldType;
  required: boolean;
  options: string[];
  validationRules: ValidationRule;
  sortOrder: number;
}

export interface DatasetRecordDTO {
  id: number;
  datasetId: number;
  data: Record<string, unknown>;
  cleanedData: Record<string, unknown> | null;
  status: RecordStatus;
  qualityIssues: QualityIssue[];
  notes: string | null;
  submittedBy: number | null;
  submitterName: string;
  updatedBy: number | null;
  lockedBy: number | null;
  lockedByName?: string | null;
  lockedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RolePermissionsMap {
  [role: string]: {
    manageOrg: boolean;
    manageUsers: boolean;
    createProjects: boolean;
    createDatasets: boolean;
    submitRecords: boolean;
    editAnyRecord: boolean;
    reviewRecords: boolean;
    buildDashboards: boolean;
    exportData: boolean;
  };
}

export const ALL_ROLES: RoleName[] = [
  'Organization Owner',
  'Administrator',
  'Project Manager',
  'Data Analyst',
  'Contributor',
  'Reviewer',
  'Viewer',
];

export const DEFAULT_ROLE_PERMISSIONS: RolePermissionsMap = {
  'Organization Owner': {
    manageOrg: true,
    manageUsers: true,
    createProjects: true,
    createDatasets: true,
    submitRecords: true,
    editAnyRecord: true,
    reviewRecords: true,
    buildDashboards: true,
    exportData: true,
  },
  Administrator: {
    manageOrg: false,
    manageUsers: true,
    createProjects: true,
    createDatasets: true,
    submitRecords: true,
    editAnyRecord: true,
    reviewRecords: true,
    buildDashboards: true,
    exportData: true,
  },
  'Project Manager': {
    manageOrg: false,
    manageUsers: false,
    createProjects: true,
    createDatasets: true,
    submitRecords: true,
    editAnyRecord: true,
    reviewRecords: true,
    buildDashboards: true,
    exportData: true,
  },
  'Data Analyst': {
    manageOrg: false,
    manageUsers: false,
    createProjects: false,
    createDatasets: true,
    submitRecords: false,
    editAnyRecord: false,
    reviewRecords: false,
    buildDashboards: true,
    exportData: true,
  },
  Contributor: {
    manageOrg: false,
    manageUsers: false,
    createProjects: false,
    createDatasets: false,
    submitRecords: true,
    editAnyRecord: false,
    reviewRecords: false,
    buildDashboards: false,
    exportData: false,
  },
  Reviewer: {
    manageOrg: false,
    manageUsers: false,
    createProjects: false,
    createDatasets: false,
    submitRecords: false,
    editAnyRecord: true,
    reviewRecords: true,
    buildDashboards: false,
    exportData: true,
  },
  Viewer: {
    manageOrg: false,
    manageUsers: false,
    createProjects: false,
    createDatasets: false,
    submitRecords: false,
    editAnyRecord: false,
    reviewRecords: false,
    buildDashboards: false,
    exportData: false,
  },
};
