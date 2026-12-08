import type {
  FullTicketDetailResponse,
  SupportTicket,
  TicketNote,
  TicketOverviewResponse,
  TicketPriority,
  TicketStatus,
  TranscriptEntry,
} from '../types/support.ts';
import { getAuthHeaders } from './workspaceAuth.ts';

export class TicketApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'TicketApiError';
    this.status = status;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new TicketApiError(
      data.error || 'Ticket request failed. Please try again.',
      res.status,
    );
  }
  return data;
}

export async function fetchTicketsOverview(filters?: {
  search?: string;
  status?: string;
  priority?: string;
  category?: string;
}): Promise<TicketOverviewResponse> {
  const params = new URLSearchParams();
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.status && filters.status !== 'all') {
    params.set('status', filters.status);
  }
  if (filters?.priority && filters.priority !== 'all') {
    params.set('priority', filters.priority);
  }
  if (filters?.category && filters.category !== 'all') {
    params.set('category', filters.category);
  }
  const qs = params.toString();
  const res = await fetch(`/api/tickets${qs ? `?${qs}` : ''}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<TicketOverviewResponse>(res);
}

export async function createSupportTicket(payload: {
  customerName: string;
  customerEmail: string;
  subject: string;
  category: string;
  description: string;
  priority?: TicketPriority;
  source?: 'chatbot' | 'admin';
  conversationId?: string;
  orderReference?: string;
  conversationSummary?: string;
  assignedAgent?: string;
  conversationTranscript?: TranscriptEntry[];
}): Promise<{ ticket: SupportTicket }> {
  const res = await fetch('/api/tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(payload),
  });
  return parseJson<{ ticket: SupportTicket }>(res);
}

export async function fetchTicketDetail(
  idOrNumber: string,
): Promise<FullTicketDetailResponse> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(idOrNumber)}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<FullTicketDetailResponse>(res);
}

export async function updateSupportTicket(
  idOrNumber: string,
  updates: {
    status?: TicketStatus;
    priority?: TicketPriority;
    category?: string;
    subject?: string;
    description?: string;
    assignedAgent?: string | null;
    changedBy?: string;
    reason?: string;
  },
): Promise<{ ticket: SupportTicket }> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(idOrNumber)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(updates),
  });
  return parseJson<{ ticket: SupportTicket }>(res);
}

export async function addSupportTicketNote(
  idOrNumber: string,
  payload: { authorName: string; content: string },
): Promise<{ note: TicketNote }> {
  const res = await fetch(
    `/api/tickets/${encodeURIComponent(idOrNumber)}/notes`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{ note: TicketNote }>(res);
}

export async function deleteSupportTicket(idOrNumber: string): Promise<void> {
  const res = await fetch(`/api/tickets/${encodeURIComponent(idOrNumber)}`, {
    method: 'DELETE',
    headers: { ...getAuthHeaders() },
  });
  await parseJson<{ ok: boolean }>(res);
}
