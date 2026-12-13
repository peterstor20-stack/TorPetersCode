import React, { useEffect, useState } from 'react';
import {
  Plus,
  Upload,
  Download,
  Sparkles,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lock,
  History,
  MessageSquare,
  Search,
  Trash2,
  Edit3,
  Clock,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  exportRecordsToFile,
  parseUploadedFile,
  type ParsedImportPreview,
} from '../lib/spreadsheet.ts';
import type {
  DatasetColumnDTO,
  DatasetRecordDTO,
  FieldType,
} from '../types/datasphere.ts';

interface DatasetsViewProps {
  workspaceId: number;
  currentUserId: number;
  currentUserRole: string;
  selectedDatasetId: number | null;
  onSelectDataset: (id: number | null) => void;
  onOpenAiAssistant: (datasetId: number) => void;
  wsVersionTick: number;
}

export function DatasetsView({
  workspaceId,
  currentUserId,
  currentUserRole,
  selectedDatasetId,
  onSelectDataset,
  onOpenAiAssistant,
  wsVersionTick,
}: DatasetsViewProps) {
  const [datasets, setDatasets] = useState<any[]>([]);
  const [detail, setDetail] = useState<{
    dataset: any;
    columns: DatasetColumnDTO[];
    records: DatasetRecordDTO[];
    comments: any[];
    importHistory: any[];
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'records' | 'cleaning' | 'import' | 'comments'>('records');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showOriginalData, setShowOriginalData] = useState(false);

  // Create dataset modal
  const [showCreateDs, setShowCreateDs] = useState(false);
  const [newDsName, setNewDsName] = useState('');
  const [newDsDesc, setNewDsDesc] = useState('');
  const [newDsCols, setNewDsCols] = useState<
    { name: string; fieldType: FieldType; required: boolean; optionsText: string }[]
  >([
    { name: 'Category', fieldType: 'dropdown', required: true, optionsText: 'Operations, Finance, Field' },
    { name: 'Amount', fieldType: 'currency', required: true, optionsText: '' },
    { name: 'Recorded Date', fieldType: 'date', required: true, optionsText: '' },
  ]);

  // Add column form
  const [showAddCol, setShowAddCol] = useState(false);
  const [addColName, setAddColName] = useState('');
  const [addColType, setAddColType] = useState<FieldType>('text');
  const [addColReq, setAddColReq] = useState(false);
  const [addColOptions, setAddColOptions] = useState('');

  // Edit record modal (with real lock)
  const [editingRecord, setEditingRecord] = useState<DatasetRecordDTO | null>(null);
  const [editValues, setEditValues] = useState<Record<string, unknown>>({});
  const [editNotes, setEditNotes] = useState('');
  const [lockError, setLockError] = useState<string | null>(null);

  // Version history modal
  const [versionsRecordId, setVersionsRecordId] = useState<number | null>(null);
  const [versionsList, setVersionsList] = useState<any[]>([]);

  // Import state
  const [importPreview, setImportPreview] = useState<ParsedImportPreview | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<any>(null);

  // Comment state
  const [commentText, setCommentText] = useState('');

  const canReview = ['Organization Owner', 'Administrator', 'Project Manager', 'Reviewer'].includes(
    currentUserRole,
  );
  const canEditAny = ['Organization Owner', 'Administrator', 'Project Manager', 'Reviewer'].includes(
    currentUserRole,
  );

  const loadList = async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/datasets?workspaceId=${workspaceId}`);
      const json = await res.json();
      const list = json.datasets || [];
      setDatasets(list);
      if (!selectedDatasetId && list.length > 0) {
        onSelectDataset(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  };

  const loadDetail = async (dsId: number) => {
    const res = await authFetch(`/api/datasets/${dsId}`);
    if (res.ok) {
      const json = await res.json();
      setDetail(json);
    }
  };

  useEffect(() => {
    loadList();
  }, [workspaceId]);

  useEffect(() => {
    if (selectedDatasetId) {
      loadDetail(selectedDatasetId);
    } else {
      setDetail(null);
    }
  }, [selectedDatasetId, wsVersionTick]);

  const handleCreateDataset = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/datasets', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId,
        name: newDsName,
        description: newDsDesc,
        columns: newDsCols.map((c) => ({
          name: c.name,
          fieldType: c.fieldType,
          required: c.required,
          options: c.optionsText
            ? c.optionsText.split(',').map((s) => s.trim()).filter(Boolean)
            : [],
        })),
      }),
    });
    if (res.ok) {
      const json = await res.json();
      setShowCreateDs(false);
      setNewDsName('');
      setNewDsDesc('');
      await loadList();
      if (json.dataset?.id) onSelectDataset(json.dataset.id);
    }
  };

  const handleAddColumn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDatasetId) return;
    const res = await authFetch(`/api/datasets/${selectedDatasetId}/columns`, {
      method: 'POST',
      body: JSON.stringify({
        name: addColName,
        fieldType: addColType,
        required: addColReq,
        options: addColOptions ? addColOptions.split(',').map((s) => s.trim()).filter(Boolean) : [],
      }),
    });
    if (res.ok) {
      setAddColName('');
      setAddColOptions('');
      setShowAddCol(false);
      await loadDetail(selectedDatasetId);
    }
  };

  const startEditRecord = async (rec: DatasetRecordDTO) => {
    setLockError(null);
    const lockRes = await authFetch(`/api/records/${rec.id}/lock`, { method: 'POST' });
    if (!lockRes.ok) {
      const err = await lockRes.json();
      setLockError(err.error || 'Record locked by another collaborator.');
      return;
    }
    setEditingRecord(rec);
    setEditValues({ ...((rec.cleanedData ?? rec.data) as Record<string, unknown>) });
    setEditNotes(rec.notes || '');
  };

  const cancelEditRecord = async () => {
    if (editingRecord) {
      await authFetch(`/api/records/${editingRecord.id}/unlock`, { method: 'POST' }).catch(() => {});
    }
    setEditingRecord(null);
  };

  const saveEditRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord || !selectedDatasetId) return;
    const res = await authFetch(`/api/records/${editingRecord.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        data: editValues,
        notes: editNotes,
        expectedVersion: editingRecord.version,
        changeSummary: 'Manual record edit',
      }),
    });
    if (res.ok) {
      setEditingRecord(null);
      await loadDetail(selectedDatasetId);
      await loadList();
    } else {
      const json = await res.json();
      setLockError(json.error || 'Failed to save record.');
    }
  };

  const handleReview = async (recordId: number, status: 'approved' | 'rejected' | 'flagged') => {
    if (!selectedDatasetId) return;
    await authFetch(`/api/records/${recordId}/review`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    await loadDetail(selectedDatasetId);
    await loadList();
  };

  const handleDeleteRecord = async (recordId: number) => {
    if (!selectedDatasetId) return;
    await authFetch(`/api/records/${recordId}`, { method: 'DELETE' });
    await loadDetail(selectedDatasetId);
    await loadList();
  };

  const openVersionHistory = async (recordId: number) => {
    setVersionsRecordId(recordId);
    const res = await authFetch(`/api/records/${recordId}/versions`);
    const json = await res.json();
    setVersionsList(json.versions || []);
  };

  const handleCleanRecord = async (recordId?: number) => {
    if (!selectedDatasetId) return;
    await authFetch(`/api/datasets/${selectedDatasetId}/clean`, {
      method: 'POST',
      body: JSON.stringify(recordId ? { recordId } : { applyAll: true }),
    });
    await loadDetail(selectedDatasetId);
    await loadList();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !detail) return;
    const parsed = await parseUploadedFile(file);
    setImportPreview(parsed);
    setImportResult(null);
    const autoMap: Record<string, string> = {};
    for (const col of detail.columns) {
      const match = parsed.headers.find(
        (h) =>
          h.toLowerCase() === col.name.toLowerCase() ||
          h.toLowerCase().replace(/[^a-z0-9]/g, '_') === col.key,
      );
      autoMap[col.key] = match || '';
    }
    setColumnMapping(autoMap);
  };

  const executeImport = async () => {
    if (!importPreview || !selectedDatasetId || !detail) return;
    setImporting(true);
    try {
      const mappedRows = importPreview.rows.map((raw) => {
        const obj: Record<string, unknown> = {};
        for (const col of detail.columns) {
          const sourceHeader = columnMapping[col.key];
          if (sourceHeader) obj[col.key] = raw[sourceHeader];
        }
        return obj;
      });
      const res = await authFetch(`/api/datasets/${selectedDatasetId}/import`, {
        method: 'POST',
        body: JSON.stringify({
          fileName: importPreview.fileName,
          fileType: importPreview.fileType,
          rows: mappedRows,
          skipDuplicates,
        }),
      });
      const json = await res.json();
      setImportResult(json.importRecord);
      setImportPreview(null);
      await loadDetail(selectedDatasetId);
      await loadList();
    } finally {
      setImporting(false);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDatasetId || !commentText.trim()) return;
    const res = await authFetch('/api/comments', {
      method: 'POST',
      body: JSON.stringify({ datasetId: selectedDatasetId, content: commentText }),
    });
    if (res.ok) {
      setCommentText('');
      await loadDetail(selectedDatasetId);
    }
  };

  const filteredRecords = (detail?.records || []).filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const vals = Object.values(r.cleanedData ?? r.data).join(' ').toLowerCase();
    return vals.includes(q) || r.submitterName.toLowerCase().includes(q);
  });

  const issueRecords = (detail?.records || []).filter(
    (r) => Array.isArray(r.qualityIssues) && r.qualityIssues.length > 0,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Datasets, Cleaning & Imports
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage schemas, collaborate with record locking, clean anomalies, and import Excel/CSV
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowCreateDs(!showCreateDs)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Dataset
          </button>
        </div>
      </div>

      {/* Create Dataset Builder */}
      {showCreateDs && (
        <form
          onSubmit={handleCreateDataset}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Dataset Name
              </label>
              <input
                required
                value={newDsName}
                onChange={(e) => setNewDsName(e.target.value)}
                placeholder="Customer Support SLA Telemetry"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Description
              </label>
              <input
                value={newDsDesc}
                onChange={(e) => setNewDsDesc(e.target.value)}
                placeholder="Ticket resolution speed and regional customer satisfaction"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Custom Schema Columns
              </span>
              <button
                type="button"
                onClick={() =>
                  setNewDsCols([
                    ...newDsCols,
                    { name: 'Metric', fieldType: 'text', required: false, optionsText: '' },
                  ])
                }
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                + Add Field
              </button>
            </div>
            {newDsCols.map((c, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                <input
                  required
                  value={c.name}
                  onChange={(e) => {
                    const copy = [...newDsCols];
                    copy[idx].name = e.target.value;
                    setNewDsCols(copy);
                  }}
                  placeholder="Column name"
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={c.fieldType}
                  onChange={(e) => {
                    const copy = [...newDsCols];
                    copy[idx].fieldType = e.target.value as FieldType;
                    setNewDsCols(copy);
                  }}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="currency">Currency</option>
                  <option value="percentage">Percentage</option>
                  <option value="date">Date</option>
                  <option value="dropdown">Dropdown</option>
                  <option value="checkbox">Checkbox</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                </select>
                <input
                  value={c.optionsText}
                  disabled={c.fieldType !== 'dropdown'}
                  onChange={(e) => {
                    const copy = [...newDsCols];
                    copy[idx].optionsText = e.target.value;
                    setNewDsCols(copy);
                  }}
                  placeholder={c.fieldType === 'dropdown' ? 'Comma-separated options' : '—'}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-40"
                />
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={c.required}
                    onChange={(e) => {
                      const copy = [...newDsCols];
                      copy[idx].required = e.target.checked;
                      setNewDsCols(copy);
                    }}
                  />
                  Required
                </label>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateDs(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
              Create Dataset
            </button>
          </div>
        </form>
      )}

      {/* Dataset Selector Bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {loading ? (
          <span className="text-xs text-slate-400">Loading datasets...</span>
        ) : (
          datasets.map((ds) => (
            <button
              key={ds.id}
              onClick={() => onSelectDataset(ds.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                selectedDatasetId === ds.id
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {ds.name} · <span className="font-mono">{ds.recordCount}</span>
            </button>
          ))
        )}
      </div>

      {detail && (
        <div className="space-y-5">
          {/* Active Dataset Summary + Actions */}
          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Source: {detail.dataset.sourceType}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{detail.records.length} records</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono font-medium ${
                    detail.dataset.qualityScore >= 90
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  Quality {detail.dataset.qualityScore}%
                </span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                {detail.dataset.name}
              </h2>
              {detail.dataset.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {detail.dataset.description}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setShowAddCol(!showAddCol)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                + Add Column
              </button>
              <button
                onClick={() =>
                  exportRecordsToFile(
                    detail.dataset.name,
                    'xlsx',
                    detail.columns,
                    detail.records.map((r) => ({
                      ...r,
                      data: (showOriginalData ? r.data : r.cleanedData ?? r.data) as Record<
                        string,
                        unknown
                      >,
                    })),
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
              <button
                onClick={() =>
                  exportRecordsToFile(
                    detail.dataset.name,
                    'csv',
                    detail.columns,
                    detail.records.map((r) => ({
                      ...r,
                      data: (showOriginalData ? r.data : r.cleanedData ?? r.data) as Record<
                        string,
                        unknown
                      >,
                    })),
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Export CSV
              </button>
              <button
                onClick={() => onOpenAiAssistant(detail.dataset.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
              >
                Ask AI
              </button>
            </div>
          </div>

          {showAddCol && (
            <form
              onSubmit={handleAddColumn}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-end gap-3"
            >
              <div>
                <label className="block text-xs text-slate-500 mb-1">Column Name</label>
                <input
                  required
                  value={addColName}
                  onChange={(e) => setAddColName(e.target.value)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Type</label>
                <select
                  value={addColType}
                  onChange={(e) => setAddColType(e.target.value as FieldType)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="currency">Currency</option>
                  <option value="percentage">Percentage</option>
                  <option value="date">Date</option>
                  <option value="dropdown">Dropdown</option>
                  <option value="checkbox">Checkbox</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                </select>
              </div>
              {addColType === 'dropdown' && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Options (comma-separated)</label>
                  <input
                    value={addColOptions}
                    onChange={(e) => setAddColOptions(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}
              <label className="inline-flex items-center gap-1.5 text-xs pb-1.5">
                <input
                  type="checkbox"
                  checked={addColReq}
                  onChange={(e) => setAddColReq(e.target.checked)}
                />
                Required
              </label>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white">
                Save Column
              </button>
            </form>
          )}

          {/* Segmented Sub-Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              {[
                { id: 'records', label: `Records (${detail.records.length})` },
                { id: 'cleaning', label: `Data Quality (${issueRecords.length} flagged)` },
                { id: 'import', label: 'Spreadsheet Import' },
                { id: 'comments', label: `Discussion (${detail.comments.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setSubTab(t.id as any)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    subTab === t.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {subTab === 'records' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter records..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="all">All Statuses</option>
                  <option value="approved">Approved</option>
                  <option value="pending">Pending</option>
                  <option value="flagged">Flagged</option>
                  <option value="rejected">Rejected</option>
                </select>
                <button
                  onClick={() => setShowOriginalData(!showOriginalData)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 whitespace-nowrap"
                >
                  {showOriginalData ? 'Showing Original' : 'Showing Cleaned'}
                </button>
              </div>
            )}
          </div>

          {lockError && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <Lock className="w-4 h-4 shrink-0" />
              <span>{lockError}</span>
            </div>
          )}

          {/* TAB 1: RECORDS TABLE */}
          {subTab === 'records' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-slate-500 dark:text-slate-400 font-medium">
                    <th className="py-2.5 px-4">ID</th>
                    {detail.columns.map((col) => (
                      <th key={col.id} className="py-2.5 px-3 whitespace-nowrap">
                        {col.name}
                      </th>
                    ))}
                    <th className="py-2.5 px-3">Contributor</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td
                        colSpan={detail.columns.length + 4}
                        className="py-10 text-center text-slate-400"
                      >
                        No matching records found.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((rec) => {
                      const activeRow = (
                        showOriginalData ? rec.data : rec.cleanedData ?? rec.data
                      ) as Record<string, unknown>;
                      const isLockedByOther = Boolean(
                        rec.lockedBy && rec.lockedBy !== currentUserId,
                      );
                      const canEditThis = canEditAny || rec.submittedBy === currentUserId;
                      return (
                        <tr
                          key={rec.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400">
                            #{rec.id}
                          </td>
                          {detail.columns.map((col) => {
                            const val = activeRow[col.key];
                            const hasIssue = rec.qualityIssues?.some((i) => i.field === col.key);
                            return (
                              <td
                                key={col.id}
                                className={`py-2.5 px-3 whitespace-nowrap ${
                                  ['number', 'currency', 'percentage'].includes(col.fieldType)
                                    ? 'font-mono tabular-nums'
                                    : ''
                                } ${
                                  hasIssue
                                    ? 'text-amber-700 dark:text-amber-300 font-medium'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {typeof val === 'boolean'
                                  ? val
                                    ? 'Yes'
                                    : 'No'
                                  : val !== undefined && val !== null && String(val) !== ''
                                    ? String(val)
                                    : '—'}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {rec.submitterName}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-medium capitalize ${
                                rec.status === 'approved'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : rec.status === 'rejected'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : rec.status === 'flagged'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {rec.status === 'approved' && <CheckCircle2 className="w-3.5 h-3.5" />}
                              {rec.status === 'flagged' && <AlertTriangle className="w-3.5 h-3.5" />}
                              {rec.status === 'rejected' && <XCircle className="w-3.5 h-3.5" />}
                              {rec.status === 'pending' && <Clock className="w-3.5 h-3.5" />}
                              {rec.status}
                            </span>
                            {isLockedByOther && (
                              <span className="ml-2 text-amber-600 inline-flex items-center gap-0.5">
                                <Lock className="w-3 h-3" /> {rec.lockedByName}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {canReview && rec.status !== 'approved' && (
                                <button
                                  onClick={() => handleReview(rec.id, 'approved')}
                                  title="Approve record"
                                  className="p-1.5 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canReview && rec.status !== 'rejected' && (
                                <button
                                  onClick={() => handleReview(rec.id, 'rejected')}
                                  title="Reject record"
                                  className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canEditThis && (
                                <button
                                  disabled={isLockedByOther}
                                  onClick={() => startEditRecord(rec)}
                                  title="Edit record"
                                  className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                onClick={() => openVersionHistory(rec.id)}
                                title="Version history"
                                className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                              {canEditThis && (
                                <button
                                  onClick={() => handleDeleteRecord(rec.id)}
                                  title="Delete record"
                                  className="p-1.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 2: DATA CLEANING & QUALITY VALIDATION */}
          {subTab === 'cleaning' && (
            <div className="space-y-4">
              <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Automated Quality Audit & Normalization
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Detects missing required values, duplicates, non-standard dates, currency strings, invalid emails, and statistical outliers (&gt;2.6σ).
                  </p>
                </div>
                {canEditAny && issueRecords.length > 0 && (
                  <button
                    onClick={() => handleCleanRecord()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Apply All Suggested Fixes
                  </button>
                )}
              </div>

              {issueRecords.length === 0 ? (
                <div className="p-10 text-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    All records pass quality validation
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    No missing values, formatting inconsistencies, or duplicates detected.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {issueRecords.map((rec) => {
                    const hasFix = rec.qualityIssues.some(
                      (i) => i.suggestedValue !== undefined && i.suggestedValue !== null,
                    );
                    return (
                      <div
                        key={rec.id}
                        className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold font-mono text-slate-900 dark:text-slate-100">
                            Record #{rec.id} · Submitted by {rec.submitterName}
                          </span>
                          <div className="flex items-center gap-2">
                            {hasFix && canEditAny && (
                              <button
                                onClick={() => handleCleanRecord(rec.id)}
                                className="px-3 py-1 text-xs font-medium rounded-lg bg-blue-600 text-white"
                              >
                                Approve Suggested Fix
                              </button>
                            )}
                            {canEditAny && (
                              <button
                                onClick={() => startEditRecord(rec)}
                                className="px-3 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
                              >
                                Fix Manually
                              </button>
                            )}
                          </div>
                        </div>
                        <ul className="space-y-1 text-xs">
                          {rec.qualityIssues.map((iss, idx) => (
                            <li
                              key={idx}
                              className={`flex items-start gap-2 ${
                                iss.severity === 'error'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>
                                <strong>{iss.field}</strong> ({iss.type}): {iss.message}
                                {iss.suggestedValue !== undefined && iss.suggestedValue !== null && (
                                  <span className="font-mono text-slate-600 dark:text-slate-300">
                                    {' '}
                                    → Suggested: "{String(iss.suggestedValue)}"
                                  </span>
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SPREADSHEET / CSV / JSON IMPORT */}
          {subTab === 'import' && (
            <div className="space-y-5">
              <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center space-y-3">
                <Upload className="w-8 h-8 text-blue-600 mx-auto" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Upload Excel (.xlsx / .xls), CSV, or JSON
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Automatic column detection, data preview, column mapping, and duplicate screening
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer">
                  Choose File
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv,.json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {importPreview && (
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Preview & Column Mapping: {importPreview.fileName}
                      </h4>
                      <p className="text-xs text-slate-500 font-mono">
                        {importPreview.rows.length} rows detected · {importPreview.headers.length} columns
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                      />
                      Skip duplicate rows automatically
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {detail.columns.map((col) => (
                      <div key={col.id} className="text-xs">
                        <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                          {col.name} ({col.fieldType})
                        </label>
                        <select
                          value={columnMapping[col.key] || ''}
                          onChange={(e) =>
                            setColumnMapping({ ...columnMapping, [col.key]: e.target.value })
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="">— Ignore / Leave blank —</option>
                          {importPreview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h} (detected: {importPreview.detectedTypes[h]})
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>

                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                          {importPreview.headers.slice(0, 6).map((h) => (
                            <th key={h} className="py-2 px-3 font-medium">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {importPreview.rows.slice(0, 5).map((r, i) => (
                          <tr key={i}>
                            {importPreview.headers.slice(0, 6).map((h) => (
                              <td key={h} className="py-1.5 px-3 truncate max-w-[160px]">
                                {String(r[h] ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => setImportPreview(null)}
                      className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={importing}
                      onClick={executeImport}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white disabled:opacity-50"
                    >
                      {importing ? 'Importing...' : `Import ${importPreview.rows.length} Rows`}
                    </button>
                  </div>
                </div>
              )}

              {importResult && (
                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs space-y-1">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Import Complete: {importResult.fileName}
                  </p>
                  <p className="font-mono text-emerald-700 dark:text-emerald-400">
                    Imported: {importResult.importedRows} · Duplicates flagged/skipped:{' '}
                    {importResult.duplicateRows} · Validation errors: {importResult.errorRows}
                  </p>
                </div>
              )}

              {detail.importHistory?.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold">
                    Import History
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {detail.importHistory.map((h) => (
                      <div key={h.id} className="px-5 py-3 flex items-center justify-between gap-4">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {h.fileName} ({h.fileType.toUpperCase()})
                          </p>
                          <p className="font-mono text-slate-500">
                            {h.importedRows}/{h.totalRows} imported · {h.duplicateRows} duplicates ·{' '}
                            {h.errorRows} errors
                          </p>
                        </div>
                        <span className="font-mono text-slate-400">
                          {new Date(h.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DATASET DISCUSSION WITH @MENTIONS */}
          {subTab === 'comments' && (
            <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
              <form onSubmit={handlePostComment} className="flex gap-2">
                <input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Write a comment or @mention a collaborator (e.g., @Elena)..."
                  className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white whitespace-nowrap shrink-0"
                >
                  Post Comment
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {detail.comments.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No comments yet. Mention teammates with @name to notify them.
                  </p>
                ) : (
                  detail.comments.map((c) => (
                    <div key={c.id} className="py-3 flex items-start gap-3">
                      <MessageSquare className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {c.authorName}
                          </span>
                          <span className="font-mono text-slate-400">
                            {new Date(c.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-300 mt-1">
                          {c.content}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edit Record Modal (Locked Collaboratively) */}
      {editingRecord && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={saveEditRecord}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Edit Record #{editingRecord.id} (v{editingRecord.version})
              </h3>
              <span className="text-xs text-emerald-600 font-medium inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" /> Lock active
              </span>
            </div>
            <div className="space-y-3">
              {detail.columns.map((col) => (
                <div key={col.id}>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {col.name} {col.required && '*'}
                  </label>
                  {col.fieldType === 'dropdown' ? (
                    <select
                      value={String(editValues[col.key] ?? '')}
                      onChange={(e) => setEditValues({ ...editValues, [col.key]: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Select</option>
                      {col.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : col.fieldType === 'checkbox' ? (
                    <input
                      type="checkbox"
                      checked={Boolean(editValues[col.key])}
                      onChange={(e) => setEditValues({ ...editValues, [col.key]: e.target.checked })}
                    />
                  ) : (
                    <input
                      type={col.fieldType === 'date' ? 'date' : 'text'}
                      value={String(editValues[col.key] ?? '')}
                      onChange={(e) => setEditValues({ ...editValues, [col.key]: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  )}
                </div>
              ))}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Record Notes
                </label>
                <input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={cancelEditRecord}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel & Unlock
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
                Save New Version
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Version History Modal */}
      {versionsRecordId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Record #{versionsRecordId} Version History
              </h3>
              <button
                onClick={() => setVersionsRecordId(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {versionsList.map((v) => (
                <div key={v.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold font-mono">
                      v{v.version} · {v.changedByName}
                    </span>
                    <span className="font-mono text-slate-400">
                      {new Date(v.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{v.changeSummary}</p>
                  <pre className="p-2 rounded bg-slate-50 dark:bg-slate-950 font-mono text-[11px] overflow-x-auto">
                    {JSON.stringify(v.data)}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
