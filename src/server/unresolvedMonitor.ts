import { getKnowledgeDb } from './kbDatabase.ts';
import {
  createAdminNotification,
  createId,
  findTicketByIdOrNumber,
  listAllTicketsRaw,
  listStatusHistory,
  listTicketNotes,
  recordStatusHistory,
} from './ticketDatabase.ts';
import type {
  AdminNotification,
  AgingBucketId,
  ChartCountItem,
  FollowUpStatus,
  FullTicketDetailResponse,
  ResolutionTargets,
  SupportTicket,
  TicketEscalationRecord,
  TicketFollowUp,
  TicketFollowUpMessage,
  TicketPriority,
  UnresolvedIssueItem,
  UnresolvedIssuesCharts,
  UnresolvedIssuesMetrics,
  UnresolvedOverviewResponse,
} from '../types/support.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const EXTENDED_UNRESOLVED_HOURS = 72;

export function isEmailServiceConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export function isTicketUnresolved(ticket: SupportTicket): boolean {
  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    return false;
  }
  return (
    ticket.status === 'open' ||
    ticket.status === 'in_progress' ||
    ticket.status === 'waiting_customer' ||
    ticket.isEscalated ||
    ticket.reopenedCount > 0 ||
    ticket.solutionFailedReported
  );
}

export function getResolutionTargets(): ResolutionTargets {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      'SELECT priority, target_hours AS targetHours, updated_at AS updatedAt FROM resolution_targets',
    )
    .all() as Array<{
    priority: string;
    targetHours: number;
    updatedAt: string;
  }>;

  const targets: ResolutionTargets = {
    urgent: 4,
    high: 24,
    medium: 48,
    low: 72,
  };
  let latestUpdated: string | undefined;

  for (const row of rows) {
    if (
      row.priority === 'urgent' ||
      row.priority === 'high' ||
      row.priority === 'medium' ||
      row.priority === 'low'
    ) {
      targets[row.priority] = Number(row.targetHours);
      if (!latestUpdated || row.updatedAt > latestUpdated) {
        latestUpdated = row.updatedAt;
      }
    }
  }
  if (latestUpdated) {
    targets.updatedAt = latestUpdated;
  }
  return targets;
}

export function updateResolutionTargets(
  input: Partial<Record<TicketPriority, number>>,
): ResolutionTargets {
  const db = getKnowledgeDb();
  const now = new Date().toISOString();
  const priorities: TicketPriority[] = ['urgent', 'high', 'medium', 'low'];

  const stmt = db.prepare(`
    INSERT INTO resolution_targets (priority, target_hours, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(priority) DO UPDATE SET
      target_hours = excluded.target_hours,
      updated_at = excluded.updated_at
  `);

  for (const priority of priorities) {
    const val = input[priority];
    if (val !== undefined) {
      const num = Number(val);
      if (!Number.isFinite(num) || num < 0.5 || num > 720) {
        throw new Error(
          `Resolution target for ${priority} must be between 0.5 and 720 hours.`,
        );
      }
      stmt.run(priority, num, now);
    }
  }

  return getResolutionTargets();
}

function getAgingBucket(elapsedMs: number): AgingBucketId {
  const hours = elapsedMs / HOUR_MS;
  if (hours < 24) return 'lt_24h';
  if (hours < 72) return '1_2_days';
  if (hours < 144) return '3_5_days';
  if (hours <= 168) return '6_7_days';
  return 'gt_7_days';
}

