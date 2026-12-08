import crypto from 'node:crypto';
import { getKnowledgeDb } from './kbDatabase.ts';
import type {
  AdminNotificationType,
  EscalationStatus,
  SupportTicket,
  TicketMetrics,
  TicketNote,
  TicketOverviewResponse,
  TicketPriority,
  TicketStatus,
  TicketStatusHistoryEntry,
  TranscriptEntry,
} from '../types/support.ts';

export const VALID_TICKET_PRIORITIES: readonly TicketPriority[] = [
  'low',
  'medium',
  'high',
  'urgent',
];

export const VALID_TICKET_STATUSES: readonly TicketStatus[] = [
  'open',
  'in_progress',
  'waiting_customer',
  'resolved',
  'closed',
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidCustomerEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function createAdminNotification(params: {
  ticketId?: string;
  ticketNumber?: string;
  notificationType: AdminNotificationType;
  title: string;
  description: string;
  dedupeKey?: string;
}): void {
  const db = getKnowledgeDb();
  const id = createId('notif');
  const now = new Date().toISOString();

  if (params.dedupeKey) {
    db.prepare(
      `
      INSERT OR IGNORE INTO admin_notifications (
        id, ticket_id, ticket_number, notification_type, title, description, is_read, dedupe_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
      `,
    ).run(
      id,
      params.ticketId ?? null,
      params.ticketNumber ?? null,
      params.notificationType,
      params.title,
      params.description,
      params.dedupeKey,
      now,
    );
  } else {
    db.prepare(
      `
      INSERT INTO admin_notifications (
        id, ticket_id, ticket_number, notification_type, title, description, is_read, dedupe_key, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)
      `,
    ).run(
      id,
      params.ticketId ?? null,
      params.ticketNumber ?? null,
      params.notificationType,
      params.title,
      params.description,
      now,
    );
  }
}

export function recordStatusHistory(params: {
  ticketId: string;
  previousStatus?: string;
  newStatus: string;
  changedBy: string;
  reason?: string;
}): void {
  const db = getKnowledgeDb();
  db.prepare(
    `
    INSERT INTO ticket_status_history (
      id, ticket_id, previous_status, new_status, changed_by, reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    createId('hist'),
    params.ticketId,
    params.previousStatus ?? null,
    params.newStatus,
    params.changedBy.trim() || 'System',
    params.reason?.trim() || null,
    new Date().toISOString(),
  );
}

function generateUniqueTicketNumber(): string {
  const db = getKnowledgeDb();
  const year = new Date().getUTCFullYear();
  const prefix = `TKT-${year}-`;

  const existingRows = db
    .prepare(
      'SELECT ticket_number AS ticketNumber FROM support_tickets WHERE ticket_number LIKE ?',
    )
    .all(`${prefix}%`) as Array<{ ticketNumber: string }>;

  let maxSequence = 0;
  for (const row of existingRows) {
    const suffix = row.ticketNumber.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (!Number.isNaN(parsed) && parsed > maxSequence) {
      maxSequence = parsed;
    }
  }

  let candidateSeq = maxSequence + 1;
  const checkStmt = db.prepare(
    'SELECT 1 FROM support_tickets WHERE ticket_number = ?',
  );

  for (let attempts = 0; attempts < 50; attempts++) {
    const candidate = `${prefix}${String(candidateSeq).padStart(4, '0')}`;
    const exists = checkStmt.get(candidate);
    if (!exists) {
      return candidate;
    }
    candidateSeq += 1;
  }

  const fallbackHex = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}${fallbackHex}`;
}

export interface TicketDbRow {
  id: string;
  ticketNumber: string;
  conversationId: string | null;
  customerName: string;
  customerEmail: string;
  subject: string;
  category: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  source: 'chatbot' | 'admin';
  orderReference: string | null;
  conversationSummary: string | null;
  assignedAgent: string | null;
  assignedAgentId: string | null;
  isEscalated: number;
  escalationStatus: EscalationStatus;
  escalationReason: string | null;
  reopenedCount: number;
  reopenedAt: string | null;
  solutionFailedReported: number;
  resolvedAt: string | null;
  lastCustomerReplyAt: string | null;
  conversationTranscript: string | null;
  noteCount: number;
  createdAt: string;
  updatedAt: string;
}

const TICKET_SELECT_SQL = `
  SELECT
    t.id,
    t.ticket_number AS ticketNumber,
    t.conversation_id AS conversationId,
    t.customer_name AS customerName,
    t.customer_email AS customerEmail,
    t.subject,
    t.category,
    t.description,
    t.priority,
    t.status,
    t.source,
    t.order_reference AS orderReference,
    t.conversation_summary AS conversationSummary,
    t.assigned_agent AS assignedAgent,
    t.assigned_agent_id AS assignedAgentId,
    COALESCE(t.is_escalated, 0) AS isEscalated,
    COALESCE(t.escalation_status, 'none') AS escalationStatus,
    t.escalation_reason AS escalationReason,
    COALESCE(t.reopened_count, 0) AS reopenedCount,
    t.reopened_at AS reopenedAt,
    COALESCE(t.solution_failed_reported, 0) AS solutionFailedReported,
    t.resolved_at AS resolvedAt,
    t.last_customer_reply_at AS lastCustomerReplyAt,
    t.conversation_transcript AS conversationTranscript,
    (SELECT COUNT(*) FROM ticket_notes n WHERE n.ticket_id = t.id) AS noteCount,
    t.created_at AS createdAt,
    t.updated_at AS updatedAt
  FROM support_tickets t
`;

export function parseTranscript(raw: string | null): TranscriptEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TranscriptEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        ((item as TranscriptEntry).role === 'user' ||
          (item as TranscriptEntry).role === 'assistant') &&
        typeof (item as TranscriptEntry).content === 'string',
    );
  } catch {
    return [];
  }
}

