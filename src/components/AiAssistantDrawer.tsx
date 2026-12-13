import React, { useState } from 'react';
import { X, Send, BarChart3, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface DatasetOption {
  id: number;
  name: string;
}

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  datasets: DatasetOption[];
  defaultDatasetId?: number | null;
  onPinRecommendedChart?: (chart: {
    datasetId: number;
    title: string;
    chartType: string;
    xKey: string;
    yKey: string;
    aggregation: string;
  }) => Promise<void>;
}

const SUGGESTED_QUESTIONS = [
  'What are the major trends and revenue drivers in this dataset?',
  'Which category or region has the highest performance?',
  'Identify unusual patterns or incomplete records needing cleanup.',
  'Compare contributions across different team members.',
];

export function AiAssistantDrawer({
  open,
  onClose,
  datasets,
  defaultDatasetId,
  onPinRecommendedChart,
}: AiAssistantDrawerProps) {
  const [selectedDatasetId, setSelectedDatasetId] = useState<number>(
    defaultDatasetId || datasets[0]?.id || 0,
  );
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    answer: string;
    keyFindings: string[];
    cleaningRecommendations: string[];
    recommendedChart?: {
      title: string;
      chartType: string;
      xKey: string;
      yKey: string;
      aggregation: string;
    };
  } | null>(null);
  const [pinned, setPinned] = useState(false);

  if (!open) return null;

  const activeDsId = selectedDatasetId || defaultDatasetId || datasets[0]?.id;

  const runAnalysis = async (promptText: string) => {
    if (!activeDsId || !promptText.trim()) return;
    setLoading(true);
    setError(null);
    setPinned(false);
    try {
      const res = await authFetch('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify({ datasetId: activeDsId, question: promptText.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Analysis failed');
      setResult(json.analysis);
    } catch (err: any) {
      setError(err.message || 'Unable to reach AI Data Assistant.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              AI Data Assistant
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Grounded analysis computed directly from your PostgreSQL records
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close assistant"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 flex-1 overflow-y-auto space-y-5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Target Dataset
            </label>
            <select
              value={activeDsId || ''}
              onChange={(e) => setSelectedDatasetId(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Quick Questions
            </p>
            <div className="grid grid-cols-1 gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setQuestion(q);
                    runAnalysis(q);
                  }}
                  className="text-left px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="space-y-3 py-4">
              <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-3/4 animate-pulse" />
              <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-full animate-pulse" />
              <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded w-5/6 animate-pulse" />
            </div>
          )}

          {result && !loading && (
            <div className="space-y-5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Analytical Answer
                </h3>
                <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  {result.answer}
                </p>
              </div>

              {result.keyFindings?.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Key Verified Findings
                  </h3>
                  <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                    {result.keyFindings.map((f, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono text-xs text-blue-600 dark:text-blue-400 mt-0.5">
                          0{idx + 1}.
                        </span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.cleaningRecommendations?.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                    Data Quality Suggestions
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                    {result.cleaningRecommendations.map((c, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>{c}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.recommendedChart && result.recommendedChart.xKey && (
                <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
                      <BarChart3 className="w-4 h-4 text-blue-600" />
                      <span>Suggested Visualization: {result.recommendedChart.title}</span>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {result.recommendedChart.chartType} · X: {result.recommendedChart.xKey} · Y:{' '}
                    {result.recommendedChart.yKey} ({result.recommendedChart.aggregation})
                  </p>
                  {onPinRecommendedChart && activeDsId && (
                    <button
                      type="button"
                      disabled={pinned}
                      onClick={async () => {
                        await onPinRecommendedChart({
                          datasetId: activeDsId,
                          ...result.recommendedChart!,
                        });
                        setPinned(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
                    >
                      {pinned ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Pinned to Dashboard
                        </>
                      ) : (
                        'Pin Chart to Active Dashboard'
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runAnalysis(question);
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about this dataset..."
            className="flex-1 px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={loading || !question.trim() || !activeDsId}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            Ask
          </button>
        </form>
      </div>
    </div>
  );
}
