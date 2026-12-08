import { getKnowledgeDb } from './kbDatabase.ts';
import { createId, isValidCustomerEmail } from './ticketDatabase.ts';
import type {
  AgentAvailability,
  AgentPerformanceOverview,
  AgentPerformanceRow,
  AgentRole,
  SupportAgent,
  TicketPriority,
  TicketStatus,
} from '../types/support.ts';

export const AGENT_DEPARTMENTS: readonly string[] = [
  'General Support',
  'Orders & Delivery',
  'Payments & Billing',
  'Refunds & Returns',
  'Account & Security',
  'Technical Support',
];

export const VALID_AGENT_ROLES: readonly AgentRole[] = [
  'Support Agent',
  'Senior Support Specialist',
  'Support Team Lead',
  'Administrator',
];

export const VALID_AVAILABILITIES: readonly AgentAvailability[] = [
  'available',
  'busy',
  'offline',
];

const URGENT_CAPABLE_ROLES = new Set<AgentRole>([
  'Senior Support Specialist',
  'Support Team Lead',
  'Administrator',
]);

export function mapCategoryToDepartment(category: string): string {
  const normalized = category.toLowerCase();
  if (normalized.includes('order') || normalized.includes('delivery')) {
    return 'Orders & Delivery';
  }
  if (normalized.includes('payment') || normalized.includes('billing')) {
    return 'Payments & Billing';
  }
  if (normalized.includes('refund') || normalized.includes('return')) {
    return 'Refunds & Returns';
  }
  if (
    normalized.includes('account') ||
    normalized.includes('login') ||
    normalized.includes('security')
  ) {
    return 'Account & Security';
  }
  if (normalized.includes('tech')) {
    return 'Technical Support';
  }
  return 'General Support';
}

interface AgentDbRow {
  id: string;
  agentCode: string;
  name: string;
  email: string;
  department: string;
  role: AgentRole;
  availability: AgentAvailability;
  isActive: number;
  maxWorkload: number;
  activeTicketCount: number;
  activeEscalationCount: number;
  createdAt: string;
  updatedAt: string;
}

const AGENT_SELECT_SQL = `
  SELECT
    a.id,
    a.agent_code AS agentCode,
    a.name,
    a.email,
    a.department,
    a.role,
    a.availability,
    a.is_active AS isActive,
    a.max_workload AS maxWorkload,
    (
      SELECT COUNT(*) FROM support_tickets t
      WHERE (t.assigned_agent_id = a.id OR (t.assigned_agent_id IS NULL AND LOWER(COALESCE(t.assigned_agent, '')) = LOWER(a.name)))
        AND t.status NOT IN ('resolved', 'closed')
    ) AS activeTicketCount,
    (
      SELECT COUNT(*) FROM escalations e
      WHERE e.assigned_agent_id = a.id
        AND e.status NOT IN ('resolved', 'closed')
    ) AS activeEscalationCount,
    a.created_at AS createdAt,
    a.updated_at AS updatedAt
  FROM support_agents a
`;

