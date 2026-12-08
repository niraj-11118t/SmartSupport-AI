import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Headphones,
  History,
  Mail,
  Menu,
  MessageSquare,
  MessageSquarePlus,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  User,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  addSupportTicketNote,
  deleteSupportTicket,
  fetchTicketDetail,
  updateSupportTicket,
} from '../services/ticketApi.ts';
import {
  assignSupportTicketAgent,
  escalateSupportTicket,
  reopenSupportTicket,
  saveTicketFollowUpMessage,
  scheduleTicketFollowUp,
  updateFollowUpReminderStatus,
} from '../services/unresolvedApi.ts';
import type {
  FullTicketDetailResponse,
  TicketPriority,
  TicketStatus,
} from '../types/support.ts';

interface TicketDetailViewProps {
  ticketIdOrNumber: string;
  backLabel?: string;
  onBack: () => void;
  onTicketDeleted: () => void;
  onOpenMobileMenu: () => void;
  onTicketChanged?: () => void;
  onOpenLiveSupport?: () => void;
  canDeleteTicket?: boolean;
}

const STATUS_OPTIONS: Array<{ value: TicketStatus; label: string }> = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'waiting_customer', label: 'Waiting on Customer' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

const PRIORITY_OPTIONS: Array<{ value: TicketPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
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

export function TicketDetailView({
  ticketIdOrNumber,
  backLabel = 'Back to Tickets',
  onBack,
  onTicketDeleted,
  onOpenMobileMenu,
  onTicketChanged,
  onOpenLiveSupport,
  canDeleteTicket = true,
}: TicketDetailViewProps) {
  const [detail, setDetail] = useState<FullTicketDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isUpdating, setIsUpdating] = useState(false);
  const [updateBanner, setUpdateBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [agentNameInput, setAgentNameInput] = useState('');
  const [escalateReason, setEscalateReason] = useState('');

  const [authorName, setAuthorName] = useState('Support Admin');
  const [noteContent, setNoteContent] = useState('');
  const [isAddingNote, setIsAddingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const [followUpDate, setFollowUpDate] = useState(() =>
    new Date(Date.now() + 24 * 3_600_000).toISOString().slice(0, 16),
  );
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpError, setFollowUpError] = useState<string | null>(null);

  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgError, setMsgError] = useState<string | null>(null);
  const [copiedDraft, setCopiedDraft] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadDetail = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await fetchTicketDetail(ticketIdOrNumber);
      setDetail(data);
      setAgentNameInput(data.ticket.assignedAgent || '');
      setEscalateReason(data.ticket.escalationReason || '');
      setMsgSubject((prev) =>
        prev ||
        `Follow-up on Support Request ${data.ticket.ticketNumber}: ${data.ticket.subject}`,
      );
      setMsgBody((prev) =>
        prev ||
        `Hello ${data.ticket.customerName},\n\nWe are following up regarding your support request ${data.ticket.ticketNumber} (${data.ticket.subject}).\n\nPlease let us know if you need further assistance.\n\nBest regards,\nClaraDesk Customer Support`,
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load ticket details.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [ticketIdOrNumber]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const ticket = detail?.ticket ?? null;

  const handleStatusChange = async (nextStatus: TicketStatus) => {
    if (!ticket || isUpdating || nextStatus === ticket.status) return;
    setIsUpdating(true);
    setUpdateBanner(null);
    try {
      await updateSupportTicket(ticket.id, { status: nextStatus });
      await loadDetail();
      onTicketChanged?.();
      setUpdateBanner({
        type: 'success',
        message: `Ticket status updated to ${
          STATUS_OPTIONS.find((s) => s.value === nextStatus)?.label || nextStatus
        }.`,
      });
    } catch (err) {
      setUpdateBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to update ticket status.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handlePriorityChange = async (nextPriority: TicketPriority) => {
    if (!ticket || isUpdating || nextPriority === ticket.priority) return;
    setIsUpdating(true);
    setUpdateBanner(null);
    try {
      await updateSupportTicket(ticket.id, { priority: nextPriority });
      await loadDetail();
      onTicketChanged?.();
      setUpdateBanner({
        type: 'success',
        message: `Ticket priority updated to ${
          PRIORITY_OPTIONS.find((p) => p.value === nextPriority)?.label ||
          nextPriority
        }.`,
      });
    } catch (err) {
      setUpdateBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to update ticket priority.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleAssignAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket || isUpdating) return;
    setIsUpdating(true);
    setUpdateBanner(null);
    try {
      await assignSupportTicketAgent(ticket.id, {
        assignedAgent: agentNameInput.trim(),
      });
      await loadDetail();
      onTicketChanged?.();
      setUpdateBanner({
        type: 'success',
        message: agentNameInput.trim()
          ? `Assigned ticket to ${agentNameInput.trim()}.`
          : 'Unassigned support agent.',
      });
    } catch (err) {
      setUpdateBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to assign agent.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleReopen = async () => {
    if (!ticket || isUpdating) return;
    setIsUpdating(true);
    setUpdateBanner(null);
    try {
      await reopenSupportTicket(ticket.id, {
        reason: 'Reopened by Support Admin from Ticket Details',
      });
      await loadDetail();
      onTicketChanged?.();
      setUpdateBanner({
        type: 'success',
        message: `${ticket.ticketNumber} reopened and returned to unresolved monitoring.`,
      });
    } catch (err) {
      setUpdateBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to reopen ticket.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleEscalate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket || isUpdating) return;
    const reason = escalateReason.trim();
    if (!reason) {
      setUpdateBanner({
        type: 'error',
        message: 'Please provide an escalation reason.',
      });
      return;
    }
    setIsUpdating(true);
    setUpdateBanner(null);
    try {
      await escalateSupportTicket(ticket.id, {
        reason,
        actionType:
          ticket.escalationStatus === 'recommended' ? 'approved' : 'manual',
      });
      await loadDetail();
      onTicketChanged?.();
      setUpdateBanner({
        type: 'success',
        message: `${ticket.ticketNumber} escalated and recorded in escalation history.`,
      });
    } catch (err) {
      setUpdateBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to escalate ticket.',
      });
    } finally {
      setIsUpdating(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket || isAddingNote) return;
    const trimmed = noteContent.trim();
    if (!trimmed) {
      setNoteError('Please enter a note before saving.');
      return;
    }

    setIsAddingNote(true);
    setNoteError(null);
    try {
      await addSupportTicketNote(ticket.id, {
        authorName: authorName.trim() || 'Support Admin',
        content: trimmed,
      });
      setNoteContent('');
      await loadDetail();
    } catch (err) {
      setNoteError(
        err instanceof Error ? err.message : 'Unable to save internal note.',
      );
    } finally {
      setIsAddingNote(false);
    }
  };

  const handleScheduleFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    setFollowUpError(null);
    try {
      await scheduleTicketFollowUp(ticket.id, {
        scheduledFor: new Date(followUpDate).toISOString(),
        note: followUpNote.trim(),
      });
      setFollowUpNote('');
      await loadDetail();
      onTicketChanged?.();
    } catch (err) {
      setFollowUpError(
        err instanceof Error ? err.message : 'Unable to schedule follow-up.',
      );
    }
  };

  const handleSaveFollowUpDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticket) return;
    setMsgError(null);
    try {
      await saveTicketFollowUpMessage(ticket.id, {
        subject: msgSubject,
        body: msgBody,
        addToTranscript: true,
      });
      await loadDetail();
      setUpdateBanner({
        type: 'success',
        message: 'Follow-up message draft saved to ticket history and transcript.',
      });
    } catch (err) {
      setMsgError(
        err instanceof Error ? err.message : 'Unable to save follow-up draft.',
      );
    }
  };

  const handleDelete = async () => {
    if (!ticket || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteSupportTicket(ticket.id);
      onTicketChanged?.();
      onTicketDeleted();
    } catch (err) {
      setUpdateBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to delete ticket.',
      });
      setShowDeleteConfirm(false);
    } finally {
      setIsDeleting(false);
    }
  };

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

          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>{backLabel}</span>
          </button>

          {ticket && (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                <span className="font-mono font-semibold text-sky-700">
                  {ticket.ticketNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {ticket.source === 'chatbot'
                    ? 'Created via Chatbot'
                    : 'Created by Admin'}
                </span>
                {ticket.isEscalated && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-orange-700">
                      Escalated
                    </span>
                  </>
                )}
                {detail?.monitoring.isOverdue && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-red-700">
                      Overdue ({formatDuration(detail.monitoring.overdueMs)})
                    </span>
                  </>
                )}
              </div>
              <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                {ticket.subject}
              </h1>
            </div>
          )}
        </div>

        {ticket && (
          <div className="flex items-center gap-2 shrink-0">
            {ticket.isEscalated && onOpenLiveSupport && (
              <button
                type="button"
                onClick={onOpenLiveSupport}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 transition-colors whitespace-nowrap"
              >
                <Headphones className="h-3.5 w-3.5 shrink-0" />
                <span>Open in Live Support</span>
              </button>
            )}
            {(ticket.status === 'resolved' || ticket.status === 'closed') && (
              <button
                type="button"
                onClick={() => void handleReopen()}
                disabled={isUpdating}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3.5 text-xs font-semibold text-orange-800 hover:bg-orange-100 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>Reopen Issue</span>
              </button>
            )}
            {canDeleteTicket && (
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Delete Ticket</span>
              </button>
            )}
          </div>
        )}
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 space-y-6">
        {isLoading ? (
          <div className="space-y-4">
            <div className="h-32 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            <div className="h-48 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          </div>
        ) : loadError || !detail || !ticket ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <span>{loadError || 'Support ticket not found.'}</span>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="rounded-xl bg-white border border-red-200 px-4 py-2 text-xs font-semibold text-red-700"
            >
              Go Back
            </button>
          </div>
        ) : (
          <>
            {updateBanner && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center gap-2 ${
                  updateBanner.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-900'
                }`}
                role="status"
              >
                {updateBanner.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-red-700 shrink-0" />
                )}
                <span>{updateBanner.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              {/* Left 2 Columns */}
              <div className="lg:col-span-2 space-y-6">
                {/* Original Complaint & AI Summary */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="text-xs font-medium text-sky-700">
                      {ticket.category}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Opened {formatDateTime(ticket.createdAt)}</span>
                    </div>
                  </div>

                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      {ticket.subject}
                    </h2>
                    <p className="mt-3 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                      {ticket.description}
                    </p>
                  </div>

                  {ticket.orderReference && (
                    <div className="pt-3 border-t border-slate-100 text-xs text-slate-600">
                      <span className="font-semibold text-slate-800">
                        Order Reference:
                      </span>{' '}
                      <span className="font-mono">{ticket.orderReference}</span>
                    </div>
                  )}

                  {ticket.conversationSummary && (
                    <div className="rounded-xl border border-sky-200/80 bg-sky-50/60 p-4 space-y-1">
                      <div className="text-xs font-semibold text-slate-800">
                        AI Conversation Summary
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {ticket.conversationSummary}
                      </p>
                    </div>
                  )}
                </section>

                {/* Conversation Transcript */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="h-4 w-4 text-sky-600" />
                      <h3 className="text-sm font-semibold text-slate-900">
                        Conversation Transcript & Responses (
                        {ticket.conversationTranscript.length})
                      </h3>
                    </div>
                  </div>
                  {ticket.conversationTranscript.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-500">
                      No conversation transcript recorded for this ticket yet.
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                      {ticket.conversationTranscript.map((entry, idx) => (
                        <div
                          key={`${idx}-${entry.timestamp || ''}`}
                          className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                            entry.role === 'user'
                              ? 'border-slate-200 bg-slate-50/70'
                              : 'border-sky-200/70 bg-sky-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800">
                              {entry.role === 'user'
                                ? ticket.customerName
                                : 'Clara AI / Support Team'}
                            </span>
                            {entry.timestamp && (
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                {formatDateTime(entry.timestamp)}
                              </span>
                            )}
                          </div>
                          <p className="text-slate-700 whitespace-pre-wrap leading-relaxed">
                            {entry.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Follow-up Reminders & Customer Follow-up Message Drafts */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-sky-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Follow-up Reminders & Customer Outreach
                    </h3>
                  </div>

                  {/* Scheduled Reminders List */}
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Follow-up Schedule ({detail.followUps.length})
                    </h4>
                    {detail.followUps.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No follow-up reminders scheduled for this ticket.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {detail.followUps.map((fu) => (
                          <li
                            key={fu.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="space-y-0.5 min-w-0 flex-1">
                              <div className="flex items-center gap-2">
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
                                        : 'Pending'}
                                </span>
                                <span className="text-slate-500 tabular-nums">
                                  {formatDateTime(fu.scheduledFor)}
                                </span>
                              </div>
                              <p className="text-slate-700">{fu.note}</p>
                            </div>
                            {fu.status === 'pending' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateFollowUpReminderStatus(
                                    fu.id,
                                    'completed',
                                  );
                                  await loadDetail();
                                  onTicketChanged?.();
                                }}
                                className="h-7 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                              >
                                Complete
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}

                    <form
                      onSubmit={handleScheduleFollowUp}
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2"
                    >
                      <input
                        type="datetime-local"
                        required
                        value={followUpDate}
                        onChange={(e) => setFollowUpDate(e.target.value)}
                        className="h-9 rounded-xl border border-slate-200 px-3 text-xs"
                      />
                      <input
                        type="text"
                        required
                        value={followUpNote}
                        onChange={(e) => setFollowUpNote(e.target.value)}
                        placeholder="Reminder note (e.g. Confirm refund arrival)"
                        className="h-9 rounded-xl border border-slate-200 px-3 text-xs sm:col-span-1"
                      />
                      <button
                        type="submit"
                        className="h-9 rounded-xl bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        Schedule Reminder
                      </button>
                    </form>
                    {followUpError && (
                      <p className="text-xs text-red-700">{followUpError}</p>
                    )}
                  </div>

                  {/* Follow-up Message Draft History & Composer */}
                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Customer Follow-up Messages ({detail.followUpMessages.length})
                    </h4>
                    {!detail.emailServiceConfigured && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                        Email delivery service is not configured. Saving records a draft message in ticket history and conversation transcript.
                      </div>
                    )}

                    {detail.followUpMessages.length > 0 && (
                      <ul className="space-y-2">
                        {detail.followUpMessages.map((msg) => (
                          <li
                            key={msg.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {msg.subject}
                              </span>
                              <span className="text-slate-500 tabular-nums">
                                {msg.deliveryStatus === 'sent' ? 'Sent' : 'Saved Draft'} ·{' '}
                                {formatDateTime(msg.createdAt)}
                              </span>
                            </div>
                            <p className="text-slate-700 whitespace-pre-wrap">
                              {msg.body}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}

                    <form onSubmit={handleSaveFollowUpDraft} className="space-y-2.5">
                      <input
                        type="text"
                        required
                        value={msgSubject}
                        onChange={(e) => setMsgSubject(e.target.value)}
                        placeholder="Follow-up subject"
                        className="w-full h-9 rounded-xl border border-slate-200 px-3 text-xs"
                      />
                      <textarea
                        rows={4}
                        required
                        value={msgBody}
                        onChange={(e) => setMsgBody(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 p-3 text-xs"
                      />
                      {msgError && <p className="text-xs text-red-700">{msgError}</p>}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(
                                `Subject: ${msgSubject}\n\n${msgBody}`,
                              );
                              setCopiedDraft(true);
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Copy className="h-3 w-3" />
                            <span>{copiedDraft ? 'Copied' : 'Copy'}</span>
                          </button>
                          <a
                            href={`mailto:${encodeURIComponent(
                              ticket.customerEmail,
                            )}?subject=${encodeURIComponent(
                              msgSubject,
                            )}&body=${encodeURIComponent(msgBody)}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-sky-700 hover:bg-sky-50"
                          >
                            <Mail className="h-3 w-3" />
                            <span>Email App</span>
                          </a>
                        </div>
                        <button
                          type="submit"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>Save Follow-up Draft</span>
                        </button>
                      </div>
                    </form>
                  </div>
                </section>

                {/* Status & Escalation History */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-sky-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Status & Escalation History
                    </h3>
                  </div>

                  {detail.escalationHistory.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-orange-800">
                        Escalation Events
                      </h4>
                      <ul className="space-y-2">
                        {detail.escalationHistory.map((esc) => (
                          <li
                            key={esc.id}
                            className="rounded-xl border border-orange-200 bg-orange-50/50 p-3 text-xs space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-orange-900 capitalize">
                                Escalation {esc.actionType}
                                {esc.approvedBy ? ` by ${esc.approvedBy}` : ''}
                              </span>
                              <span className="text-slate-500 tabular-nums">
                                {formatDateTime(esc.createdAt)}
                              </span>
                            </div>
                            <p className="text-slate-700">{esc.reason}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <ul className="space-y-2">
                    {detail.statusHistory.map((hist) => (
                      <li
                        key={hist.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">
                            {hist.previousStatus
                              ? `${hist.previousStatus.replace('_', ' ')} → ${hist.newStatus.replace('_', ' ')}`
                              : `Created as ${hist.newStatus.replace('_', ' ')}`}
                          </span>
                          <span className="text-slate-500">
                            {' '}
                            · by {hist.changedBy}
                          </span>
                          {hist.reason && (
                            <span className="text-slate-600">
                              {' '}
                              ({hist.reason})
                            </span>
                          )}
                        </div>
                        <span className="text-slate-500 tabular-nums">
                          {formatDateTime(hist.createdAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>

                {/* Internal Notes Section */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Internal Support Notes ({detail.notes.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Private team notes saved to this ticket record
                    </p>
                  </div>

                  {detail.notes.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-xs text-slate-500">
                      No internal notes yet. Add an investigation note or follow-up update below.
                    </div>
                  ) : (
                    <ul className="space-y-3">
                      {detail.notes.map((note) => (
                        <li
                          key={note.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900">
                              {note.authorName}
                            </span>
                            <span className="text-slate-500 tabular-nums">
                              {formatDateTime(note.createdAt)}
                            </span>
                          </div>
                          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                            {note.content}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form
                    onSubmit={handleAddNote}
                    className="pt-4 border-t border-slate-200 space-y-3"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <MessageSquarePlus className="h-4 w-4 text-sky-600" />
                      <span>Add Internal Note</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="note-author-input"
                          className="block text-[11px] font-medium text-slate-500 mb-1"
                        >
                          Staff Name
                        </label>
                        <input
                          id="note-author-input"
                          type="text"
                          value={authorName}
                          onChange={(e) => setAuthorName(e.target.value)}
                          placeholder="Support Admin"
                          className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="note-content-input"
                          className="block text-[11px] font-medium text-slate-500 mb-1"
                        >
                          Note
                        </label>
                        <textarea
                          id="note-content-input"
                          rows={3}
                          value={noteContent}
                          onChange={(e) => {
                            setNoteContent(e.target.value);
                            setNoteError(null);
                          }}
                          placeholder="Record troubleshooting findings, carrier updates, or escalation steps..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    {noteError && (
                      <p className="text-xs text-red-700">{noteError}</p>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={isAddingNote || !noteContent.trim()}
                        className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>{isAddingNote ? 'Saving Note...' : 'Save Note'}</span>
                      </button>
                    </div>
                  </form>
                </section>
              </div>

              {/* Right Column: Controls, SLA, Agent, Escalation, Customer */}
              <div className="space-y-5">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Ticket Controls & SLA
                  </h3>

                  <div>
                    <label
                      htmlFor="ticket-status-select"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      Status
                    </label>
                    <select
                      id="ticket-status-select"
                      value={ticket.status}
                      disabled={isUpdating}
                      onChange={(e) =>
                        void handleStatusChange(e.target.value as TicketStatus)
                      }
                      className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 focus:border-sky-500 focus:outline-none"
                    >
                      {STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="ticket-priority-select"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      Priority
                    </label>
                    <select
                      id="ticket-priority-select"
                      value={ticket.priority}
                      disabled={isUpdating}
                      onChange={(e) =>
                        void handlePriorityChange(
                          e.target.value as TicketPriority,
                        )
                      }
                      className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 focus:border-sky-500 focus:outline-none"
                    >
                      {PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Ticket ID</span>
                      <span className="font-mono font-semibold text-slate-900">
                        {ticket.ticketNumber}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Time Elapsed</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatDuration(detail.monitoring.elapsedMs)} (
                        {detail.monitoring.daysUnresolved.toFixed(1)}d)
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>SLA Target</span>
                      <span className="tabular-nums text-slate-800">
                        {detail.monitoring.targetHours}h
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Expected Resolution</span>
                      <span
                        className={`tabular-nums ${
                          detail.monitoring.isOverdue
                            ? 'font-semibold text-red-700'
                            : 'text-slate-800'
                        }`}
                      >
                        {formatDateTime(detail.monitoring.expectedResolutionDate)}
                      </span>
                    </div>
                    {detail.monitoring.isOverdue && (
                      <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800 font-semibold flex items-center gap-1.5">
                        <Flame className="h-3.5 w-3.5 text-red-600 shrink-0" />
                        <span>
                          Overdue by {formatDuration(detail.monitoring.overdueMs)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Last Updated</span>
                      <span className="tabular-nums text-slate-800">
                        {formatDateTime(ticket.updatedAt)}
                      </span>
                    </div>
                  </div>
                </section>

                {/* Assign Support Agent */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="h-4 w-4 text-sky-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Assigned Support Agent
                    </h3>
                  </div>
                  <form onSubmit={handleAssignAgent} className="space-y-2.5">
                    <input
                      type="text"
                      value={agentNameInput}
                      onChange={(e) => setAgentNameInput(e.target.value)}
                      placeholder="Enter agent name..."
                      className="w-full h-9 rounded-xl border border-slate-200 px-3 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={isUpdating}
                      className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      Save Agent Assignment
                    </button>
                  </form>
                </section>

                {/* Escalation Control */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-orange-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Escalation Management
                    </h3>
                  </div>
                  <div className="text-xs text-slate-600">
                    Status:{' '}
                    <span className="font-semibold text-slate-900 capitalize">
                      {ticket.escalationStatus}
                    </span>
                  </div>
                  {ticket.status !== 'resolved' && ticket.status !== 'closed' && (
                    <form onSubmit={handleEscalate} className="space-y-2.5">
                      <textarea
                        rows={2}
                        value={escalateReason}
                        onChange={(e) => setEscalateReason(e.target.value)}
                        placeholder="Escalation reason..."
                        className="w-full rounded-xl border border-slate-200 p-2.5 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={isUpdating}
                        className="w-full h-9 rounded-xl bg-orange-600 text-xs font-semibold text-white hover:bg-orange-700"
                      >
                        {ticket.escalationStatus === 'recommended'
                          ? 'Approve Escalation'
                          : ticket.isEscalated
                            ? 'Log Additional Escalation'
                            : 'Escalate Issue'}
                      </button>
                    </form>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Customer Details
                  </h3>
                  <div className="space-y-2.5 text-sm">
                    <div className="flex items-center gap-2.5 text-slate-800">
                      <User className="h-4 w-4 text-sky-600 shrink-0" />
                      <span className="font-medium break-words">
                        {ticket.customerName}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 text-slate-700">
                      <Mail className="h-4 w-4 text-sky-600 shrink-0" />
                      <a
                        href={`mailto:${ticket.customerEmail}`}
                        className="text-sky-700 hover:underline break-all text-xs font-medium"
                      >
                        {ticket.customerEmail}
                      </a>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          </>
        )}
      </div>

      {showDeleteConfirm && ticket && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-ticket-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <h2
              id="delete-ticket-title"
              className="text-base font-semibold text-slate-900"
            >
              Delete Support Ticket
            </h2>
            <p className="text-sm text-slate-600">
              Are you sure you want to permanently delete ticket{' '}
              <span className="font-mono font-semibold text-slate-900">
                {ticket.ticketNumber}
              </span>{' '}
              and all of its notes, follow-ups, and history?
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={isDeleting}
                className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={isDeleting}
                className="h-10 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete Ticket'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
