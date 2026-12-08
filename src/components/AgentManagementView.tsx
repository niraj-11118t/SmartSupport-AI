import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Ticket,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  createSupportAgent,
  fetchAgents,
  updateSupportAgent,
} from '../services/escalationApi.ts';
import type {
  AgentAvailability,
  AgentRole,
  SupportAgent,
} from '../types/support.ts';

interface AgentManagementViewProps {
  onOpenMobileMenu: () => void;
  onOpenTicket?: (ticketIdOrNumber: string) => void;
}

const AGENT_ROLES: AgentRole[] = [
  'Support Agent',
  'Senior Support Specialist',
  'Support Team Lead',
  'Administrator',
];

const AVAILABILITY_META: Record<
  AgentAvailability,
  { label: string; badgeClass: string }
> = {
  available: {
    label: 'Available',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  busy: {
    label: 'Busy',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  offline: {
    label: 'Offline',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

export function AgentManagementView({
  onOpenMobileMenu,
  onOpenTicket,
}: AgentManagementViewProps) {
  const [agents, setAgents] = useState<SupportAgent[]>([]);
  const [departments, setDepartments] = useState<string[]>([
    'General Support',
    'Orders & Delivery',
    'Payments & Billing',
    'Refunds & Returns',
    'Account & Security',
    'Technical Support',
  ]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all');
  const [includeInactive, setIncludeInactive] = useState(true);
  const [expandedAgentId, setExpandedAgentId] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [editingAgent, setEditingAgent] = useState<SupportAgent | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formDepartment, setFormDepartment] = useState('General Support');
  const [formRole, setFormRole] = useState<AgentRole>('Support Agent');
  const [formAvailability, setFormAvailability] =
    useState<AgentAvailability>('available');
  const [formMaxWorkload, setFormMaxWorkload] = useState(5);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAgents = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchAgents({
        includeInactive,
        includeTickets: true,
        department: departmentFilter,
        availability: availabilityFilter,
        search,
      });
      setAgents(res.agents);
      if (res.departments.length > 0) {
        setDepartments(res.departments);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load support agents.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [includeInactive, departmentFilter, availabilityFilter, search]);

  useEffect(() => {
    void loadAgents();
  }, [loadAgents]);

  const openCreateModal = () => {
    setEditingAgent(null);
    setFormName('');
    setFormEmail('');
    setFormDepartment(departments[0] || 'General Support');
    setFormRole('Support Agent');
    setFormAvailability('available');
    setFormMaxWorkload(5);
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (agent: SupportAgent) => {
    setEditingAgent(agent);
    setFormName(agent.name);
    setFormEmail(agent.email);
    setFormDepartment(agent.department);
    setFormRole(agent.role);
    setFormAvailability(agent.availability);
    setFormMaxWorkload(agent.maxWorkload);
    setFormError(null);
    setShowModal(true);
  };

  const handleSaveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError(null);
    setIsSaving(true);
    try {
      if (editingAgent) {
        await updateSupportAgent(editingAgent.id, {
          name: formName.trim(),
          email: formEmail.trim(),
          department: formDepartment,
          role: formRole,
          availability: formAvailability,
          maxWorkload: formMaxWorkload,
        });
        setBanner({
          type: 'success',
          message: `Updated agent profile for ${formName.trim()}.`,
        });
      } else {
        const created = await createSupportAgent({
          name: formName.trim(),
          email: formEmail.trim(),
          department: formDepartment,
          role: formRole,
          availability: formAvailability,
          maxWorkload: formMaxWorkload,
        });
        setBanner({
          type: 'success',
          message: `Added ${created.agent.name} (${created.agent.agentCode}) to the support team.`,
        });
      }
      setShowModal(false);
      await loadAgents();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save agent profile.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickAvailability = async (
    agent: SupportAgent,
    next: AgentAvailability,
  ) => {
    setBanner(null);
    try {
      await updateSupportAgent(agent.id, { availability: next });
      await loadAgents();
      setBanner({
        type: 'success',
        message: `${agent.name} availability set to ${AVAILABILITY_META[next].label}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to update availability.',
      });
    }
  };

  const handleToggleActive = async (agent: SupportAgent) => {
    setBanner(null);
    try {
      await updateSupportAgent(agent.id, { isActive: !agent.isActive });
      await loadAgents();
      setBanner({
        type: 'success',
        message: agent.isActive
          ? `${agent.name} deactivated.`
          : `${agent.name} reactivated.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to update agent status.',
      });
    }
  };

  const activeAgents = agents.filter((a) => a.isActive);
  const availableCount = activeAgents.filter(
    (a) => a.availability === 'available',
  ).length;
  const busyCount = activeAgents.filter((a) => a.availability === 'busy').length;
  const offlineCount = activeAgents.filter(
    (a) => a.availability === 'offline',
  ).length;

  return (
    <div className="flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full overflow-y-auto">
      <header className="flex flex-wrap items-center justify-between gap-4 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 shrink-0"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900">
              Human Agent Management
            </h1>
            <p className="text-xs text-slate-500">
              Configure support representatives, departments, workload limits, and live availability
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAgents()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Human Agent</span>
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 space-y-6">
        {banner && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
            role="status"
          >
            <div className="flex items-center gap-2">
              {banner.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 text-red-700 shrink-0" />
              )}
              <span>{banner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-slate-500 hover:text-slate-800"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Total Agents</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {agents.length}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {activeAgents.length} active
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-emerald-700">Available</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {availableCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Ready for escalation auto-routing
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-amber-700">Busy</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {busyCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Paused for new assignments
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Offline</div>
            <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
              {offlineCount}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Outside shift or signed off
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search agent name, email, code, or role..."
              className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            aria-label="Filter by department"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={availabilityFilter}
            onChange={(e) => setAvailabilityFilter(e.target.value)}
            aria-label="Filter by availability"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none"
          >
            <option value="all">All Availability</option>
            <option value="available">Available</option>
            <option value="busy">Busy</option>
            <option value="offline">Offline</option>
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none px-1">
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(e) => setIncludeInactive(e.target.checked)}
              className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
            />
            <span>Show inactive</span>
          </label>
        </div>

        {/* Agent List */}
        {isLoading ? (
          <div className="space-y-3">
            <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
            <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : agents.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
            <Users className="h-8 w-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-semibold text-slate-900">
              No support agents match your filters
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add a human support specialist or clear filters to view your team roster.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Human Agent</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {agents.map((agent) => {
              const isExpanded = expandedAgentId === agent.id;
              const workloadPct = Math.min(
                100,
                Math.round(
                  (agent.activeTicketCount / Math.max(1, agent.maxWorkload)) * 100,
                ),
              );
              const assignedList = agent.assignedTickets ?? [];

              return (
                <div
                  key={agent.id}
                  className={`rounded-2xl border bg-white transition-colors ${
                    agent.isActive
                      ? 'border-slate-200'
                      : 'border-slate-200/70 bg-slate-50/60 opacity-80'
                  }`}
                >
                  <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div className="h-10 w-10 rounded-xl bg-sky-100 text-sky-800 font-bold text-sm flex items-center justify-center shrink-0">
                        {agent.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {agent.name}
                          </span>
                          <span className="font-mono text-[11px] font-medium text-sky-700">
                            {agent.agentCode}
                          </span>
                          {!agent.isActive && (
                            <span className="rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {agent.email} · {agent.department} · {agent.role}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      {/* Workload Gauge */}
                      <div className="w-36 space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                          <span>Active Workload</span>
                          <span className="font-semibold text-slate-900">
                            {agent.activeTicketCount}/{agent.maxWorkload}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              agent.activeTicketCount >= agent.maxWorkload
                                ? 'bg-red-500'
                                : 'bg-sky-600'
                            }`}
                            style={{ width: `${workloadPct}%` }}
                          />
                        </div>
                      </div>

                      {/* Availability Toggle */}
                      <select
                        value={agent.availability}
                        disabled={!agent.isActive}
                        onChange={(e) =>
                          void handleQuickAvailability(
                            agent,
                            e.target.value as AgentAvailability,
                          )
                        }
                        aria-label={`Set availability for ${agent.name}`}
                        className={`h-9 rounded-xl border px-3 text-xs font-semibold focus:outline-none ${
                          AVAILABILITY_META[agent.availability].badgeClass
                        }`}
                      >
                        <option value="available">Available</option>
                        <option value="busy">Busy</option>
                        <option value="offline">Offline</option>
                      </select>

                      {/* Actions */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedAgentId(isExpanded ? null : agent.id)
                          }
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Ticket className="h-3.5 w-3.5 text-slate-500" />
                          <span className="tabular-nums">
                            Tickets ({assignedList.length})
                          </span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openEditModal(agent)}
                          className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleToggleActive(agent)}
                          className={`inline-flex h-9 items-center gap-1 rounded-xl border px-3 text-xs font-medium whitespace-nowrap ${
                            agent.isActive
                              ? 'border-slate-200 bg-white text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          }`}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>{agent.isActive ? 'Deactivate' : 'Activate'}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 space-y-2.5">
                      <div className="text-xs font-semibold text-slate-700">
                        Active Assigned Tickets ({assignedList.length})
                      </div>
                      {assignedList.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          No active tickets currently assigned to {agent.name}.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {assignedList.map((t) => (
                            <div
                              key={t.id}
                              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-semibold text-sky-700">
                                    {t.ticketNumber}
                                  </span>
                                  <span className="capitalize text-slate-500">
                                    {t.status.replace('_', ' ')} · {t.priority}
                                  </span>
                                </div>
                                <div className="font-medium text-slate-900 truncate mt-0.5">
                                  {t.subject}
                                </div>
                              </div>
                              {onOpenTicket && (
                                <button
                                  type="button"
                                  onClick={() => onOpenTicket(t.id)}
                                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 whitespace-nowrap shrink-0"
                                >
                                  Open
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveAgent}
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingAgent ? `Edit ${editingAgent.name}` : 'Add Support Agent'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Maya Patel"
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="maya.patel@claradesk.io"
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Department
                </label>
                <select
                  value={formDepartment}
                  onChange={(e) => setFormDepartment(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-sky-500 focus:outline-none"
                >
                  {departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Role
                </label>
                <select
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value as AgentRole)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-sky-500 focus:outline-none"
                >
                  {AGENT_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Availability
                </label>
                <select
                  value={formAvailability}
                  onChange={(e) =>
                    setFormAvailability(e.target.value as AgentAvailability)
                  }
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-sky-500 focus:outline-none"
                >
                  <option value="available">Available</option>
                  <option value="busy">Busy</option>
                  <option value="offline">Offline</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Max Concurrent Tickets
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={formMaxWorkload}
                  onChange={(e) =>
                    setFormMaxWorkload(
                      Math.max(1, Math.min(50, Number(e.target.value) || 5)),
                    )
                  }
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>

            {formError && (
              <p className="text-xs text-red-700">{formError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {isSaving
                  ? 'Saving...'
                  : editingAgent
                    ? 'Save Changes'
                    : 'Create Agent'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