export function mapTicketRow(row: TicketDbRow): SupportTicket {
  return {
    id: row.id,
    ticketNumber: row.ticketNumber,
    conversationId: row.conversationId || undefined,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    subject: row.subject,
    category: row.category,
    description: row.description,
    priority: row.priority,
    status: row.status,
    source: row.source === 'admin' ? 'admin' : 'chatbot',
    orderReference: row.orderReference || undefined,
    conversationSummary: row.conversationSummary || undefined,
    assignedAgent: row.assignedAgent || undefined,
    assignedAgentId: row.assignedAgentId || undefined,
    isEscalated: Boolean(row.isEscalated),
    escalationStatus:
      row.escalationStatus === 'recommended' ||
      row.escalationStatus === 'escalated'
        ? row.escalationStatus
        : 'none',
    escalationReason: row.escalationReason || undefined,
    reopenedCount: Number(row.reopenedCount || 0),
    reopenedAt: row.reopenedAt || undefined,
    solutionFailedReported: Boolean(row.solutionFailedReported),
    resolvedAt: row.resolvedAt || undefined,
    lastCustomerReplyAt: row.lastCustomerReplyAt || undefined,
    conversationTranscript: parseTranscript(row.conversationTranscript),
    noteCount: Number(row.noteCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function getTicketMetrics(): TicketMetrics {
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      SELECT
        COUNT(*) AS totalTickets,
        SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS openTickets,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS inProgressTickets,
        SUM(CASE WHEN status = 'waiting_customer' THEN 1 ELSE 0 END) AS waitingCustomerTickets,
        SUM(CASE WHEN status = 'resolved' THEN 1 ELSE 0 END) AS resolvedTickets,
        SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closedTickets,
        SUM(CASE WHEN priority IN ('high', 'urgent') AND status NOT IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS highPriorityTickets
      FROM support_tickets
      `,
    )
    .get() as {
    totalTickets: number;
    openTickets: number | null;
    inProgressTickets: number | null;
    waitingCustomerTickets: number | null;
    resolvedTickets: number | null;
    closedTickets: number | null;
    highPriorityTickets: number | null;
  };

  return {
    totalTickets: Number(row.totalTickets || 0),
    openTickets: Number(row.openTickets || 0),
    inProgressTickets: Number(row.inProgressTickets || 0),
    waitingCustomerTickets: Number(row.waitingCustomerTickets || 0),
    resolvedTickets: Number(row.resolvedTickets || 0),
    closedTickets: Number(row.closedTickets || 0),
    highPriorityTickets: Number(row.highPriorityTickets || 0),
  };
}

export function listAllTicketsRaw(): SupportTicket[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(`${TICKET_SELECT_SQL} ORDER BY t.updated_at DESC, t.created_at DESC`)
    .all() as unknown as TicketDbRow[];
  return rows.map(mapTicketRow);
}

export function listTickets(filters?: {
  search?: string;
  status?: string;
  priority?: string;
  category?: string;
}): TicketOverviewResponse {
  const db = getKnowledgeDb();
  const conditions: string[] = [];
  const params: Array<string> = [];

  if (
    filters?.status &&
    filters.status !== 'all' &&
    VALID_TICKET_STATUSES.includes(filters.status as TicketStatus)
  ) {
    conditions.push('t.status = ?');
    params.push(filters.status);
  }

  if (
    filters?.priority &&
    filters.priority !== 'all' &&
    VALID_TICKET_PRIORITIES.includes(filters.priority as TicketPriority)
  ) {
    conditions.push('t.priority = ?');
    params.push(filters.priority);
  }

  if (filters?.category && filters.category !== 'all') {
    conditions.push('LOWER(t.category) = LOWER(?)');
    params.push(filters.category.trim());
  }

  if (filters?.search && filters.search.trim()) {
    const pattern = `%${filters.search.trim()}%`;
    conditions.push(
      '(t.ticket_number LIKE ? OR t.customer_name LIKE ? OR t.customer_email LIKE ? OR t.subject LIKE ? OR t.description LIKE ? OR COALESCE(t.order_reference, \'\') LIKE ?)',
    );
    params.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `
      ${TICKET_SELECT_SQL}
      ${whereClause}
      ORDER BY t.updated_at DESC, t.created_at DESC
      `,
    )
    .all(...params) as unknown as TicketDbRow[];

  return {
    metrics: getTicketMetrics(),
    tickets: rows.map(mapTicketRow),
  };
}

export function findTicketByIdOrNumber(idOrNumber: string): SupportTicket | null {
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      ${TICKET_SELECT_SQL}
      WHERE t.id = ? OR LOWER(t.ticket_number) = LOWER(?)
      LIMIT 1
      `,
    )
    .get(idOrNumber, idOrNumber) as TicketDbRow | undefined;

  return row ? mapTicketRow(row) : null;
}

export function findTicketByConversationId(
  conversationId: string,
): SupportTicket | null {
  if (!conversationId.trim()) return null;
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      ${TICKET_SELECT_SQL}
      WHERE t.conversation_id = ?
      ORDER BY t.created_at DESC
      LIMIT 1
      `,
    )
    .get(conversationId.trim()) as TicketDbRow | undefined;

  return row ? mapTicketRow(row) : null;
}

export function createTicket(input: {
  customerName: string;
  customerEmail: string;
  subject: string;
  category: string;
  description: string;
  priority?: TicketPriority;
  status?: TicketStatus;
  source?: 'chatbot' | 'admin';
  conversationId?: string;
  orderReference?: string;
  conversationSummary?: string;
  assignedAgent?: string;
  assignedAgentId?: string;
  conversationTranscript?: TranscriptEntry[];
  createdAtOverride?: string;
  escalationRecommended?: boolean;
  escalationReason?: string;
}): SupportTicket {
  const db = getKnowledgeDb();
  const customerName = input.customerName.trim().slice(0, 120);
  const customerEmail = input.customerEmail.trim().toLowerCase().slice(0, 180);
  const subject = input.subject.trim().slice(0, 200);
  const category = (input.category || 'General Inquiry').trim().slice(0, 80);
  const description = input.description.trim().slice(0, 4000);

  if (!customerName) {
    throw new Error('Customer name is required to create a support ticket.');
  }
  if (!isValidCustomerEmail(customerEmail)) {
    throw new Error('Please provide a valid customer email address.');
  }
  if (!subject) {
    throw new Error('Ticket subject is required.');
  }
  if (!description || description.length < 5) {
    throw new Error('Please provide an issue description (at least 5 characters).');
  }

  const priority: TicketPriority = VALID_TICKET_PRIORITIES.includes(
    input.priority as TicketPriority,
  )
    ? (input.priority as TicketPriority)
    : 'medium';

  const status: TicketStatus = VALID_TICKET_STATUSES.includes(
    input.status as TicketStatus,
  )
    ? (input.status as TicketStatus)
    : 'open';

  const id = createId('tkt');
  const ticketNumber = generateUniqueTicketNumber();
  const createdAt =
    input.createdAtOverride && !Number.isNaN(Date.parse(input.createdAtOverride))
      ? new Date(input.createdAtOverride).toISOString()
      : new Date().toISOString();
  const source = input.source === 'admin' ? 'admin' : 'chatbot';
  const transcript = Array.isArray(input.conversationTranscript)
    ? input.conversationTranscript
    : [];
  const escalationStatus: EscalationStatus = input.escalationRecommended
    ? 'recommended'
    : 'none';

  db.prepare(
    `
    INSERT INTO support_tickets (
      id, ticket_number, conversation_id, customer_name, customer_email,
      subject, category, description, priority, status, source,
      order_reference, conversation_summary, assigned_agent, assigned_agent_id,
      is_escalated, escalation_status, escalation_reason,
      reopened_count, solution_failed_reported, conversation_transcript,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, 0, ?, ?, ?)
    `,
  ).run(
    id,
    ticketNumber,
    input.conversationId?.trim() || null,
    customerName,
    customerEmail,
    subject,
    category,
    description,
    priority,
    status,
    source,
    input.orderReference?.trim().slice(0, 120) || null,
    input.conversationSummary?.trim().slice(0, 4000) || null,
    input.assignedAgent?.trim().slice(0, 100) || null,
    input.assignedAgentId?.trim().slice(0, 100) || null,
    escalationStatus,
    input.escalationReason?.trim().slice(0, 500) || null,
    JSON.stringify(transcript),
    createdAt,
    createdAt,
  );

  recordStatusHistory({
    ticketId: id,
    newStatus: status,
    changedBy: source === 'chatbot' ? 'Clara AI Assistant' : 'Support Admin',
    reason: `Ticket created (${priority} priority)`,
  });

  if (priority === 'urgent') {
    createAdminNotification({
      ticketId: id,
      ticketNumber,
      notificationType: 'urgent_ticket',
      title: `Urgent ticket ${ticketNumber} created`,
      description: `${customerName} submitted an urgent issue: "${subject}".`,
      dedupeKey: `urgent:${id}`,
    });
  }

  return findTicketByIdOrNumber(id)!;
}

export function updateTicket(
  idOrNumber: string,
  updates: {
    status?: TicketStatus;
    priority?: TicketPriority;
    category?: string;
    subject?: string;
    description?: string;
    assignedAgent?: string | null;
    assignedAgentId?: string | null;
    changedBy?: string;
    reason?: string;
  },
): SupportTicket | null {
  const existing = findTicketByIdOrNumber(idOrNumber);
  if (!existing) {
    return null;
  }

  const nextStatus: TicketStatus =
    updates.status !== undefined
      ? VALID_TICKET_STATUSES.includes(updates.status)
        ? updates.status
        : (() => {
            throw new Error('Invalid ticket status value.');
          })()
      : existing.status;

  const nextPriority: TicketPriority =
    updates.priority !== undefined
      ? VALID_TICKET_PRIORITIES.includes(updates.priority)
        ? updates.priority
        : (() => {
            throw new Error('Invalid ticket priority value.');
          })()
      : existing.priority;

  const nextCategory =
    updates.category !== undefined
      ? updates.category.trim().slice(0, 80) || existing.category
      : existing.category;

  const nextSubject =
    updates.subject !== undefined
      ? updates.subject.trim().slice(0, 200) || existing.subject
      : existing.subject;

  const nextDescription =
    updates.description !== undefined
      ? updates.description.trim().slice(0, 4000) || existing.description
      : existing.description;

  const nextAgent =
    updates.assignedAgent !== undefined
      ? updates.assignedAgent?.trim().slice(0, 100) || null
      : existing.assignedAgent ?? null;

  const nextAgentId =
    updates.assignedAgentId !== undefined
      ? updates.assignedAgentId?.trim().slice(0, 100) || null
      : updates.assignedAgent === null
        ? null
        : existing.assignedAgentId ?? null;

  const now = new Date().toISOString();
  const db = getKnowledgeDb();

  const wasResolvedOrClosed =
    existing.status === 'resolved' || existing.status === 'closed';
  const isNowResolvedOrClosed =
    nextStatus === 'resolved' || nextStatus === 'closed';
  const isReopened = wasResolvedOrClosed && !isNowResolvedOrClosed;

  let nextResolvedAt = existing.resolvedAt ?? null;
  if (isNowResolvedOrClosed && !wasResolvedOrClosed) {
    nextResolvedAt = now;
  } else if (isReopened) {
    nextResolvedAt = null;
  }

  const nextReopenedCount = isReopened
    ? existing.reopenedCount + 1
    : existing.reopenedCount;
  const nextReopenedAt = isReopened ? now : existing.reopenedAt ?? null;

  db.prepare(
    `
    UPDATE support_tickets
    SET
      status = ?,
      priority = ?,
      category = ?,
      subject = ?,
      description = ?,
      assigned_agent = ?,
      assigned_agent_id = ?,
      resolved_at = ?,
      reopened_count = ?,
      reopened_at = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    nextStatus,
    nextPriority,
    nextCategory,
    nextSubject,
    nextDescription,
    nextAgent,
    nextAgentId,
    nextResolvedAt,
    nextReopenedCount,
    nextReopenedAt,
    now,
    existing.id,
  );

  if (nextStatus !== existing.status) {
    recordStatusHistory({
      ticketId: existing.id,
      previousStatus: existing.status,
      newStatus: nextStatus,
      changedBy: updates.changedBy || 'Support Admin',
      reason:
        updates.reason ||
        (isReopened ? 'Ticket reopened for follow-up resolution' : undefined),
    });
  }

  if (isReopened) {
    createAdminNotification({
      ticketId: existing.id,
      ticketNumber: existing.ticketNumber,
      notificationType: 'reopened',
      title: `Issue ${existing.ticketNumber} reopened`,
      description: `Ticket "${existing.subject}" was reopened (${nextReopenedCount}x) and returned to unresolved monitoring.`,
      dedupeKey: `reopened:${existing.id}:${nextReopenedCount}`,
    });
  }

  if (nextPriority === 'urgent' && existing.priority !== 'urgent') {
    createAdminNotification({
      ticketId: existing.id,
      ticketNumber: existing.ticketNumber,
      notificationType: 'urgent_ticket',
      title: `Ticket ${existing.ticketNumber} raised to Urgent`,
      description: `Priority changed to Urgent for "${existing.subject}".`,
      dedupeKey: `urgent:${existing.id}:${now}`,
    });
  }

  return findTicketByIdOrNumber(existing.id);
}

export function syncTicketTranscriptAndReply(params: {
  ticketId: string;
  transcript: TranscriptEntry[];
  conversationSummary?: string;
  solutionFailed?: boolean;
  reopenIfClosed?: boolean;
  escalationReason?: string;
}): SupportTicket | null {
  const existing = findTicketByIdOrNumber(params.ticketId);
  if (!existing) return null;

  const db = getKnowledgeDb();
  const now = new Date().toISOString();
  const wasWaitingCustomer = existing.status === 'waiting_customer';
  const wasResolvedOrClosed =
    existing.status === 'resolved' || existing.status === 'closed';

  let nextStatus = existing.status;
  let nextReopenedCount = existing.reopenedCount;
  let nextReopenedAt = existing.reopenedAt ?? null;
  let nextResolvedAt = existing.resolvedAt ?? null;

  if (wasResolvedOrClosed && (params.reopenIfClosed || params.solutionFailed)) {
    nextStatus = 'open';
    nextReopenedCount += 1;
    nextReopenedAt = now;
    nextResolvedAt = null;
  } else if (wasWaitingCustomer) {
    nextStatus = 'open';
  }

  const nextSolutionFailed =
    existing.solutionFailedReported || Boolean(params.solutionFailed) ? 1 : 0;

  let nextEscalationStatus = existing.escalationStatus;
  let nextEscalationReason = existing.escalationReason ?? null;
  if (
    existing.escalationStatus !== 'escalated' &&
    (params.solutionFailed || params.escalationReason)
  ) {
    nextEscalationStatus = 'recommended';
    nextEscalationReason =
      params.escalationReason ||
      'Customer reported the previous solution did not resolve the issue.';
  }

  db.prepare(
    `
    UPDATE support_tickets
    SET
      status = ?,
      conversation_transcript = ?,
      conversation_summary = COALESCE(?, conversation_summary),
      solution_failed_reported = ?,
      reopened_count = ?,
      reopened_at = ?,
      resolved_at = ?,
      escalation_status = ?,
      escalation_reason = ?,
      last_customer_reply_at = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    nextStatus,
    JSON.stringify(params.transcript.slice(-50)),
    params.conversationSummary?.trim() || null,
    nextSolutionFailed,
    nextReopenedCount,
    nextReopenedAt,
    nextResolvedAt,
    nextEscalationStatus,
    nextEscalationReason,
    now,
    now,
    existing.id,
  );

  if (nextStatus !== existing.status) {
    recordStatusHistory({
      ticketId: existing.id,
      previousStatus: existing.status,
      newStatus: nextStatus,
      changedBy: 'Customer via Chatbot',
      reason: wasResolvedOrClosed
        ? 'Customer reopened issue via chatbot'
        : 'Customer replied to pending ticket',
    });
  }

  if (wasWaitingCustomer) {
    createAdminNotification({
      ticketId: existing.id,
      ticketNumber: existing.ticketNumber,
      notificationType: 'customer_reply',
      title: `Customer replied on ${existing.ticketNumber}`,
      description: `${existing.customerName} responded to pending ticket "${existing.subject}".`,
      dedupeKey: `customer_reply:${existing.id}:${now}`,
    });
  }

  if (wasResolvedOrClosed && nextStatus === 'open') {
    createAdminNotification({
      ticketId: existing.id,
      ticketNumber: existing.ticketNumber,
      notificationType: 'reopened',
      title: `Resolved ticket ${existing.ticketNumber} reopened`,
      description: `${existing.customerName} reported the issue is still unresolved via chatbot.`,
      dedupeKey: `reopened:${existing.id}:${nextReopenedCount}`,
    });
  }

  return findTicketByIdOrNumber(existing.id);
}

export function deleteTicket(idOrNumber: string): boolean {
  const existing = findTicketByIdOrNumber(idOrNumber);
  if (!existing) {
    return false;
  }
  const db = getKnowledgeDb();
  db.prepare('DELETE FROM ticket_notes WHERE ticket_id = ?').run(existing.id);
  const res = db
    .prepare('DELETE FROM support_tickets WHERE id = ?')
    .run(existing.id);
  return Number(res.changes) > 0;
}

export function listTicketNotes(ticketId: string): TicketNote[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        ticket_id AS ticketId,
        author_name AS authorName,
        content,
        created_at AS createdAt
      FROM ticket_notes
      WHERE ticket_id = ?
      ORDER BY created_at ASC
      `,
    )
    .all(ticketId) as Array<{
    id: string;
    ticketId: string;
    authorName: string;
    content: string;
    createdAt: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    ticketId: row.ticketId,
    authorName: row.authorName,
    content: row.content,
    createdAt: row.createdAt,
  }));
}

