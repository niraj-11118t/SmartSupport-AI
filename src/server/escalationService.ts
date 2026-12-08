import { getKnowledgeDb } from './kbDatabase.ts';
import { searchKnowledgeBase } from './kbSearch.ts';
import {
  findBestAvailableAgent,
  getAgentById,
  listAgents,
  mapCategoryToDepartment,
} from './agentService.ts';
import {
  createAdminNotification,
  createId,
  createTicket,
  findTicketByConversationId,
  findTicketByIdOrNumber,
  isValidCustomerEmail,
  listTicketNotes,
  recordStatusHistory,
  updateTicket,
} from './ticketDatabase.ts';
import type {
  ConversationMessageRecord,
  ConversationSenderType,
  CustomerEscalationResponse,
  EscalationDetailResponse,
  EscalationQueueOverview,
  EscalationQueueStatus,
  EscalationRecord,
  EscalationTimelineEvent,
  HandoverMode,
  KbReferenceSnippet,
  SupportTicket,
  TicketPriority,
  TicketStatus,
  TranscriptEntry,
} from '../types/support.ts';

export const VALID_ESCALATION_QUEUE_STATUSES: readonly EscalationQueueStatus[] = [
  'waiting_for_agent',
  'assigned',
  'in_progress',
  'waiting_customer',
  'resolved',
  'closed',
];

export type RealtimeBroadcastFn = (event: {
  type:
    | 'conversation:message'
    | 'escalation:created'
    | 'escalation:updated'
    | 'handover:changed';
  conversationId: string;
  escalationId?: string;
  assignedAgentId?: string;
  payload: Record<string, unknown>;
}) => void;

let broadcastListener: RealtimeBroadcastFn | null = null;

export function registerRealtimeBroadcaster(fn: RealtimeBroadcastFn): void {
  broadcastListener = fn;
}

function emitRealtime(event: Parameters<RealtimeBroadcastFn>[0]): void {
  if (broadcastListener) {
    try {
      broadcastListener(event);
    } catch (err) {
      console.warn('[escalationService] realtime broadcast error:', err);
    }
  }
}

