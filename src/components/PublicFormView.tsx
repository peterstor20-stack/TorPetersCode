import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Send, ArrowLeft } from 'lucide-react';
import { exportReportToPdf } from '../lib/spreadsheet.ts';

interface PublicFormField {
  key: string;
  name: string;
  fieldType: string;
  required: boolean;
  options?: string[];
  helpText?: string;
}

export function PublicFormView({ slug }: { slug: string }) {
  const [form, setForm] = useState<{
    title: string;
    description: string;
    allowAnonymous: boolean;
    fieldsConfig: PublicFormField[];
  } | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [submitterEmail, setSubmitterEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/public/forms/${encodeURIComponent(slug)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else setForm(d.form);
      })
      .catch(() => setError('Unable to load collection form.'))
      .finally(() => setLoading(false));
  }, [slug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/forms/${encodeURIComponent(slug)}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: values,
          submitterEmail: submitterEmail.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Submission failed');
      setSubmitted(true);
      setValues({});
      setNotes('');
    } catch (err: any) {
      setError(err.message || 'Unable to submit response.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 animate-pulse space-y-4">
          <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
          <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-full" />
          <div className="h-10 bg-slate-100 dark:bg-slate-800 rounded w-full" />
        </div>
      </div>
    );
  }

  if (error && !form) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Form Unavailable</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{error}</p>
          <a
            href="/"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to DataSphere
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 px-4">
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              DataSphere Collection Form
            </p>
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {form?.title}
            </h1>
            {form?.description && (
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                {form.description}
              </p>
            )}
          </div>
        </div>

        {submitted && (
          <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-emerald-900 dark:text-emerald-200">
                Response recorded in PostgreSQL
              </p>
              <p className="text-emerald-700 dark:text-emerald-400 mt-0.5">
                Your submission is now available for review and real-time visualization.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Respondent Email {form?.allowAnonymous ? '(Optional — leave blank for anonymous)' : '(Required)'}
            </label>
            <input
              type="email"
              required={!form?.allowAnonymous}
              value={submitterEmail}
              onChange={(e) => setSubmitterEmail(e.target.value)}
              placeholder="name@organization.com"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {(form?.fieldsConfig || []).map((field) => (
            <div key={field.key}>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                {field.name} {field.required && <span className="text-rose-600">*</span>}
              </label>

              {field.fieldType === 'dropdown' ? (
                <select
                  required={field.required}
                  value={String(values[field.key] ?? '')}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Select an option</option>
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : field.fieldType === 'checkbox' ? (
                <label className="inline-flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={Boolean(values[field.key])}
                    onChange={(e) => setValues({ ...values, [field.key]: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Yes / Confirmed</span>
                </label>
              ) : (
                <input
                  type={
                    field.fieldType === 'date'
                      ? 'date'
                      : field.fieldType === 'email'
                        ? 'email'
                        : ['number', 'currency', 'percentage'].includes(field.fieldType)
                          ? 'number'
                          : 'text'
                  }
                  step="any"
                  required={field.required}
                  value={String(values[field.key] ?? '')}
                  onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
                  placeholder={field.helpText || `Enter ${field.name.toLowerCase()}`}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
            </div>
          ))}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Submission Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add context or field observations..."
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="pt-2 flex items-center justify-between gap-4">
            <a
              href="/"
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
            >
              Open DataSphere Workspace
            </a>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Submitting...' : 'Submit Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PublicReportView({ token }: { token: string }) {
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/public/reports/${encodeURIComponent(token)}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setError(d.error);
        else setReport(d.report);
      })
      .catch(() => setError('Unable to load shared report.'));
  }, [token]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 max-w-md text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
          <p className="text-sm text-slate-700 dark:text-slate-300">{error}</p>
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Loading shared report...
      </div>
    );
  }

  const highlights: string[] = report.content?.highlights || [];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-10 px-4">
      <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              DataSphere Shared Report · {report.reportType} · {new Date(report.createdAt).toLocaleDateString()}
            </p>
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1">
              {report.title}
            </h1>
          </div>
          <button
            onClick={() =>
              exportReportToPdf({
                title: report.title,
                reportType: report.reportType,
                summary: report.summary,
                createdAt: report.createdAt,
                highlights,
              })
            }
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
          >
            Download PDF
          </button>
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Executive Summary</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{report.summary}</p>
        </div>
        {highlights.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Key Findings</h2>
            <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
              {highlights.map((h, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="font-mono text-xs text-blue-600 mt-0.5">0{i + 1}.</span>
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
