import type {
  AgentAvailability,
  AgentPerformanceOverview,
  AgentRole,
  ConversationMessageRecord,
  CustomerEscalationResponse,
  EscalationDetailResponse,
  EscalationQueueOverview,
  EscalationQueueStatus,
  EscalationRecord,
  HandoverMode,
  SupportAgent,
  TicketNote,
  TicketPriority,
  TranscriptEntry,
} from '../types/support.ts';
import { getAuthHeaders } from './workspaceAuth.ts';

export class EscalationApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'EscalationApiError';
    this.status = status;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new EscalationApiError(
      data.error || 'Request failed. Please try again.',
      res.status,
    );
  }
  return data;
}

// --- Agents Management ---
export async function fetchAgents(filters?: {
  includeInactive?: boolean;
  includeTickets?: boolean;
  department?: string;
  availability?: string;
  search?: string;
}): Promise<{ agents: SupportAgent[]; departments: string[] }> {
  const params = new URLSearchParams();
  if (filters?.includeInactive === false) {
    params.set('includeInactive', 'false');
  }
  if (filters?.includeTickets) {
    params.set('includeTickets', 'true');
  }
  if (filters?.department && filters.department !== 'all') {
    params.set('department', filters.department);
  }
  if (filters?.availability && filters.availability !== 'all') {
    params.set('availability', filters.availability);
  }
  if (filters?.search?.trim()) {
    params.set('search', filters.search.trim());
  }
  const qs = params.toString();
  const res = await fetch(`/api/agents${qs ? `?${qs}` : ''}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<{ agents: SupportAgent[]; departments: string[] }>(res);
}

export async function createSupportAgent(payload: {
  name: string;
  email: string;
  department: string;
  role?: AgentRole;
  availability?: AgentAvailability;
  maxWorkload?: number;
}): Promise<{ agent: SupportAgent }> {
  const res = await fetch('/api/agents', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseJson<{ agent: SupportAgent }>(res);
}

export async function updateSupportAgent(
  idOrCode: string,
  updates: {
    name?: string;
    email?: string;
    department?: string;
    role?: AgentRole;
    availability?: AgentAvailability;
    isActive?: boolean;
    maxWorkload?: number;
  },
): Promise<{ agent: SupportAgent }> {
  const res = await fetch(`/api/agents/${encodeURIComponent(idOrCode)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(updates),
  });
  return parseJson<{ agent: SupportAgent }>(res);
}

export async function fetchAgentPerformance(filters?: {
  agentId?: string;
  dateFrom?: string;
  dateTo?: string;
}): Promise<AgentPerformanceOverview> {
  const params = new URLSearchParams();
  if (filters?.agentId && filters.agentId !== 'all') {
    params.set('agentId', filters.agentId);
  }
  if (filters?.dateFrom) {
    params.set('dateFrom', filters.dateFrom);
  }
  if (filters?.dateTo) {
    params.set('dateTo', filters.dateTo);
  }
  const qs = params.toString();
  const res = await fetch(`/api/agents/performance${qs ? `?${qs}` : ''}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<AgentPerformanceOverview>(res);
}

// --- Customer Escalation & Live Chat Sync ---
export async function requestCustomerEscalation(payload: {
  conversationId: string;
  customerName?: string;
  customerEmail?: string;
  issueSubject?: string;
  issueCategory?: string;
  priority?: TicketPriority;
  escalationReason?: string;
  orderReference?: string;
  messages: TranscriptEntry[];
  existingTicketIdOrNumber?: string;
}): Promise<CustomerEscalationResponse> {
  const res = await fetch('/api/escalations/request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseJson<CustomerEscalationResponse>(res);
}

export interface LiveConversationSnapshot {
  conversationId: string;
  handoverMode: HandoverMode;
  messages: ConversationMessageRecord[];
  escalation: Partial<EscalationRecord> | null;
  ticket?: {
    id: string;
    ticketNumber: string;
    subject: string;
    category: string;
    priority: TicketPriority;
    status: string;
    assignedAgent?: string;
    createdAt: string;
    updatedAt: string;
  } | null;
}

export async function fetchLiveConversation(
  conversationId: string,
): Promise<LiveConversationSnapshot> {
  const res = await fetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/live`,
    {
      headers: { ...getAuthHeaders() },
    },
  );
  return parseJson<LiveConversationSnapshot>(res);
}

