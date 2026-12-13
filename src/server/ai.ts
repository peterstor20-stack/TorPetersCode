import { GoogleGenAI, Type } from '@google/genai';
import type { DatasetColumnDTO } from '../types/datasphere.ts';
import { computeDescriptiveAnalytics } from './quality.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in the server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface AiAnalysisResponse {
  answer: string;
  keyFindings: string[];
  cleaningRecommendations: string[];
  recommendedChart?: {
    title: string;
    chartType: 'bar' | 'line' | 'pie' | 'area' | 'scatter';
    xKey: string;
    yKey: string;
    aggregation: 'sum' | 'avg' | 'count';
  };
}

export async function analyzeDatasetWithGemini(params: {
  datasetName: string;
  datasetDescription: string;
  qualityScore: number;
  columns: Pick<DatasetColumnDTO, 'key' | 'name' | 'fieldType' | 'required'>[];
  records: {
    id: number;
    data: Record<string, unknown>;
    status: string;
    submitterName: string;
    qualityIssues: unknown[];
    createdAt: string;
  }[];
  question: string;
}): Promise<AiAnalysisResponse> {
  const { datasetName, datasetDescription, qualityScore, columns, records, question } = params;

  const stats = computeDescriptiveAnalytics(records, columns);
  const statusCounts = records.reduce<Record<string, number>>((acc, r) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});

  const flaggedRecords = records
    .filter((r) => Array.isArray(r.qualityIssues) && r.qualityIssues.length > 0)
    .slice(0, 12)
    .map((r) => ({ id: r.id, issues: r.qualityIssues, data: r.data }));

  const sampleRows = records.slice(0, 25).map((r) => ({
    id: r.id,
    status: r.status,
    submitter: r.submitterName,
    ...r.data,
  }));

  const contextPayload = {
    datasetName,
    datasetDescription,
    qualityScore,
    totalRecords: records.length,
    statusBreakdown: statusCounts,
    columns: columns.map((c) => ({ key: c.key, name: c.name, type: c.fieldType, required: c.required })),
    computedStatistics: stats,
    flaggedIssuesSample: flaggedRecords,
    sampleRows,
  };

  const ai = getAiClient();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Dataset Context (actual computed database metrics and records):\n${JSON.stringify(
      contextPayload,
      null,
      2,
    )}\n\nUser Question: ${question}`,
    config: {
      systemInstruction:
        'You are the DataSphere AI Data Analyst. Answer strictly using the actual computed statistics, column definitions, and sample records provided in the Dataset Context. Never invent metrics, rows, or trends not grounded in the provided JSON. Provide clear, plain-language explanations, concise bulleted key findings with exact numbers from computedStatistics, concrete data cleaning recommendations when issues exist, and a recommendedChart when a visualization fits (using exact column keys from columns).',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: {
            type: Type.STRING,
            description: 'Direct, well-structured analytical answer grounded in the provided metrics.',
          },
          keyFindings: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '3 to 5 concise quantitative findings citing actual figures.',
          },
          cleaningRecommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Actionable data quality improvements based on flaggedIssuesSample or completeness.',
          },
          recommendedChart: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              chartType: { type: Type.STRING },
              xKey: { type: Type.STRING },
              yKey: { type: Type.STRING },
              aggregation: { type: Type.STRING },
            },
          },
        },
        required: ['answer', 'keyFindings', 'cleaningRecommendations'],
      },
    },
  });

  const text = (response.text ?? '{}').trim();
  const parsed = JSON.parse(text) as AiAnalysisResponse;
  return parsed;
}
