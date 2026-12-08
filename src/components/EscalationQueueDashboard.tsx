import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Headphones,
  History,
  Menu,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  assignEscalationToAgent,
  autoAssignEscalation,
  fetchEscalationDetail,
  fetchEscalationsQueue,
} from '../services/escalationApi.ts';
import type {
  EscalationDetailResponse,
  EscalationQueueOverview,
  EscalationQueueStatus,
  EscalationRecord,
  TicketPriority,
} from '../types/support.ts';

interface EscalationQueueDashboardProps {
  onOpenMobileMenu: () => void;
  onOpenLiveSupport: (escalationId: string) => void;
  onOpenTicket: (ticketIdOrNumber: string) => void;
}

const STATUS_LABELS: Record<
  EscalationQueueStatus,
  { label: string; className: string }
> = {
  waiting_for_agent: {
    label: 'Waiting for Agent',
    className: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  assigned: {
    label: 'Assigned',
    className: 'border-sky-200 bg-sky-50 text-sky-800',
  },
  in_progress: {
    label: 'In Progress',
    className: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  waiting_customer: {
    label: 'Waiting Customer',
    className: 'border-violet-200 bg-violet-50 text-violet-800',
  },
  resolved: {
    label: 'Resolved',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  closed: {
    label: 'Closed',
    className: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

const PRIORITY_CLASS: Record<TicketPriority, string> = {
  low: 'text-slate-600',
  medium: 'text-sky-700',
  high: 'text-orange-700 font-semibold',
  urgent: 'text-red-700 font-bold',
};

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function EscalationQueueDashboard({
  onOpenMobileMenu,
  onOpenLiveSupport,
  onOpenTicket,
}: EscalationQueueDashboardProps) {
  const [overview, setOverview] = useState<EscalationQueueOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');

  const [assignModalItem, setAssignModalItem] =
    useState<EscalationRecord | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [isAssigning, setIsAssigning] = useState(false);

  const [historyDetail, setHistoryDetail] =
    useState<EscalationDetailResponse | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const loadQueue = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchEscalationsQueue({
        search,
        status: statusFilter,
        priority: priorityFilter,
        department: departmentFilter,
        assignedAgentId: agentFilter,
      });
      setOverview(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load escalation queue.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [search, statusFilter, priorityFilter, departmentFilter, agentFilter]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const handleOpenAssignModal = (item: EscalationRecord) => {
    setAssignModalItem(item);
    setSelectedAgentId(item.assignedAgentId || '');
  };

  const handleSubmitAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalItem || isAssigning) return;
    setIsAssigning(true);
    setBanner(null);
    try {
      await assignEscalationToAgent(assignModalItem.id, {
        agentId: selectedAgentId || null,
      });
      setAssignModalItem(null);
      await loadQueue();
      setBanner({
        type: 'success',
        message: selectedAgentId
          ? `Assigned ${assignModalItem.escalationNumber} and notified customer.`
          : `Returned ${assignModalItem.escalationNumber} to the waiting queue.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to assign support agent.',
      });
    } finally {
      setIsAssigning(false);
    }
  };

  const handleAutoAssign = async (item: EscalationRecord) => {
    setBanner(null);
    try {
      const detail = await autoAssignEscalation(item.id);
      await loadQueue();
      setBanner({
        type: 'success',
        message: `Auto-assigned ${item.escalationNumber} to ${
          detail.escalation.assignedAgentName || 'support representative'
        }.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'No available agent could be auto-assigned.',
      });
    }
  };

  const handleOpenHistory = async (item: EscalationRecord) => {
    setIsLoadingHistory(true);
    try {
      const detail = await fetchEscalationDetail(item.id);
      setHistoryDetail(detail);
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to load escalation history.',
      });
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const metrics = overview?.metrics;
  const escalations = overview?.escalations ?? [];
  const agents = overview?.agents ?? [];
  const departments = overview?.departments ?? [];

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
              Escalation Queue & Audit History
            </h1>
            <p className="text-xs text-slate-500">
              Monitor AI-to-human handovers, waiting queues, agent assignments, and complete escalation transcripts
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadQueue()}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh Queue</span>
        </button>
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
              aria-label="Dismiss message"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* KPI Cards */}
        {metrics && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Total</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.total}
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="text-xs font-medium text-amber-800">
                Waiting for Agent
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.waitingForAgent}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-sky-700 font-medium">Assigned</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.assigned}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-emerald-700 font-medium">
                In Progress
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.inProgress}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-violet-700 font-medium">
                Waiting Customer
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.waitingCustomer}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-600 font-medium">
                Resolved / Closed
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {metrics.resolved + metrics.closed}
              </div>
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ESC ID, Ticket ID, customer, subject..."
              className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/60 pl-9 pr-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          >
            <option value="all">All Statuses</option>
            <option value="waiting_for_agent">Waiting for Agent</option>
            <option value="assigned">Assigned</option>
            <option value="in_progress">In Progress</option>
            <option value="waiting_customer">Waiting on Customer</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            aria-label="Filter by department"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            aria-label="Filter by assigned agent"
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800"
          >
            <option value="all">All Agents</option>
            <option value="unassigned">Unassigned Only</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>

        {/* Queue Table */}
        {isLoading ? (
          <div className="space-y-3">
            <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
            <div className="h-24 rounded-2xl border border-slate-200 bg-white animate-pulse" />
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
            {errorMsg}
          </div>
        ) : escalations.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <Headphones className="h-8 w-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-semibold text-slate-900">
              No escalated conversations match your filters
            </h2>
            <p className="text-xs text-slate-500">
              Escalations appear here automatically when customers request a human agent or AI triggers handover.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Escalation & Ticket</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Issue & Reason</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Assigned Agent</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Escalated At</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {escalations.map((item) => {
                  const statusMeta = STATUS_LABELS[item.status];
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/60 align-top"
                    >
                      <td className="py-3.5 px-4 space-y-1 whitespace-nowrap">
                        <div className="font-mono font-semibold text-sky-700 tabular-nums">
                          {item.escalationNumber}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenTicket(item.ticketId)}
                          className="font-mono text-[11px] font-medium text-slate-600 hover:text-sky-700 underline-offset-2 hover:underline tabular-nums"
                        >
                          {item.ticketNumber}
                        </button>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">
                          {item.customerName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {item.customerEmail}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 max-w-xs space-y-1">
                        <div className="font-semibold text-slate-900 truncate">
                          {item.issueSubject}
                        </div>
                        <div className="text-[11px] text-slate-600 line-clamp-2">
                          {item.escalationReason}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {item.department}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap capitalize">
                        <span className={PRIORITY_CLASS[item.priority]}>
                          {item.priority}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {item.assignedAgentName ? (
                          <div className="font-medium text-slate-900">
                            {item.assignedAgentName}
                          </div>
                        ) : (
                          <span className="text-amber-700 font-medium">
                            Unassigned
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-lg border px-2 py-1 text-[11px] font-semibold ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-600 tabular-nums">
                        {formatDateTime(item.createdAt)}
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.status === 'waiting_for_agent' && (
                            <button
                              type="button"
                              onClick={() => void handleAutoAssign(item)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
                              title="Run intelligent auto-assignment"
                            >
                              <Sparkles className="h-3 w-3" />
                              <span>Auto-Assign</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenAssignModal(item)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <UserCheck className="h-3 w-3" />
                            <span>
                              {item.assignedAgentId ? 'Reassign' : 'Assign'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenLiveSupport(item.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                          >
                            <Headphones className="h-3 w-3" />
                            <span>Live Desk</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenHistory(item)}
                            disabled={isLoadingHistory}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <History className="h-3 w-3" />
                            <span>History</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Assign / Reassign Modal */}
      {assignModalItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitAssign}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">
                Assign Support Agent · {assignModalItem.escalationNumber}
              </h2>
              <button
                type="button"
                onClick={() => setAssignModalItem(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600">
              {assignModalItem.issueSubject} ({assignModalItem.department} ·{' '}
              <span className="capitalize">{assignModalItem.priority}</span>)
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Select Support Representative
              </label>
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900"
              >
                <option value="">Unassigned (Return to Waiting Queue)</option>
                {agents
                  .filter((a) => a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} — {a.department} ({a.availability},{' '}
                      {a.activeTicketCount}/{a.maxWorkload})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignModalItem(null)}
                className="h-9 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isAssigning}
                className="h-9 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {isAssigning ? 'Saving...' : 'Save Assignment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Escalation History & Audit Modal */}
      {historyDetail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl h-full bg-white border-l border-slate-200 flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                  <span className="font-semibold text-sky-700">
                    {historyDetail.escalation.escalationNumber}
                  </span>
                  <span>·</span>
                  <span>{historyDetail.escalation.ticketNumber}</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-0.5">
                  Escalation Audit Log & Transcript
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setHistoryDetail(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close history drawer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
              {/* Metadata Summary */}
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div>
                  <div className="text-slate-500">Customer</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {historyDetail.escalation.customerName} (
                    {historyDetail.escalation.customerEmail})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Assigned Agent</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {historyDetail.escalation.assignedAgentName || 'Unassigned'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Escalated At</div>
                  <div className="font-medium text-slate-800 mt-0.5 tabular-nums">
                    {formatDateTime(historyDetail.escalation.createdAt)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Assigned / Closed</div>
                  <div className="font-medium text-slate-800 mt-0.5 tabular-nums">
                    {formatDateTime(historyDetail.escalation.assignedAt)} /{' '}
                    {formatDateTime(
                      historyDetail.escalation.closedAt ||
                        historyDetail.escalation.resolvedAt,
                    )}
                  </div>
                </div>
                <div className="col-span-2 pt-2 border-t border-slate-200">
                  <div className="text-slate-500">Escalation Reason</div>
                  <div className="text-slate-900 font-medium mt-0.5">
                    {historyDetail.escalation.escalationReason}
                  </div>
                </div>
                {historyDetail.escalation.resolutionDetails && (
                  <div className="col-span-2 pt-2 border-t border-slate-200">
                    <div className="text-emerald-700 font-semibold">
                      Resolution Summary
                    </div>
                    <div className="text-slate-800 mt-0.5">
                      {historyDetail.escalation.resolutionDetails}
                    </div>
                  </div>
                )}
              </div>

              {/* AI Handover Brief */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  AI Issue Summary & Prior Troubleshooting
                </h3>
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 text-slate-800 leading-relaxed">
                  {historyDetail.escalation.aiSummary}
                </div>
              </div>

              {/* Complete Conversation & Responses */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  Full Conversation & Agent Responses (
                  {historyDetail.messages.length})
                </h3>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {historyDetail.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`rounded-xl border p-3 space-y-1 ${
                        m.senderType === 'agent'
                          ? 'border-emerald-200 bg-emerald-50/50'
                          : m.senderType === 'customer'
                            ? 'border-slate-200 bg-slate-50'
                            : 'border-sky-100 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-800">
                          {m.senderName} ({m.senderType})
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {formatDateTime(m.createdAt)}
                        </span>
                      </div>
                      <p className="text-slate-700 whitespace-pre-wrap">
                        {m.content}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Timeline Events */}
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-sky-600" />
                  <span>Escalation Audit Events ({historyDetail.timeline.length})</span>
                </h3>
                <ul className="space-y-2">
                  {historyDetail.timeline.map((evt) => (
                    <li
                      key={evt.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold text-slate-900 capitalize">
                          {evt.eventType.replace(/_/g, ' ')}
                        </span>
                        <span className="text-slate-500"> · {evt.actorName}</span>
                        {evt.details && (
                          <div className="text-slate-600 mt-0.5">
                            {evt.details}
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {formatDateTime(evt.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 flex justify-end gap-2 bg-slate-50">
              <button
                type="button"
                onClick={() => {
                  const eid = historyDetail.escalation.id;
                  setHistoryDetail(null);
                  onOpenLiveSupport(eid);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>Open in Live Support</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
