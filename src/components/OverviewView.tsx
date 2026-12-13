import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Plus,
  Upload,
  FileSpreadsheet,
  ArrowRight,
  Clock,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

interface OverviewProps {
  data: {
    kpis: {
      totalDatasets: number;
      totalRecords: number;
      activeProjects: number;
      activeCollaborators: number;
      onlineCollaborators: number;
      pendingReviews: number;
      dataQualityScore: number;
    };
    collectionSeries: { date: string; total: number; approved: number; pending: number }[];
    recentDatasets: {
      id: number;
      name: string;
      sourceType: string;
      qualityScore: number;
      recordCount: number;
      pendingCount: number;
      updatedAt: string;
    }[];
    recentActivities: {
      id: number;
      userName: string;
      action: string;
      entityType: string;
      createdAt: string;
    }[];
  } | null;
  loading: boolean;
  onNavigate: (tab: string, datasetId?: number) => void;
  onOpenAiAssistant: () => void;
}

export function OverviewView({
  data,
  loading,
  onNavigate,
  onOpenAiAssistant,
}: OverviewProps) {
  if (loading || !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  const { kpis, collectionSeries, recentDatasets, recentActivities } = data;

  const statItems = [
    { label: 'Total Datasets', value: kpis.totalDatasets, note: 'Workspace schemas' },
    { label: 'Records Collected', value: kpis.totalRecords, note: 'PostgreSQL verified' },
    { label: 'Active Projects', value: kpis.activeProjects, note: 'In progress' },
    {
      label: 'Collaborators',
      value: kpis.activeCollaborators,
      note: `${kpis.onlineCollaborators} online now`,
    },
    {
      label: 'Pending Reviews',
      value: kpis.pendingReviews,
      note: kpis.pendingReviews > 0 ? 'Needs validation' : 'All reviewed',
      highlight: kpis.pendingReviews > 0 ? 'amber' : 'green',
    },
    {
      label: 'Data Quality Score',
      value: `${kpis.dataQualityScore}%`,
      note: kpis.dataQualityScore >= 90 ? 'Healthy' : 'Cleanup suggested',
      highlight: kpis.dataQualityScore >= 90 ? 'green' : 'amber',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Quick Actions Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Workspace Overview
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Live collection throughput, validation status, and team activity
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => onNavigate('data-entry')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Log Record
          </button>
          <button
            onClick={() => onNavigate('datasets')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Spreadsheet
          </button>
          <button
            onClick={onOpenAiAssistant}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
          >
            Ask AI Assistant
          </button>
        </div>
      </div>

      {/* 6 KPI Cards (Single-level elevation, tabular numerals, zero pills) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        {statItems.map((item) => (
          <div
            key={item.label}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between gap-2"
          >
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {item.label}
            </span>
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {item.value}
            </span>
            <span
              className={`text-xs flex items-center gap-1 ${
                item.highlight === 'amber'
                  ? 'text-amber-600 dark:text-amber-400'
                  : item.highlight === 'green'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.highlight === 'amber' && <AlertTriangle className="w-3 h-3 shrink-0" />}
              {item.highlight === 'green' && <CheckCircle2 className="w-3 h-3 shrink-0" />}
              <span className="truncate">{item.note}</span>
            </span>
          </div>
        ))}
      </div>

      {/* Main Split: Collection Progress Chart + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Data Collection Velocity
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Approved vs. pending submissions over time
              </p>
            </div>
            <button
              onClick={() => onNavigate('dashboards')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Open Dashboards
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            {collectionSeries.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                Submit or import records to visualize collection velocity.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={collectionSeries}>
                  <defs>
                    <linearGradient id="approvedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #1e293b',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Total Records"
                    stroke="#2563EB"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#approvedGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="approved"
                    name="Approved"
                    stroke="#16A34A"
                    strokeWidth={2}
                    fillOpacity={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Recent Activities */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h2>
            <button
              onClick={() => onNavigate('settings')}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            >
              Audit Trail
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-64">
            {recentActivities.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No recent audit events.</p>
            ) : (
              recentActivities.map((act) => (
                <div key={act.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                      {act.userName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {act.action.replace(/_/g, ' ').toLowerCase()} · {act.entityType}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(act.createdAt).toLocaleDateString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Recent Datasets Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Datasets
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any dataset to inspect records, run data cleaning, or export
            </p>
          </div>
          <button
            onClick={() => onNavigate('datasets')}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
          >
            View All Datasets
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/40">
                <th className="py-2.5 px-5">Dataset Name</th>
                <th className="py-2.5 px-4">Source</th>
                <th className="py-2.5 px-4 text-right">Records</th>
                <th className="py-2.5 px-4 text-right">Pending Review</th>
                <th className="py-2.5 px-4 text-right">Quality Score</th>
                <th className="py-2.5 px-5 text-right">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {recentDatasets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                    No datasets in this workspace yet.
                  </td>
                </tr>
              ) : (
                recentDatasets.map((ds) => (
                  <tr
                    key={ds.id}
                    onClick={() => onNavigate('datasets', ds.id)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-5 font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                      <span className="truncate">{ds.name}</span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 capitalize">
                      {ds.sourceType}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {ds.recordCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {ds.pendingCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span
                        className={
                          ds.qualityScore >= 90
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {ds.qualityScore}%
                      </span>
                    </td>
                    <td className="py-3 px-5 text-right text-xs font-mono tabular-nums text-slate-400">
                      {new Date(ds.updatedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