export function addTicketNote(
  idOrNumber: string,
  input: { authorName: string; content: string },
): TicketNote {
  const ticket = findTicketByIdOrNumber(idOrNumber);
  if (!ticket) {
    throw new Error('Ticket not found.');
  }

  const authorName = (input.authorName || 'Support Admin').trim().slice(0, 80);
  const content = input.content.trim().slice(0, 3000);

  if (!content) {
    throw new Error('Note content cannot be empty.');
  }

  const id = createId('note');
  const now = new Date().toISOString();
  const db = getKnowledgeDb();

  db.prepare(
    `
    INSERT INTO ticket_notes (id, ticket_id, author_name, content, created_at)
    VALUES (?, ?, ?, ?, ?)
    `,
  ).run(id, ticket.id, authorName || 'Support Admin', content, now);

  db.prepare('UPDATE support_tickets SET updated_at = ? WHERE id = ?').run(
    now,
    ticket.id,
  );

  return {
    id,
    ticketId: ticket.id,
    authorName: authorName || 'Support Admin',
    content,
    createdAt: now,
  };
}

export function listStatusHistory(ticketId: string): TicketStatusHistoryEntry[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        ticket_id AS ticketId,
        previous_status AS previousStatus,
        new_status AS newStatus,
        changed_by AS changedBy,
        reason,
        created_at AS createdAt
      FROM ticket_status_history
      WHERE ticket_id = ?
      ORDER BY created_at ASC
      `,
    )
    .all(ticketId) as Array<{
    id: string;
    ticketId: string;
    previousStatus: string | null;
    newStatus: string;
    changedBy: string;
    reason: string | null;
    createdAt: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    ticketId: row.ticketId,
    previousStatus: row.previousStatus || undefined,
    newStatus: row.newStatus,
    changedBy: row.changedBy,
    reason: row.reason || undefined,
    createdAt: row.createdAt,
  }));
}
