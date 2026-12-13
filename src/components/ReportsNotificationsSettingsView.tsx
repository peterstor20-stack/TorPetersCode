import React, { useEffect, useState } from 'react';
import {
  FileText,
  Download,
  Copy,
  Check,
  Bell,
  Shield,
  CheckCircle2,
  Trash2,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { exportReportToPdf } from '../lib/spreadsheet.ts';
import { ALL_ROLES, DEFAULT_ROLE_PERMISSIONS, type RolePermissionsMap } from '../types/datasphere.ts';

export function ReportsView({
  workspaceId,
  datasets,
}: {
  workspaceId: number;
  datasets: any[];
}) {
  const [reports, setReports] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [reportType, setReportType] = useState('executive');
  const [datasetId, setDatasetId] = useState<number>(datasets[0]?.id || 0);
  const [schedule, setSchedule] = useState('none');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const loadReports = async () => {
    const res = await authFetch(`/api/reports?workspaceId=${workspaceId}`);
    const json = await res.json();
    setReports(json.reports || []);
  };

  useEffect(() => {
    loadReports();
  }, [workspaceId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId,
        datasetId: datasetId || datasets[0]?.id,
        title,
        reportType,
        schedule,
      }),
    });
    if (res.ok) {
      setShowCreate(false);
      setTitle('');
      await loadReports();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Automated Analytical Reports
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Generate executive, data quality, and contributor reports with PDF export & shareable links
          </p>
        </div>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white whitespace-nowrap shrink-0"
        >
          Generate Report
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleGenerate}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div>
            <label className="block text-xs text-slate-500 mb-1">Report Title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Monthly Data Quality & Revenue Audit"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Template</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="executive">Executive Summary</option>
              <option value="project_performance">Project Performance</option>
              <option value="collection_progress">Data Collection Progress</option>
              <option value="contributor">Individual Contributor Report</option>
              <option value="data_quality">Data Quality Audit</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Source Dataset</label>
            <select
              value={datasetId || datasets[0]?.id || ''}
              onChange={(e) => setDatasetId(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Schedule Cadence</label>
            <select
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="none">One-time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div className="md:col-span-2 lg:col-span-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
              Build Report
            </button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {reports.map((r) => {
          const highlights: string[] = r.content?.highlights || [];
          const shareUrl = `${window.location.origin}/?report=${r.shareToken}`;
          return (
            <div
              key={r.id}
              className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {r.reportType.replace('_', ' ')} · Schedule: {r.schedule} ·{' '}
                    <span className="font-mono">{new Date(r.createdAt).toLocaleDateString()}</span>
                  </p>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2 mt-0.5">
                    <FileText className="w-4 h-4 text-blue-600" />
                    {r.title}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(shareUrl);
                      setCopiedToken(r.shareToken);
                      setTimeout(() => setCopiedToken(null), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    {copiedToken === r.shareToken ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" /> Copied Link
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Share Link
                      </>
                    )}
                  </button>
                  <button
                    onClick={() =>
                      exportReportToPdf({
                        title: r.title,
                        reportType: r.reportType,
                        summary: r.summary,
                        createdAt: r.createdAt,
                        highlights,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    PDF
                  </button>
                </div>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">{r.summary}</p>
              {highlights.length > 0 && (
                <ul className="text-xs text-slate-500 dark:text-slate-400 space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                  {highlights.map((h, i) => (
                    <li key={i}>• {h}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function NotificationsView({
  notifications,
  onMarkRead,
  onNavigate,
}: {
  notifications: any[];
  onMarkRead: (id?: number) => Promise<void>;
  onNavigate: (tab: string, id?: number) => void;
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Notifications
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Mentions, review alerts, task assignments, and form submission events
          </p>
        </div>
        <button
          onClick={() => onMarkRead()}
          className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          Mark All Read
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {notifications.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            <Bell className="w-7 h-7 mx-auto mb-2 text-slate-300" />
            No notifications yet.
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-4 ${
                !n.isRead ? 'bg-blue-50/40 dark:bg-blue-950/20' : ''
              }`}
            >
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {n.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
                <p className="text-[11px] font-mono text-slate-400">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {n.linkTab && (
                  <button
                    onClick={() => {
                      onMarkRead(n.id);
                      onNavigate(n.linkTab, n.linkId);
                    }}
                    className="px-3 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                  >
                    Open
                  </button>
                )}
                {!n.isRead && (
                  <button
                    onClick={() => onMarkRead(n.id)}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function SettingsView({
  user,
  workspace,
  onUserUpdated,
}: {
  user: any;
  workspace: any;
  onUserUpdated: (u: any) => void;
}) {
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [jobTitle, setJobTitle] = useState(user?.jobTitle || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [mfaEnabled, setMfaEnabled] = useState(Boolean(user?.mfaEnabled));
  const [sessions, setSessions] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [rolePerms, setRolePerms] = useState<RolePermissionsMap>(
    workspace?.rolePermissions || DEFAULT_ROLE_PERMISSIONS,
  );
  const [retentionDays, setRetentionDays] = useState<number>(workspace?.retentionDays || 365);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    authFetch('/api/sessions')
      .then((r) => r.json())
      .then((d) => setSessions(d.sessions || []));
    if (workspace?.id) {
      setRolePerms(workspace.rolePermissions || DEFAULT_ROLE_PERMISSIONS);
      setRetentionDays(workspace.retentionDays || 365);
      authFetch(`/api/audit-logs?workspaceId=${workspace.id}`)
        .then((r) => r.json())
        .then((d) => setAuditLogs(d.auditLogs || []));
    }
  }, [workspace?.id]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName, jobTitle, bio, mfaEnabled }),
    });
    if (res.ok) {
      const json = await res.json();
      onUserUpdated(json.user);
      setSavedMsg('Profile and security settings updated.');
      setTimeout(() => setSavedMsg(null), 3000);
    }
  };

  const revokeSession = async (id: number) => {
    await authFetch(`/api/sessions/${id}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const saveOrgPolicy = async () => {
    const res = await authFetch('/api/organization/permissions', {
      method: 'PATCH',
      body: JSON.stringify({
        workspaceId: workspace.id,
        rolePermissions: rolePerms,
        retentionDays,
      }),
    });
    if (res.ok) {
      setSavedMsg('Organization RBAC permissions and retention policy saved.');
      setTimeout(() => setSavedMsg(null), 3000);
    }
  };

  const isOrgAdmin =
    workspace?.role === 'Organization Owner' || workspace?.role === 'Administrator';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
          Account, Security & Governance Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Profile preferences, multi-factor security, active sessions, RBAC matrix, and audit logs
        </p>
      </div>

      {savedMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{savedMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Profile & MFA */}
        <form
          onSubmit={saveProfile}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            User Profile & Authentication
          </h2>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Display Name</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Job Title</label>
            <input
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Bio</label>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <label className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
            <span className="flex items-center gap-2 font-medium">
              <Shield className="w-4 h-4 text-blue-600" />
              Require Multi-Factor Authentication (MFA)
            </span>
            <input
              type="checkbox"
              checked={mfaEnabled}
              onChange={(e) => setMfaEnabled(e.target.checked)}
            />
          </label>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white"
          >
            Save Profile
          </button>
        </form>

        {/* Active Sessions */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Active Sessions ({sessions.length})
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-72 overflow-y-auto">
            {sessions.map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                    {s.deviceLabel}
                  </p>
                  <p className="font-mono text-slate-400">
                    {new Date(s.lastSeenAt).toLocaleString()}
                  </p>
                </div>
                <button
                  onClick={() => revokeSession(s.id)}
                  className="p-1.5 text-slate-400 hover:text-rose-600"
                  title="Revoke session"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Customizable RBAC Permission Matrix */}
      {isOrgAdmin && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Role Permissions & Data Retention Policy
              </h2>
              <p className="text-xs text-slate-500">
                Customize capabilities across the 7 DataSphere roles
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <label className="text-slate-600 dark:text-slate-400">
                Retention (Days):
                <input
                  type="number"
                  min={30}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="ml-2 w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </label>
              <button
                onClick={saveOrgPolicy}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white"
              >
                Save Governance Policy
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 px-2">Role</th>
                  <th className="py-2 px-2 text-center">Projects</th>
                  <th className="py-2 px-2 text-center">Datasets</th>
                  <th className="py-2 px-2 text-center">Submit</th>
                  <th className="py-2 px-2 text-center">Edit Any</th>
                  <th className="py-2 px-2 text-center">Review</th>
                  <th className="py-2 px-2 text-center">Dashboards</th>
                  <th className="py-2 px-2 text-center">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ALL_ROLES.map((role) => {
                  const p = rolePerms[role] || DEFAULT_ROLE_PERMISSIONS[role];
                  const keys: (keyof typeof p)[] = [
                    'createProjects',
                    'createDatasets',
                    'submitRecords',
                    'editAnyRecord',
                    'reviewRecords',
                    'buildDashboards',
                    'exportData',
                  ];
                  return (
                    <tr key={role}>
                      <td className="py-2 px-2 font-medium">{role}</td>
                      {keys.map((k) => (
                        <td key={k} className="py-2 px-2 text-center">
                          <input
                            type="checkbox"
                            disabled={role === 'Organization Owner'}
                            checked={Boolean(p[k])}
                            onChange={(e) => {
                              setRolePerms({
                                ...rolePerms,
                                [role]: { ...p, [k]: e.target.checked },
                              });
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Workspace Audit Trail */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
          Security & Audit Log
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs">
          {auditLogs.map((l) => (
            <div key={l.id} className="px-5 py-2.5 flex items-center justify-between gap-4">
              <div>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {l.userName}
                </span>{' '}
                <span className="font-mono text-blue-600 dark:text-blue-400">{l.action}</span>{' '}
                <span className="text-slate-500">
                  ({l.entityType} #{l.entityId ?? '—'})
                </span>
              </div>
              <span className="font-mono text-slate-400 shrink-0">
                {new Date(l.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