function generateUniqueEscalationNumber(): string {
  const db = getKnowledgeDb();
  const year = new Date().getUTCFullYear();
  const prefix = `ESC-${year}-`;
  const rows = db
    .prepare(
      'SELECT escalation_number AS num FROM escalations WHERE escalation_number LIKE ?',
    )
    .all(`${prefix}%`) as Array<{ num: string }>;

  let maxSeq = 0;
  for (const r of rows) {
    const suffix = r.num.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface EscalationDbRow {
  id: string;
  escalationNumber: string;
  ticketId: string;
  ticketNumber: string;
  conversationId: string;
  customerName: string;
  customerEmail: string;
  issueSubject: string;
  issueCategory: string;
  department: string;
  priority: TicketPriority;
  escalationReason: string;
  aiSummary: string;
  troubleshootingSteps: string;
  kbReferences: string;
  originalAiTranscript: string;
  status: EscalationQueueStatus;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  assignedAt: string | null;
  takenOverAt: string | null;
  firstAgentResponseAt: string | null;
  resolutionDetails: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  handoverMode: HandoverMode | null;
  ticketStatus: TicketStatus | null;
  orderReference: string | null;
}

const ESCALATION_SELECT_SQL = `
  SELECT
    e.id,
    e.escalation_number AS escalationNumber,
    e.ticket_id AS ticketId,
    e.ticket_number AS ticketNumber,
    e.conversation_id AS conversationId,
    e.customer_name AS customerName,
    e.customer_email AS customerEmail,
    e.issue_subject AS issueSubject,
    e.issue_category AS issueCategory,
    e.department,
    e.priority,
    e.escalation_reason AS escalationReason,
    e.ai_summary AS aiSummary,
    e.troubleshooting_steps AS troubleshootingSteps,
    e.kb_references AS kbReferences,
    e.original_ai_transcript AS originalAiTranscript,
    e.status,
    e.assigned_agent_id AS assignedAgentId,
    e.assigned_agent_name AS assignedAgentName,
    e.assigned_at AS assignedAt,
    e.taken_over_at AS takenOverAt,
    e.first_agent_response_at AS firstAgentResponseAt,
    e.resolution_details AS resolutionDetails,
    e.resolved_by AS resolvedBy,
    e.resolved_at AS resolvedAt,
    e.closed_at AS closedAt,
    e.created_at AS createdAt,
    e.updated_at AS updatedAt,
    COALESCE(c.handover_mode, 'ai') AS handoverMode,
    t.status AS ticketStatus,
    t.order_reference AS orderReference
  FROM escalations e
  LEFT JOIN conversations c ON c.conversation_id = e.conversation_id
  LEFT JOIN support_tickets t ON t.id = e.ticket_id
`;

function mapEscalationRow(row: EscalationDbRow): EscalationRecord {
  return {
    id: row.id,
    escalationNumber: row.escalationNumber,
    ticketId: row.ticketId,
    ticketNumber: row.ticketNumber,
    conversationId: row.conversationId,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    issueSubject: row.issueSubject,
    issueCategory: row.issueCategory,
    department: row.department,
    priority: row.priority,
    escalationReason: row.escalationReason,
    aiSummary: row.aiSummary,
    troubleshootingSteps: safeJsonParse<string[]>(row.troubleshootingSteps, []),
    kbReferences: safeJsonParse<KbReferenceSnippet[]>(row.kbReferences, []),
    originalAiTranscript: safeJsonParse<TranscriptEntry[]>(
      row.originalAiTranscript,
      [],
    ),
    status: VALID_ESCALATION_QUEUE_STATUSES.includes(row.status)
      ? row.status
      : 'waiting_for_agent',
    handoverMode:
      row.handoverMode === 'human_active' || row.handoverMode === 'waiting_human'
        ? row.handoverMode
        : 'ai',
    assignedAgentId: row.assignedAgentId || undefined,
    assignedAgentName: row.assignedAgentName || undefined,
    assignedAt: row.assignedAt || undefined,
    takenOverAt: row.takenOverAt || undefined,
    firstAgentResponseAt: row.firstAgentResponseAt || undefined,
    resolutionDetails: row.resolutionDetails || undefined,
    resolvedBy: row.resolvedBy || undefined,
    resolvedAt: row.resolvedAt || undefined,
    closedAt: row.closedAt || undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ticketStatus: row.ticketStatus || undefined,
    orderReference: row.orderReference || undefined,
  };
}

export function findEscalationByIdOrNumber(
  idOrNumber: string,
): EscalationRecord | null {
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      ${ESCALATION_SELECT_SQL}
      WHERE e.id = ? OR LOWER(e.escalation_number) = LOWER(?)
      LIMIT 1
      `,
    )
    .get(idOrNumber.trim(), idOrNumber.trim()) as EscalationDbRow | undefined;
  return row ? mapEscalationRow(row) : null;
}

export function findActiveEscalationByConversation(
  conversationId: string,
): EscalationRecord | null {
  if (!conversationId.trim()) return null;
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      ${ESCALATION_SELECT_SQL}
      WHERE e.conversation_id = ?
      ORDER BY
        CASE WHEN e.status NOT IN ('resolved', 'closed') THEN 0 ELSE 1 END,
        e.created_at DESC
      LIMIT 1
      `,
    )
    .get(conversationId.trim()) as EscalationDbRow | undefined;
  return row ? mapEscalationRow(row) : null;
}

export function getConversationHandoverState(conversationId: string): {
  conversationId: string;
  handoverMode: HandoverMode;
  activeEscalationId?: string;
  assignedAgentId?: string;
  ticketId?: string;
} {
  if (!conversationId.trim()) {
    return { conversationId: '', handoverMode: 'ai' };
  }
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      SELECT
        conversation_id AS conversationId,
        handover_mode AS handoverMode,
        active_escalation_id AS activeEscalationId,
        assigned_agent_id AS assignedAgentId,
        ticket_id AS ticketId
      FROM conversations
      WHERE conversation_id = ?
      `,
    )
    .get(conversationId.trim()) as
    | {
        conversationId: string;
        handoverMode: HandoverMode;
        activeEscalationId: string | null;
        assignedAgentId: string | null;
        ticketId: string | null;
      }
    | undefined;

  if (!row) {
    return { conversationId: conversationId.trim(), handoverMode: 'ai' };
  }
  return {
    conversationId: row.conversationId,
    handoverMode:
      row.handoverMode === 'human_active' || row.handoverMode === 'waiting_human'
        ? row.handoverMode
        : 'ai',
    activeEscalationId: row.activeEscalationId || undefined,
    assignedAgentId: row.assignedAgentId || undefined,
    ticketId: row.ticketId || undefined,
  };
}

function upsertConversationState(input: {
  conversationId: string;
  handoverMode: HandoverMode;
  activeEscalationId?: string | null;
  assignedAgentId?: string | null;
  ticketId?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
}): void {
  const db = getKnowledgeDb();
  const now = new Date().toISOString();
  db.prepare(
    `
    INSERT INTO conversations (
      conversation_id, handover_mode, active_escalation_id,
      assigned_agent_id, ticket_id, customer_name, customer_email, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(conversation_id) DO UPDATE SET
      handover_mode = excluded.handover_mode,
      active_escalation_id = COALESCE(excluded.active_escalation_id, conversations.active_escalation_id),
      assigned_agent_id = CASE
        WHEN excluded.assigned_agent_id IS NULL THEN NULL
        ELSE excluded.assigned_agent_id
      END,
      ticket_id = COALESCE(excluded.ticket_id, conversations.ticket_id),
      customer_name = COALESCE(excluded.customer_name, conversations.customer_name),
      customer_email = COALESCE(excluded.customer_email, conversations.customer_email),
      updated_at = excluded.updated_at
    `,
  ).run(
    input.conversationId,
    input.handoverMode,
    input.activeEscalationId ?? null,
    input.assignedAgentId ?? null,
    input.ticketId ?? null,
    input.customerName ?? null,
    input.customerEmail ?? null,
    now,
  );
}

export function recordEscalationTimeline(params: {
  escalationId: string;
  ticketId: string;
  eventType: string;
  actorType: 'customer' | 'ai' | 'agent' | 'admin' | 'system';
  actorName: string;
  previousValue?: string;
  newValue?: string;
  details?: string;
}): EscalationTimelineEvent {
  const db = getKnowledgeDb();
  const id = createId('escev');
  const now = new Date().toISOString();
  db.prepare(
    `
    INSERT INTO escalation_timeline_events (
      id, escalation_id, ticket_id, event_type, actor_type, actor_name,
      previous_value, new_value, details, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    id,
    params.escalationId,
    params.ticketId,
    params.eventType,
    params.actorType,
    params.actorName.trim() || 'System',
    params.previousValue ?? null,
    params.newValue ?? null,
    params.details ?? null,
    now,
  );
  return {
    id,
    escalationId: params.escalationId,
    ticketId: params.ticketId,
    eventType: params.eventType,
    actorType: params.actorType,
    actorName: params.actorName.trim() || 'System',
    previousValue: params.previousValue,
    newValue: params.newValue,
    details: params.details,
    createdAt: now,
  };
}

export function listEscalationTimeline(
  escalationId: string,
): EscalationTimelineEvent[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        escalation_id AS escalationId,
        ticket_id AS ticketId,
        event_type AS eventType,
        actor_type AS actorType,
        actor_name AS actorName,
        previous_value AS previousValue,
        new_value AS newValue,
        details,
        created_at AS createdAt
      FROM escalation_timeline_events
      WHERE escalation_id = ?
      ORDER BY created_at ASC
      `,
    )
    .all(escalationId) as Array<{
    id: string;
    escalationId: string;
    ticketId: string;
    eventType: string;
    actorType: 'customer' | 'ai' | 'agent' | 'admin' | 'system';
    actorName: string;
    previousValue: string | null;
    newValue: string | null;
    details: string | null;
    createdAt: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    escalationId: r.escalationId,
    ticketId: r.ticketId,
    eventType: r.eventType,
    actorType: r.actorType,
    actorName: r.actorName,
    previousValue: r.previousValue || undefined,
    newValue: r.newValue || undefined,
    details: r.details || undefined,
    createdAt: r.createdAt,
  }));
}

export function listConversationMessages(
  conversationId: string,
): ConversationMessageRecord[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        conversation_id AS conversationId,
        ticket_id AS ticketId,
        escalation_id AS escalationId,
        sender_type AS senderType,
        sender_id AS senderId,
        sender_name AS senderName,
        content,
        created_at AS createdAt
      FROM conversation_messages
      WHERE conversation_id = ?
      ORDER BY created_at ASC
      `,
    )
    .all(conversationId.trim()) as Array<{
    id: string;
    conversationId: string;
    ticketId: string | null;
    escalationId: string | null;
    senderType: ConversationSenderType;
    senderId: string | null;
    senderName: string;
    content: string;
    createdAt: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    conversationId: r.conversationId,
    ticketId: r.ticketId || undefined,
    escalationId: r.escalationId || undefined,
    senderType: r.senderType,
    senderId: r.senderId || undefined,
    senderName: r.senderName,
    content: r.content,
    createdAt: r.createdAt,
  }));
}