export async function postLiveCustomerMessage(
  conversationId: string,
  payload: { content: string; customerName?: string },
): Promise<{
  message: ConversationMessageRecord;
  handoverMode: HandoverMode;
}> {
  const res = await fetch(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{
    message: ConversationMessageRecord;
    handoverMode: HandoverMode;
  }>(res);
}

// --- Escalation Queue & Live Handover Desk ---
export async function fetchEscalationsQueue(filters?: {
  status?: string;
  priority?: string;
  department?: string;
  assignedAgentId?: string;
  search?: string;
}): Promise<EscalationQueueOverview> {
  const params = new URLSearchParams();
  if (filters?.status && filters.status !== 'all') {
    params.set('status', filters.status);
  }
  if (filters?.priority && filters.priority !== 'all') {
    params.set('priority', filters.priority);
  }
  if (filters?.department && filters.department !== 'all') {
    params.set('department', filters.department);
  }
  if (filters?.assignedAgentId && filters.assignedAgentId !== 'all') {
    params.set('assignedAgentId', filters.assignedAgentId);
  }
  if (filters?.search?.trim()) {
    params.set('search', filters.search.trim());
  }
  const qs = params.toString();
  const res = await fetch(`/api/escalations${qs ? `?${qs}` : ''}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<EscalationQueueOverview>(res);
}

export async function fetchEscalationDetail(
  idOrNumber: string,
): Promise<EscalationDetailResponse> {
  const res = await fetch(`/api/escalations/${encodeURIComponent(idOrNumber)}`, {
    headers: { ...getAuthHeaders() },
  });
  return parseJson<EscalationDetailResponse>(res);
}

export async function assignEscalationToAgent(
  idOrNumber: string,
  payload: { agentId: string | null; actorName?: string },
): Promise<EscalationDetailResponse> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/assign`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<EscalationDetailResponse>(res);
}

export async function autoAssignEscalation(
  idOrNumber: string,
): Promise<EscalationDetailResponse> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/auto-assign`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
    },
  );
  return parseJson<EscalationDetailResponse>(res);
}

export async function takeOverEscalationChat(
  idOrNumber: string,
  payload?: { agentId?: string; actorName?: string },
): Promise<EscalationDetailResponse> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/takeover`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload ?? {}),
    },
  );
  return parseJson<EscalationDetailResponse>(res);
}

export async function returnEscalationChatToAi(
  idOrNumber: string,
  payload?: { reason?: string },
): Promise<EscalationDetailResponse> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/return-to-ai`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload ?? {}),
    },
  );
  return parseJson<EscalationDetailResponse>(res);
}

export async function sendHumanAgentLiveReply(
  idOrNumber: string,
  payload: { content: string; senderName?: string },
): Promise<{
  message: ConversationMessageRecord;
  detail: EscalationDetailResponse;
}> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/reply`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{
    message: ConversationMessageRecord;
    detail: EscalationDetailResponse;
  }>(res);
}

export async function updateEscalationQueueStatus(
  idOrNumber: string,
  payload: { status: EscalationQueueStatus; resolutionDetails?: string },
): Promise<EscalationDetailResponse> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/status`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<EscalationDetailResponse>(res);
}

export async function addEscalationInternalNote(
  idOrNumber: string,
  payload: { content: string; authorName?: string },
): Promise<{ note: TicketNote }> {
  const res = await fetch(
    `/api/escalations/${encodeURIComponent(idOrNumber)}/notes`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
      },
      body: JSON.stringify(payload),
    },
  );
  return parseJson<{ note: TicketNote }>(res);
}
