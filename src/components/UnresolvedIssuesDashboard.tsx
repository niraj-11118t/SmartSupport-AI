import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BellRing,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  Flame,
  Inbox,
  Mail,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addSupportTicketNote,
  updateSupportTicket,
} from '../services/ticketApi.ts';
import {
  assignSupportTicketAgent,
  escalateSupportTicket,
  fetchUnresolvedOverview,
  saveResolutionTargets,
  saveTicketFollowUpMessage,
  scheduleTicketFollowUp,
  updateFollowUpReminderStatus,
} from '../services/unresolvedApi.ts';
import type {
  ChartCountItem,
  ResolutionTargets,
  TicketPriority,
  TicketStatus,
  UnresolvedIssueItem,
  UnresolvedOverviewResponse,
} from '../types/support.ts';

interface UnresolvedIssuesDashboardProps {
  onOpenTicket: (ticketIdOrNumber: string) => void;
  onOpenMobileMenu: () => void;
  onNotificationsChanged?: () => void;
}

const TICKET_CATEGORIES = [
  'Order Tracking',
  'Account Assistance',
  'Refunds & Returns',
  'Technical Support',
  'Human Escalation',
  'Payments and Billing',
  'Product & Service Info',
  'General Inquiry',
];

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function getLocalTimezoneLabel(): string {
  try {
    return (
      Intl.DateTimeFormat([], { timeZoneName: 'short' })
        .formatToParts(new Date())
        .find((p) => p.type === 'timeZoneName')?.value || 'Local'
    );
  } catch {
    return 'Local';
  }
}

function getPriorityStyle(priority: TicketPriority) {
  switch (priority) {
    case 'urgent':
      return {
        label: 'Urgent',
        textClass: 'text-red-700',
        barClass: 'bg-red-500',
        Icon: Flame,
      };
    case 'high':
      return {
        label: 'High',
        textClass: 'text-orange-700',
        barClass: 'bg-orange-500',
        Icon: AlertTriangle,
      };
    case 'medium':
      return {
        label: 'Medium',
        textClass: 'text-sky-700',
        barClass: 'bg-sky-500',
        Icon: Clock,
      };
    case 'low':
      return {
        label: 'Low',
        textClass: 'text-slate-600',
        barClass: 'bg-slate-400',
        Icon: Clock,
      };
  }
}

function getStatusStyle(status: TicketStatus) {
  switch (status) {
    case 'open':
      return { label: 'Open', textClass: 'text-sky-700', Icon: Inbox };
    case 'in_progress':
      return {
        label: 'In Progress',
        textClass: 'text-blue-700',
        Icon: Clock,
      };
    case 'waiting_customer':
      return {
        label: 'Pending Customer',
        textClass: 'text-amber-700',
        Icon: AlertCircle,
      };
    case 'resolved':
      return {
        label: 'Resolved',
        textClass: 'text-emerald-700',
        Icon: CheckCircle2,
      };
    case 'closed':
      return {
        label: 'Closed',
        textClass: 'text-slate-500',
        Icon: CheckCircle2,
      };
  }
}