export function computeMonitoringForTicket(
  ticket: SupportTicket,
  targets: ResolutionTargets,
  nowMs = Date.now(),
) {
  const isUnresolved = isTicketUnresolved(ticket);
  const targetHours = targets[ticket.priority] ?? 48;
  const createdMs = Date.parse(ticket.createdAt);
  const safeCreatedMs = Number.isNaN(createdMs) ? nowMs : createdMs;
  const expectedMs = safeCreatedMs + targetHours * HOUR_MS;
  const expectedResolutionDate = new Date(expectedMs).toISOString();

  const elapsedMs = Math.max(0, nowMs - safeCreatedMs);
  const isOverdue = isUnresolved && nowMs > expectedMs;
  const overdueMs = isOverdue ? nowMs - expectedMs : 0;
  const daysUnresolved = Number((elapsedMs / DAY_MS).toFixed(2));
  const agingBucket = getAgingBucket(elapsedMs);

  return {
    isUnresolved,
    targetHours,
    expectedResolutionDate,
    elapsedMs,
    overdueMs,
    isOverdue,
    daysUnresolved,
    agingBucket,
  };
}

function evaluateEscalationReason(
  ticket: SupportTicket,
  monitoring: ReturnType<typeof computeMonitoringForTicket>,
): string | undefined {
  if (!monitoring.isUnresolved) return undefined;

  if (ticket.priority === 'urgent' && monitoring.isOverdue) {
    return `Urgent ticket exceeded ${monitoring.targetHours}h resolution target.`;
  }
  if (ticket.priority === 'high' && monitoring.isOverdue) {
    return `High-priority ticket exceeded ${monitoring.targetHours}h resolution target.`;
  }
  if (ticket.solutionFailedReported) {
    return 'Customer reported that the previous solution did not work.';
  }
  if (ticket.reopenedCount > 0) {
    return `Previously resolved issue was reopened (${ticket.reopenedCount}x).`;
  }
  if (ticket.escalationStatus === 'recommended' && ticket.escalationReason) {
    return ticket.escalationReason;
  }
  if (
    ticket.category === 'Technical Support' &&
    monitoring.elapsedMs >= 48 * HOUR_MS
  ) {
    return 'Technical issue unresolved beyond 48 hours; specialized assistance recommended.';
  }
  return undefined;
}

export function listFollowUps(filters?: {
  ticketId?: string;
  status?: string;
  search?: string;
}): TicketFollowUp[] {
  const db = getKnowledgeDb();
  const conditions: string[] = [];
  const params: string[] = [];

  if (filters?.ticketId) {
    conditions.push('f.ticket_id = ?');
    params.push(filters.ticketId);
  }
  if (
    filters?.status &&
    filters.status !== 'all' &&
    (filters.status === 'pending' ||
      filters.status === 'completed' ||
      filters.status === 'cancelled')
  ) {
    conditions.push('f.status = ?');
    params.push(filters.status);
  }
  if (filters?.search && filters.search.trim()) {
    const p = `%${filters.search.trim()}%`;
    conditions.push(
      '(t.ticket_number LIKE ? OR t.subject LIKE ? OR t.customer_name LIKE ? OR f.note LIKE ?)',
    );
    params.push(p, p, p, p);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `
      SELECT
        f.id,
        f.ticket_id AS ticketId,
        t.ticket_number AS ticketNumber,
        t.subject AS ticketSubject,
        t.customer_name AS customerName,
        f.scheduled_for AS scheduledFor,
        f.status,
        f.note,
        f.created_by AS createdBy,
        f.completed_at AS completedAt,
        f.created_at AS createdAt
      FROM ticket_followups f
      JOIN support_tickets t ON t.id = f.ticket_id
      ${whereClause}
      ORDER BY
        CASE WHEN f.status = 'pending' THEN 0 ELSE 1 END,
        f.scheduled_for ASC
      `,
    )
    .all(...params) as Array<{
    id: string;
    ticketId: string;
    ticketNumber: string;
    ticketSubject: string;
    customerName: string;
    scheduledFor: string;
    status: FollowUpStatus;
    note: string;
    createdBy: string;
    completedAt: string | null;
    createdAt: string;
  }>;

  const nowMs = Date.now();
  return rows.map((r) => ({
    id: r.id,
    ticketId: r.ticketId,
    ticketNumber: r.ticketNumber,
    ticketSubject: r.ticketSubject,
    customerName: r.customerName,
    scheduledFor: r.scheduledFor,
    status: r.status,
    note: r.note,
    createdBy: r.createdBy,
    completedAt: r.completedAt || undefined,
    createdAt: r.createdAt,
    isDue: r.status === 'pending' && Date.parse(r.scheduledFor) <= nowMs,
  }));
}

