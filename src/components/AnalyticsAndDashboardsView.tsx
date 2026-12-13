import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { jsPDF } from 'jspdf';
import {
  Plus,
  Trash2,
  Download,
  Filter,
  GripVertical,
  ArrowUpDown,
  BarChart3,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ChartType, DatasetColumnDTO, DatasetRecordDTO } from '../types/datasphere.ts';

const CHART_COLORS = ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#6366F1', '#EC4899'];

function parseNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined) return null;
  const cleaned = String(v).replace(/[$,%\s,]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function AnalyticsView({
  datasets,
  onOpenAiAssistant,
}: {
  datasets: any[];
  onOpenAiAssistant: (dsId: number) => void;
}) {
  const [selectedDsId, setSelectedDsId] = useState<number>(datasets[0]?.id || 0);
  const [compareDsId, setCompareDsId] = useState<number>(0);
  const [detail, setDetail] = useState<{
    dataset: any;
    columns: DatasetColumnDTO[];
    records: DatasetRecordDTO[];
    analytics: any;
  } | null>(null);
  const [compareDetail, setCompareDetail] = useState<any>(null);

  // Pivot state
  const [pivotRowKey, setPivotRowKey] = useState<string>('');
  const [pivotValKey, setPivotValKey] = useState<string>('');
  const [pivotAgg, setPivotAgg] = useState<'sum' | 'avg' | 'count'>('sum');

  const activeId = selectedDsId || datasets[0]?.id;

  useEffect(() => {
    if (!activeId) return;
    authFetch(`/api/datasets/${activeId}`)
      .then((r) => r.json())
      .then((d) => {
        setDetail(d);
        const catCol = (d.columns || []).find((c: any) =>
          ['dropdown', 'text'].includes(c.fieldType),
        );
        const numCol = (d.columns || []).find((c: any) =>
          ['number', 'currency', 'percentage'].includes(c.fieldType),
        );
        if (catCol) setPivotRowKey(catCol.key);
        if (numCol) setPivotValKey(numCol.key);
      });
  }, [activeId]);

  useEffect(() => {
    if (!compareDsId) {
      setCompareDetail(null);
      return;
    }
    authFetch(`/api/datasets/${compareDsId}`)
      .then((r) => r.json())
      .then((d) => setCompareDetail(d));
  }, [compareDsId]);

  const pivotRows = useMemo(() => {
    if (!detail || !pivotRowKey) return [];
    const groups = new Map<string, number[]>();
    for (const r of detail.records) {
      const data = (r.cleanedData ?? r.data) as Record<string, unknown>;
      const groupVal = String(data[pivotRowKey] ?? 'Unspecified').trim() || 'Unspecified';
      const numVal = pivotValKey ? parseNum(data[pivotValKey]) : 1;
      if (!groups.has(groupVal)) groups.set(groupVal, []);
      if (numVal !== null) groups.get(groupVal)!.push(numVal);
    }
    return Array.from(groups.entries())
      .map(([group, vals]) => {
        const sum = vals.reduce((a, b) => a + b, 0);
        const avg = vals.length ? sum / vals.length : 0;
        const metric = pivotAgg === 'count' ? vals.length : pivotAgg === 'avg' ? avg : sum;
        return { group, count: vals.length, metric: Number(metric.toFixed(2)) };
      })
      .sort((a, b) => b.metric - a.metric);
  }, [detail, pivotRowKey, pivotValKey, pivotAgg]);

  const analytics = detail?.analytics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Advanced Data Analytics
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Descriptive statistics, correlations, linear trend forecasting, and dynamic pivot tables
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeId || ''}
            onChange={(e) => setSelectedDsId(Number(e.target.value))}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                Primary: {d.name}
              </option>
            ))}
          </select>
          <select
            value={compareDsId}
            onChange={(e) => setCompareDsId(Number(e.target.value))}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value={0}>Compare Dataset (Optional)</option>
            {datasets
              .filter((d) => d.id !== activeId)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  Compare: {d.name}
                </option>
              ))}
          </select>
          {activeId && (
            <button
              onClick={() => onOpenAiAssistant(activeId)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white whitespace-nowrap shrink-0"
            >
              AI Insights
            </button>
          )}
        </div>
      </div>

      {analytics && (
        <>
          {/* Dataset Comparison Strip */}
          {compareDetail && (
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <p className="text-xs text-slate-500">Primary Dataset</p>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {detail?.dataset.name}
                </h3>
                <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-1">
                  {analytics.recordCount} records · Completeness {analytics.completenessPct}% ·
                  Quality {detail?.dataset.qualityScore}%
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Comparison Dataset</p>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {compareDetail.dataset.name}
                </h3>
                <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 mt-1">
                  {compareDetail.analytics?.recordCount} records · Completeness{' '}
                  {compareDetail.analytics?.completenessPct}% · Quality{' '}
                  {compareDetail.dataset.qualityScore}%
                </p>
              </div>
            </div>
          )}

          {/* Descriptive Statistics Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Descriptive Statistics & Linear Forecast
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Completeness: {analytics.completenessPct}%
              </span>
            </div>
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500">
                  <th className="py-2.5 px-4">Metric Column</th>
                  <th className="py-2.5 px-3 text-right">Count</th>
                  <th className="py-2.5 px-3 text-right">Mean</th>
                  <th className="py-2.5 px-3 text-right">Median</th>
                  <th className="py-2.5 px-3 text-right">Mode</th>
                  <th className="py-2.5 px-3 text-right">Min</th>
                  <th className="py-2.5 px-3 text-right">Max</th>
                  <th className="py-2.5 px-3 text-right">Std Dev</th>
                  <th className="py-2.5 px-3 text-right">Growth</th>
                  <th className="py-2.5 px-4 text-right">Next Forecast</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {analytics.numericSummaries.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-6 text-center font-sans text-slate-400">
                      No numeric columns in this dataset.
                    </td>
                  </tr>
                ) : (
                  analytics.numericSummaries.map((ns: any) => (
                    <tr key={ns.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-sans font-medium text-slate-900 dark:text-slate-100">
                        {ns.name}
                      </td>
                      <td className="py-2.5 px-3 text-right">{ns.count}</td>
                      <td className="py-2.5 px-3 text-right">{ns.mean.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right">{ns.median.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right">
                        {ns.mode !== null ? ns.mode.toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">{ns.min.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right">{ns.max.toLocaleString()}</td>
                      <td className="py-2.5 px-3 text-right">{ns.stdDev.toLocaleString()}</td>
                      <td
                        className={`py-2.5 px-3 text-right ${
                          (ns.growthRatePct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {ns.growthRatePct !== null ? `${ns.growthRatePct}%` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right text-blue-600 dark:text-blue-400 font-semibold">
                        {ns.forecastNext !== null ? ns.forecastNext.toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pivot Table Builder & Correlations */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Interactive Pivot & Aggregation
                </h2>
                <div className="flex flex-wrap gap-2 text-xs">
                  <select
                    value={pivotRowKey}
                    onChange={(e) => setPivotRowKey(e.target.value)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(detail?.columns || []).map((c) => (
                      <option key={c.key} value={c.key}>
                        Group: {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={pivotValKey}
                    onChange={(e) => setPivotValKey(e.target.value)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(detail?.columns || [])
                      .filter((c) => ['number', 'currency', 'percentage'].includes(c.fieldType))
                      .map((c) => (
                        <option key={c.key} value={c.key}>
                          Metric: {c.name}
                        </option>
                      ))}
                  </select>
                  <select
                    value={pivotAgg}
                    onChange={(e) => setPivotAgg(e.target.value as any)}
                    className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="sum">Sum</option>
                    <option value="avg">Average</option>
                    <option value="count">Count</option>
                  </select>
                </div>
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2">Segment</th>
                    <th className="py-2 text-right">Records</th>
                    <th className="py-2 text-right uppercase">{pivotAgg}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pivotRows.map((pr) => (
                    <tr key={pr.group}>
                      <td className="py-2 font-medium text-slate-800 dark:text-slate-200">
                        {pr.group}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">{pr.count}</td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">
                        {pr.metric.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Correlations & Frequency Distributions
              </h2>
              {analytics.correlations?.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Pearson Correlation Matrix (r)</p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {analytics.correlations.map((c: any, idx: number) => (
                      <div key={idx} className="py-2 flex items-center justify-between">
                        <span>
                          {c.colA} ↔ {c.colB}
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            Math.abs(c.r) >= 0.6
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          r = {c.r}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-3 pt-2">
                {(analytics.categoricalSummaries || []).slice(0, 2).map((cs: any) => (
                  <div key={cs.key} className="space-y-1.5">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {cs.name} Distribution ({cs.uniqueCount} unique)
                    </p>
                    {cs.topCategories.map((cat: any) => (
                      <div key={cat.label} className="space-y-0.5 text-xs">
                        <div className="flex justify-between">
                          <span>{cat.label}</span>
                          <span className="font-mono tabular-nums">
                            {cat.count} ({cat.pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-600 rounded-full"
                            style={{ width: `${cat.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function DashboardsView({
  workspaceId,
  datasets,
  wsVersionTick,
}: {
  workspaceId: number;
  datasets: any[];
  wsVersionTick: number;
}) {
  const [dashboards, setDashboards] = useState<any[]>([]);
  const [activeDashId, setActiveDashId] = useState<number>(0);
  const [datasetCache, setDatasetCache] = useState<
    Record<number, { columns: DatasetColumnDTO[]; records: DatasetRecordDTO[] }>
  >({});
  const [crossFilter, setCrossFilter] = useState<{ key: string; value: string } | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dragWidgetId, setDragWidgetId] = useState<number | null>(null);

  // Add widget modal
  const [showAddWidget, setShowAddWidget] = useState(false);
  const [wTitle, setWTitle] = useState('');
  const [wDatasetId, setWDatasetId] = useState<number>(datasets[0]?.id || 0);
  const [wType, setWType] = useState<ChartType>('bar');
  const [wXKey, setWXKey] = useState('');
  const [wYKey, setWYKey] = useState('');
  const [wAgg, setWAgg] = useState<'sum' | 'avg' | 'count'>('sum');
  const [wColor, setWColor] = useState('#2563EB');

  // Create dashboard modal
  const [showNewDash, setShowNewDash] = useState(false);
  const [newDashName, setNewDashName] = useState('');

  const loadDashboards = async () => {
    const res = await authFetch(`/api/dashboards?workspaceId=${workspaceId}`);
    const json = await res.json();
    const list = json.dashboards || [];
    setDashboards(list);
    if (!activeDashId && list.length > 0) setActiveDashId(list[0].id);
  };

  useEffect(() => {
    loadDashboards();
  }, [workspaceId]);

  const activeDash = dashboards.find((d) => d.id === activeDashId) || dashboards[0];

  // Fetch all datasets referenced by widgets
  useEffect(() => {
    const ids = new Set<number>();
    datasets.forEach((d) => ids.add(d.id));
    activeDash?.widgets?.forEach((w: any) => ids.add(w.datasetId));

    ids.forEach((dsId) => {
      authFetch(`/api/datasets/${dsId}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.columns) {
            setDatasetCache((prev) => ({
              ...prev,
              [dsId]: { columns: d.columns, records: d.records || [] },
            }));
          }
        });
    });
  }, [activeDashId, datasets.length, wsVersionTick]);

  // Populate X/Y defaults when add widget dataset changes
  useEffect(() => {
    const targetId = wDatasetId || datasets[0]?.id;
    const dsData = targetId ? datasetCache[targetId] : null;
    if (dsData) {
      if (!wXKey && dsData.columns.length > 0) setWXKey(dsData.columns[0].key);
      const numCol = dsData.columns.find((c) =>
        ['number', 'currency', 'percentage'].includes(c.fieldType),
      );
      if (!wYKey && numCol) setWYKey(numCol.key);
    }
  }, [wDatasetId, datasetCache]);

  const handleCreateDashboard = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/dashboards', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, name: newDashName }),
    });
    if (res.ok) {
      const json = await res.json();
      setShowNewDash(false);
      setNewDashName('');
      await loadDashboards();
      if (json.dashboard?.id) setActiveDashId(json.dashboard.id);
    }
  };

  const handleAddWidget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDash) return;
    const targetDs = wDatasetId || datasets[0]?.id;
    const res = await authFetch(`/api/dashboards/${activeDash.id}/widgets`, {
      method: 'POST',
      body: JSON.stringify({
        datasetId: targetDs,
        title: wTitle || `${wType.toUpperCase()} Chart`,
        chartType: wType,
        config: { xKey: wXKey, yKey: wYKey, aggregation: wAgg, color: wColor },
      }),
    });
    if (res.ok) {
      setShowAddWidget(false);
      setWTitle('');
      await loadDashboards();
    }
  };

  const handleDeleteWidget = async (widgetId: number) => {
    await authFetch(`/api/widgets/${widgetId}`, { method: 'DELETE' });
    await loadDashboards();
  };

  const handleDropReorder = async (targetWidgetId: number) => {
    if (!dragWidgetId || !activeDash || dragWidgetId === targetWidgetId) return;
    const list = [...activeDash.widgets];
    const fromIdx = list.findIndex((w) => w.id === dragWidgetId);
    const toIdx = list.findIndex((w) => w.id === targetWidgetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    await authFetch('/api/widgets/reorder', {
      method: 'PATCH',
      body: JSON.stringify({ orderedIds: list.map((w) => w.id) }),
    });
    setDragWidgetId(null);
    await loadDashboards();
  };

  const exportDashboardPdf = () => {
    if (!activeDash) return;
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(activeDash.name, 48, 56);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Exported ${new Date().toLocaleString()} · ${activeDash.widgets.length} Widgets`, 48, 76);

    let y = 110;
    for (const w of activeDash.widgets) {
      const ds = datasetCache[w.datasetId];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text(`${w.title} (${w.chartType})`, 48, y);
      y += 18;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text(`Records evaluated: ${ds?.records?.length ?? 0}`, 48, y);
      y += 26;
      if (y > 760) {
        doc.addPage();
        y = 56;
      }
    }
    doc.save(`${activeDash.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
  };

  const renderWidgetBody = (w: any) => {
    const ds = datasetCache[w.datasetId];
    if (!ds) return <div className="h-56 flex items-center justify-center text-xs text-slate-400">Loading chart data...</div>;

    const { xKey = '', yKey = '', aggregation = 'sum', color = '#2563EB', prefix = '', suffix = '' } =
      w.config || {};

    // Filter records by date range and cross-filter
    const filtered = ds.records.filter((r) => {
      const row = (r.cleanedData ?? r.data) as Record<string, unknown>;
      if (crossFilter && String(row[crossFilter.key] ?? '') !== crossFilter.value) {
        return false;
      }
      if (dateFrom || dateTo) {
        const dateCol = ds.columns.find((c) => c.fieldType === 'date');
        const dateVal = dateCol ? String(row[dateCol.key] ?? '') : r.createdAt.slice(0, 10);
        if (dateFrom && dateVal < dateFrom) return false;
        if (dateTo && dateVal > dateTo) return false;
      }
      return true;
    });

    if (w.chartType === 'kpi') {
      const vals = filtered
        .map((r) => parseNum(((r.cleanedData ?? r.data) as Record<string, unknown>)[yKey]))
        .filter((v): v is number => v !== null);
      const result =
        aggregation === 'count'
          ? filtered.length
          : vals.length === 0
            ? 0
            : aggregation === 'avg'
              ? vals.reduce((a, b) => a + b, 0) / vals.length
              : vals.reduce((a, b) => a + b, 0);
      return (
        <div className="h-36 flex flex-col justify-center">
          <span className="text-3xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {prefix}
            {Number(result.toFixed(1)).toLocaleString()}
            {suffix}
          </span>
          <span className="text-xs text-slate-500 mt-1">
            {w.config?.subtitle || `${filtered.length} matching records`}
          </span>
        </div>
      );
    }

    // Aggregate by X key
    const grouped = new Map<string, number[]>();
    for (const r of filtered) {
      const row = (r.cleanedData ?? r.data) as Record<string, unknown>;
      const label = String(row[xKey] ?? 'Other').trim() || 'Other';
      const val = yKey ? parseNum(row[yKey]) : 1;
      if (!grouped.has(label)) grouped.set(label, []);
      if (val !== null) grouped.get(label)!.push(val);
    }

    const chartData = Array.from(grouped.entries()).map(([name, vals]) => {
      const sum = vals.reduce((a, b) => a + b, 0);
      const val =
        aggregation === 'count'
          ? vals.length
          : aggregation === 'avg' && vals.length
            ? sum / vals.length
            : sum;
      return { name, value: Number(val.toFixed(2)), count: vals.length };
    });

    if (w.chartType === 'bar') {
      return (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Bar
                dataKey="value"
                fill={color}
                radius={[4, 4, 0, 0]}
                onClick={(entry) =>
                  entry?.name &&
                  setCrossFilter(
                    crossFilter?.value === entry.name ? null : { key: xKey, value: entry.name },
                  )
                }
                className="cursor-pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (w.chartType === 'line') {
      return (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Line type="monotone" dataKey="value" stroke={color} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (w.chartType === 'area') {
      const sorted = [...chartData].sort((a, b) => a.name.localeCompare(b.name));
      return (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sorted}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
              <Tooltip />
              <Area type="monotone" dataKey="value" stroke={color} fill={color} fillOpacity={0.2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (w.chartType === 'pie' || w.chartType === 'doughnut') {
      return (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={chartData}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={w.chartType === 'doughnut' ? 48 : 0}
                outerRadius={80}
                onClick={(entry) =>
                  entry?.name &&
                  setCrossFilter(
                    crossFilter?.value === entry.name ? null : { key: xKey, value: entry.name },
                  )
                }
                className="cursor-pointer"
              >
                {chartData.map((_, idx) => (
                  <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (w.chartType === 'scatter') {
      const scatterPts = filtered
        .map((r) => {
          const row = (r.cleanedData ?? r.data) as Record<string, unknown>;
          return { x: parseNum(row[xKey]), y: parseNum(row[yKey]) };
        })
        .filter((p): p is { x: number; y: number } => p.x !== null && p.y !== null);
      return (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
              <XAxis type="number" dataKey="x" name={xKey} tick={{ fontSize: 11 }} />
              <YAxis type="number" dataKey="y" name={yKey} tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ strokeDasharray: '3 3' }} />
              <Scatter data={scatterPts} fill={color} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (w.chartType === 'histogram') {
      const nums = filtered
        .map((r) => parseNum(((r.cleanedData ?? r.data) as Record<string, unknown>)[yKey]))
        .filter((v): v is number => v !== null);
      const min = nums.length ? Math.min(...nums) : 0;
      const max = nums.length ? Math.max(...nums) : 10;
      const binSize = Math.max((max - min) / 5, 1);
      const bins = Array.from({ length: 5 }, (_, i) => {
        const start = min + i * binSize;
        const end = start + binSize;
        const count = nums.filter((v) => v >= start && (i === 4 ? v <= end : v < end)).length;
        return { name: `${Math.round(start)}-${Math.round(end)}`, value: count };
      });
      return (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bins}>
              <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="value" fill={color} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      );
    }

    if (w.chartType === 'heatmap') {
      const maxVal = Math.max(...chartData.map((d) => d.value), 1);
      return (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
          {chartData.map((d) => {
            const intensity = Math.max(0.15, d.value / maxVal);
            return (
              <button
                key={d.name}
                onClick={() =>
                  setCrossFilter(crossFilter?.value === d.name ? null : { key: xKey, value: d.name })
                }
                style={{ backgroundColor: `rgba(37, 99, 235, ${intensity})` }}
                className="p-3 rounded-lg text-left text-white transition-transform hover:scale-[1.02]"
              >
                <p className="text-xs font-medium truncate">{d.name}</p>
                <p className="text-sm font-mono tabular-nums font-semibold mt-1">
                  {d.value.toLocaleString()}
                </p>
              </button>
            );
          })}
        </div>
      );
    }

    if (w.chartType === 'geomap') {
      const regionCoords: Record<string, { x: number; y: number }> = {
        'North America': { x: 115, y: 78 },
        'Latin America': { x: 155, y: 145 },
        Europe: { x: 255, y: 66 },
        'Asia Pacific': { x: 380, y: 98 },
      };
      const maxVal = Math.max(...chartData.map((d) => d.value), 1);
      return (
        <div className="space-y-3">
          <svg viewBox="0 0 480 200" className="w-full h-48 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            {/* Simplified world continent silhouettes */}
            <path d="M55,45 L145,45 L135,105 L85,105 Z" fill="currentColor" className="text-slate-200 dark:text-slate-800" />
            <path d="M125,112 L175,112 L162,178 L135,172 Z" fill="currentColor" className="text-slate-200 dark:text-slate-800" />
            <path d="M225,42 L295,42 L288,88 L225,85 Z" fill="currentColor" className="text-slate-200 dark:text-slate-800" />
            <path d="M232,92 L295,92 L278,165 L240,158 Z" fill="currentColor" className="text-slate-200 dark:text-slate-800" />
            <path d="M315,48 L435,48 L420,135 L335,125 Z" fill="currentColor" className="text-slate-200 dark:text-slate-800" />
            {chartData.map((d, idx) => {
              const pos = regionCoords[d.name] || { x: 80 + idx * 85, y: 100 };
              const r = 10 + (d.value / maxVal) * 18;
              return (
                <g
                  key={d.name}
                  className="cursor-pointer"
                  onClick={() =>
                    setCrossFilter(
                      crossFilter?.value === d.name ? null : { key: xKey, value: d.name },
                    )
                  }
                >
                  <circle cx={pos.x} cy={pos.y} r={r} fill="#2563EB" fillOpacity={0.28} stroke="#2563EB" strokeWidth={2} />
                  <circle cx={pos.x} cy={pos.y} r={4} fill="#2563EB" />
                  <text x={pos.x} y={pos.y + r + 12} textAnchor="middle" fontSize="10" fill="#64748b">
                    {d.name}: {d.value.toLocaleString()}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      );
    }

    // Pivot / table fallback
    return (
      <div className="max-h-56 overflow-y-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <th className="py-1.5">{xKey}</th>
              <th className="py-1.5 text-right">{yKey || 'Count'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {chartData.map((d) => (
              <tr key={d.name}>
                <td className="py-1.5">{d.name}</td>
                <td className="py-1.5 text-right font-mono tabular-nums">
                  {d.value.toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const widgetDatasetCols = (wDatasetId || datasets[0]?.id)
    ? datasetCache[wDatasetId || datasets[0]?.id]?.columns || []
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Interactive BI Dashboards
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Drag to reorder widgets, click chart segments to cross-filter, and export to PDF
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowNewDash(!showNewDash)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            + New Dashboard
          </button>
          <button
            onClick={() => setShowAddWidget(!showAddWidget)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Visualization
          </button>
          <button
            onClick={exportDashboardPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Dashboard Switcher + Slicers */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {dashboards.map((d) => (
            <button
              key={d.id}
              onClick={() => setActiveDashId(d.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                activeDash?.id === d.id
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              {d.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {crossFilter && (
            <button
              onClick={() => setCrossFilter(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium"
            >
              <Filter className="w-3 h-3" />
              {crossFilter.key}: {crossFilter.value} ×
            </button>
          )}
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            title="Start Date Slicer"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            title="End Date Slicer"
          />
        </div>
      </div>

      {showNewDash && (
        <form
          onSubmit={handleCreateDashboard}
          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3"
        >
          <input
            required
            value={newDashName}
            onChange={(e) => setNewDashName(e.target.value)}
            placeholder="Dashboard title (e.g., Q4 Supply Chain KPIs)"
            className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
            Create
          </button>
        </form>
      )}

      {showAddWidget && (
        <form
          onSubmit={handleAddWidget}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs text-slate-500 mb-1">Widget Title</label>
            <input
              required
              value={wTitle}
              onChange={(e) => setWTitle(e.target.value)}
              placeholder="Sales by Channel"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Dataset</label>
            <select
              value={wDatasetId || datasets[0]?.id || ''}
              onChange={(e) => setWDatasetId(Number(e.target.value))}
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
            <label className="block text-xs text-slate-500 mb-1">Visualization Type</label>
            <select
              value={wType}
              onChange={(e) => setWType(e.target.value as ChartType)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="bar">Bar Chart</option>
              <option value="line">Line Chart</option>
              <option value="area">Area Chart</option>
              <option value="pie">Pie Chart</option>
              <option value="doughnut">Doughnut Chart</option>
              <option value="scatter">Scatter Plot</option>
              <option value="histogram">Histogram</option>
              <option value="heatmap">Heatmap</option>
              <option value="geomap">Geographic Map</option>
              <option value="kpi">KPI Card</option>
              <option value="pivot">Pivot Table</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">X-Axis / Category Field</label>
            <select
              value={wXKey}
              onChange={(e) => setWXKey(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {widgetDatasetCols.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Y-Axis / Metric Field</label>
            <select
              value={wYKey}
              onChange={(e) => setWYKey(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {widgetDatasetCols.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-xs text-slate-500 mb-1">Aggregation</label>
              <select
                value={wAgg}
                onChange={(e) => setWAgg(e.target.value as any)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="sum">Sum</option>
                <option value="avg">Average</option>
                <option value="count">Count</option>
              </select>
            </div>
            <input
              type="color"
              value={wColor}
              onChange={(e) => setWColor(e.target.value)}
              className="h-9 w-10 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
            />
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
              Add
            </button>
          </div>
        </form>
      )}

      {/* Widget Grid */}
      {!activeDash || activeDash.widgets.length === 0 ? (
        <div className="p-10 text-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <BarChart3 className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No widgets on this dashboard yet
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {activeDash.widgets.map((w: any) => (
            <div
              key={w.id}
              draggable
              onDragStart={() => setDragWidgetId(w.id)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDropReorder(w.id)}
              className={`p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 ${
                w.chartType === 'kpi' ? '' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <GripVertical className="w-4 h-4 text-slate-400 cursor-grab shrink-0" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {w.title}
                  </h3>
                </div>
                <button
                  onClick={() => handleDeleteWidget(w.id)}
                  className="p-1 rounded text-slate-400 hover:text-rose-600"
                  title="Remove widget"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {renderWidgetBody(w)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