export function appendConversationMessage(input: {
  conversationId: string;
  ticketId?: string;
  escalationId?: string;
  senderType: ConversationSenderType;
  senderId?: string;
  senderName: string;
  content: string;
  createdAt?: string;
}): ConversationMessageRecord {
  const db = getKnowledgeDb();
  const id = createId('cmsg');
  const createdAt =
    input.createdAt && !Number.isNaN(Date.parse(input.createdAt))
      ? new Date(input.createdAt).toISOString()
      : new Date().toISOString();
  const content = input.content.trim().slice(0, 5000);
  if (!content) {
    throw new Error('Message content cannot be empty.');
  }

  db.prepare(
    `
    INSERT INTO conversation_messages (
      id, conversation_id, ticket_id, escalation_id,
      sender_type, sender_id, sender_name, content, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    id,
    input.conversationId.trim(),
    input.ticketId ?? null,
    input.escalationId ?? null,
    input.senderType,
    input.senderId ?? null,
    input.senderName.trim().slice(0, 100) || 'Support',
    content,
    createdAt,
  );

  // Sync public conversation_transcript on the linked ticket
  if (input.ticketId) {
    const allMsgs = listConversationMessages(input.conversationId);
    const transcript: TranscriptEntry[] = allMsgs.map((m) => ({
      role: m.senderType === 'customer' ? 'user' : 'assistant',
      content: m.content,
      timestamp: m.createdAt,
    }));
    db.prepare(
      `
      UPDATE support_tickets
      SET
        conversation_transcript = ?,
        last_customer_reply_at = CASE WHEN ? = 'customer' THEN ? ELSE last_customer_reply_at END,
        updated_at = ?
      WHERE id = ?
      `,
    ).run(
      JSON.stringify(transcript.slice(-80)),
      input.senderType,
      createdAt,
      createdAt,
      input.ticketId,
    );
  }

  const record: ConversationMessageRecord = {
    id,
    conversationId: input.conversationId.trim(),
    ticketId: input.ticketId,
    escalationId: input.escalationId,
    senderType: input.senderType,
    senderId: input.senderId,
    senderName: input.senderName.trim().slice(0, 100) || 'Support',
    content,
    createdAt,
  };

  return record;
}

export function seedConversationHistoryIfNeeded(input: {
  conversationId: string;
  ticketId?: string;
  escalationId?: string;
  customerName: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string; timestamp?: string }>;
}): void {
  const existing = listConversationMessages(input.conversationId);
  if (existing.length > 0) {
    // Backfill ticket_id / escalation_id on existing rows if newly linked
    const db = getKnowledgeDb();
    db.prepare(
      `
      UPDATE conversation_messages
      SET
        ticket_id = COALESCE(ticket_id, ?),
        escalation_id = COALESCE(escalation_id, ?)
      WHERE conversation_id = ?
      `,
    ).run(input.ticketId ?? null, input.escalationId ?? null, input.conversationId);
    return;
  }

  const baseTime = Date.now() - Math.max(1, input.messages.length) * 1000;
  input.messages.forEach((m, idx) => {
    const content = m.content.trim();
    if (!content) return;
    const ts =
      m.timestamp && !Number.isNaN(Date.parse(m.timestamp))
        ? m.timestamp
        : new Date(baseTime + idx * 1000).toISOString();
    appendConversationMessage({
      conversationId: input.conversationId,
      ticketId: input.ticketId,
      escalationId: input.escalationId,
      senderType: m.role === 'user' ? 'customer' : 'ai',
      senderName: m.role === 'user' ? input.customerName || 'Customer' : 'Clara AI',
      content,
      createdAt: ts,
    });
  });
}

function buildTroubleshootingStepsFromTranscript(
  messages: TranscriptEntry[],
): string[] {
  const steps: string[] = [];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const cleaned = m.content.replace(/\s+/g, ' ').trim();
      if (
        cleaned.length > 20 &&
        !cleaned.startsWith('Hello! Welcome to Customer Support.')
      ) {
        steps.push(cleaned.slice(0, 220));
      }
    }
  }
  return steps.slice(-4);
}

function buildDeterministicSummary(params: {
  customerName: string;
  category: string;
  reason: string;
  messages: TranscriptEntry[];
}): string {
  const customerMsgs = params.messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content.trim())
    .filter(Boolean);
  const issueText = customerMsgs.slice(-3).join(' | ').slice(0, 320);
  return `${params.customerName} requested human support for ${params.category}. Reason: ${params.reason}. Customer context: ${issueText || 'See conversation history.'}`;
}

export async function createCustomerEscalationRequest(input: {
  conversationId: string;
  customerName?: string;
  customerEmail?: string;
  issueSubject?: string;
  issueCategory?: string;
  priority?: TicketPriority;
  escalationReason?: string;
  aiSummary?: string;
  orderReference?: string;
  messages: TranscriptEntry[];
  existingTicketIdOrNumber?: string;
}): Promise<CustomerEscalationResponse> {
  const db = getKnowledgeDb();
  const conversationId = input.conversationId.trim();
  if (!conversationId) {
    throw new Error('Conversation ID is required to create an escalation.');
  }

  // Retrieve existing linked ticket by ID/number or conversationId (avoid duplicate tickets)
  let ticket: SupportTicket | null = null;
  if (input.existingTicketIdOrNumber) {
    ticket = findTicketByIdOrNumber(input.existingTicketIdOrNumber);
  }
  if (!ticket) {
    ticket = findTicketByConversationId(conversationId);
  }

  const customerName =
    (input.customerName || ticket?.customerName || '').trim().slice(0, 120);
  const customerEmail = (input.customerEmail || ticket?.customerEmail || '')
    .trim()
    .toLowerCase()
    .slice(0, 180);

  if (!customerName) {
    throw new Error('Please provide your full name before escalating to a human agent.');
  }
  if (!isValidCustomerEmail(customerEmail)) {
    throw new Error('Please provide a valid email address so an agent can assist you.');
  }

  const issueCategory = (
    input.issueCategory ||
    ticket?.category ||
    'Human Escalation'
  )
    .trim()
    .slice(0, 80);

  const escalationReason = (
    input.escalationReason ||
    'Customer requested human support representative.'
  )
    .trim()
    .slice(0, 500);

  const priority: TicketPriority =
    input.priority ||
    ticket?.priority ||
    (issueCategory.toLowerCase().includes('payment') ||
    issueCategory.toLowerCase().includes('account')
      ? 'high'
      : 'medium');

  const userTexts = input.messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content.trim())
    .filter(Boolean);

  const issueSubject = (
    input.issueSubject ||
    ticket?.subject ||
    (userTexts[0] ? userTexts[0].slice(0, 110) : `${issueCategory} Support Escalation`)
  )
    .trim()
    .slice(0, 200);

  const aiSummary =
    input.aiSummary?.trim() ||
    ticket?.conversationSummary ||
    buildDeterministicSummary({
      customerName,
      category: issueCategory,
      reason: escalationReason,
      messages: input.messages,
    });

  // Search KB for relevant references for the human agent
  const queryText = userTexts.slice(-2).join(' ') || issueSubject;
  const kbResult = await searchKnowledgeBase(queryText, { topK: 3 }).catch(() => ({
    totalIndexedChunks: 0,
    results: [],
  }));
  const kbReferences: KbReferenceSnippet[] = kbResult.results.map((r) => ({
    title: r.sourceTitle,
    category: r.category,
    excerpt: r.content.slice(0, 280),
  }));

  const troubleshootingSteps = buildTroubleshootingStepsFromTranscript(
    input.messages,
  );

  // Create ticket only if none exists yet for this conversation
  if (!ticket) {
    const description =
      userTexts.join('\n').slice(0, 3500) ||
      `${issueSubject} — escalated to human support.`;
    ticket = createTicket({
      customerName,
      customerEmail,
      subject: issueSubject,
      category: issueCategory,
      description,
      priority,
      status: 'open',
      source: 'chatbot',
      conversationId,
      orderReference: input.orderReference,
      conversationSummary: aiSummary,
      conversationTranscript: input.messages,
      escalationRecommended: true,
      escalationReason,
    });
  }

  // Check if an active escalation already exists for this ticket/conversation
  const existingActive = findActiveEscalationByConversation(conversationId);
  if (
    existingActive &&
    existingActive.status !== 'resolved' &&
    existingActive.status !== 'closed'
  ) {
    seedConversationHistoryIfNeeded({
      conversationId,
      ticketId: ticket.id,
      escalationId: existingActive.id,
      customerName,
      messages: input.messages,
    });

    const handoverMode: HandoverMode =
      existingActive.takenOverAt ? 'human_active' : 'waiting_human';
    upsertConversationState({
      conversationId,
      handoverMode,
      activeEscalationId: existingActive.id,
      assignedAgentId: existingActive.assignedAgentId ?? null,
      ticketId: ticket.id,
      customerName,
      customerEmail,
    });

    const statusMsg = appendConversationMessage({
      conversationId,
      ticketId: ticket.id,
      escalationId: existingActive.id,
      senderType: 'system',
      senderName: 'ClaraDesk Support',
      content: existingActive.assignedAgentName
        ? `Your support request is already escalated under Ticket ID ${ticket.ticketNumber} and assigned to ${existingActive.assignedAgentName}. Please continue your conversation here.`
        : `Your request has been forwarded to our human support team.\n\nYour Ticket ID is ${ticket.ticketNumber}.\n\nA support representative will assist you as soon as possible.`,
    });

    const assignedAgentObj = existingActive.assignedAgentId
      ? getAgentById(existingActive.assignedAgentId)
      : null;

    return {
      escalation: existingActive,
      ticket,
      assignedAgent: assignedAgentObj
        ? {
            id: assignedAgentObj.id,
            name: assignedAgentObj.name,
            department: assignedAgentObj.department,
            availability: assignedAgentObj.availability,
          }
        : null,
      handoverMode,
      customerMessage: statusMsg,
    };
  }

  const department = mapCategoryToDepartment(issueCategory);
  const escalationId = createId('esc');
  const escalationNumber = generateUniqueEscalationNumber();
  const now = new Date().toISOString();

  // Attempt automatic intelligent agent assignment
  const bestAgent = findBestAvailableAgent({
    category: issueCategory,
    department,
    priority,
  });

  const initialStatus: EscalationQueueStatus = bestAgent
    ? 'assigned'
    : 'waiting_for_agent';
  const handoverMode: HandoverMode = 'waiting_human';

  db.prepare(
    `
    INSERT INTO escalations (
      id, escalation_number, ticket_id, ticket_number, conversation_id,
      customer_name, customer_email, issue_subject, issue_category, department,
      priority, escalation_reason, ai_summary, troubleshooting_steps, kb_references,
      original_ai_transcript, status, assigned_agent_id, assigned_agent_name,
      assigned_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    escalationId,
    escalationNumber,
    ticket.id,
    ticket.ticketNumber,
    conversationId,
    customerName,
    customerEmail,
    issueSubject,
    issueCategory,
    department,
    priority,
    escalationReason,
    aiSummary,
    JSON.stringify(troubleshootingSteps),
    JSON.stringify(kbReferences),
    JSON.stringify(input.messages.slice(-50)),
    initialStatus,
    bestAgent?.id ?? null,
    bestAgent?.name ?? null,
    bestAgent ? now : null,
    now,
    now,
  );

  // Sync support_tickets escalation status & assigned agent
  db.prepare(
    `
    UPDATE support_tickets
    SET
      is_escalated = 1,
      escalation_status = 'escalated',
      escalation_reason = ?,
      assigned_agent = COALESCE(?, assigned_agent),
      assigned_agent_id = COALESCE(?, assigned_agent_id),
      conversation_id = COALESCE(conversation_id, ?),
      conversation_summary = COALESCE(?, conversation_summary),
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    escalationReason,
    bestAgent?.name ?? null,
    bestAgent?.id ?? null,
    conversationId,
    aiSummary,
    now,
    ticket.id,
  );

  db.prepare(
    `
    INSERT INTO ticket_escalations (
      id, ticket_id, action_type, reason, triggered_by, approved_by, created_at
    ) VALUES (?, ?, 'manual', ?, ?, ?, ?)
    `,
  ).run(
    createId('esc'),
    ticket.id,
    escalationReason,
    customerName,
    bestAgent ? `Auto-Assigned (${bestAgent.name})` : 'Customer Escalation Queue',
    now,
  );

  // Seed conversation_messages with existing AI/customer history before appending notifications
  seedConversationHistoryIfNeeded({
    conversationId,
    ticketId: ticket.id,
    escalationId,
    customerName,
    messages: input.messages,
  });

  upsertConversationState({
    conversationId,
    handoverMode,
    activeEscalationId: escalationId,
    assignedAgentId: bestAgent?.id ?? null,
    ticketId: ticket.id,
    customerName,
    customerEmail,
  });

  recordEscalationTimeline({
    escalationId,
    ticketId: ticket.id,
    eventType: 'created',
    actorType: 'customer',
    actorName: customerName,
    newValue: 'waiting_for_agent',
    details: escalationReason,
  });

  const customerMessage = appendConversationMessage({
    conversationId,
    ticketId: ticket.id,
    escalationId,
    senderType: 'system',
    senderName: 'ClaraDesk Support',
    content: `Your request has been forwarded to our human support team.\n\nYour Ticket ID is ${ticket.ticketNumber}.\n\nA support representative will assist you as soon as possible.`,
  });

  let assignmentMessage: ConversationMessageRecord | undefined;

  if (bestAgent) {
    recordEscalationTimeline({
      escalationId,
      ticketId: ticket.id,
      eventType: 'assigned',
      actorType: 'system',
      actorName: 'Automatic Assignment Engine',
      previousValue: 'waiting_for_agent',
      newValue: 'assigned',
      details: `Automatically assigned to ${bestAgent.name} (${bestAgent.department}, ${bestAgent.role}).`,
    });

    assignmentMessage = appendConversationMessage({
      conversationId,
      ticketId: ticket.id,
      escalationId,
      senderType: 'system',
      senderName: 'ClaraDesk Support',
      content: `Your support request has been assigned to a support representative (${bestAgent.name}). Please continue your conversation here.`,
    });

    createAdminNotification({
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      notificationType: 'escalation_assigned',
      title: `Escalation ${escalationNumber} assigned to ${bestAgent.name}`,
      description: `${ticket.ticketNumber} ("${issueSubject}") was automatically routed to ${bestAgent.name} (${bestAgent.department}).`,
      dedupeKey: `esc_assigned:${escalationId}:${bestAgent.id}`,
    });
  } else {
    createAdminNotification({
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      notificationType: 'escalation_waiting',
      title: `Escalation ${escalationNumber} waiting for human agent`,
      description: `No available agent matched capacity/role rules for ${ticket.ticketNumber} (${priority} priority, ${department}). Please assign an agent from the Escalation Queue.`,
      dedupeKey: `esc_waiting:${escalationId}`,
    });
  }

  const createdEscalation = findEscalationByIdOrNumber(escalationId)!;
  const updatedTicket = findTicketByIdOrNumber(ticket.id)!;

  emitRealtime({
    type: 'escalation:created',
    conversationId,
    escalationId,
    assignedAgentId: bestAgent?.id,
    payload: {
      escalation: createdEscalation,
      handoverMode,
      customerMessage,
      assignmentMessage,
    },
  });

  return {
    escalation: createdEscalation,
    ticket: updatedTicket,
    assignedAgent: bestAgent
      ? {
          id: bestAgent.id,
          name: bestAgent.name,
          department: bestAgent.department,
          availability: bestAgent.availability,
        }
      : null,
    handoverMode,
    customerMessage,
    assignmentMessage,
  };
}

export function listEscalations(filters?: {
  status?: string;
  priority?: string;
  department?: string;
  assignedAgentId?: string;
  search?: string;
  scopedAgentId?: string;
}): EscalationQueueOverview {
  const db = getKnowledgeDb();
  const conditions: string[] = [];
  const params: string[] = [];

  if (filters?.scopedAgentId) {
    conditions.push('e.assigned_agent_id = ?');
    params.push(filters.scopedAgentId);
  }

  if (
    filters?.status &&
    filters.status !== 'all' &&
    VALID_ESCALATION_QUEUE_STATUSES.includes(
      filters.status as EscalationQueueStatus,
    )
  ) {
    conditions.push('e.status = ?');
    params.push(filters.status);
  }

  if (
    filters?.priority &&
    filters.priority !== 'all' &&
    ['low', 'medium', 'high', 'urgent'].includes(filters.priority)
  ) {
    conditions.push('e.priority = ?');
    params.push(filters.priority);
  }

  if (filters?.department && filters.department !== 'all') {
    conditions.push('LOWER(e.department) = LOWER(?)');
    params.push(filters.department.trim());
  }

  if (filters?.assignedAgentId && filters.assignedAgentId !== 'all') {
    if (filters.assignedAgentId === 'unassigned') {
      conditions.push('e.assigned_agent_id IS NULL');
    } else {
      conditions.push('e.assigned_agent_id = ?');
      params.push(filters.assignedAgentId);
    }
  }

  if (filters?.search && filters.search.trim()) {
    const p = `%${filters.search.trim()}%`;
    conditions.push(
      '(e.escalation_number LIKE ? OR e.ticket_number LIKE ? OR e.customer_name LIKE ? OR e.customer_email LIKE ? OR e.issue_subject LIKE ? OR e.escalation_reason LIKE ?)',
    );
    params.push(p, p, p, p, p, p);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `
      ${ESCALATION_SELECT_SQL}
      ${whereClause}
      ORDER BY
        CASE e.status
          WHEN 'waiting_for_agent' THEN 0
          WHEN 'assigned' THEN 1
          WHEN 'in_progress' THEN 2
          WHEN 'waiting_customer' THEN 3
          WHEN 'resolved' THEN 4
          ELSE 5
        END,
        CASE e.priority
          WHEN 'urgent' THEN 0
          WHEN 'high' THEN 1
          WHEN 'medium' THEN 2
          ELSE 3
        END,
        e.created_at DESC
      `,
    )
    .all(...params) as unknown as EscalationDbRow[];

  const escalations = rows.map(mapEscalationRow);

  // Metrics computed over scoped rows when scopedAgentId is set, else all rows
  const metricRows = filters?.scopedAgentId
    ? escalations
    : (
        db
          .prepare(`${ESCALATION_SELECT_SQL}`)
          .all() as unknown as EscalationDbRow[]
      ).map(mapEscalationRow);

  const metrics = {
    total: metricRows.length,
    waitingForAgent: metricRows.filter((e) => e.status === 'waiting_for_agent')
      .length,
    assigned: metricRows.filter((e) => e.status === 'assigned').length,
    inProgress: metricRows.filter((e) => e.status === 'in_progress').length,
    waitingCustomer: metricRows.filter((e) => e.status === 'waiting_customer')
      .length,
    resolved: metricRows.filter((e) => e.status === 'resolved').length,
    closed: metricRows.filter((e) => e.status === 'closed').length,
  };

  const agents = listAgents({ includeInactive: true });
  const deptSet = new Set<string>(metricRows.map((e) => e.department));
  for (const a of agents) {
    deptSet.add(a.department);
  }

  return {
    metrics,
    escalations,
    agents,
    departments: Array.from(deptSet).sort(),
  };
}

export function getEscalationDetail(
  idOrNumber: string,
): EscalationDetailResponse | null {
  const escalation = findEscalationByIdOrNumber(idOrNumber);
  if (!escalation) return null;

  const ticket = findTicketByIdOrNumber(escalation.ticketId);
  if (!ticket) return null;

  const messages = listConversationMessages(escalation.conversationId);
  const notes = listTicketNotes(ticket.id);
  const timeline = listEscalationTimeline(escalation.id);
  const assignedAgent = escalation.assignedAgentId
    ? getAgentById(escalation.assignedAgentId)
    : null;

  return {
    escalation,
    ticket,
    messages,
    notes,
    timeline,
    assignedAgent,
  };
}

export function assignEscalationAgent(
  idOrNumber: string,
  input: {
    agentId: string | null;
    actorName?: string;
    actorType?: 'admin' | 'system';
  },
): EscalationDetailResponse {
  const existing = findEscalationByIdOrNumber(idOrNumber);
  if (!existing) {
    throw new Error('Escalation request not found.');
  }

  const db = getKnowledgeDb();
  const now = new Date().toISOString();
  const actorName = input.actorName?.trim() || 'Support Admin';
  const actorType = input.actorType || 'admin';

  if (!input.agentId) {
    db.prepare(
      `
      UPDATE escalations
      SET
        assigned_agent_id = NULL,
        assigned_agent_name = NULL,
        assigned_at = NULL,
        status = CASE WHEN status IN ('assigned', 'in_progress') THEN 'waiting_for_agent' ELSE status END,
        updated_at = ?
      WHERE id = ?
      `,
    ).run(now, existing.id);

    updateTicket(existing.ticketId, {
      assignedAgent: null,
      assignedAgentId: null,
      changedBy: actorName,
      reason: `Unassigned from escalation ${existing.escalationNumber}`,
    });

    upsertConversationState({
      conversationId: existing.conversationId,
      handoverMode: 'waiting_human',
      activeEscalationId: existing.id,
      assignedAgentId: null,
      ticketId: existing.ticketId,
    });

    recordEscalationTimeline({
      escalationId: existing.id,
      ticketId: existing.ticketId,
      eventType: 'reassigned',
      actorType,
      actorName,
      previousValue: existing.assignedAgentName || 'Unassigned',
      newValue: 'Unassigned',
      details: 'Escalation returned to waiting queue.',
    });

    const detail = getEscalationDetail(existing.id)!;
    emitRealtime({
      type: 'escalation:updated',
      conversationId: existing.conversationId,
      escalationId: existing.id,
      payload: { escalation: detail.escalation },
    });
    return detail;
  }

  const agent = getAgentById(input.agentId);
  if (!agent) {
    throw new Error('Selected support agent was not found.');
  }
  if (!agent.isActive) {
    throw new Error(
      `Agent ${agent.name} is currently deactivated and cannot be assigned.`,
    );
  }

  const isReassignment = Boolean(existing.assignedAgentId);
  const nextStatus: EscalationQueueStatus =
    existing.status === 'waiting_for_agent' ? 'assigned' : existing.status;

  db.prepare(
    `
    UPDATE escalations
    SET
      assigned_agent_id = ?,
      assigned_agent_name = ?,
      assigned_at = COALESCE(assigned_at, ?),
      status = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(agent.id, agent.name, now, nextStatus, now, existing.id);

  updateTicket(existing.ticketId, {
    assignedAgent: agent.name,
    assignedAgentId: agent.id,
    changedBy: actorName,
    reason: `${isReassignment ? 'Reassigned' : 'Assigned'} via escalation ${existing.escalationNumber} to ${agent.name}`,
  });

  const convState = getConversationHandoverState(existing.conversationId);
  const nextHandoverMode: HandoverMode =
    convState.handoverMode === 'human_active' ? 'human_active' : 'waiting_human';

  upsertConversationState({
    conversationId: existing.conversationId,
    handoverMode: nextHandoverMode,
    activeEscalationId: existing.id,
    assignedAgentId: agent.id,
    ticketId: existing.ticketId,
  });

  recordEscalationTimeline({
    escalationId: existing.id,
    ticketId: existing.ticketId,
    eventType: isReassignment ? 'reassigned' : 'assigned',
    actorType,
    actorName,
    previousValue: existing.assignedAgentName || 'Unassigned',
    newValue: agent.name,
    details: `${isReassignment ? 'Reassigned' : 'Assigned'} to ${agent.name} (${agent.department}, ${agent.role}).`,
  });

  const notifyMessage = appendConversationMessage({
    conversationId: existing.conversationId,
    ticketId: existing.ticketId,
    escalationId: existing.id,
    senderType: 'system',
    senderName: 'ClaraDesk Support',
    content: `Your support request has been assigned to a support representative (${agent.name}). Please continue your conversation here.`,
  });

  createAdminNotification({
    ticketId: existing.ticketId,
    ticketNumber: existing.ticketNumber,
    notificationType: 'escalation_assigned',
    title: `${existing.escalationNumber} assigned to ${agent.name}`,
    description: `Ticket ${existing.ticketNumber} is now assigned to ${agent.name} (${agent.department}).`,
    dedupeKey: `esc_manual_assign:${existing.id}:${agent.id}:${now}`,
  });

  const detail = getEscalationDetail(existing.id)!;
  emitRealtime({
    type: 'escalation:updated',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: agent.id,
    payload: {
      escalation: detail.escalation,
      handoverMode: nextHandoverMode,
      newMessage: notifyMessage,
    },
  });
  emitRealtime({
    type: 'conversation:message',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: agent.id,
    payload: {
      message: notifyMessage,
      escalation: detail.escalation,
      handoverMode: nextHandoverMode,
      assignedAgentName: agent.name,
    },
  });

  return detail;
}

export function takeOverEscalation(
  idOrNumber: string,
  input: {
    agentId?: string;
    actorName: string;
    actorType: 'agent' | 'admin';
  },
): EscalationDetailResponse {
  const existing = findEscalationByIdOrNumber(idOrNumber);
  if (!existing) {
    throw new Error('Escalation request not found.');
  }
  if (existing.status === 'resolved' || existing.status === 'closed') {
    throw new Error('Resolved or closed escalations cannot be taken over unless reopened.');
  }

  const db = getKnowledgeDb();
  const now = new Date().toISOString();

  let assignedAgentId = existing.assignedAgentId ?? null;
  let assignedAgentName = existing.assignedAgentName ?? null;
  if (!assignedAgentId && input.agentId) {
    const agent = getAgentById(input.agentId);
    if (agent && agent.isActive) {
      assignedAgentId = agent.id;
      assignedAgentName = agent.name;
    }
  }

  const nextStatus: EscalationQueueStatus =
    existing.status === 'waiting_for_agent' || existing.status === 'assigned'
      ? 'in_progress'
      : existing.status;

  db.prepare(
    `
    UPDATE escalations
    SET
      assigned_agent_id = ?,
      assigned_agent_name = ?,
      assigned_at = COALESCE(assigned_at, ?),
      taken_over_at = COALESCE(taken_over_at, ?),
      status = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    assignedAgentId,
    assignedAgentName,
    now,
    now,
    nextStatus,
    now,
    existing.id,
  );

  updateTicket(existing.ticketId, {
    status: 'in_progress',
    assignedAgent: assignedAgentName || undefined,
    assignedAgentId: assignedAgentId || undefined,
    changedBy: input.actorName,
    reason: `Human agent (${input.actorName}) took over live conversation`,
  });

  upsertConversationState({
    conversationId: existing.conversationId,
    handoverMode: 'human_active',
    activeEscalationId: existing.id,
    assignedAgentId,
    ticketId: existing.ticketId,
  });

  recordEscalationTimeline({
    escalationId: existing.id,
    ticketId: existing.ticketId,
    eventType: 'handover_started',
    actorType: input.actorType,
    actorName: input.actorName,
    previousValue: existing.handoverMode,
    newValue: 'human_active',
    details: `${input.actorName} took over live conversation; automated AI replies paused.`,
  });

  const handoverNotice = appendConversationMessage({
    conversationId: existing.conversationId,
    ticketId: existing.ticketId,
    escalationId: existing.id,
    senderType: 'system',
    senderName: 'ClaraDesk Support',
    content: `${assignedAgentName || input.actorName} has joined the conversation and is reviewing your request.`,
  });

  const detail = getEscalationDetail(existing.id)!;
  emitRealtime({
    type: 'handover:changed',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: assignedAgentId || undefined,
    payload: {
      escalation: detail.escalation,
      handoverMode: 'human_active',
      newMessage: handoverNotice,
    },
  });
  emitRealtime({
    type: 'conversation:message',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: assignedAgentId || undefined,
    payload: {
      message: handoverNotice,
      escalation: detail.escalation,
      handoverMode: 'human_active',
      assignedAgentName: assignedAgentName || input.actorName,
    },
  });

  return detail;
}

export function returnEscalationToAiMode(
  idOrNumber: string,
  input: {
    actorName: string;
    actorType: 'agent' | 'admin';
    reason?: string;
  },
): EscalationDetailResponse {
  const existing = findEscalationByIdOrNumber(idOrNumber);
  if (!existing) {
    throw new Error('Escalation request not found.');
  }

  upsertConversationState({
    conversationId: existing.conversationId,
    handoverMode: 'ai',
    activeEscalationId: existing.id,
    assignedAgentId: existing.assignedAgentId ?? null,
    ticketId: existing.ticketId,
  });

  recordEscalationTimeline({
    escalationId: existing.id,
    ticketId: existing.ticketId,
    eventType: 'returned_to_ai',
    actorType: input.actorType,
    actorName: input.actorName,
    previousValue: existing.handoverMode,
    newValue: 'ai',
    details:
      input.reason?.trim() ||
      'Human handover ended; conversation returned to Clara AI Assistant.',
  });

  const resumeNotice = appendConversationMessage({
    conversationId: existing.conversationId,
    ticketId: existing.ticketId,
    escalationId: existing.id,
    senderType: 'system',
    senderName: 'ClaraDesk Support',
    content:
      'Human specialist handover has ended. Clara AI Assistant is available again if you have additional questions.',
  });

  const detail = getEscalationDetail(existing.id)!;
  emitRealtime({
    type: 'handover:changed',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: existing.assignedAgentId,
    payload: {
      escalation: detail.escalation,
      handoverMode: 'ai',
      newMessage: resumeNotice,
    },
  });
  emitRealtime({
    type: 'conversation:message',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: existing.assignedAgentId,
    payload: {
      message: resumeNotice,
      escalation: detail.escalation,
      handoverMode: 'ai',
      assignedAgentName: existing.assignedAgentName,
    },
  });

  return detail;
}

export function sendHumanAgentReply(
  idOrNumber: string,
  input: {
    content: string;
    agentId?: string;
    senderName: string;
    actorType: 'agent' | 'admin';
  },
): {
  detail: EscalationDetailResponse;
  message: ConversationMessageRecord;
} {
  const existing = findEscalationByIdOrNumber(idOrNumber);
  if (!existing) {
    throw new Error('Escalation request not found.');
  }
  const content = input.content.trim().slice(0, 5000);
  if (!content) {
    throw new Error('Reply message cannot be empty.');
  }

  const db = getKnowledgeDb();
  const now = new Date().toISOString();

  // Ensure handover is active and AI is paused as soon as human responds
  let assignedAgentId = existing.assignedAgentId ?? null;
  let assignedAgentName = existing.assignedAgentName ?? null;
  if (!assignedAgentId && input.agentId) {
    const agent = getAgentById(input.agentId);
    if (agent) {
      assignedAgentId = agent.id;
      assignedAgentName = agent.name;
    }
  }

  const nextStatus: EscalationQueueStatus =
    existing.status === 'waiting_for_agent' ||
    existing.status === 'assigned' ||
    existing.status === 'waiting_customer'
      ? 'in_progress'
      : existing.status;

  db.prepare(
    `
    UPDATE escalations
    SET
      assigned_agent_id = ?,
      assigned_agent_name = ?,
      assigned_at = COALESCE(assigned_at, ?),
      taken_over_at = COALESCE(taken_over_at, ?),
      first_agent_response_at = COALESCE(first_agent_response_at, ?),
      status = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    assignedAgentId,
    assignedAgentName,
    now,
    now,
    now,
    nextStatus,
    now,
    existing.id,
  );

  const ticket = findTicketByIdOrNumber(existing.ticketId);
  if (ticket && ticket.status === 'open') {
    updateTicket(ticket.id, {
      status: 'in_progress',
      assignedAgent: assignedAgentName || input.senderName,
      assignedAgentId: assignedAgentId || undefined,
      changedBy: input.senderName,
      reason: 'Human agent replied in live support conversation',
    });
  }

  upsertConversationState({
    conversationId: existing.conversationId,
    handoverMode: 'human_active',
    activeEscalationId: existing.id,
    assignedAgentId,
    ticketId: existing.ticketId,
  });

  const message = appendConversationMessage({
    conversationId: existing.conversationId,
    ticketId: existing.ticketId,
    escalationId: existing.id,
    senderType: 'agent',
    senderId: assignedAgentId || input.agentId,
    senderName: input.senderName,
    content,
    createdAt: now,
  });

  recordEscalationTimeline({
    escalationId: existing.id,
    ticketId: existing.ticketId,
    eventType: 'agent_response',
    actorType: input.actorType,
    actorName: input.senderName,
    details: content.slice(0, 240),
  });

  const detail = getEscalationDetail(existing.id)!;
  emitRealtime({
    type: 'conversation:message',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: assignedAgentId || undefined,
    payload: {
      message,
      escalation: detail.escalation,
      handoverMode: 'human_active',
    },
  });

  return { detail, message };
}

export function updateEscalationStatus(
  idOrNumber: string,
  input: {
    status: EscalationQueueStatus;
    resolutionDetails?: string;
    actorName: string;
    actorType: 'agent' | 'admin';
  },
): EscalationDetailResponse {
  const existing = findEscalationByIdOrNumber(idOrNumber);
  if (!existing) {
    throw new Error('Escalation request not found.');
  }
  if (!VALID_ESCALATION_QUEUE_STATUSES.includes(input.status)) {
    throw new Error('Invalid escalation status value.');
  }

  const db = getKnowledgeDb();
  const now = new Date().toISOString();
  const isResolved = input.status === 'resolved';
  const isClosed = input.status === 'closed';
  const isTerminal = isResolved || isClosed;

  const resolvedAt = isTerminal ? existing.resolvedAt || now : null;
  const closedAt = isClosed ? existing.closedAt || now : null;
  const resolutionDetails =
    input.resolutionDetails?.trim().slice(0, 2000) ||
    existing.resolutionDetails ||
    null;

  db.prepare(
    `
    UPDATE escalations
    SET
      status = ?,
      resolution_details = ?,
      resolved_by = CASE WHEN ? = 1 THEN COALESCE(resolved_by, ?) ELSE NULL END,
      resolved_at = ?,
      closed_at = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    input.status,
    resolutionDetails,
    isTerminal ? 1 : 0,
    input.actorName,
    resolvedAt,
    closedAt,
    now,
    existing.id,
  );

  // Sync support_tickets status cleanly
  const mappedTicketStatus: TicketStatus =
    input.status === 'waiting_for_agent' || input.status === 'assigned'
      ? 'open'
      : input.status === 'in_progress'
        ? 'in_progress'
        : input.status === 'waiting_customer'
          ? 'waiting_customer'
          : input.status === 'resolved'
            ? 'resolved'
            : 'closed';

  updateTicket(existing.ticketId, {
    status: mappedTicketStatus,
    changedBy: input.actorName,
    reason:
      resolutionDetails ||
      `Escalation ${existing.escalationNumber} moved to ${input.status.replace(/_/g, ' ')}`,
  });

  let nextHandoverMode = existing.handoverMode;
  if (isTerminal) {
    nextHandoverMode = 'ai';
    upsertConversationState({
      conversationId: existing.conversationId,
      handoverMode: 'ai',
      activeEscalationId: existing.id,
      assignedAgentId: existing.assignedAgentId ?? null,
      ticketId: existing.ticketId,
    });
  }

  recordEscalationTimeline({
    escalationId: existing.id,
    ticketId: existing.ticketId,
    eventType: isClosed
      ? 'closed'
      : isResolved
        ? 'resolved'
        : 'status_changed',
    actorType: input.actorType,
    actorName: input.actorName,
    previousValue: existing.status,
    newValue: input.status,
    details:
      resolutionDetails ||
      `Status changed from ${existing.status} to ${input.status}.`,
  });

  let systemMsg: ConversationMessageRecord | undefined;
  if (isTerminal) {
    systemMsg = appendConversationMessage({
      conversationId: existing.conversationId,
      ticketId: existing.ticketId,
      escalationId: existing.id,
      senderType: 'system',
      senderName: 'ClaraDesk Support',
      content: `Ticket ${existing.ticketNumber} has been marked as ${isClosed ? 'Closed' : 'Resolved'}.${resolutionDetails ? ` Summary: ${resolutionDetails}` : ''} If your issue comes back or you have a new question, you can reply here anytime.`,
    });
  }

  const detail = getEscalationDetail(existing.id)!;
  emitRealtime({
    type: 'escalation:updated',
    conversationId: existing.conversationId,
    escalationId: existing.id,
    assignedAgentId: existing.assignedAgentId,
    payload: {
      escalation: detail.escalation,
      handoverMode: nextHandoverMode,
      newMessage: systemMsg,
    },
  });

  return detail;
}

export function recordCustomerLiveMessage(input: {
  conversationId: string;
  content: string;
  customerName?: string;
}): {
  message: ConversationMessageRecord;
  handoverMode: HandoverMode;
  escalation: EscalationRecord | null;
} {
  const convState = getConversationHandoverState(input.conversationId);
  const escalation = convState.activeEscalationId
    ? findEscalationByIdOrNumber(convState.activeEscalationId)
    : findActiveEscalationByConversation(input.conversationId);

  const ticket = escalation
    ? findTicketByIdOrNumber(escalation.ticketId)
    : findTicketByConversationId(input.conversationId);

  const message = appendConversationMessage({
    conversationId: input.conversationId,
    ticketId: ticket?.id ?? convState.ticketId,
    escalationId: escalation?.id,
    senderType: 'customer',
    senderName:
      input.customerName?.trim() ||
      escalation?.customerName ||
      ticket?.customerName ||
      'Customer',
    content: input.content,
  });

  if (escalation && escalation.status === 'waiting_customer') {
    const db = getKnowledgeDb();
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE escalations SET status = ?, updated_at = ? WHERE id = ?',
    ).run('in_progress', now, escalation.id);
    recordStatusHistory({
      ticketId: escalation.ticketId,
      previousStatus: 'waiting_customer',
      newStatus: 'open',
      changedBy: 'Customer',
      reason: 'Customer replied during live support handover',
    });
  }

  emitRealtime({
    type: 'conversation:message',
    conversationId: input.conversationId,
    escalationId: escalation?.id,
    assignedAgentId: escalation?.assignedAgentId ?? convState.assignedAgentId,
    payload: {
      message,
      handoverMode: convState.handoverMode,
    },
  });

  return {
    message,
    handoverMode: convState.handoverMode,
    escalation,
  };
}