export function scheduleFollowUp(
  idOrNumber: string,
  input: {
    scheduledFor: string;
    note: string;
    createdBy?: string;
  },
): TicketFollowUp {
  const ticket = findTicketByIdOrNumber(idOrNumber);
  if (!ticket) {
    throw new Error('Ticket not found.');
  }

  const parsedMs = Date.parse(input.scheduledFor);
  if (Number.isNaN(parsedMs)) {
    throw new Error('Please choose a valid follow-up date and time.');
  }
  const scheduledIso = new Date(parsedMs).toISOString();
  const scheduledDatePrefix = scheduledIso.slice(0, 10);
  const note = input.note.trim().slice(0, 1500);
  if (!note) {
    throw new Error('Please provide a follow-up reminder note.');
  }

  const db = getKnowledgeDb();
  // Prevent duplicate pending reminders for the same ticket on the same day or identical note
  const existing = db
    .prepare(
      `
      SELECT id FROM ticket_followups
      WHERE ticket_id = ?
        AND status = 'pending'
        AND (substr(scheduled_for, 1, 10) = ? OR LOWER(note) = LOWER(?))
      LIMIT 1
      `,
    )
    .get(ticket.id, scheduledDatePrefix, note) as { id: string } | undefined;

  if (existing) {
    throw new Error(
      `A pending follow-up reminder already exists for ${ticket.ticketNumber} on ${scheduledDatePrefix} or with the same note.`,
    );
  }

  const id = createId('fu');
  const now = new Date().toISOString();
  const createdBy = (input.createdBy || 'Support Admin').trim().slice(0, 80);

  db.prepare(
    `
    INSERT INTO ticket_followups (
      id, ticket_id, scheduled_for, status, note, created_by, created_at
    ) VALUES (?, ?, ?, 'pending', ?, ?, ?)
    `,
  ).run(id, ticket.id, scheduledIso, note, createdBy, now);

  db.prepare('UPDATE support_tickets SET updated_at = ? WHERE id = ?').run(
    now,
    ticket.id,
  );

  const created = listFollowUps({ ticketId: ticket.id }).find(
    (f) => f.id === id,
  );
  return created!;
}

export function updateFollowUpStatus(
  followUpId: string,
  status: FollowUpStatus,
  noteAppend?: string,
): TicketFollowUp {
  if (status !== 'pending' && status !== 'completed' && status !== 'cancelled') {
    throw new Error('Invalid follow-up status.');
  }
  const db = getKnowledgeDb();
  const existing = db
    .prepare(
      'SELECT id, ticket_id AS ticketId, note FROM ticket_followups WHERE id = ?',
    )
    .get(followUpId) as
    | { id: string; ticketId: string; note: string }
    | undefined;

  if (!existing) {
    throw new Error('Follow-up reminder not found.');
  }

  const now = new Date().toISOString();
  const nextNote = noteAppend?.trim()
    ? `${existing.note}\n[Update]: ${noteAppend.trim()}`
    : existing.note;
  const completedAt = status === 'completed' ? now : null;

  db.prepare(
    `
    UPDATE ticket_followups
    SET status = ?, note = ?, completed_at = ?
    WHERE id = ?
    `,
  ).run(status, nextNote, completedAt, followUpId);

  db.prepare('UPDATE support_tickets SET updated_at = ? WHERE id = ?').run(
    now,
    existing.ticketId,
  );

  const updated = listFollowUps({ ticketId: existing.ticketId }).find(
    (f) => f.id === followUpId,
  );
  return updated!;
}

