import type {
  KnowledgeArticle,
  KnowledgeBaseOverview,
  KnowledgeCategoryItem,
  KnowledgeDocumentDetail,
  KnowledgeDocumentSummary,
  KnowledgeSearchResult,
} from '../types/support.ts';
import { getAuthHeaders } from './workspaceAuth.ts';

export class KbApiError extends Error {
  status: number;
  document?: KnowledgeDocumentSummary;

  constructor(
    message: string,
    status: number,
    document?: KnowledgeDocumentSummary,
  ) {
    super(message);
    this.name = 'KbApiError';
    this.status = status;
    this.document = document;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    document?: KnowledgeDocumentSummary;
  };
  if (!res.ok) {
    throw new KbApiError(
      data.error || 'Request failed. Please try again.',
      res.status,
      data.document,
    );
  }
  return data;
}

export async function fetchKnowledgeOverview(): Promise<KnowledgeBaseOverview> {
  const res = await fetch('/api/kb/overview', {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<KnowledgeBaseOverview>(res);
}

export async function uploadKnowledgeDocument(
  file: File,
  category: string,
): Promise<{ document: KnowledgeDocumentSummary }> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('category', category);

  const res = await fetch('/api/kb/documents/upload', {
    method: 'POST',
    headers: { ...getAuthHeaders() },
    body: formData,
  });
  return parseJson<{ document: KnowledgeDocumentSummary }>(res);
}

export async function fetchDocumentDetail(
  id: string,
): Promise<{ document: KnowledgeDocumentDetail }> {
  const res = await fetch(`/api/kb/documents/${encodeURIComponent(id)}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<{ document: KnowledgeDocumentDetail }>(res);
}

export async function deleteKnowledgeDocument(id: string): Promise<void> {
  const res = await fetch(`/api/kb/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function createKnowledgeArticle(payload: {
  title: string;
  category: string;
  content: string;
}): Promise<{ article: KnowledgeArticle }> {
  const res = await fetch('/api/kb/articles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson<{ article: KnowledgeArticle }>(res);
}

export async function updateKnowledgeArticle(
  id: string,
  payload: {
    title: string;
    category: string;
    content: string;
  },
): Promise<{ article: KnowledgeArticle }> {
  const res = await fetch(`/api/kb/articles/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson<{ article: KnowledgeArticle }>(res);
}

export async function deleteKnowledgeArticle(id: string): Promise<void> {
  const res = await fetch(`/api/kb/articles/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function createKnowledgeCategory(
  name: string,
): Promise<{ category: KnowledgeCategoryItem }> {
  const res = await fetch('/api/kb/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ name }),
  });
  return parseJson<{ category: KnowledgeCategoryItem }>(res);
}

export async function deleteKnowledgeCategory(id: string): Promise<void> {
  const res = await fetch(`/api/kb/categories/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function searchKnowledge(
  query: string,
  category?: string,
): Promise<{ totalIndexedChunks: number; results: KnowledgeSearchResult[] }> {
  const res = await fetch('/api/kb/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify({ query, category }),
  });
  return parseJson<{ totalIndexedChunks: number; results: KnowledgeSearchResult[] }>(
    res,
  );
}
