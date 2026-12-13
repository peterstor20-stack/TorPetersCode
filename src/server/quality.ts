import type { DatasetColumnDTO, QualityIssue } from '../types/datasphere.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s().-]{7,20}$/;

export function normalizeDateString(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // Handle MM/DD/YYYY or DD/MM/YYYY or YYYY/MM/DD
  const slashMatch = s.match(/^(\d{1,4})[/-](\d{1,2})[/-](\d{1,4})$/);
  if (slashMatch) {
    const [, a, b, c] = slashMatch;
    if (a.length === 4) {
      return `${a}-${b.padStart(2, '0')}-${c.padStart(2, '0')}`;
    }
    const numA = Number(a);
    const numB = Number(b);
    const year = c.length === 2 ? `20${c}` : c;
    if (numA > 12) {
      return `${year}-${b.padStart(2, '0')}-${a.padStart(2, '0')}`;
    }
    return `${year}-${a.padStart(2, '0')}-${b.padStart(2, '0')}`;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

export function parseNumericValue(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).replace(/[$,%\s,]/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function evaluateRecordQuality(
  data: Record<string, unknown>,
  columns: Pick<DatasetColumnDTO, 'key' | 'name' | 'fieldType' | 'required' | 'options' | 'validationRules'>[],
  existingRecords: { id?: number; data: Record<string, unknown> }[] = [],
  currentRecordId?: number,
  numericStatsMap: Record<string, { mean: number; stdDev: number }> = {},
): QualityIssue[] {
  const issues: QualityIssue[] = [];

  for (const col of columns) {
    const val = data[col.key];
    const isEmpty =
      val === undefined ||
      val === null ||
      (typeof val === 'string' && val.trim() === '');

    if (col.required && isEmpty) {
      issues.push({
        field: col.key,
        severity: 'error',
        type: 'missing',
        message: `${col.name} is required and currently missing.`,
        suggestedValue: col.fieldType === 'checkbox' ? false : null,
      });
      continue;
    }

    if (isEmpty) continue;

    if (col.fieldType === 'number' || col.fieldType === 'currency' || col.fieldType === 'percentage') {
      const num = parseNumericValue(val);
      if (num === null) {
        issues.push({
          field: col.key,
          severity: 'error',
          type: 'invalid_type',
          message: `${col.name} expects a numeric value (got "${String(val)}").`,
        });
      } else {
        if (typeof val === 'string' && /[$,%\s]/.test(val)) {
          issues.push({
            field: col.key,
            severity: 'warning',
            type: 'format',
            message: `${col.name} contains formatting symbols; normalize to ${num}.`,
            suggestedValue: num,
          });
        }
        const rules = col.validationRules || {};
        if (rules.min !== undefined && num < rules.min) {
          issues.push({
            field: col.key,
            severity: 'error',
            type: 'outlier',
            message: `${col.name} (${num}) is below minimum ${rules.min}.`,
          });
        }
        if (rules.max !== undefined && num > rules.max) {
          issues.push({
            field: col.key,
            severity: 'error',
            type: 'outlier',
            message: `${col.name} (${num}) exceeds maximum ${rules.max}.`,
          });
        }
        const stat = numericStatsMap[col.key];
        if (stat && stat.stdDev > 0 && Math.abs(num - stat.mean) / stat.stdDev > 2.6) {
          issues.push({
            field: col.key,
            severity: 'warning',
            type: 'outlier',
            message: `${col.name} (${num}) is a statistical outlier (>2.6σ from mean ${stat.mean.toFixed(1)}).`,
          });
        }
      }
    } else if (col.fieldType === 'date') {
      const rawStr = String(val).trim();
      const norm = normalizeDateString(rawStr);
      if (!norm) {
        issues.push({
          field: col.key,
          severity: 'error',
          type: 'invalid_type',
          message: `${col.name} ("${rawStr}") is not a recognizable date.`,
        });
      } else if (norm !== rawStr) {
        issues.push({
          field: col.key,
          severity: 'warning',
          type: 'format',
          message: `${col.name} uses non-standard date format "${rawStr}".`,
          suggestedValue: norm,
        });
      }
    } else if (col.fieldType === 'email') {
      const rawStr = String(val).trim();
      if (!EMAIL_RE.test(rawStr)) {
        issues.push({
          field: col.key,
          severity: 'error',
          type: 'invalid_type',
          message: `${col.name} ("${rawStr}") is not a valid email address.`,
        });
      } else if (rawStr !== rawStr.toLowerCase() || rawStr !== String(val)) {
        issues.push({
          field: col.key,
          severity: 'warning',
          type: 'format',
          message: `${col.name} should be trimmed and lowercased.`,
          suggestedValue: rawStr.toLowerCase(),
        });
      }
    } else if (col.fieldType === 'phone') {
      const rawStr = String(val).trim();
      if (!PHONE_RE.test(rawStr)) {
        issues.push({
          field: col.key,
          severity: 'error',
          type: 'invalid_type',
          message: `${col.name} ("${rawStr}") is not a valid phone format.`,
        });
      }
    } else if (col.fieldType === 'dropdown' && Array.isArray(col.options) && col.options.length > 0) {
      const rawStr = String(val).trim();
      const exact = col.options.find((opt) => opt === rawStr);
      if (!exact) {
        const ciMatch = col.options.find((opt) => opt.toLowerCase() === rawStr.toLowerCase());
        if (ciMatch) {
          issues.push({
            field: col.key,
            severity: 'warning',
            type: 'format',
            message: `${col.name} has inconsistent casing ("${rawStr}" vs "${ciMatch}").`,
            suggestedValue: ciMatch,
          });
        } else {
          issues.push({
            field: col.key,
            severity: 'error',
            type: 'invalid_type',
            message: `${col.name} ("${rawStr}") is outside allowed options.`,
          });
        }
      }
    } else if (col.fieldType === 'text') {
      const rawStr = String(val);
      if (rawStr !== rawStr.trim() || /\s{2,}/.test(rawStr)) {
        issues.push({
          field: col.key,
          severity: 'warning',
          type: 'format',
          message: `${col.name} contains extra leading/trailing or repeated spaces.`,
          suggestedValue: rawStr.trim().replace(/\s{2,}/g, ' '),
        });
      }
    }
  }

  // Duplicate check across primary identifying columns
  const fingerprint = columns
    .slice(0, 3)
    .map((c) => String(data[c.key] ?? '').trim().toLowerCase())
    .join('|');

  if (fingerprint.replace(/\|/g, '') !== '') {
    const dup = existingRecords.find((r) => {
      if (currentRecordId !== undefined && r.id === currentRecordId) return false;
      const otherFp = columns
        .slice(0, 3)
        .map((c) => String(r.data[c.key] ?? '').trim().toLowerCase())
        .join('|');
      return otherFp === fingerprint;
    });
    if (dup) {
      issues.push({
        field: columns[0]?.key ?? 'record',
        severity: 'warning',
        type: 'duplicate',
        message: `Possible duplicate of existing record #${dup.id ?? 'entry'}.`,
      });
    }
  }

  return issues;
}

export function computeNumericStatsMap(
  records: { data: Record<string, unknown> }[],
  columns: Pick<DatasetColumnDTO, 'key' | 'fieldType'>[],
): Record<string, { mean: number; stdDev: number }> {
  const map: Record<string, { mean: number; stdDev: number }> = {};
  for (const col of columns) {
    if (!['number', 'currency', 'percentage'].includes(col.fieldType)) continue;
    const vals = records
      .map((r) => parseNumericValue(r.data[col.key]))
      .filter((v): v is number => v !== null);
    if (vals.length < 3) continue;
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / vals.length;
    map[col.key] = { mean, stdDev: Math.sqrt(variance) };
  }
  return map;
}

export function computeDatasetQualityScore(
  records: { qualityIssues: QualityIssue[] }[],
  columnCount: number,
): number {
  if (records.length === 0) return 100;
  const maxPoints = records.length * Math.max(columnCount, 1);
  let penalty = 0;
  for (const rec of records) {
    for (const issue of rec.qualityIssues || []) {
      penalty += issue.severity === 'error' ? 1.2 : 0.45;
    }
  }
  const score = Math.round(Math.max(0, Math.min(100, 100 - (penalty / maxPoints) * 100)));
  return score;
}

export function applySuggestedCleaning(
  data: Record<string, unknown>,
  issues: QualityIssue[],
): Record<string, unknown> {
  const cleaned = { ...data };
  for (const issue of issues) {
    if (issue.suggestedValue !== undefined && issue.suggestedValue !== null) {
      cleaned[issue.field] = issue.suggestedValue;
    }
  }
  return cleaned;
}

export function computeDescriptiveAnalytics(
  records: { id: number; data: Record<string, unknown>; status: string; submitterName: string; createdAt: string }[],
  columns: Pick<DatasetColumnDTO, 'key' | 'name' | 'fieldType'>[],
) {
  const numericSummaries: {
    key: string;
    name: string;
    count: number;
    mean: number;
    median: number;
    mode: number | null;
    min: number;
    max: number;
    sum: number;
    stdDev: number;
    growthRatePct: number | null;
    forecastNext: number | null;
  }[] = [];

  const categoricalSummaries: {
    key: string;
    name: string;
    uniqueCount: number;
    topCategories: { label: string; count: number; pct: number }[];
  }[] = [];

  const numericSeriesMap: Record<string, number[]> = {};

  for (const col of columns) {
    if (['number', 'currency', 'percentage'].includes(col.fieldType)) {
      const nums = records
        .map((r) => parseNumericValue(r.data[col.key]))
        .filter((v): v is number => v !== null);
      numericSeriesMap[col.key] = nums;
      if (nums.length === 0) continue;
      const sorted = [...nums].sort((a, b) => a - b);
      const sum = nums.reduce((a, b) => a + b, 0);
      const mean = sum / nums.length;
      const mid = Math.floor(sorted.length / 2);
      const median =
        sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

      const freq = new Map<number, number>();
      let mode: number | null = null;
      let maxFreq = 1;
      for (const n of nums) {
        const c = (freq.get(n) ?? 0) + 1;
        freq.set(n, c);
        if (c > maxFreq) {
          maxFreq = c;
          mode = n;
        }
      }

      const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / nums.length;
      const stdDev = Math.sqrt(variance);

      // Simple linear regression forecast on sequence index
      let forecastNext: number | null = null;
      let growthRatePct: number | null = null;
      if (nums.length >= 2) {
        const n = nums.length;
        let sumX = 0;
        let sumY = 0;
        let sumXY = 0;
        let sumXX = 0;
        for (let i = 0; i < n; i++) {
          sumX += i;
          sumY += nums[i];
          sumXY += i * nums[i];
          sumXX += i * i;
        }
        const denom = n * sumXX - sumX * sumX;
        if (denom !== 0) {
          const slope = (n * sumXY - sumX * sumY) / denom;
          const intercept = (sumY - slope * sumX) / n;
          forecastNext = Number((intercept + slope * n).toFixed(2));
        }
        if (nums[0] !== 0) {
          growthRatePct = Number((((nums[n - 1] - nums[0]) / Math.abs(nums[0])) * 100).toFixed(1));
        }
      }

      numericSummaries.push({
        key: col.key,
        name: col.name,
        count: nums.length,
        mean: Number(mean.toFixed(2)),
        median: Number(median.toFixed(2)),
        mode,
        min: sorted[0],
        max: sorted[sorted.length - 1],
        sum: Number(sum.toFixed(2)),
        stdDev: Number(stdDev.toFixed(2)),
        growthRatePct,
        forecastNext,
      });
    } else if (['dropdown', 'text', 'checkbox'].includes(col.fieldType)) {
      const counts = new Map<string, number>();
      for (const r of records) {
        const raw = r.data[col.key];
        if (raw === undefined || raw === null || String(raw).trim() === '') continue;
        const label = String(raw).trim();
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const total = Array.from(counts.values()).reduce((a, b) => a + b, 0) || 1;
      const topCategories = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({
          label,
          count,
          pct: Number(((count / total) * 100).toFixed(1)),
        }));
      if (topCategories.length > 0 && counts.size <= 30) {
        categoricalSummaries.push({
          key: col.key,
          name: col.name,
          uniqueCount: counts.size,
          topCategories,
        });
      }
    }
  }

  // Pairwise Pearson correlations between numeric columns
  const correlations: { colA: string; colB: string; r: number }[] = [];
  const numCols = numericSummaries.map((s) => s.key);
  for (let i = 0; i < numCols.length; i++) {
    for (let j = i + 1; j < numCols.length; j++) {
      const kA = numCols[i];
      const kB = numCols[j];
      const pairs = records
        .map((r) => [parseNumericValue(r.data[kA]), parseNumericValue(r.data[kB])] as const)
        .filter((p): p is readonly [number, number] => p[0] !== null && p[1] !== null);
      if (pairs.length < 3) continue;
      const meanA = pairs.reduce((s, p) => s + p[0], 0) / pairs.length;
      const meanB = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (const [a, b] of pairs) {
        const da = a - meanA;
        const db = b - meanB;
        num += da * db;
        denA += da * da;
        denB += db * db;
      }
      const denom = Math.sqrt(denA * denB);
      const r = denom === 0 ? 0 : Number((num / denom).toFixed(3));
      correlations.push({ colA: kA, colB: kB, r });
    }
  }

  // Contributor breakdown
  const contribMap = new Map<string, number>();
  for (const r of records) {
    const who = r.submitterName || 'Collaborator';
    contribMap.set(who, (contribMap.get(who) ?? 0) + 1);
  }
  const contributorCounts = Array.from(contribMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const totalCells = records.length * Math.max(columns.length, 1);
  let emptyCells = 0;
  for (const r of records) {
    for (const c of columns) {
      const v = r.data[c.key];
      if (v === undefined || v === null || String(v).trim() === '') emptyCells++;
    }
  }
  const completenessPct = totalCells === 0 ? 100 : Number((((totalCells - emptyCells) / totalCells) * 100).toFixed(1));

  return {
    recordCount: records.length,
    completenessPct,
    numericSummaries,
    categoricalSummaries,
    correlations,
    contributorCounts,
  };
}