export function listFollowUpMessages(ticketId: string): TicketFollowUpMessage[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        ticket_id AS ticketId,
        recipient_email AS recipientEmail,
        subject,
        body,
        delivery_status AS deliveryStatus,
        created_by AS createdBy,
        created_at AS createdAt
      FROM ticket_followup_messages
      WHERE ticket_id = ?
      ORDER BY created_at DESC
      `,
    )
    .all(ticketId) as Array<{
    id: string;
    ticketId: string;
    recipientEmail: string;
    subject: string;
    body: string;
    deliveryStatus: 'draft' | 'sent';
    createdBy: string;
    createdAt: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    ticketId: r.ticketId,
    recipientEmail: r.recipientEmail,
    subject: r.subject,
    body: r.body,
    deliveryStatus: r.deliveryStatus === 'sent' ? 'sent' : 'draft',
    createdBy: r.createdBy,
    createdAt: r.createdAt,
  }));
}

export function saveFollowUpMessage(
  idOrNumber: string,
  input: {
    subject: string;
    body: string;
    createdBy?: string;
    addToTranscript?: boolean;
  },
): {
  message: TicketFollowUpMessage;
  emailServiceConfigured: boolean;
} {
  const ticket = findTicketByIdOrNumber(idOrNumber);
  if (!ticket) {
    throw new Error('Ticket not found.');
  }

  const subject = input.subject.trim().slice(0, 200);
  const body = input.body.trim().slice(0, 5000);
  if (!subject || !body) {
    throw new Error('Message subject and body are required.');
  }

  // Honest delivery status: without a configured email provider, store strictly as a draft
  const configured = isEmailServiceConfigured();
  const deliveryStatus: 'draft' | 'sent' = 'draft';
  const id = createId('msg_fu');
  const now = new Date().toISOString();
  const createdBy = (input.createdBy || 'Support Admin').trim().slice(0, 80);

  const db = getKnowledgeDb();
  db.prepare(
    `
    INSERT INTO ticket_followup_messages (
      id, ticket_id, recipient_email, subject, body, delivery_status, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    id,
    ticket.id,
    ticket.customerEmail,
    subject,
    body,
    deliveryStatus,
    createdBy,
    now,
  );

  if (input.addToTranscript !== false) {
    const nextTranscript = [
      ...ticket.conversationTranscript,
      {
        role: 'assistant' as const,
        content: `[Saved Follow-up Draft by ${createdBy} — Subject: ${subject}]\n${body}`,
        timestamp: now,
      },
    ];
    db.prepare(
      'UPDATE support_tickets SET conversation_transcript = ?, updated_at = ? WHERE id = ?',
    ).run(JSON.stringify(nextTranscript.slice(-60)), now, ticket.id);
  }

  return {
    message: {
      id,
      ticketId: ticket.id,
      recipientEmail: ticket.customerEmail,
      subject,
      body,
      deliveryStatus,
      createdBy,
      createdAt: now,
    },
    emailServiceConfigured: configured,
  };
}

