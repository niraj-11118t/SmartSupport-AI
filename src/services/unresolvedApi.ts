import type {
  AdminNotification,
  FollowUpStatus,
  ResolutionTargets,
  SupportTicket,
  TicketFollowUp,
  TicketFollowUpMessage,
  TicketPriority,
  UnresolvedOverviewResponse,
} from '../types/support.ts';
import { getAuthHeaders } from './workspaceAuth.ts';

export class UnresolvedApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'UnresolvedApiError';
    this.status = status;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new UnresolvedApiError(
      data.error || 'Request failed. Please try again.',
      res.status,
    );
  }
  return data;
}

export interface UnresolvedFilters {
  search?: string;
  priority?: string;
  category?: string;
  status?: string;
  assignedAgent?: string;
  overdue?: string;
  createdDate?: string;
  followUpDate?: string;
  summaryCard?: string;
  sort?: string;
}

export async function fetchUnresolvedOverview(
  filters?: UnresolvedFilters,
): Promise<UnresolvedOverviewResponse> {
  const params = new URLSearchParams();
  if (filters) {
    for (const [key, val] of Object.entries(filters)) {
      if (typeof val === 'string' && val.trim() && val !== 'all') {
        params.set(key, val.trim());
      }
    }
  }
  const qs = params.toString();
  const res = await fetch(`/api/unresolved/overview${qs ? `?${qs}` : ''}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<UnresolvedOverviewResponse>(res);
}

export async function saveResolutionTargets(
  targets: Partial<Record<TicketPriority, number>>,
): Promise<{ targets: ResolutionTargets }> {
  const res = await fetch('/api/unresolved/targets', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
    body: JSON.stringify(targets),
  });
  return parseJson<{ targets: ResolutionTargets }>(res);
}

export async function scheduleTicketFollowUp(
  ticketIdOrNumber: string,
  payload: {
    scheduledFor: string;
    note: string;
    createdBy?: string;
  },
): Promise<{ followUp: TicketFollowUp }> {
  const res = await fetch(
    `/api/tickets/${encodeURIComponent(ticketIdOrNumber)}/followups`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{ followUp: TicketFollowUp }>(res);
}

export async function updateFollowUpReminderStatus(
  followUpId: string,
  status: FollowUpStatus,
  noteAppend?: string,
): Promise<{ followUp: TicketFollowUp }> {
  const res = await fetch(
    `/api/unresolved/followups/${encodeURIComponent(followUpId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ status, noteAppend }),
    },
  );
  return parseJson<{ followUp: TicketFollowUp }>(res);
}

export async function saveTicketFollowUpMessage(
  ticketIdOrNumber: string,
  payload: {
    subject: string;
    body: string;
    createdBy?: string;
    addToTranscript?: boolean;
  },
): Promise<{
  message: TicketFollowUpMessage;
  emailServiceConfigured: boolean;
}> {
  const res = await fetch(
    `/api/tickets/${encodeURIComponent(ticketIdOrNumber)}/followup-messages`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{
    message: TicketFollowUpMessage;
    emailServiceConfigured: boolean;
  }>(res);
}

export async function escalateSupportTicket(
  ticketIdOrNumber: string,
  payload: {
    reason: string;
    approvedBy?: string;
    actionType?: 'approved' | 'manual';
  },
): Promise<{ ticket: SupportTicket }> {
  const res = await fetch(
    `/api/tickets/${encodeURIComponent(ticketIdOrNumber)}/escalate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{ ticket: SupportTicket }>(res);
}

export async function assignSupportTicketAgent(
  ticketIdOrNumber: string,
  payload: {
    assignedAgent: string;
    changedBy?: string;
  },
): Promise<{ ticket: SupportTicket }> {
  const res = await fetch(
    `/api/tickets/${encodeURIComponent(ticketIdOrNumber)}/assign`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{ ticket: SupportTicket }>(res);
}

export async function reopenSupportTicket(
  ticketIdOrNumber: string,
  payload?: {
    reason?: string;
    changedBy?: string;
  },
): Promise<{ ticket: SupportTicket }> {
  const res = await fetch(
    `/api/tickets/${encodeURIComponent(ticketIdOrNumber)}/reopen`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(payload ?? {}),
    },
  );
  return parseJson<{ ticket: SupportTicket }>(res);
}

export async function fetchNotifications(onlyUnread = false): Promise<{
  notifications: AdminNotification[];
  unreadCount: number;
}> {
  const res = await fetch(
    `/api/notifications${onlyUnread ? '?unread=true' : ''}`,
    {
      headers: { ...getAuthHeaders() },
    },
  );
  return parseJson<{
    notifications: AdminNotification[];
    unreadCount: number;
  }>(res);
}

export async function markNotificationAsRead(id: string): Promise<void> {
  const res = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    headers: { ...getAuthHeaders() },
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function markAllNotificationsAsRead(): Promise<void> {
  const res = await fetch('/api/notifications/read-all', {
    method: 'POST',
    headers: { ...getAuthHeaders() },
  });
  await parseJson<{ ok: boolean }>(res);
}
