import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import type { FieldType } from '../types/datasphere.ts';

export interface ParsedImportPreview {
  fileName: string;
  fileType: 'xlsx' | 'csv' | 'json';
  headers: string[];
  rows: Record<string, unknown>[];
  detectedTypes: Record<string, FieldType>;
}

export function detectColumnType(values: unknown[]): FieldType {
  const nonEmpty = values
    .map((v) => (v === null || v === undefined ? '' : String(v).trim()))
    .filter((v) => v !== '');

  if (nonEmpty.length === 0) return 'text';

  const emailHits = nonEmpty.filter((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)).length;
  if (emailHits / nonEmpty.length > 0.7) return 'email';

  const boolHits = nonEmpty.filter((v) => /^(true|false|yes|no)$/i.test(v)).length;
  if (boolHits / nonEmpty.length > 0.8) return 'checkbox';

  const pctHits = nonEmpty.filter((v) => /^-?\d+(\.\d+)?%$/.test(v)).length;
  if (pctHits / nonEmpty.length > 0.6) return 'percentage';

  const currencyHits = nonEmpty.filter((v) => /^\$[\d,.]+$/.test(v)).length;
  if (currencyHits / nonEmpty.length > 0.6) return 'currency';

  const numHits = nonEmpty.filter((v) => /^-?[\d,]+(\.\d+)?$/.test(v)).length;
  if (numHits / nonEmpty.length > 0.8) return 'number';

  const dateHits = nonEmpty.filter(
    (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(v),
  ).length;
  if (dateHits / nonEmpty.length > 0.7) return 'date';

  const uniqueCount = new Set(nonEmpty).size;
  if (nonEmpty.length >= 4 && uniqueCount <= 6) return 'dropdown';

  return 'text';
}

export async function parseUploadedFile(file: File): Promise<ParsedImportPreview> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'csv';

  if (ext === 'json') {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const arr: Record<string, unknown>[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.records)
        ? parsed.records
        : [parsed];
    const headers = Array.from(
      arr.reduce((set, row) => {
        Object.keys(row || {}).forEach((k) => set.add(k));
        return set;
      }, new Set<string>()),
    );
    const detectedTypes: Record<string, FieldType> = {};
    for (const h of headers) {
      detectedTypes[h] = detectColumnType(arr.slice(0, 30).map((r) => r?.[h]));
    }
    return {
      fileName: file.name,
      fileType: 'json',
      headers,
      rows: arr,
      detectedTypes,
    };
  }

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const detectedTypes: Record<string, FieldType> = {};
  for (const h of headers) {
    detectedTypes[h] = detectColumnType(rows.slice(0, 30).map((r) => r[h]));
  }

  return {
    fileName: file.name,
    fileType: ext === 'csv' ? 'csv' : 'xlsx',
    headers,
    rows,
    detectedTypes,
  };
}

export function exportRecordsToFile(
  fileName: string,
  format: 'xlsx' | 'csv',
  columns: { key: string; name: string }[],
  records: { id: number; status: string; submitterName: string; data: Record<string, unknown> }[],
) {
  const exportRows = records.map((r) => {
    const row: Record<string, unknown> = {
      Record_ID: r.id,
      Status: r.status,
      Contributor: r.submitterName,
    };
    for (const col of columns) {
      row[col.name] = r.data[col.key] ?? '';
    }
    return row;
  });

  const worksheet = XLSX.utils.json_to_sheet(exportRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'DataSphere Export');
  const safeName = fileName.replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(workbook, `${safeName}.${format}`, {
    bookType: format === 'csv' ? 'csv' : 'xlsx',
  });
}

export function exportReportToPdf(report: {
  title: string;
  reportType: string;
  summary: string;
  createdAt: string;
  highlights?: string[];
}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(report.title, 48, y, { maxWidth: 500 });
  y += 28;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `DataSphere Report · Type: ${report.reportType} · Generated ${new Date(report.createdAt).toLocaleDateString()}`,
    48,
    y,
  );
  y += 26;

  doc.setDrawColor(226, 232, 240);
  doc.line(48, y, 548, y);
  y += 24;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('Executive Summary', 48, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(51, 65, 85);
  const summaryLines = doc.splitTextToSize(report.summary, 496);
  doc.text(summaryLines, 48, y);
  y += summaryLines.length * 16 + 20;

  if (report.highlights && report.highlights.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('Key Analytical Highlights', 48, y);
    y += 18;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.5);
    doc.setTextColor(51, 65, 85);
    for (const item of report.highlights) {
      const lines = doc.splitTextToSize(`• ${item}`, 488);
      doc.text(lines, 56, y);
      y += lines.length * 15 + 6;
    }
  }

  doc.save(`${report.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
}

// Offline entry synchronization queue
const OFFLINE_QUEUE_KEY = 'datasphere_offline_queue_v1';

export interface OfflineEntry {
  id: string;
  datasetId: number;
  data: Record<string, unknown>;
  notes?: string;
  createdAt: string;
}

export function getOfflineQueue(): OfflineEntry[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineEntry(entry: Omit<OfflineEntry, 'id' | 'createdAt'>) {
  const queue = getOfflineQueue();
  queue.push({
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  });
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export function clearOfflineQueueIds(ids: string[]) {
  const idSet = new Set(ids);
  const remaining = getOfflineQueue().filter((item) => !idSet.has(item.id));
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
}