export function listEscalationHistory(
  ticketId: string,
): TicketEscalationRecord[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        ticket_id AS ticketId,
        action_type AS actionType,
        reason,
        triggered_by AS triggeredBy,
        approved_by AS approvedBy,
        created_at AS createdAt
      FROM ticket_escalations
      WHERE ticket_id = ?
      ORDER BY created_at ASC
      `,
    )
    .all(ticketId) as Array<{
    id: string;
    ticketId: string;
    actionType: 'recommended' | 'approved' | 'manual';
    reason: string;
    triggeredBy: string;
    approvedBy: string | null;
    createdAt: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    ticketId: r.ticketId,
    actionType: r.actionType,
    reason: r.reason,
    triggeredBy: r.triggeredBy,
    approvedBy: r.approvedBy || undefined,
    createdAt: r.createdAt,
  }));
}

export function escalateTicket(
  idOrNumber: string,
  input: {
    reason: string;
    approvedBy?: string;
    actionType?: 'approved' | 'manual';
  },
): SupportTicket {
  const ticket = findTicketByIdOrNumber(idOrNumber);
  if (!ticket) {
    throw new Error('Ticket not found.');
  }
  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    throw new Error(
      'Resolved or closed tickets must be reopened before escalating.',
    );
  }

  const reason = input.reason.trim().slice(0, 500);
  if (!reason) {
    throw new Error('Please provide a reason for escalating this issue.');
  }

  const approvedBy = (input.approvedBy || 'Support Admin').trim().slice(0, 80);
  const actionType = input.actionType || (ticket.escalationStatus === 'recommended' ? 'approved' : 'manual');
  const now = new Date().toISOString();
  const db = getKnowledgeDb();

  db.prepare(
    `
    UPDATE support_tickets
    SET
      is_escalated = 1,
      escalation_status = 'escalated',
      escalation_reason = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(reason, now, ticket.id);

  db.prepare(
    `
    INSERT INTO ticket_escalations (
      id, ticket_id, action_type, reason, triggered_by, approved_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    createId('esc'),
    ticket.id,
    actionType,
    reason,
    actionType === 'approved' ? 'system' : approvedBy,
    approvedBy,
    now,
  );

  recordStatusHistory({
    ticketId: ticket.id,
    previousStatus: ticket.status,
    newStatus: ticket.status,
    changedBy: approvedBy,
    reason: `Issue escalated (${actionType}): ${reason}`,
  });

  return findTicketByIdOrNumber(ticket.id)!;
}

export function syncMonitoringAndNotifications(): void {
  const db = getKnowledgeDb();
  const targets = getResolutionTargets();
  const allTickets = listAllTicketsRaw();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  for (const ticket of allTickets) {
    const monitoring = computeMonitoringForTicket(ticket, targets, nowMs);
    if (!monitoring.isUnresolved) {
      continue;
    }

    if (ticket.priority === 'urgent') {
      createAdminNotification({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        notificationType: 'urgent_ticket',
        title: `Urgent ticket ${ticket.ticketNumber}`,
        description: `${ticket.customerName} requires urgent assistance: "${ticket.subject}".`,
        dedupeKey: `urgent:${ticket.id}`,
      });
    }

    if (monitoring.isOverdue) {
      createAdminNotification({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        notificationType: 'overdue',
        title: `Overdue issue: ${ticket.ticketNumber}`,
        description: `${ticket.priority.toUpperCase()} ticket "${ticket.subject}" exceeded its ${monitoring.targetHours}h resolution target.`,
        dedupeKey: `overdue:${ticket.id}`,
      });
    }

    if (monitoring.elapsedMs >= EXTENDED_UNRESOLVED_HOURS * HOUR_MS) {
      createAdminNotification({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        notificationType: 'extended_unresolved',
        title: `Long-standing issue: ${ticket.ticketNumber}`,
        description: `Ticket "${ticket.subject}" has remained unresolved for more than ${Math.floor(monitoring.elapsedMs / DAY_MS)} days.`,
        dedupeKey: `extended:${ticket.id}`,
      });
    }

    const recommendedReason = evaluateEscalationReason(ticket, monitoring);
    if (recommendedReason && ticket.escalationStatus === 'none') {
      db.prepare(
        `
        UPDATE support_tickets
        SET escalation_status = 'recommended', escalation_reason = ?
        WHERE id = ? AND escalation_status = 'none'
        `,
      ).run(recommendedReason, ticket.id);

      db.prepare(
        `
        INSERT INTO ticket_escalations (
          id, ticket_id, action_type, reason, triggered_by, approved_by, created_at
        ) VALUES (?, ?, 'recommended', ?, 'system', NULL, ?)
        `,
      ).run(createId('esc'), ticket.id, recommendedReason, nowIso);
    }

    if (recommendedReason && ticket.escalationStatus !== 'escalated') {
      createAdminNotification({
        ticketId: ticket.id,
        ticketNumber: ticket.ticketNumber,
        notificationType: 'escalation_recommended',
        title: `Escalation recommended for ${ticket.ticketNumber}`,
        description: recommendedReason,
        dedupeKey: `esc_rec:${ticket.id}:${recommendedReason.slice(0, 40)}`,
      });
    }
  }

  // Follow-up reminders due now
  const allFollowUps = listFollowUps({ status: 'pending' });
  for (const fu of allFollowUps) {
    if (fu.isDue) {
      createAdminNotification({
        ticketId: fu.ticketId,
        ticketNumber: fu.ticketNumber,
        notificationType: 'followup_due',
        title: `Follow-up due: ${fu.ticketNumber}`,
        description: `Scheduled follow-up for ${fu.customerName}: "${fu.note.slice(0, 120)}"`,
        dedupeKey: `followup_due:${fu.id}`,
      });
    }
  }
}

export function listNotifications(onlyUnread = false): AdminNotification[] {
  syncMonitoringAndNotifications();
  const db = getKnowledgeDb();
  const where = onlyUnread ? 'WHERE is_read = 0' : '';
  const rows = db
    .prepare(
      `
      SELECT
        id,
        ticket_id AS ticketId,
        ticket_number AS ticketNumber,
        notification_type AS notificationType,
        title,
        description,
        is_read AS isRead,
        created_at AS createdAt
      FROM admin_notifications
      ${where}
      ORDER BY is_read ASC, created_at DESC
      LIMIT 100
      `,
    )
    .all() as Array<{
    id: string;
    ticketId: string | null;
    ticketNumber: string | null;
    notificationType: AdminNotification['notificationType'];
    title: string;
    description: string;
    isRead: number;
    createdAt: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    ticketId: r.ticketId || undefined,
    ticketNumber: r.ticketNumber || undefined,
    notificationType: r.notificationType,
    title: r.title,
    description: r.description,
    isRead: Boolean(r.isRead),
    createdAt: r.createdAt,
  }));
}

export function markNotificationRead(id: string): boolean {
  const db = getKnowledgeDb();
  const res = db
    .prepare('UPDATE admin_notifications SET is_read = 1 WHERE id = ?')
    .run(id);
  return Number(res.changes) > 0;
}

export function markAllNotificationsRead(): void {
  const db = getKnowledgeDb();
  db.prepare('UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0').run();
}

const PRIORITY_RANK: Record<TicketPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function getUnresolvedOverview(filters?: {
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
}): UnresolvedOverviewResponse {
  syncMonitoringAndNotifications();
  const db = getKnowledgeDb();
  const targets = getResolutionTargets();
  const allTickets = listAllTicketsRaw();
  const allFollowUps = listFollowUps();
  const nowMs = Date.now();

  const followUpsByTicket = new Map<string, TicketFollowUp[]>();
  for (const fu of allFollowUps) {
    if (fu.status === 'pending') {
      const list = followUpsByTicket.get(fu.ticketId) ?? [];
      list.push(fu);
      followUpsByTicket.set(fu.ticketId, list);
    }
  }

  const allUnresolved: UnresolvedIssueItem[] = [];
  for (const ticket of allTickets) {
    const monitoring = computeMonitoringForTicket(ticket, targets, nowMs);
    if (!monitoring.isUnresolved) {
      continue;
    }

    const pendingFollowUps = followUpsByTicket.get(ticket.id) ?? [];
    const nextFollowUp = pendingFollowUps[0]?.scheduledFor;
    const recReason = evaluateEscalationReason(ticket, monitoring);

    allUnresolved.push({
      ...ticket,
      targetHours: monitoring.targetHours,
      expectedResolutionDate: monitoring.expectedResolutionDate,
      elapsedMs: monitoring.elapsedMs,
      overdueMs: monitoring.overdueMs,
      isOverdue: monitoring.isOverdue,
      daysUnresolved: monitoring.daysUnresolved,
      agingBucket: monitoring.agingBucket,
      nextFollowUpAt: nextFollowUp,
      pendingFollowUpCount: pendingFollowUps.length,
      escalationRecommendedReason:
        ticket.escalationStatus === 'recommended' || recReason
          ? ticket.escalationReason || recReason
          : undefined,
    });
  }

  const metrics: UnresolvedIssuesMetrics = {
    totalUnresolved: allUnresolved.length,
    openIssues: allUnresolved.filter((t) => t.status === 'open').length,
    inProgressIssues: allUnresolved.filter((t) => t.status === 'in_progress')
      .length,
    pendingIssues: allUnresolved.filter((t) => t.status === 'waiting_customer')
      .length,
    escalatedIssues: allUnresolved.filter((t) => t.isEscalated).length,
    overdueIssues: allUnresolved.filter((t) => t.isOverdue).length,
    escalationRecommendedCount: allUnresolved.filter(
      (t) =>
        !t.isEscalated &&
        (t.escalationStatus === 'recommended' ||
          Boolean(t.escalationRecommendedReason)),
    ).length,
    dueFollowUpsCount: allFollowUps.filter((f) => f.isDue).length,
  };

  // Build real DB-backed charts across ALL unresolved issues
  const ageLabels: Array<{ key: AgingBucketId; label: string }> = [
    { key: 'lt_24h', label: '< 24 hours' },
    { key: '1_2_days', label: '1–2 days' },
    { key: '3_5_days', label: '3–5 days' },
    { key: '6_7_days', label: '6–7 days' },
    { key: 'gt_7_days', label: '> 7 days' },
  ];
  const byAge: ChartCountItem[] = ageLabels.map((b) => ({
    key: b.key,
    label: b.label,
    count: allUnresolved.filter((t) => t.agingBucket === b.key).length,
  }));

  const byPriority: ChartCountItem[] = (
    [
      { key: 'urgent', label: 'Urgent' },
      { key: 'high', label: 'High' },
      { key: 'medium', label: 'Medium' },
      { key: 'low', label: 'Low' },
    ] as const
  ).map((p) => ({
    key: p.key,
    label: p.label,
    count: allUnresolved.filter((t) => t.priority === p.key).length,
  }));

  const categoryMap = new Map<string, number>();
  for (const t of allUnresolved) {
    categoryMap.set(t.category, (categoryMap.get(t.category) ?? 0) + 1);
  }
  const byCategory: ChartCountItem[] = Array.from(categoryMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([cat, count]) => ({
      key: cat,
      label: cat,
      count,
    }));

  const byStatus: ChartCountItem[] = [
    { key: 'open', label: 'Open', count: metrics.openIssues },
    {
      key: 'in_progress',
      label: 'In Progress',
      count: metrics.inProgressIssues,
    },
    {
      key: 'waiting_customer',
      label: 'Pending Customer',
      count: metrics.pendingIssues,
    },
    { key: 'escalated', label: 'Escalated', count: metrics.escalatedIssues },
  ];

  // Apply search/filters for the table
  let filtered = allUnresolved.slice();

  if (filters?.summaryCard && filters.summaryCard !== 'all') {
    switch (filters.summaryCard) {
      case 'open':
        filtered = filtered.filter((t) => t.status === 'open');
        break;
      case 'in_progress':
        filtered = filtered.filter((t) => t.status === 'in_progress');
        break;
      case 'pending':
        filtered = filtered.filter((t) => t.status === 'waiting_customer');
        break;
      case 'escalated':
        filtered = filtered.filter((t) => t.isEscalated);
        break;
      case 'overdue':
        filtered = filtered.filter((t) => t.isOverdue);
        break;
    }
  }

  if (filters?.status && filters.status !== 'all') {
    if (filters.status === 'escalated') {
      filtered = filtered.filter((t) => t.isEscalated);
    } else {
      filtered = filtered.filter((t) => t.status === filters.status);
    }
  }

  if (filters?.priority && filters.priority !== 'all') {
    filtered = filtered.filter((t) => t.priority === filters.priority);
  }

  if (filters?.category && filters.category !== 'all') {
    filtered = filtered.filter(
      (t) => t.category.toLowerCase() === filters.category!.toLowerCase(),
    );
  }

  if (filters?.assignedAgent && filters.assignedAgent !== 'all') {
    if (filters.assignedAgent === 'unassigned') {
      filtered = filtered.filter((t) => !t.assignedAgent);
    } else {
      filtered = filtered.filter(
        (t) =>
          (t.assignedAgent || '').toLowerCase() ===
          filters.assignedAgent!.toLowerCase(),
      );
    }
  }

  if (filters?.overdue === 'overdue') {
    filtered = filtered.filter((t) => t.isOverdue);
  } else if (filters?.overdue === 'on_track') {
    filtered = filtered.filter((t) => !t.isOverdue);
  }

  if (filters?.createdDate) {
    filtered = filtered.filter((t) =>
      t.createdAt.startsWith(filters.createdDate!),
    );
  }

  if (filters?.followUpDate) {
    filtered = filtered.filter((t) =>
      (followUpsByTicket.get(t.id) ?? []).some((fu) =>
        fu.scheduledFor.startsWith(filters.followUpDate!),
      ),
    );
  }

  if (filters?.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (t) =>
        t.ticketNumber.toLowerCase().includes(q) ||
        t.customerName.toLowerCase().includes(q) ||
        t.customerEmail.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.assignedAgent || '').toLowerCase().includes(q),
    );
  }

  const sortMode = filters?.sort || 'newest';
  filtered.sort((a, b) => {
    switch (sortMode) {
      case 'oldest':
        return Date.parse(a.createdAt) - Date.parse(b.createdAt);
      case 'highest_priority': {
        const diff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
        if (diff !== 0) return diff;
        return b.elapsedMs - a.elapsedMs;
      }
      case 'longest_unresolved':
        return b.elapsedMs - a.elapsedMs;
      case 'earliest_resolution':
        return (
          Date.parse(a.expectedResolutionDate) -
          Date.parse(b.expectedResolutionDate)
        );
      case 'newest':
      default:
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    }
  });

  const overdueIssues = allUnresolved
    .filter((t) => t.isOverdue)
    .sort((a, b) => b.overdueMs - a.overdueMs);

  const escalationAlerts = allUnresolved.filter(
    (t) =>
      !t.isEscalated &&
      (t.escalationStatus === 'recommended' ||
        Boolean(t.escalationRecommendedReason)),
  );

  const unreadCount = (
    db
      .prepare('SELECT COUNT(*) AS count FROM admin_notifications WHERE is_read = 0')
      .get() as { count: number }
  ).count;

  return {
    metrics,
    issues: filtered,
    overdueIssues,
    escalationAlerts,
    followUps: allFollowUps,
    targets,
    charts: {
      byAge,
      byPriority,
      byCategory,
      byStatus,
    },
    unreadNotificationsCount: Number(unreadCount || 0),
    emailServiceConfigured: isEmailServiceConfigured(),
  };
}

export function getFullTicketDetail(
  idOrNumber: string,
): FullTicketDetailResponse | null {
  const ticket = findTicketByIdOrNumber(idOrNumber);
  if (!ticket) return null;

  const targets = getResolutionTargets();
  const monitoring = computeMonitoringForTicket(ticket, targets);

  return {
    ticket,
    monitoring: {
      isUnresolved: monitoring.isUnresolved,
      targetHours: monitoring.targetHours,
      expectedResolutionDate: monitoring.expectedResolutionDate,
      elapsedMs: monitoring.elapsedMs,
      overdueMs: monitoring.overdueMs,
      isOverdue: monitoring.isOverdue,
      daysUnresolved: monitoring.daysUnresolved,
    },
    notes: listTicketNotes(ticket.id),
    followUps: listFollowUps({ ticketId: ticket.id }),
    followUpMessages: listFollowUpMessages(ticket.id),
    statusHistory: listStatusHistory(ticket.id),
    escalationHistory: listEscalationHistory(ticket.id),
    emailServiceConfigured: isEmailServiceConfigured(),
  };
}
