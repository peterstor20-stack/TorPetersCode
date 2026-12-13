import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Plus,
  Send,
  Copy,
  Check,
  QrCode,
  WifiOff,
  RefreshCw,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  clearOfflineQueueIds,
  enqueueOfflineEntry,
  getOfflineQueue,
} from '../lib/spreadsheet.ts';
import type { DatasetColumnDTO } from '../types/datasphere.ts';

export function DataEntryView({
  workspaceId,
  datasets,
  onSubmitted,
}: {
  workspaceId: number;
  datasets: any[];
  onSubmitted: () => void;
}) {
  const [selectedDsId, setSelectedDsId] = useState<number>(datasets[0]?.id || 0);
  const [columns, setColumns] = useState<DatasetColumnDTO[]>([]);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [notes, setNotes] = useState('');
  const [bulkRows, setBulkRows] = useState<Record<string, unknown>[]>([{}, {}, {}]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [offlineCount, setOfflineCount] = useState(getOfflineQueue().length);
  const [submitting, setSubmitting] = useState(false);

  const activeDsId = selectedDsId || datasets[0]?.id;

  useEffect(() => {
    if (!activeDsId) return;
    authFetch(`/api/datasets/${activeDsId}`)
      .then((r) => r.json())
      .then((d) => {
        setColumns(d.columns || []);
        // Restore auto-saved draft
        try {
          const draft = localStorage.getItem(`ds_draft_${activeDsId}`);
          if (draft) setFormValues(JSON.parse(draft));
          else setFormValues({});
        } catch {
          setFormValues({});
        }
      });
  }, [activeDsId]);

  // Auto-save draft locally
  useEffect(() => {
    if (!activeDsId) return;
    localStorage.setItem(`ds_draft_${activeDsId}`, JSON.stringify(formValues));
  }, [activeDsId, formValues]);

  // Sync offline queue
  const syncOfflineEntries = async () => {
    const queue = getOfflineQueue();
    if (queue.length === 0) return;
    const syncedIds: string[] = [];
    for (const item of queue) {
      try {
        const res = await authFetch(`/api/datasets/${item.datasetId}/records`, {
          method: 'POST',
          body: JSON.stringify({ data: item.data, notes: item.notes }),
        });
        if (res.ok) syncedIds.push(item.id);
      } catch {
        break;
      }
    }
    if (syncedIds.length > 0) {
      clearOfflineQueueIds(syncedIds);
      setOfflineCount(getOfflineQueue().length);
      setStatusMsg(`Synchronized ${syncedIds.length} offline queued records.`);
      onSubmitted();
    }
  };

  useEffect(() => {
    const onOnline = () => syncOfflineEntries();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDsId) return;
    setSubmitting(true);
    setStatusMsg(null);
    try {
      if (!navigator.onLine) {
        enqueueOfflineEntry({ datasetId: activeDsId, data: formValues, notes });
        setOfflineCount(getOfflineQueue().length);
        setFormValues({});
        setNotes('');
        localStorage.removeItem(`ds_draft_${activeDsId}`);
        setStatusMsg('Offline detected: entry queued locally and will sync automatically.');
        return;
      }
      const res = await authFetch(`/api/datasets/${activeDsId}/records`, {
        method: 'POST',
        body: JSON.stringify({ data: formValues, notes }),
      });
      if (!res.ok) throw new Error('Submission failed');
      setFormValues({});
      setNotes('');
      localStorage.removeItem(`ds_draft_${activeDsId}`);
      setStatusMsg('Record saved to PostgreSQL and broadcast to collaborators.');
      onSubmitted();
    } catch {
      enqueueOfflineEntry({ datasetId: activeDsId, data: formValues, notes });
      setOfflineCount(getOfflineQueue().length);
      setStatusMsg('Connection unavailable: saved to offline sync queue.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDsId) return;
    const nonEmpty = bulkRows.filter((row) =>
      Object.values(row).some((v) => v !== undefined && v !== null && String(v).trim() !== ''),
    );
    if (nonEmpty.length === 0) return;
    setSubmitting(true);
    try {
      const res = await authFetch(`/api/datasets/${activeDsId}/records`, {
        method: 'POST',
        body: JSON.stringify({
          records: nonEmpty.map((data) => ({ data, notes: 'Bulk grid entry' })),
        }),
      });
      if (res.ok) {
        setBulkRows([{}, {}, {}]);
        setStatusMsg(`${nonEmpty.length} bulk records submitted successfully.`);
        onSubmitted();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Manual & Bulk Data Entry
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Auto-saving drafts, field validation, bulk grid entry, and offline synchronization
          </p>
        </div>

        <div className="flex items-center gap-2">
          {offlineCount > 0 && (
            <button
              onClick={syncOfflineEntries}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync {offlineCount} Offline Entries
            </button>
          )}
          {!navigator.onLine && (
            <span className="inline-flex items-center gap-1 text-xs text-amber-600">
              <WifiOff className="w-3.5 h-3.5" /> Offline Mode
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          value={activeDsId || ''}
          onChange={(e) => setSelectedDsId(Number(e.target.value))}
          className="px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
        >
          {datasets.map((d) => (
            <option key={d.id} value={d.id}>
              Target Dataset: {d.name}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setMode('single')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              mode === 'single'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Structured Entry
          </button>
          <button
            onClick={() => setMode('bulk')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              mode === 'bulk'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Bulk Grid Entry
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {mode === 'single' ? (
        <form
          onSubmit={handleSingleSubmit}
          className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 max-w-3xl"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {columns.map((col) => (
              <div key={col.id}>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {col.name} {col.required && <span className="text-rose-600">*</span>}
                  <span className="text-slate-400 font-normal"> · {col.fieldType}</span>
                </label>
                {col.fieldType === 'dropdown' ? (
                  <select
                    required={col.required}
                    value={String(formValues[col.key] ?? '')}
                    onChange={(e) => setFormValues({ ...formValues, [col.key]: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select...</option>
                    {col.options.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : col.fieldType === 'checkbox' ? (
                  <label className="inline-flex items-center gap-2 text-sm py-2">
                    <input
                      type="checkbox"
                      checked={Boolean(formValues[col.key])}
                      onChange={(e) =>
                        setFormValues({ ...formValues, [col.key]: e.target.checked })
                      }
                    />
                    <span>Confirmed / True</span>
                  </label>
                ) : (
                  <input
                    type={
                      col.fieldType === 'date'
                        ? 'date'
                        : col.fieldType === 'email'
                          ? 'email'
                          : ['number', 'currency', 'percentage'].includes(col.fieldType)
                            ? 'number'
                            : 'text'
                    }
                    step="any"
                    required={col.required}
                    value={String(formValues[col.key] ?? '')}
                    onChange={(e) => setFormValues({ ...formValues, [col.key]: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                )}
              </div>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Record Notes & Context
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional verification notes..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-400">Draft auto-saved locally</span>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Saving...' : 'Submit Record'}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleBulkSubmit}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 px-2">#</th>
                  {columns.map((c) => (
                    <th key={c.id} className="py-2 px-2 whitespace-nowrap">
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bulkRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    <td className="py-1.5 px-2 font-mono text-slate-400">{rIdx + 1}</td>
                    {columns.map((c) => (
                      <td key={c.id} className="py-1.5 px-1.5">
                        {c.fieldType === 'dropdown' ? (
                          <select
                            value={String(row[c.key] ?? '')}
                            onChange={(e) => {
                              const next = [...bulkRows];
                              next[rIdx] = { ...next[rIdx], [c.key]: e.target.value };
                              setBulkRows(next);
                            }}
                            className="w-full min-w-[110px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          >
                            <option value="">—</option>
                            {c.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={c.fieldType === 'date' ? 'date' : 'text'}
                            value={String(row[c.key] ?? '')}
                            onChange={(e) => {
                              const next = [...bulkRows];
                              next[rIdx] = { ...next[rIdx], [c.key]: e.target.value };
                              setBulkRows(next);
                            }}
                            className="w-full min-w-[110px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setBulkRows([...bulkRows, {}, {}])}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              + Add 2 Rows
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white"
            >
              Submit Bulk Entries
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function FormsView({
  workspaceId,
  datasets,
}: {
  workspaceId: number;
  datasets: any[];
}) {
  const [forms, setForms] = useState<any[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [datasetId, setDatasetId] = useState<number>(datasets[0]?.id || 0);
  const [isPublic, setIsPublic] = useState(true);
  const [allowAnonymous, setAllowAnonymous] = useState(true);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [qrModal, setQrModal] = useState<{ title: string; url: string; dataUrl: string } | null>(
    null,
  );

  const loadForms = async () => {
    const res = await authFetch(`/api/forms?workspaceId=${workspaceId}`);
    const json = await res.json();
    setForms(json.forms || []);
  };

  useEffect(() => {
    loadForms();
  }, [workspaceId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch('/api/forms', {
      method: 'POST',
      body: JSON.stringify({
        datasetId: datasetId || datasets[0]?.id,
        title,
        description,
        isPublic,
        allowAnonymous,
      }),
    });
    if (res.ok) {
      setShowCreate(false);
      setTitle('');
      setDescription('');
      await loadForms();
    }
  };

  const toggleFormFlag = async (id: number, field: 'isPublic' | 'allowAnonymous', val: boolean) => {
    await authFetch(`/api/forms/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ [field]: val }),
    });
    await loadForms();
  };

  const showQr = async (formTitle: string, slug: string) => {
    const url = `${window.location.origin}/?form=${slug}`;
    const dataUrl = await QRCode.toDataURL(url, { width: 240, margin: 2 });
    setQrModal({ title: formTitle, url, dataUrl });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Data Collection Forms & QR Intake
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Build shareable public or anonymous forms synced directly into dataset tables
          </p>
        </div>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Collection Form
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Form Title
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Field Audit Intake Form"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Target Dataset
            </label>
            <select
              value={datasetId || datasets[0]?.id || ''}
              onChange={(e) => setDatasetId(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Instructions / Description
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Fill out weekly metrics before Friday 5 PM."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex items-center gap-6 text-xs text-slate-700 dark:text-slate-300">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />
              Public Link Enabled
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={allowAnonymous}
                onChange={(e) => setAllowAnonymous(e.target.checked)}
              />
              Allow Anonymous Submissions
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white">
              Create Form
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {forms.map((f) => {
          const shareUrl = `${window.location.origin}/?form=${f.slug}`;
          return (
            <div
              key={f.id}
              className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4"
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Target: {f.datasetName} ·{' '}
                  <span className="font-mono tabular-nums">{f.submissionCount} submissions</span>
                </p>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1">
                  {f.title}
                </h2>
                {f.description && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{f.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs border-y border-slate-100 dark:border-slate-800 py-2.5">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={f.isPublic}
                    onChange={(e) => toggleFormFlag(f.id, 'isPublic', e.target.checked)}
                  />
                  Public Access
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={f.allowAnonymous}
                    onChange={(e) => toggleFormFlag(f.id, 'allowAnonymous', e.target.checked)}
                  />
                  Anonymous Allowed
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(shareUrl);
                    setCopiedSlug(f.slug);
                    setTimeout(() => setCopiedSlug(null), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copiedSlug === f.slug ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Copied URL
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
                <button
                  onClick={() => showQr(f.title, f.slug)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  QR Code
                </button>
                <a
                  href={`/?form=${f.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Form
                </a>
              </div>
            </div>
          );
        })}
      </div>

      {qrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-sm w-full text-center space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {qrModal.title}
            </h3>
            <img
              src={qrModal.dataUrl}
              alt="Form QR Code"
              className="mx-auto rounded-lg border border-slate-200"
            />
            <p className="text-xs font-mono text-slate-500 break-all">{qrModal.url}</p>
            <button
              onClick={() => setQrModal(null)}
              className="w-full py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