function mapAgentRow(row: AgentDbRow): SupportAgent {
  return {
    id: row.id,
    agentCode: row.agentCode,
    name: row.name,
    email: row.email,
    department: row.department,
    role: VALID_AGENT_ROLES.includes(row.role) ? row.role : 'Support Agent',
    availability: VALID_AVAILABILITIES.includes(row.availability)
      ? row.availability
      : 'offline',
    isActive: Boolean(row.isActive),
    maxWorkload: Number(row.maxWorkload || 5),
    activeTicketCount: Number(row.activeTicketCount || 0),
    activeEscalationCount: Number(row.activeEscalationCount || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function generateUniqueAgentCode(): string {
  const db = getKnowledgeDb();
  const rows = db
    .prepare('SELECT agent_code AS code FROM support_agents')
    .all() as Array<{ code: string }>;
  let maxNum = 100;
  for (const r of rows) {
    const match = r.code.match(/AGT-(\d+)/i);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `AGT-${maxNum + 1}`;
}

export function getAgentById(idOrCode: string): SupportAgent | null {
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      ${AGENT_SELECT_SQL}
      WHERE a.id = ? OR LOWER(a.agent_code) = LOWER(?)
      LIMIT 1
      `,
    )
    .get(idOrCode.trim(), idOrCode.trim()) as AgentDbRow | undefined;
  return row ? mapAgentRow(row) : null;
}

export function listAgents(filters?: {
  includeInactive?: boolean;
  department?: string;
  availability?: string;
  search?: string;
  includeAssignedTickets?: boolean;
}): SupportAgent[] {
  const db = getKnowledgeDb();
  const conditions: string[] = [];
  const params: string[] = [];

  if (filters?.includeInactive === false) {
    conditions.push('a.is_active = 1');
  }
  if (filters?.department && filters.department !== 'all') {
    conditions.push('LOWER(a.department) = LOWER(?)');
    params.push(filters.department.trim());
  }
  if (
    filters?.availability &&
    filters.availability !== 'all' &&
    VALID_AVAILABILITIES.includes(filters.availability as AgentAvailability)
  ) {
    conditions.push('a.availability = ?');
    params.push(filters.availability);
  }
  if (filters?.search && filters.search.trim()) {
    const p = `%${filters.search.trim()}%`;
    conditions.push(
      '(a.agent_code LIKE ? OR a.name LIKE ? OR a.email LIKE ? OR a.department LIKE ? OR a.role LIKE ?)',
    );
    params.push(p, p, p, p, p);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const rows = db
    .prepare(
      `
      ${AGENT_SELECT_SQL}
      ${whereClause}
      ORDER BY a.is_active DESC, a.created_at ASC
      `,
    )
    .all(...params) as unknown as AgentDbRow[];

  const agents = rows.map(mapAgentRow);

  if (filters?.includeAssignedTickets) {
    const ticketStmt = db.prepare(`
      SELECT
        id,
        ticket_number AS ticketNumber,
        subject,
        priority,
        status,
        updated_at AS updatedAt
      FROM support_tickets
      WHERE (assigned_agent_id = ? OR (assigned_agent_id IS NULL AND LOWER(COALESCE(assigned_agent, '')) = LOWER(?)))
        AND status NOT IN ('resolved', 'closed')
      ORDER BY updated_at DESC
    `);

    for (const agent of agents) {
      agent.assignedTickets = ticketStmt.all(agent.id, agent.name) as Array<{
        id: string;
        ticketNumber: string;
        subject: string;
        priority: TicketPriority;
        status: TicketStatus;
        updatedAt: string;
      }>;
    }
  }

  return agents;
}

export function createAgent(input: {
  name: string;
  email: string;
  department: string;
  role?: AgentRole;
  availability?: AgentAvailability;
  maxWorkload?: number;
}): SupportAgent {
  const db = getKnowledgeDb();
  const name = input.name.trim().slice(0, 100);
  const email = input.email.trim().toLowerCase().slice(0, 160);
  const department = (input.department || 'General Support').trim().slice(0, 80);
  const role: AgentRole = VALID_AGENT_ROLES.includes(input.role as AgentRole)
    ? (input.role as AgentRole)
    : 'Support Agent';
  const availability: AgentAvailability = VALID_AVAILABILITIES.includes(
    input.availability as AgentAvailability,
  )
    ? (input.availability as AgentAvailability)
    : 'available';
  const maxWorkload = Math.min(
    50,
    Math.max(1, Math.round(Number(input.maxWorkload || 5))),
  );

  if (!name) {
    throw new Error('Agent name is required.');
  }
  if (!isValidCustomerEmail(email)) {
    throw new Error('Please provide a valid agent email address.');
  }

  const existing = db
    .prepare('SELECT id FROM support_agents WHERE LOWER(email) = LOWER(?)')
    .get(email) as { id: string } | undefined;
  if (existing) {
    throw new Error('An agent with this email address already exists.');
  }

  const id = createId('agt');
  const agentCode = generateUniqueAgentCode();
  const now = new Date().toISOString();

  db.prepare(
    `
    INSERT INTO support_agents (
      id, agent_code, name, email, department, role, availability,
      is_active, max_workload, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `,
  ).run(
    id,
    agentCode,
    name,
    email,
    department,
    role,
    availability,
    maxWorkload,
    now,
    now,
  );

  return getAgentById(id)!;
}

export function updateAgent(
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
): SupportAgent | null {
  const existing = getAgentById(idOrCode);
  if (!existing) return null;

  const db = getKnowledgeDb();
  const nextName =
    updates.name !== undefined
      ? updates.name.trim().slice(0, 100) || existing.name
      : existing.name;
  const nextEmail =
    updates.email !== undefined
      ? updates.email.trim().toLowerCase().slice(0, 160)
      : existing.email;

  if (!isValidCustomerEmail(nextEmail)) {
    throw new Error('Please provide a valid agent email address.');
  }

  const dup = db
    .prepare(
      'SELECT id FROM support_agents WHERE LOWER(email) = LOWER(?) AND id != ?',
    )
    .get(nextEmail, existing.id) as { id: string } | undefined;
  if (dup) {
    throw new Error('Another agent already uses this email address.');
  }

  const nextDepartment =
    updates.department !== undefined
      ? updates.department.trim().slice(0, 80) || existing.department
      : existing.department;

  const nextRole =
    updates.role !== undefined
      ? VALID_AGENT_ROLES.includes(updates.role)
        ? updates.role
        : (() => {
            throw new Error('Invalid agent role.');
          })()
      : existing.role;

  const nextAvailability =
    updates.availability !== undefined
      ? VALID_AVAILABILITIES.includes(updates.availability)
        ? updates.availability
        : (() => {
            throw new Error('Invalid availability status.');
          })()
      : existing.availability;

  const nextActive =
    updates.isActive !== undefined ? updates.isActive : existing.isActive;

  const nextMaxWorkload =
    updates.maxWorkload !== undefined
      ? Math.min(50, Math.max(1, Math.round(Number(updates.maxWorkload))))
      : existing.maxWorkload;

  const now = new Date().toISOString();

  db.prepare(
    `
    UPDATE support_agents
    SET
      name = ?,
      email = ?,
      department = ?,
      role = ?,
      availability = ?,
      is_active = ?,
      max_workload = ?,
      updated_at = ?
    WHERE id = ?
    `,
  ).run(
    nextName,
    nextEmail,
    nextDepartment,
    nextRole,
    nextActive ? nextAvailability : 'offline',
    nextActive ? 1 : 0,
    nextMaxWorkload,
    now,
    existing.id,
  );

  // Sync display name on open tickets/escalations if agent was renamed
  if (nextName !== existing.name) {
    db.prepare(
      'UPDATE support_tickets SET assigned_agent = ? WHERE assigned_agent_id = ?',
    ).run(nextName, existing.id);
    db.prepare(
      'UPDATE escalations SET assigned_agent_name = ? WHERE assigned_agent_id = ?',
    ).run(nextName, existing.id);
  }

  return getAgentById(existing.id);
}

export function findBestAvailableAgent(params: {
  category: string;
  department?: string;
  priority: TicketPriority;
}): SupportAgent | null {
  const allAgents = listAgents({ includeInactive: false });
  const targetDepartment =
    params.department || mapCategoryToDepartment(params.category);

  // Determine if the system has any urgent-capable roles configured
  const hasAnyUrgentCapableActiveAgent = allAgents.some((a) =>
    URGENT_CAPABLE_ROLES.has(a.role),
  );

  const eligible = allAgents.filter((agent) => {
    if (!agent.isActive) return false;
    if (agent.availability !== 'available') return false;
    if (agent.activeTicketCount >= agent.maxWorkload) return false;
    if (
      params.priority === 'urgent' &&
      hasAnyUrgentCapableActiveAgent &&
      !URGENT_CAPABLE_ROLES.has(agent.role)
    ) {
      return false;
    }
    return true;
  });

  if (eligible.length === 0) {
    return null;
  }

  const scored = eligible.map((agent) => {
    let score = 0;
    if (agent.department.toLowerCase() === targetDepartment.toLowerCase()) {
      score += 50;
    } else if (agent.department.toLowerCase() === 'general support') {
      score += 15;
    }
    if (params.priority === 'urgent' && URGENT_CAPABLE_ROLES.has(agent.role)) {
      score += 40;
    } else if (
      params.priority === 'high' &&
      URGENT_CAPABLE_ROLES.has(agent.role)
    ) {
      score += 15;
    }
    const loadRatio = agent.activeTicketCount / Math.max(1, agent.maxWorkload);
    score -= loadRatio * 30;
    score -= agent.activeEscalationCount * 3;
    return { agent, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.agent ?? null;
}

export function getAgentPerformance(filters?: {
  agentId?: string;
  dateFrom?: string;
  dateTo?: string;
}): AgentPerformanceOverview {
  const db = getKnowledgeDb();
  const agents = listAgents({ includeInactive: true }).filter((a) =>
    filters?.agentId && filters.agentId !== 'all'
      ? a.id === filters.agentId || a.agentCode === filters.agentId
      : true,
  );

  const fromMs =
    filters?.dateFrom && !Number.isNaN(Date.parse(filters.dateFrom))
      ? Date.parse(filters.dateFrom)
      : null;
  const toMs =
    filters?.dateTo && !Number.isNaN(Date.parse(filters.dateTo))
      ? Date.parse(filters.dateTo) + 86_400_000 - 1
      : null;

  const inRange = (iso: string): boolean => {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return true;
    if (fromMs !== null && ms < fromMs) return false;
    if (toMs !== null && ms > toMs) return false;
    return true;
  };

  const allTickets = db
    .prepare(
      `
      SELECT
        id,
        assigned_agent_id AS assignedAgentId,
        assigned_agent AS assignedAgent,
        status,
        created_at AS createdAt,
        resolved_at AS resolvedAt
      FROM support_tickets
      `,
    )
    .all() as Array<{
    id: string;
    assignedAgentId: string | null;
    assignedAgent: string | null;
    status: TicketStatus;
    createdAt: string;
    resolvedAt: string | null;
  }>;

  const allEscalations = db
    .prepare(
      `
      SELECT
        id,
        assigned_agent_id AS assignedAgentId,
        assigned_agent_name AS assignedAgentName,
        status,
        created_at AS createdAt,
        assigned_at AS assignedAt,
        first_agent_response_at AS firstAgentResponseAt
      FROM escalations
      `,
    )
    .all() as Array<{
    id: string;
    assignedAgentId: string | null;
    assignedAgentName: string | null;
    status: string;
    createdAt: string;
    assignedAt: string | null;
    firstAgentResponseAt: string | null;
  }>;

  const agentResponses = db
    .prepare(
      `
      SELECT sender_id AS senderId, sender_name AS senderName, created_at AS createdAt
      FROM conversation_messages
      WHERE sender_type = 'agent'
      `,
    )
    .all() as Array<{
    senderId: string | null;
    senderName: string;
    createdAt: string;
  }>;

  const rows: AgentPerformanceRow[] = [];
  let sumTotalTickets = 0;
  let sumActiveTickets = 0;
  let sumResolvedTickets = 0;
  let sumPendingEsc = 0;
  const allResolutionDurations: number[] = [];
  const allFirstResponseDurations: number[] = [];

  for (const agent of agents) {
    const matchesAgent = (id: string | null, name: string | null) =>
      id === agent.id ||
      (!id && Boolean(name) && name!.toLowerCase() === agent.name.toLowerCase());

    const agentTickets = allTickets.filter(
      (t) => matchesAgent(t.assignedAgentId, t.assignedAgent) && inRange(t.createdAt),
    );
    const activeTickets = agentTickets.filter(
      (t) => t.status !== 'resolved' && t.status !== 'closed',
    ).length;
    const resolvedTicketsList = agentTickets.filter(
      (t) => t.status === 'resolved' || t.status === 'closed',
    );

    const resolutionDurations: number[] = [];
    for (const t of resolvedTicketsList) {
      if (t.resolvedAt) {
        const diffMin =
          (Date.parse(t.resolvedAt) - Date.parse(t.createdAt)) / 60_000;
        if (Number.isFinite(diffMin) && diffMin >= 0) {
          resolutionDurations.push(diffMin);
          allResolutionDurations.push(diffMin);
        }
      }
    }

    const agentEscs = allEscalations.filter(
      (e) =>
        matchesAgent(e.assignedAgentId, e.assignedAgentName) && inRange(e.createdAt),
    );
    const pendingEscalations = agentEscs.filter(
      (e) => e.status !== 'resolved' && e.status !== 'closed',
    ).length;

    const firstResponseDurations: number[] = [];
    for (const e of agentEscs) {
      if (e.firstAgentResponseAt) {
        const baseIso = e.assignedAt || e.createdAt;
        const diffMin =
          (Date.parse(e.firstAgentResponseAt) - Date.parse(baseIso)) / 60_000;
        if (Number.isFinite(diffMin) && diffMin >= 0) {
          firstResponseDurations.push(diffMin);
          allFirstResponseDurations.push(diffMin);
        }
      }
    }

    const totalAgentResponses = agentResponses.filter(
      (r) =>
        (r.senderId === agent.id ||
          r.senderName.toLowerCase() === agent.name.toLowerCase()) &&
        inRange(r.createdAt),
    ).length;

    sumTotalTickets += agentTickets.length;
    sumActiveTickets += activeTickets;
    sumResolvedTickets += resolvedTicketsList.length;
    sumPendingEsc += pendingEscalations;

    rows.push({
      agentId: agent.id,
      agentCode: agent.agentCode,
      agentName: agent.name,
      email: agent.email,
      department: agent.department,
      role: agent.role,
      availability: agent.availability,
      isActive: agent.isActive,
      totalAssignedTickets: agentTickets.length,
      activeTickets,
      resolvedTickets: resolvedTicketsList.length,
      avgResolutionMinutes:
        resolutionDurations.length > 0
          ? Number(
              (
                resolutionDurations.reduce((acc, v) => acc + v, 0) /
                resolutionDurations.length
              ).toFixed(1),
            )
          : null,
      pendingEscalations,
      avgFirstResponseMinutes:
        firstResponseDurations.length > 0
          ? Number(
              (
                firstResponseDurations.reduce((acc, v) => acc + v, 0) /
                firstResponseDurations.length
              ).toFixed(1),
            )
          : null,
      totalAgentResponses,
    });
  }

  return {
    summary: {
      totalAssignedTickets: sumTotalTickets,
      activeTickets: sumActiveTickets,
      resolvedTickets: sumResolvedTickets,
      avgResolutionMinutes:
        allResolutionDurations.length > 0
          ? Number(
              (
                allResolutionDurations.reduce((acc, v) => acc + v, 0) /
                allResolutionDurations.length
              ).toFixed(1),
            )
          : null,
      pendingEscalations: sumPendingEsc,
      avgFirstResponseMinutes:
        allFirstResponseDurations.length > 0
          ? Number(
              (
                allFirstResponseDurations.reduce((acc, v) => acc + v, 0) /
                allFirstResponseDurations.length
              ).toFixed(1),
            )
          : null,
    },
    agents: rows,
  };
}
