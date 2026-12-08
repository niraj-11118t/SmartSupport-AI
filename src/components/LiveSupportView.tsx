import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  FileText,
  Headphones,
  Menu,
  MessageSquarePlus,
  RefreshCw,
  Send,
  SendHorizontal,
  Ticket,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addEscalationInternalNote,
  fetchEscalationDetail,
  fetchEscalationsQueue,
  returnEscalationChatToAi,
  sendHumanAgentLiveReply,
  takeOverEscalationChat,
  updateEscalationQueueStatus,
} from '../services/escalationApi.ts';
import { updateSupportTicket } from '../services/ticketApi.ts';
import type { SupportRealtimeEvent } from '../services/workspaceAuth.ts';
import type {
  EscalationDetailResponse,
  EscalationQueueStatus,
  EscalationRecord,
  TicketPriority,
  WorkspaceRole,
} from '../types/support.ts';

interface LiveSupportViewProps {
  workspaceRole: WorkspaceRole;
  currentAgentId?: string;
  currentAgentName?: string;
  initialEscalationId?: string | null;
  wsStatus: 'connecting' | 'connected' | 'disconnected';
  lastRealtimeEvent: SupportRealtimeEvent | null;
  onOpenMobileMenu: () => void;
  onOpenTicket: (ticketIdOrNumber: string) => void;
  onEscalationUpdated?: () => void;
}

const QUEUE_STATUS_OPTIONS: Array<{
  value: EscalationQueueStatus;
  label: string;
}> = [
  { value: 'waiting_for_agent', label: 'Waiting for Agent' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'waiting_customer', label: 'Waiting on Customer' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'closed', label: 'Closed' },
];

function formatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function LiveSupportView({
  workspaceRole,
  currentAgentName,
  initialEscalationId,
  wsStatus,
  lastRealtimeEvent,
  onOpenMobileMenu,
  onOpenTicket,
  onEscalationUpdated,
}: LiveSupportViewProps) {
  const [queueItems, setQueueItems] = useState<EscalationRecord[]>([]);
  const [queueFilter, setQueueFilter] = useState<'active' | 'resolved' | 'all'>(
    'active',
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    initialEscalationId ?? null,
  );
  const [detail, setDetail] = useState<EscalationDetailResponse | null>(null);
  const [isLoadingQueue, setIsLoadingQueue] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [replyText, setReplyText] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [isUpdatingControl, setIsUpdatingControl] = useState(false);
  const [mobileTab, setMobileTab] = useState<'queue' | 'chat' | 'details'>(
    initialEscalationId ? 'chat' : 'queue',
  );

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialEscalationId) {
      setSelectedId(initialEscalationId);
      setMobileTab('chat');
    }
  }, [initialEscalationId]);

  const loadQueue = useCallback(async () => {
    setIsLoadingQueue(true);
    setErrorMsg(null);
    try {
      const overview = await fetchEscalationsQueue();
      setQueueItems(overview.escalations);
      setSelectedId((prev) => {
        if (prev && overview.escalations.some((e) => e.id === prev)) {
          return prev;
        }
        const firstActive = overview.escalations.find(
          (e) => e.status !== 'resolved' && e.status !== 'closed',
        );
        return firstActive?.id ?? overview.escalations[0]?.id ?? null;
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to load live support queue.',
      );
    } finally {
      setIsLoadingQueue(false);
    }
  }, []);

  const loadDetail = useCallback(async (escalationId: string) => {
    setIsLoadingDetail(true);
    try {
      const data = await fetchEscalationDetail(escalationId);
      setDetail(data);
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to load conversation details.',
      });
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    void loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  // Real-time WebSocket refresh when events arrive
  useEffect(() => {
    if (!lastRealtimeEvent || lastRealtimeEvent.type === 'ws:connected') return;
    void loadQueue();
    if (
      selectedId &&
      detail &&
      (lastRealtimeEvent.escalationId === detail.escalation.id ||
        lastRealtimeEvent.conversationId === detail.escalation.conversationId)
    ) {
      void loadDetail(selectedId);
    }
  }, [lastRealtimeEvent, selectedId, detail, loadQueue, loadDetail]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [detail?.messages.length]);

  const handleTakeOver = async () => {
    if (!detail || isUpdatingControl) return;
    setIsUpdatingControl(true);
    setActionBanner(null);
    try {
      const updated = await takeOverEscalationChat(detail.escalation.id);
      setDetail(updated);
      await loadQueue();
      onEscalationUpdated?.();
      setActionBanner({
        type: 'success',
        message:
          'You have taken over the live conversation. AI auto-replies are paused.',
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to take over conversation.',
      });
    } finally {
      setIsUpdatingControl(false);
    }
  };

  const handleReturnToAi = async () => {
    if (!detail || isUpdatingControl) return;
    setIsUpdatingControl(true);
    setActionBanner(null);
    try {
      const updated = await returnEscalationChatToAi(detail.escalation.id, {
        reason: 'Support representative handed conversation back to AI mode.',
      });
      setDetail(updated);
      await loadQueue();
      onEscalationUpdated?.();
      setActionBanner({
        type: 'success',
        message: 'Conversation returned to AI assistant mode.',
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to return to AI mode.',
      });
    } finally {
      setIsUpdatingControl(false);
    }
  };

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!detail || isSendingReply) return;
    const trimmed = replyText.trim();
    if (!trimmed) return;
    setIsSendingReply(true);
    setActionBanner(null);
    try {
      const res = await sendHumanAgentLiveReply(detail.escalation.id, {
        content: trimmed,
        senderName: currentAgentName || detail.escalation.assignedAgentName,
      });
      setReplyText('');
      setDetail(res.detail);
      await loadQueue();
      onEscalationUpdated?.();
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to send live reply.',
      });
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleStatusChange = async (nextStatus: EscalationQueueStatus) => {
    if (!detail || isUpdatingControl) return;
    setIsUpdatingControl(true);
    setActionBanner(null);
    try {
      const updated = await updateEscalationQueueStatus(detail.escalation.id, {
        status: nextStatus,
        resolutionDetails:
          nextStatus === 'resolved' || nextStatus === 'closed'
            ? resolutionNote.trim() || undefined
            : undefined,
      });
      setDetail(updated);
      await loadQueue();
      onEscalationUpdated?.();
      setActionBanner({
        type: 'success',
        message: `Updated escalation & ticket status to ${nextStatus.replace(/_/g, ' ')}.`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to update status.',
      });
    } finally {
      setIsUpdatingControl(false);
    }
  };

  const handlePriorityChange = async (nextPriority: TicketPriority) => {
    if (!detail || isUpdatingControl) return;
    setIsUpdatingControl(true);
    try {
      await updateSupportTicket(detail.ticket.id, { priority: nextPriority });
      await loadDetail(detail.escalation.id);
      await loadQueue();
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to update priority.',
      });
    } finally {
      setIsUpdatingControl(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || isSavingNote) return;
    const trimmed = noteText.trim();
    if (!trimmed) return;
    setIsSavingNote(true);
    try {
      await addEscalationInternalNote(detail.escalation.id, {
        content: trimmed,
        authorName: currentAgentName || 'Support Agent',
      });
      setNoteText('');
      await loadDetail(detail.escalation.id);
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to save internal note.',
      });
    } finally {
      setIsSavingNote(false);
    }
  };

  const filteredQueue = queueItems.filter((item) => {
    const isResolved = item.status === 'resolved' || item.status === 'closed';
    if (queueFilter === 'active') return !isResolved;
    if (queueFilter === 'resolved') return isResolved;
    return true;
  });

  return (
    <div className="flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full overflow-hidden">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 sm:px-6 py-3.5 border-b border-slate-200 shrink-0">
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
            <h1 className="text-sm sm:text-base font-bold text-slate-900">
              Live Support Handover Desk
            </h1>
            <p className="text-xs text-slate-500">
              {workspaceRole === 'agent' && currentAgentName
                ? `Signed in as ${currentAgentName} · Viewing assigned escalations`
                : 'Respond to escalated customer conversations with full AI handover context'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {wsStatus === 'connected'
              ? 'Real-Time Connected'
              : wsStatus === 'connecting'
                ? 'Connecting...'
                : 'Manual Refresh Mode'}
          </span>
          <button
            type="button"
            onClick={() => {
              void loadQueue();
              if (selectedId) void loadDetail(selectedId);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher */}
      <div className="flex xl:hidden border-b border-slate-200 bg-white px-4 py-2 gap-2 shrink-0">
        {(['queue', 'chat', 'details'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setMobileTab(tab)}
            className={`flex-1 h-8 rounded-lg text-xs font-semibold capitalize ${
              mobileTab === tab
                ? 'bg-sky-600 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {tab === 'queue'
              ? `Queue (${filteredQueue.length})`
              : tab === 'chat'
                ? 'Live Chat'
                : 'Handover Info'}
          </button>
        ))}
      </div>

      {/* 3-Column Desk */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left: Escalation Queue List */}
        <aside
          className={`${
            mobileTab === 'queue' ? 'flex w-full' : 'hidden'
          } xl:flex xl:w-80 shrink-0 flex-col border-r border-slate-200 bg-white h-full overflow-hidden`}
        >
          <div className="p-3 border-b border-slate-200 flex items-center gap-1.5">
            {(['active', 'resolved', 'all'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setQueueFilter(f)}
                className={`flex-1 h-8 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  queueFilter === f
                    ? 'bg-sky-50 text-sky-800 border border-sky-200'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {isLoadingQueue ? (
              <div className="p-4 space-y-3">
                <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-20 rounded-xl bg-slate-100 animate-pulse" />
              </div>
            ) : errorMsg ? (
              <div className="p-4 text-xs text-red-700">{errorMsg}</div>
            ) : filteredQueue.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No {queueFilter === 'all' ? '' : queueFilter} escalations in your queue.
              </div>
            ) : (
              filteredQueue.map((item) => {
                const isSelected = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setMobileTab('chat');
                    }}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                      isSelected ? 'bg-sky-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-sky-700 tabular-nums">
                        {item.ticketNumber}
                      </span>
                      <span
                        className={`font-semibold capitalize ${
                          item.priority === 'urgent'
                            ? 'text-red-700'
                            : item.priority === 'high'
                              ? 'text-orange-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {item.priority}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {item.customerName} · {item.issueSubject}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="capitalize">
                        {item.status.replace(/_/g, ' ')}
                      </span>
                      <span>
                        {item.assignedAgentName || 'Waiting for agent'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center: Live Conversation Window */}
        <section
          className={`${
            mobileTab === 'chat' ? 'flex' : 'hidden'
          } xl:flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full overflow-hidden`}
        >
          {!selectedId || !detail ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <Headphones className="h-10 w-10 text-slate-300 mb-3" />
              <h2 className="text-sm font-semibold text-slate-900">
                {isLoadingDetail
                  ? 'Loading escalated conversation...'
                  : 'Select an escalation to begin live support'}
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Full AI transcript, ticket details, and internal notes load automatically when you pick a conversation.
              </p>
            </div>
          ) : (
            <>
              {/* Conversation Controls Bar */}
              <div className="bg-white border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {detail.escalation.customerName}
                    </span>
                    <span className="font-mono text-sky-700 font-medium">
                      {detail.escalation.escalationNumber}
                    </span>
                    <span className="font-mono text-slate-500">
                      {detail.escalation.ticketNumber}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Handover Mode:{' '}
                    <span className="font-semibold text-slate-800">
                      {detail.escalation.handoverMode === 'human_active'
                        ? 'Human Active (AI Paused)'
                        : detail.escalation.handoverMode === 'waiting_human'
                          ? 'Waiting for Human Takeover (AI Paused)'
                          : 'AI Assistant Active'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {detail.escalation.handoverMode !== 'human_active' && (
                    <button
                      type="button"
                      onClick={() => void handleTakeOver()}
                      disabled={isUpdatingControl}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      <span>Take Over Conversation</span>
                    </button>
                  )}
                  {detail.escalation.handoverMode !== 'ai' && (
                    <button
                      type="button"
                      onClick={() => void handleReturnToAi()}
                      disabled={isUpdatingControl}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Bot className="h-3.5 w-3.5 text-sky-600" />
                      <span>Return to AI Mode</span>
                    </button>
                  )}
                </div>
              </div>

              {actionBanner && (
                <div
                  className={`mx-5 mt-3 rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 shrink-0 ${
                    actionBanner.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {actionBanner.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-red-700 shrink-0" />
                  )}
                  <span>{actionBanner.message}</span>
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {detail.messages.map((msg) => {
                  const isCustomer = msg.senderType === 'customer';
                  const isAgent = msg.senderType === 'agent';
                  const isSystem = msg.senderType === 'system';

                  if (isSystem) {
                    return (
                      <div
                        key={msg.id}
                        className="mx-auto max-w-lg rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-2.5 text-xs text-slate-800 whitespace-pre-wrap"
                      >
                        <div className="text-[11px] font-semibold text-sky-900 mb-0.5">
                          System Notice · {formatTime(msg.createdAt)}
                        </div>
                        {msg.content}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        isAgent ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                          isAgent
                            ? 'rounded-tr-sm bg-sky-600 text-white'
                            : isCustomer
                              ? 'rounded-tl-sm bg-white border border-slate-200 text-slate-900'
                              : 'rounded-tl-sm bg-slate-100 border border-slate-200 text-slate-700'
                        }`}
                      >
                        {msg.content}
                      </div>
                      <div className="mt-1 px-1 text-[11px] text-slate-400 tabular-nums">
                        {msg.senderName} ({msg.senderType}) ·{' '}
                        {formatTime(msg.createdAt)}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Agent Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="bg-white border-t border-slate-200 p-4 shrink-0"
              >
                <div className="flex items-end gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/50 p-2 focus-within:border-sky-500 focus-within:bg-white">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendReply();
                      }
                    }}
                    placeholder={`Reply to ${detail.escalation.customerName} as ${
                      currentAgentName ||
                      detail.escalation.assignedAgentName ||
                      'Support Specialist'
                    }...`}
                    disabled={isSendingReply}
                    className="flex-1 resize-none bg-transparent px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSendingReply || !replyText.trim()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-400 whitespace-nowrap"
                  >
                    <span>{isSendingReply ? 'Sending...' : 'Send Reply'}</span>
                    <SendHorizontal className="h-4 w-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </section>

        {/* Right: Customer Info, Handover Brief, Controls & Internal Notes */}
        <aside
          className={`${
            mobileTab === 'details' ? 'flex w-full' : 'hidden'
          } xl:flex xl:w-96 shrink-0 flex-col border-l border-slate-200 bg-white h-full overflow-y-auto divide-y divide-slate-200`}
        >
          {!detail ? (
            <div className="p-6 text-xs text-slate-500">
              Select a conversation to view customer profile, AI summary, and private notes.
            </div>
          ) : (
            <>
              {/* Customer & Ticket Summary */}
              <section className="p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <Ticket className="h-4 w-4 text-sky-600" />
                    <span>Customer & Ticket</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenTicket(detail.ticket.id)}
                    className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:underline"
                  >
                    <span>{detail.ticket.ticketNumber}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <dl className="space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Customer</dt>
                    <dd className="font-semibold text-slate-900 text-right">
                      {detail.escalation.customerName}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Email</dt>
                    <dd className="text-slate-800 text-right break-all">
                      {detail.escalation.customerEmail}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-500">Department</dt>
                    <dd className="text-slate-800 text-right">
                      {detail.escalation.department}
                    </dd>
                  </div>
                  {detail.escalation.orderReference && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Order Ref</dt>
                      <dd className="font-mono text-slate-900">
                        {detail.escalation.orderReference}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>

              {/* AI Handover Brief */}
              <section className="p-5 space-y-3 text-xs">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-sky-600" />
                  <span>AI Handover Brief</span>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-amber-950">
                  <span className="font-semibold">Reason: </span>
                  {detail.escalation.escalationReason}
                </div>
                <p className="text-slate-700 leading-relaxed">
                  {detail.escalation.aiSummary}
                </p>

                {detail.escalation.troubleshootingSteps.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-600">
                      Prior Steps Attempted:
                    </div>
                    <ul className="list-disc pl-4 space-y-1 text-slate-700">
                      {detail.escalation.troubleshootingSteps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {detail.escalation.kbReferences.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold text-slate-600">
                      Referenced KB Articles:
                    </div>
                    <ul className="space-y-1">
                      {detail.escalation.kbReferences.map((kb, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700"
                        >
                          <span className="font-semibold">{kb.title}</span> (
                          {kb.category})
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* Ticket & Escalation Status Controls */}
              <section className="p-5 space-y-3 text-xs">
                <div className="font-semibold text-slate-900">
                  Status & Priority Controls
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Escalation Status
                    </label>
                    <select
                      value={detail.escalation.status}
                      disabled={isUpdatingControl}
                      onChange={(e) =>
                        void handleStatusChange(
                          e.target.value as EscalationQueueStatus,
                        )
                      }
                      className="w-full h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900"
                    >
                      {QUEUE_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">
                      Ticket Priority
                    </label>
                    <select
                      value={detail.ticket.priority}
                      disabled={isUpdatingControl}
                      onChange={(e) =>
                        void handlePriorityChange(
                          e.target.value as TicketPriority,
                        )
                      }
                      className="w-full h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  </div>
                </div>
                <input
                  type="text"
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Optional resolution summary (recorded when resolved/closed)"
                  className="w-full h-9 rounded-xl border border-slate-200 px-3 text-xs"
                />
              </section>

              {/* Private Internal Notes */}
              <section className="p-5 space-y-3 text-xs">
                <div>
                  <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                    <MessageSquarePlus className="h-4 w-4 text-sky-600" />
                    <span>Internal Team Notes ({detail.notes.length})</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Private to support staff — never visible to the customer
                  </p>
                </div>

                {detail.notes.length > 0 && (
                  <ul className="space-y-2">
                    {detail.notes.map((n) => (
                      <li
                        key={n.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-800">
                            {n.authorName}
                          </span>
                          <span className="text-slate-500 tabular-nums">
                            {formatTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-slate-700 whitespace-pre-wrap">
                          {n.content}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={handleAddInternalNote} className="space-y-2">
                  <textarea
                    rows={2}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Add a private investigation note..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-2.5 text-xs focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSavingNote || !noteText.trim()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Send className="h-3 w-3" />
                    <span>{isSavingNote ? 'Saving...' : 'Save Private Note'}</span>
                  </button>
                </form>
              </section>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