function ChartCard({
  title,
  items,
  colorFn,
}: {
  title: string;
  items: ChartCountItem[];
  colorFn?: (key: string) => string;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((sum, i) => sum + i.count, 0);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-900">{title}</h3>
        <span className="text-[11px] text-slate-500 tabular-nums">
          {total} {total === 1 ? 'issue' : 'issues'}
        </span>
      </div>
      {items.length === 0 || total === 0 ? (
        <div className="py-6 text-center text-xs text-slate-400">
          No unresolved issues recorded
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => {
            const pct = Math.round((item.count / max) * 100);
            const barColor = colorFn ? colorFn(item.key) : 'bg-sky-500';
            return (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 truncate pr-2">
                    {item.label}
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                    {item.count}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${item.count > 0 ? Math.max(6, pct) : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function UnresolvedIssuesDashboard({
  onOpenTicket,
  onOpenMobileMenu,
  onNotificationsChanged,
}: UnresolvedIssuesDashboardProps) {
  const [data, setData] = useState<UnresolvedOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [activeTab, setActiveTab] = useState<'issues' | 'followups'>('issues');
  const [showCharts, setShowCharts] = useState(true);

  // Filters & sorting
  const [summaryCard, setSummaryCard] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [overdueFilter, setOverdueFilter] = useState('all');
  const [createdDateFilter, setCreatedDateFilter] = useState('');
  const [followUpDateFilter, setFollowUpDateFilter] = useState('');
  const [sortMode, setSortMode] = useState('newest');

  // Follow-up tab filters
  const [followUpStatusFilter, setFollowUpStatusFilter] = useState('all');
  const [followUpSearch, setFollowUpSearch] = useState('');

  // Modals
  const [targetsModalOpen, setTargetsModalOpen] = useState(false);
  const [draftTargets, setDraftTargets] = useState<ResolutionTargets>({
    urgent: 4,
    high: 24,
    medium: 48,
    low: 72,
  });
  const [savingTargets, setSavingTargets] = useState(false);

  const [statusModalIssue, setStatusModalIssue] =
    useState<UnresolvedIssueItem | null>(null);
  const [nextStatus, setNextStatus] = useState<TicketStatus>('in_progress');
  const [statusReason, setStatusReason] = useState('');

  const [assignModalIssue, setAssignModalIssue] =
    useState<UnresolvedIssueItem | null>(null);
  const [agentInput, setAgentInput] = useState('');

  const [noteModalIssue, setNoteModalIssue] =
    useState<UnresolvedIssueItem | null>(null);
  const [noteAuthor, setNoteAuthor] = useState('Support Admin');
  const [noteBody, setNoteBody] = useState('');

  const [escalateModalIssue, setEscalateModalIssue] =
    useState<UnresolvedIssueItem | null>(null);
  const [escalateReason, setEscalateReason] = useState('');

  const [followUpModalIssue, setFollowUpModalIssue] =
    useState<UnresolvedIssueItem | null>(null);
  const [followUpModalTab, setFollowUpModalTab] = useState<'message' | 'reminder'>('message');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);

  const [scheduleTicketRef, setScheduleTicketRef] = useState('');
  const [scheduleDateTime, setScheduleDateTime] = useState('');
  const [scheduleNote, setScheduleNote] = useState('');
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [resolveConfirmIssue, setResolveConfirmIssue] =
    useState<UnresolvedIssueItem | null>(null);

  const tzLabel = useMemo(() => getLocalTimezoneLabel(), []);

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const res = await fetchUnresolvedOverview({
        search,
        priority: priorityFilter,
        category: categoryFilter,
        status: statusFilter,
        assignedAgent: agentFilter,
        overdue: overdueFilter,
        createdDate: createdDateFilter,
        followUpDate: followUpDateFilter,
        summaryCard,
        sort: sortMode,
      });
      setData(res);
      setDraftTargets(res.targets);
      onNotificationsChanged?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load unresolved issues.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [
    search,
    priorityFilter,
    categoryFilter,
    statusFilter,
    agentFilter,
    overdueFilter,
    createdDateFilter,
    followUpDateFilter,
    summaryCard,
    sortMode,
    onNotificationsChanged,
  ]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const distinctAgents = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const item of data.issues) {
      if (item.assignedAgent) set.add(item.assignedAgent);
    }
    return Array.from(set).sort();
  }, [data]);

  const filteredFollowUps = useMemo(() => {
    if (!data) return [];
    return data.followUps.filter((fu) => {
      if (followUpStatusFilter !== 'all' && fu.status !== followUpStatusFilter) {
        return false;
      }
      if (followUpSearch.trim()) {
        const q = followUpSearch.trim().toLowerCase();
        return (
          (fu.ticketNumber || '').toLowerCase().includes(q) ||
          (fu.customerName || '').toLowerCase().includes(q) ||
          (fu.ticketSubject || '').toLowerCase().includes(q) ||
          fu.note.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [data, followUpStatusFilter, followUpSearch]);

  const resetAllFilters = () => {
    setSummaryCard('all');
    setSearch('');
    setPriorityFilter('all');
    setCategoryFilter('all');
    setStatusFilter('all');
    setAgentFilter('all');
    setOverdueFilter('all');
    setCreatedDateFilter('');
    setFollowUpDateFilter('');
    setSortMode('newest');
  };

  const applyFollowUpTemplate = (
    issue: UnresolvedIssueItem,
    template: 'standard' | 'pending' | 'escalation',
  ) => {
    if (template === 'standard') {
      setMsgSubject(`Follow-up on Support Request ${issue.ticketNumber}: ${issue.subject}`);
      setMsgBody(
        `Hello ${issue.customerName},\n\nWe are following up regarding your support request ${issue.ticketNumber} (${issue.subject}).\n\nOur support team is actively reviewing your case. Please let us know if you have any additional details to share or if the issue has already been resolved.\n\nBest regards,\nClaraDesk Customer Support`,
      );
    } else if (template === 'pending') {
      setMsgSubject(`Action Needed: Update on Your Ticket ${issue.ticketNumber}`);
      setMsgBody(
        `Hello ${issue.customerName},\n\nWe are following up on ticket ${issue.ticketNumber} as we are waiting for your reply to proceed with resolving "${issue.subject}".\n\nPlease respond whenever convenient so we can continue assisting you.\n\nBest regards,\nClaraDesk Customer Support`,
      );
    } else {
      setMsgSubject(`Priority Update for Support Ticket ${issue.ticketNumber}`);
      setMsgBody(
        `Hello ${issue.customerName},\n\nWe are following up regarding your support request ${issue.ticketNumber}. Your issue has been escalated to a senior specialist for priority review.\n\nWe appreciate your patience and will share an update as soon as our review completes.\n\nBest regards,\nClaraDesk Customer Support`,
      );
    }
  };

  const openFollowUpForIssue = (
    issue: UnresolvedIssueItem,
    tab: 'message' | 'reminder' = 'message',
  ) => {
    setModalError(null);
    setCopiedMsg(false);
    setFollowUpModalIssue(issue);
    setFollowUpModalTab(tab);
    applyFollowUpTemplate(issue, 'standard');
    setScheduleTicketRef(issue.id);
    const tomorrow = new Date(Date.now() + 24 * 3_600_000);
    setScheduleDateTime(tomorrow.toISOString().slice(0, 16));
    setScheduleNote('');
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTargets(true);
    setModalError(null);
    try {
      await saveResolutionTargets({
        urgent: Number(draftTargets.urgent),
        high: Number(draftTargets.high),
        medium: Number(draftTargets.medium),
        low: Number(draftTargets.low),
      });
      setTargetsModalOpen(false);
      setBanner({
        type: 'success',
        message: 'Resolution SLA targets updated.',
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to save targets.',
      );
    } finally {
      setSavingTargets(false);
    }
  };

  const handleUpdateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusModalIssue) return;
    setIsSubmittingModal(true);
    setModalError(null);
    try {
      await updateSupportTicket(statusModalIssue.id, {
        status: nextStatus,
        reason: statusReason.trim() || undefined,
      });
      setStatusModalIssue(null);
      setStatusReason('');
      setBanner({
        type: 'success',
        message: `Updated ${statusModalIssue.ticketNumber} status.`,
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to update status.',
      );
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleAssignAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalIssue) return;
    setIsSubmittingModal(true);
    setModalError(null);
    try {
      await assignSupportTicketAgent(assignModalIssue.id, {
        assignedAgent: agentInput.trim(),
      });
      setAssignModalIssue(null);
      setBanner({
        type: 'success',
        message: agentInput.trim()
          ? `Assigned ${assignModalIssue.ticketNumber} to ${agentInput.trim()}.`
          : `Unassigned agent from ${assignModalIssue.ticketNumber}.`,
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to assign agent.',
      );
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteModalIssue) return;
    setIsSubmittingModal(true);
    setModalError(null);
    try {
      await addSupportTicketNote(noteModalIssue.id, {
        authorName: noteAuthor.trim() || 'Support Admin',
        content: noteBody.trim(),
      });
      setNoteModalIssue(null);
      setNoteBody('');
      setBanner({
        type: 'success',
        message: `Added internal note to ${noteModalIssue.ticketNumber}.`,
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to add note.',
      );
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleEscalateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!escalateModalIssue) return;
    setIsSubmittingModal(true);
    setModalError(null);
    try {
      await escalateSupportTicket(escalateModalIssue.id, {
        reason: escalateReason.trim(),
        actionType:
          escalateModalIssue.escalationStatus === 'recommended'
            ? 'approved'
            : 'manual',
      });
      setEscalateModalIssue(null);
      setEscalateReason('');
      setBanner({
        type: 'success',
        message: `Escalated ${escalateModalIssue.ticketNumber} and recorded escalation history.`,
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to escalate issue.',
      );
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleQuickApproveEscalation = async (issue: UnresolvedIssueItem) => {
    try {
      await escalateSupportTicket(issue.id, {
        reason:
          issue.escalationRecommendedReason ||
          issue.escalationReason ||
          'Approved automated escalation alert.',
        actionType: 'approved',
      });
      setBanner({
        type: 'success',
        message: `Approved escalation for ${issue.ticketNumber}.`,
      });
      await loadOverview();
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to approve escalation.',
      });
    }
  };

  const handleSaveFollowUpMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!followUpModalIssue) return;
    setIsSubmittingModal(true);
    setModalError(null);
    try {
      await saveTicketFollowUpMessage(followUpModalIssue.id, {
        subject: msgSubject,
        body: msgBody,
        addToTranscript: true,
      });
      setFollowUpModalIssue(null);
      setBanner({
        type: 'success',
        message: `Follow-up draft saved to ${followUpModalIssue.ticketNumber} history.`,
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to save message draft.',
      );
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleScheduleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = followUpModalIssue?.id || scheduleTicketRef;
    if (!targetId) {
      setModalError('Please choose a ticket.');
      return;
    }
    setIsSubmittingModal(true);
    setModalError(null);
    try {
      await scheduleTicketFollowUp(targetId, {
        scheduledFor: new Date(scheduleDateTime).toISOString(),
        note: scheduleNote,
      });
      setFollowUpModalIssue(null);
      setScheduleNote('');
      setBanner({
        type: 'success',
        message: 'Follow-up reminder scheduled.',
      });
      await loadOverview();
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Unable to schedule follow-up.',
      );
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleMarkResolved = async () => {
    if (!resolveConfirmIssue) return;
    setIsSubmittingModal(true);
    try {
      await updateSupportTicket(resolveConfirmIssue.id, {
        status: 'resolved',
        reason: 'Marked as resolved from Unresolved Issues dashboard',
      });
      setResolveConfirmIssue(null);
      setBanner({
        type: 'success',
        message: `${resolveConfirmIssue.ticketNumber} marked as Resolved and removed from active unresolved issues.`,
      });
      await loadOverview();
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to resolve issue.',
      });
      setResolveConfirmIssue(null);
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleToggleFollowUpDone = async (id: string, status: 'completed' | 'cancelled') => {
    try {
      await updateFollowUpReminderStatus(id, status);
      await loadOverview();
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to update reminder.',
      });
    }
  };

  const metrics = data?.metrics;

  const summaryCards = [
    {
      key: 'all',
      label: 'Total Unresolved',
      value: metrics?.totalUnresolved ?? 0,
      accent: 'text-sky-700',
      Icon: AlertCircle,
    },
    {
      key: 'open',
      label: 'Open Issues',
      value: metrics?.openIssues ?? 0,
      accent: 'text-sky-700',
      Icon: Inbox,
    },
    {
      key: 'in_progress',
      label: 'In Progress',
      value: metrics?.inProgressIssues ?? 0,
      accent: 'text-blue-700',
      Icon: Clock,
    },
    {
      key: 'pending',
      label: 'Pending Issues',
      value: metrics?.pendingIssues ?? 0,
      accent: 'text-amber-700',
      Icon: BellRing,
    },
    {
      key: 'escalated',
      label: 'Escalated Issues',
      value: metrics?.escalatedIssues ?? 0,
      accent: 'text-orange-700',
      Icon: ShieldAlert,
    },
    {
      key: 'overdue',
      label: 'Overdue Issues',
      value: metrics?.overdueIssues ?? 0,
      accent: 'text-red-700',
      Icon: Flame,
    },
  ];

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
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              Unresolved Issues
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Monitor open, pending, escalated, and overdue issues with SLA tracking and follow-ups
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setTargetsModalOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Settings2 className="h-3.5 w-3.5 shrink-0" />
            <span>SLA Targets</span>
          </button>

          <button
            type="button"
            onClick={() => void loadOverview()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 py-6 space-y-6">
        {(error || banner) && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
              error || banner?.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
            role="status"
          >
            <div className="flex items-center gap-2">
              {error || banner?.type === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              <span>{error || banner?.message}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setBanner(null);
              }}
              className="text-slate-500 hover:text-slate-800"
              aria-label="Dismiss message"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Clickable Summary Cards */}
        <section aria-label="Unresolved Issue Summary">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {summaryCards.map((card) => {
              const isActive = summaryCard === card.key;
              return (
                <button
                  key={card.key}
                  type="button"
                  onClick={() => {
                    setActiveTab('issues');
                    setSummaryCard((prev) =>
                      prev === card.key && card.key !== 'all' ? 'all' : card.key,
                    );
                  }}
                  className={`text-left rounded-2xl border bg-white p-4 transition-all hover:border-sky-300 ${
                    isActive
                      ? 'border-sky-500 ring-2 ring-sky-100'
                      : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
                    <span className="truncate">{card.label}</span>
                    <card.Icon className={`h-4 w-4 shrink-0 ${card.accent}`} />
                  </div>
                  <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                    {isLoading ? '—' : card.value}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Overdue Monitor & Escalation Recommendations */}
        {data && (data.overdueIssues.length > 0 || data.escalationAlerts.length > 0) && (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Overdue Monitor */}
            <div className="rounded-2xl border border-red-200/80 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-red-100 bg-red-50/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-red-900">
                  <Flame className="h-4 w-4 text-red-600 shrink-0" />
                  <span>Overdue Issues ({data.overdueIssues.length})</span>
                </div>
                <span className="text-[11px] text-red-700">
                  Timezone: {tzLabel}
                </span>
              </div>
              {data.overdueIssues.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  No unresolved issues are currently overdue.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {data.overdueIssues.map((issue) => {
                    const pStyle = getPriorityStyle(issue.priority);
                    return (
                      <li
                        key={issue.id}
                        className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => onOpenTicket(issue.id)}
                              className="font-mono font-semibold text-sky-700 hover:underline tabular-nums"
                            >
                              {issue.ticketNumber}
                            </button>
                            <span className={`font-semibold ${pStyle.textClass}`}>
                              {pStyle.label}
                            </span>
                            <span className="text-red-700 font-semibold tabular-nums">
                              Overdue by {formatDuration(issue.overdueMs)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs text-slate-700 truncate">
                            {issue.subject} · Elapsed {formatDuration(issue.elapsedMs)} (Target{' '}
                            {issue.targetHours}h)
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenTicket(issue.id)}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 shrink-0"
                        >
                          View
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Escalation Recommendations */}
            <div className="rounded-2xl border border-orange-200/80 bg-white overflow-hidden">
              <div className="px-4 py-3 border-b border-orange-100 bg-orange-50/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-orange-900">
                  <ShieldAlert className="h-4 w-4 text-orange-600 shrink-0" />
                  <span>
                    Escalation Alerts ({data.escalationAlerts.length})
                  </span>
                </div>
                <span className="text-[11px] text-orange-700">
                  Requires Admin Review
                </span>
              </div>
              {data.escalationAlerts.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">
                  No pending escalation recommendations.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {data.escalationAlerts.map((issue) => (
                    <li
                      key={issue.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onOpenTicket(issue.id)}
                            className="font-mono font-semibold text-sky-700 hover:underline tabular-nums"
                          >
                            {issue.ticketNumber}
                          </button>
                          <span className="text-slate-600 truncate">
                            {issue.customerName}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-orange-800 line-clamp-2">
                          {issue.escalationRecommendedReason || issue.escalationReason}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleQuickApproveEscalation(issue)}
                          className="h-8 rounded-lg bg-orange-600 px-2.5 text-xs font-semibold text-white hover:bg-orange-700 whitespace-nowrap"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTicket(issue.id)}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          View
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {/* Issue Aging Analysis & Visual Charts */}
        {data && (
          <section aria-label="Issue Aging and Distribution Charts" className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <BarChart3 className="h-4 w-4 text-sky-600" />
                <span>Issue Aging Analysis & Breakdown</span>
              </div>
              <button
                type="button"
                onClick={() => setShowCharts((prev) => !prev)}
                className="text-xs font-medium text-sky-700 hover:underline"
              >
                {showCharts ? 'Hide Charts' : 'Show Charts'}
              </button>
            </div>

            {showCharts && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <ChartCard
                  title="Unresolved by Age"
                  items={data.charts.byAge}
                  colorFn={(key) =>
                    key === 'gt_7_days' || key === '6_7_days'
                      ? 'bg-red-500'
                      : key === '3_5_days'
                        ? 'bg-orange-500'
                        : 'bg-sky-500'
                  }
                />
                <ChartCard
                  title="Unresolved by Priority"
                  items={data.charts.byPriority}
                  colorFn={(key) =>
                    key === 'urgent'
                      ? 'bg-red-500'
                      : key === 'high'
                        ? 'bg-orange-500'
                        : key === 'medium'
                          ? 'bg-sky-500'
                          : 'bg-slate-400'
                  }
                />
                <ChartCard
                  title="Unresolved by Status"
                  items={data.charts.byStatus}
                  colorFn={(key) =>
                    key === 'escalated'
                      ? 'bg-orange-500'
                      : key === 'waiting_customer'
                        ? 'bg-amber-500'
                        : key === 'in_progress'
                          ? 'bg-blue-600'
                          : 'bg-sky-500'
                  }
                />
                <ChartCard
                  title="Unresolved by Category"
                  items={data.charts.byCategory.slice(0, 6)}
                  colorFn={() => 'bg-sky-600'}
                />
              </div>
            )}
          </section>
        )}

        {/* Section Switcher: Issue Tracking Table vs Follow-up Management */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('issues')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'issues'
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Issue Tracking Table ({data?.issues.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('followups')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'followups'
                  ? 'border-sky-600 text-sky-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Follow-up Reminders ({data?.followUps.filter((f) => f.status === 'pending').length ?? 0} pending)
            </button>
          </div>
        </div>

        {activeTab === 'issues' ? (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {/* Search & Multi-Field Filter Bar */}
            <div className="p-4 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search Ticket ID, customer name, email, subject, or agent..."
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value)}
                    aria-label="Sort unresolved issues"
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="newest">Sort: Newest First</option>
                    <option value="oldest">Sort: Oldest First</option>
                    <option value="highest_priority">
                      Sort: Highest Priority
                    </option>
                    <option value="longest_unresolved">
                      Sort: Longest Unresolved
                    </option>
                    <option value="earliest_resolution">
                      Sort: Earliest Expected Resolution
                    </option>
                  </select>

                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  aria-label="Filter by priority"
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Priorities</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>

                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter by category"
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  {TICKET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by status"
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="waiting_customer">Pending Customer</option>
                  <option value="escalated">Escalated</option>
                </select>

                <select
                  value={agentFilter}
                  onChange={(e) => setAgentFilter(e.target.value)}
                  aria-label="Filter by assigned agent"
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Agents</option>
                  <option value="unassigned">Unassigned</option>
                  {distinctAgents.map((agent) => (
                    <option key={agent} value={agent}>
                      {agent}
                    </option>
                  ))}
                </select>

                <select
                  value={overdueFilter}
                  onChange={(e) => setOverdueFilter(e.target.value)}
                  aria-label="Filter by overdue status"
                  className="h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">Overdue & On Track</option>
                  <option value="overdue">Overdue Only</option>
                  <option value="on_track">Within SLA</option>
                </select>

                <div>
                  <input
                    type="date"
                    value={createdDateFilter}
                    onChange={(e) => setCreatedDateFilter(e.target.value)}
                    aria-label="Filter by created date"
                    title="Filter by Created Date"
                    className="w-full h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <input
                    type="date"
                    value={followUpDateFilter}
                    onChange={(e) => setFollowUpDateFilter(e.target.value)}
                    aria-label="Filter by follow-up date"
                    title="Filter by Scheduled Follow-up Date"
                    className="w-full h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {isLoading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-12 rounded-xl bg-slate-100 animate-pulse"
                  />
                ))}
              </div>
            ) : !data || data.issues.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto h-11 w-11 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-700 mb-3">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {metrics?.totalUnresolved === 0
                    ? 'All tracked issues are resolved'
                    : 'No unresolved issues match your filters'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  {metrics?.totalUnresolved === 0
                    ? 'Any open, in-progress, pending customer, escalated, or reopened support ticket will appear here automatically.'
                    : 'Try adjusting your search or filter selections.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[1220px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                      <th className="py-3 px-3.5">Ticket ID</th>
                      <th className="py-3 px-3">Customer Name</th>
                      <th className="py-3 px-3">Customer Email</th>
                      <th className="py-3 px-3">Issue Subject</th>
                      <th className="py-3 px-3">Issue Category</th>
                      <th className="py-3 px-3">Priority</th>
                      <th className="py-3 px-3">Current Status</th>
                      <th className="py-3 px-3">Assigned Agent</th>
                      <th className="py-3 px-3">Created Date</th>
                      <th className="py-3 px-3">Last Updated</th>
                      <th className="py-3 px-3">Days Unresolved</th>
                      <th className="py-3 px-3">Expected Resolution</th>
                      <th className="py-3 px-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {data.issues.map((issue) => {
                      const pStyle = getPriorityStyle(issue.priority);
                      const sStyle = getStatusStyle(issue.status);

                      return (
                        <tr
                          key={issue.id}
                          className={`transition-colors ${
                            issue.isOverdue
                              ? 'bg-red-50/30 hover:bg-red-50/60'
                              : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onOpenTicket(issue.id)}
                              className="font-mono font-semibold text-sky-700 hover:underline tabular-nums"
                            >
                              {issue.ticketNumber}
                            </button>
                            {issue.reopenedCount > 0 && (
                              <div className="text-[10px] font-semibold text-orange-700">
                                Reopened {issue.reopenedCount}x
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 font-medium text-slate-900 whitespace-nowrap">
                            {issue.customerName}
                          </td>

                          <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                            {issue.customerEmail}
                          </td>

                          <td className="py-3 px-3 max-w-[220px]">
                            <button
                              type="button"
                              onClick={() => onOpenTicket(issue.id)}
                              className="text-left font-semibold text-slate-900 hover:text-sky-700 line-clamp-2"
                            >
                              {issue.subject}
                            </button>
                          </td>

                          <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                            {issue.category}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${pStyle.textClass}`}
                            >
                              <pStyle.Icon className="h-3.5 w-3.5 shrink-0" />
                              <span>{pStyle.label}</span>
                            </span>
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <div
                              className={`inline-flex items-center gap-1 font-semibold ${sStyle.textClass}`}
                            >
                              <sStyle.Icon className="h-3.5 w-3.5 shrink-0" />
                              <span>{sStyle.label}</span>
                            </div>
                            {issue.isEscalated && (
                              <div className="text-[10px] font-semibold text-orange-700">
                                Escalated
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={
                                issue.assignedAgent
                                  ? 'font-medium text-slate-800'
                                  : 'text-slate-400'
                              }
                            >
                              {issue.assignedAgent || 'Unassigned'}
                            </span>
                          </td>

                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDateTime(issue.createdAt)}
                          </td>

                          <td className="py-3 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDateTime(issue.updatedAt)}
                          </td>

                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900">
                              {issue.daysUnresolved.toFixed(1)}d
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {formatDuration(issue.elapsedMs)}
                            </div>
                          </td>

                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            <div
                              className={
                                issue.isOverdue
                                  ? 'font-semibold text-red-700'
                                  : 'text-slate-700'
                              }
                            >
                              {formatDateTime(issue.expectedResolutionDate)}
                            </div>
                            {issue.isOverdue && (
                              <div className="text-[10px] font-semibold text-red-700">
                                Overdue by {formatDuration(issue.overdueMs)}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onOpenTicket(issue.id)}
                                title="View Details"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setModalError(null);
                                  setStatusModalIssue(issue);
                                  setNextStatus(issue.status);
                                  setStatusReason('');
                                }}
                                title="Update Status"
                                className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Status
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setModalError(null);
                                  setAssignModalIssue(issue);
                                  setAgentInput(issue.assignedAgent || '');
                                }}
                                title="Assign Support Agent"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setModalError(null);
                                  setNoteModalIssue(issue);
                                  setNoteBody('');
                                }}
                                title="Add Internal Note"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                <MessageSquarePlus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openFollowUpForIssue(issue, 'message')}
                                title="Send Follow-up / Schedule Reminder"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-sky-700 hover:bg-sky-50"
                              >
                                <Mail className="h-3.5 w-3.5" />
                              </button>
                              {!issue.isEscalated && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModalError(null);
                                    setEscalateModalIssue(issue);
                                    setEscalateReason(
                                      issue.escalationRecommendedReason || '',
                                    );
                                  }}
                                  title="Escalate Issue"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-orange-200 bg-white text-orange-700 hover:bg-orange-50"
                                >
                                  <ShieldAlert className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setResolveConfirmIssue(issue)}
                                title="Mark as Resolved"
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-2 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                <Check className="h-3 w-3" />
                                <span>Resolve</span>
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
          </section>
        ) : (
          /* Follow-up Management Section */
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={followUpSearch}
                    onChange={(e) => setFollowUpSearch(e.target.value)}
                    placeholder="Search follow-ups by Ticket ID, customer, or note..."
                    className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50/50 pl-9 pr-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <select
                  value={followUpStatusFilter}
                  onChange={(e) => setFollowUpStatusFilter(e.target.value)}
                  className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700"
                >
                  <option value="all">All Reminders</option>
                  <option value="pending">Pending</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>

              {data && data.issues.length > 0 && (
                <button
                  type="button"
                  onClick={() => openFollowUpForIssue(data.issues[0], 'reminder')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  <span>Schedule Follow-up</span>
                </button>
              )}
            </div>

            {filteredFollowUps.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500">
                No follow-up reminders match your filter. Use the mail action on any unresolved issue to schedule a reminder or draft a customer follow-up.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredFollowUps.map((fu) => (
                  <div
                    key={fu.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/70"
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => onOpenTicket(fu.ticketId)}
                          className="font-mono font-semibold text-sky-700 hover:underline tabular-nums"
                        >
                          {fu.ticketNumber}
                        </button>
                        <span className="font-medium text-slate-900">
                          {fu.customerName}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={`font-semibold ${
                            fu.status === 'completed'
                              ? 'text-emerald-700'
                              : fu.isDue
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {fu.status === 'completed'
                            ? 'Completed'
                            : fu.status === 'cancelled'
                              ? 'Cancelled'
                              : fu.isDue
                                ? 'Due Now'
                                : 'Scheduled'}
                        </span>
                        <span className="text-slate-500 tabular-nums">
                          {formatDateTime(fu.scheduledFor)}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-700 truncate">
                        {fu.ticketSubject}
                      </div>
                      <p className="text-xs text-slate-600 whitespace-pre-wrap">
                        {fu.note}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {fu.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleFollowUpDone(fu.id, 'completed')
                            }
                            className="h-8 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Mark Complete
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleFollowUpDone(fu.id, 'cancelled')
                            }
                            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenTicket(fu.ticketId)}
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Open Ticket
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Resolution Targets (SLA) Modal */}
      {targetsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Resolution Time Targets (Hours)
              </h2>
              <button
                type="button"
                onClick={() => setTargetsModalOpen(false)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTargets} className="p-5 space-y-4">
              <p className="text-xs text-slate-600">
                Tickets remaining unresolved past their priority target hours are automatically flagged as overdue.
              </p>
              <div className="grid grid-cols-2 gap-3">
                {(['urgent', 'high', 'medium', 'low'] as const).map((p) => (
                  <div key={p}>
                    <label className="block text-xs font-semibold text-slate-700 capitalize mb-1">
                      {p} (hours)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="720"
                      required
                      value={draftTargets[p]}
                      onChange={(e) =>
                        setDraftTargets((prev) => ({
                          ...prev,
                          [p]: Number(e.target.value),
                        }))
                      }
                      className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm tabular-nums"
                    />
                  </div>
                ))}
              </div>
              {modalError && (
                <p className="text-xs text-red-700">{modalError}</p>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setTargetsModalOpen(false)}
                  className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTargets}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {savingTargets ? 'Saving...' : 'Save Targets'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Status Modal */}
      {statusModalIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Update Status · {statusModalIssue.ticketNumber}
              </h2>
              <button
                type="button"
                onClick={() => setStatusModalIssue(null)}
                className="text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleUpdateStatus} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Status
                </label>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as TicketStatus)}
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="waiting_customer">Pending Customer</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reason / Change Note (Optional)
                </label>
                <input
                  type="text"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="e.g., Waiting on customer invoice verification"
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                />
              </div>
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStatusModalIssue(null)}
                  className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  {isSubmittingModal ? 'Updating...' : 'Save Status'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Agent Modal */}
      {assignModalIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Assign Support Agent · {assignModalIssue.ticketNumber}
              </h2>
              <button
                type="button"
                onClick={() => setAssignModalIssue(null)}
                className="text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAssignAgent} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Support Agent Name (leave blank to unassign)
                </label>
                <input
                  type="text"
                  value={agentInput}
                  onChange={(e) => setAgentInput(e.target.value)}
                  placeholder="e.g., Maya Patel (Tier 2)"
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                />
              </div>
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAssignModalIssue(null)}
                  className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  {isSubmittingModal ? 'Saving...' : 'Save Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Internal Note Modal */}
      {noteModalIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Add Internal Note · {noteModalIssue.ticketNumber}
              </h2>
              <button
                type="button"
                onClick={() => setNoteModalIssue(null)}
                className="text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAddNote} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Staff Name
                </label>
                <input
                  type="text"
                  value={noteAuthor}
                  onChange={(e) => setNoteAuthor(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Internal Note
                </label>
                <textarea
                  rows={3}
                  required
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Investigation findings or next steps..."
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm"
                />
              </div>
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNoteModalIssue(null)}
                  className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                >
                  {isSubmittingModal ? 'Saving...' : 'Save Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Escalate Issue Modal */}
      {escalateModalIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Escalate Issue · {escalateModalIssue.ticketNumber}
              </h2>
              <button
                type="button"
                onClick={() => setEscalateModalIssue(null)}
                className="text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleEscalateSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Escalation Reason
                </label>
                <textarea
                  rows={3}
                  required
                  value={escalateReason}
                  onChange={(e) => setEscalateReason(e.target.value)}
                  placeholder="Describe why this ticket requires senior/specialized escalation..."
                  className="w-full rounded-xl border border-slate-200 p-3 text-sm"
                />
              </div>
              {modalError && <p className="text-xs text-red-700">{modalError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEscalateModalIssue(null)}
                  className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="h-10 rounded-xl bg-orange-600 px-4 text-xs font-semibold text-white hover:bg-orange-700"
                >
                  {isSubmittingModal ? 'Escalating...' : 'Confirm Escalation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Follow-up Message / Schedule Follow-up Modal */}
      {followUpModalIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Follow-up · {followUpModalIssue.ticketNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  {followUpModalIssue.customerName} ({followUpModalIssue.customerEmail})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFollowUpModalIssue(null)}
                className="text-slate-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex border-b border-slate-200 px-5 gap-4">
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setFollowUpModalTab('message');
                }}
                className={`py-2.5 text-xs font-semibold border-b-2 ${
                  followUpModalTab === 'message'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-600'
                }`}
              >
                Customer Follow-up Message
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setFollowUpModalTab('reminder');
                }}
                className={`py-2.5 text-xs font-semibold border-b-2 ${
                  followUpModalTab === 'reminder'
                    ? 'border-sky-600 text-sky-700'
                    : 'border-transparent text-slate-600'
                }`}
              >
                Schedule Follow-up Reminder
              </button>
            </div>

            {followUpModalTab === 'message' ? (
              <form onSubmit={handleSaveFollowUpMessage} className="p-5 space-y-3.5">
                {!data?.emailServiceConfigured && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    Outbound email delivery is not configured. Saving records this follow-up message as a <strong>draft</strong> in the ticket history; use Copy or Open in Email App to send manually.
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-slate-600">Templates:</span>
                  <button
                    type="button"
                    onClick={() =>
                      applyFollowUpTemplate(followUpModalIssue, 'standard')
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1 hover:bg-slate-50"
                  >
                    Standard Follow-up
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyFollowUpTemplate(followUpModalIssue, 'pending')
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1 hover:bg-slate-50"
                  >
                    Pending Reply
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyFollowUpTemplate(followUpModalIssue, 'escalation')
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1 hover:bg-slate-50"
                  >
                    Escalation Update
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={msgSubject}
                    onChange={(e) => setMsgSubject(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Message Body
                  </label>
                  <textarea
                    rows={6}
                    required
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 p-3 text-sm"
                  />
                </div>
                {modalError && <p className="text-xs text-red-700">{modalError}</p>}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(
                          `Subject: ${msgSubject}\n\n${msgBody}`,
                        );
                        setCopiedMsg(true);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>{copiedMsg ? 'Copied' : 'Copy Draft'}</span>
                    </button>
                    <a
                      href={`mailto:${encodeURIComponent(
                        followUpModalIssue.customerEmail,
                      )}?subject=${encodeURIComponent(
                        msgSubject,
                      )}&body=${encodeURIComponent(msgBody)}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-sky-700 hover:bg-sky-50"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      <span>Email App</span>
                    </a>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFollowUpModalIssue(null)}
                      className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmittingModal}
                      className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                    >
                      {isSubmittingModal ? 'Saving...' : 'Save Follow-up Draft'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <form onSubmit={handleScheduleFollowUp} className="p-5 space-y-3.5">
                {data && data.issues.length > 1 && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ticket
                    </label>
                    <select
                      value={followUpModalIssue.id}
                      onChange={(e) => {
                        const found = data.issues.find(
                          (i) => i.id === e.target.value,
                        );
                        if (found) setFollowUpModalIssue(found);
                      }}
                      className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                    >
                      {data.issues.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.ticketNumber} — {i.subject}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Scheduled Follow-up Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={scheduleDateTime}
                    onChange={(e) => setScheduleDateTime(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Follow-up Note
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={scheduleNote}
                    onChange={(e) => setScheduleNote(e.target.value)}
                    placeholder="e.g., Check with shipping carrier if delivery scan has updated"
                    className="w-full rounded-xl border border-slate-200 p-3 text-sm"
                  />
                </div>
                {modalError && <p className="text-xs text-red-700">{modalError}</p>}
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setFollowUpModalIssue(null)}
                    className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingModal}
                    className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700"
                  >
                    {isSubmittingModal ? 'Scheduling...' : 'Schedule Reminder'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Mark as Resolved Confirmation Modal */}
      {resolveConfirmIssue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Mark Issue as Resolved
            </h2>
            <p className="text-sm text-slate-600">
              Confirm marking{' '}
              <span className="font-mono font-semibold text-slate-900">
                {resolveConfirmIssue.ticketNumber}
              </span>{' '}
              ({resolveConfirmIssue.subject}) as <strong>Resolved</strong>? It will be removed from active unresolved monitoring.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolveConfirmIssue(null)}
                className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingModal}
                onClick={() => void handleMarkResolved()}
                className="h-10 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                {isSubmittingModal ? 'Resolving...' : 'Mark Resolved'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
