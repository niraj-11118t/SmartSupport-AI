import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Headphones,
  Menu,
  PanelRight,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  Ticket,
  UserCheck,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { SUGGESTED_QUESTIONS } from '../constants/supportKnowledge.ts';
import type {
  AgentAnalysis,
  ChatMessage,
  HandoverMode,
  SupportTicket,
  TicketPriority,
} from '../types/support.ts';
import { AgentAvatar } from './AgentAvatar.tsx';

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  latestAnalysis?: AgentAnalysis;
  linkedTicket?: SupportTicket;
  handoverMode?: HandoverMode;
  escalationNumber?: string;
  assignedAgentName?: string;
  wsStatus?: 'connecting' | 'connected' | 'disconnected';
  canViewStaffTickets?: boolean;
  isLoading: boolean;
  errorMessage: string | null;
  onSendMessage: (text: string) => void;
  onClearChat: () => void;
  onRetryLast: () => void;
  onCreateTicketFromChat: (input: {
    customerName: string;
    customerEmail: string;
    priority?: TicketPriority;
  }) => Promise<void>;
  onRequestHumanEscalation: (input: {
    customerName: string;
    customerEmail: string;
    escalationReason?: string;
  }) => Promise<void>;
  onRefreshLiveMessages: () => Promise<void>;
  onOpenTicket: (ticketIdOrNumber: string) => void;
  onOpenMobileMenu: () => void;
  onOpenInspector: () => void;
}

function formatMessageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function renderFormattedText(content: string) {
  const blocks = content.split(/\n{2,}/);
  return blocks.map((block, blockIdx) => {
    const lines = block
      .split('\n')
      .map((line) => line.trimEnd())
      .filter((line) => line.trim().length > 0);

    const isBulletList =
      lines.length > 0 && lines.every((line) => /^[-*•]\s+/.test(line.trim()));
    const isNumberedList =
      lines.length > 0 && lines.every((line) => /^\d+\.\s+/.test(line.trim()));

    if (isBulletList) {
      return (
        <ul key={blockIdx} className="mt-2 first:mt-0 space-y-1.5 pl-5 list-disc">
          {lines.map((line, lineIdx) => (
            <li key={lineIdx} className="leading-relaxed">
              {line.trim().replace(/^[-*•]\s+/, '')}
            </li>
          ))}
        </ul>
      );
    }

    if (isNumberedList) {
      return (
        <ol
          key={blockIdx}
          className="mt-2 first:mt-0 space-y-1.5 pl-5 list-decimal"
        >
          {lines.map((line, lineIdx) => (
            <li key={lineIdx} className="leading-relaxed">
              {line.trim().replace(/^\d+\.\s+/, '')}
            </li>
          ))}
        </ol>
      );
    }

    return (
      <p key={blockIdx} className="mt-2.5 first:mt-0 leading-relaxed whitespace-pre-wrap">
        {lines.join('\n')}
      </p>
    );
  });
}

export function ChatWorkspace({
  messages,
  latestAnalysis,
  linkedTicket,
  handoverMode = 'ai',
  escalationNumber,
  assignedAgentName,
  wsStatus = 'disconnected',
  canViewStaffTickets = true,
  isLoading,
  errorMessage,
  onSendMessage,
  onClearChat,
  onRetryLast,
  onCreateTicketFromChat,
  onRequestHumanEscalation,
  onRefreshLiveMessages,
  onOpenTicket,
  onOpenMobileMenu,
  onOpenInspector,
}: ChatWorkspaceProps) {
  const [inputValue, setInputValue] = useState('');
  const [ticketName, setTicketName] = useState('');
  const [ticketEmail, setTicketEmail] = useState('');
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);
  const [ticketFormError, setTicketFormError] = useState<string | null>(null);

  const [showEscalationModal, setShowEscalationModal] = useState(false);
  const [escName, setEscName] = useState('');
  const [escEmail, setEscEmail] = useState('');
  const [escReason, setEscReason] = useState('');
  const [isSubmittingEscalation, setIsSubmittingEscalation] = useState(false);
  const [escalationFormError, setEscalationFormError] = useState<string | null>(null);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const hasCustomerMessages = messages.some((msg) => msg.role === 'user');
  const isHumanHandover = handoverMode !== 'ai';
  const followUpSuggestions = isHumanHandover
    ? []
    : (latestAnalysis?.followUpSuggestions ?? []);
  const shouldOfferQuickTicketForm =
    !isHumanHandover &&
    !linkedTicket &&
    !isLoading &&
    hasCustomerMessages &&
    Boolean(
      latestAnalysis?.requiresHumanAssistance ||
        latestAnalysis?.confidence === 'unavailable',
    );

  useEffect(() => {
    const knownName =
      linkedTicket?.customerName || latestAnalysis?.collectedDetails.customerName;
    const knownEmail =
      linkedTicket?.customerEmail || latestAnalysis?.collectedDetails.customerEmail;
    if (knownName && !ticketName) {
      setTicketName(knownName);
    }
    if (knownEmail && !ticketEmail) {
      setTicketEmail(knownEmail);
    }
    if (knownName && !escName) {
      setEscName(knownName);
    }
    if (knownEmail && !escEmail) {
      setEscEmail(knownEmail);
    }
  }, [latestAnalysis, linkedTicket, ticketName, ticketEmail, escName, escEmail]);

  const openEscalationConfirmation = () => {
    setEscalationFormError(null);
    if (!escName && (linkedTicket?.customerName || latestAnalysis?.collectedDetails.customerName)) {
      setEscName(
        linkedTicket?.customerName ||
          latestAnalysis?.collectedDetails.customerName ||
          '',
      );
    }
    if (!escEmail && (linkedTicket?.customerEmail || latestAnalysis?.collectedDetails.customerEmail)) {
      setEscEmail(
        linkedTicket?.customerEmail ||
          latestAnalysis?.collectedDetails.customerEmail ||
          '',
      );
    }
    if (!escReason) {
      setEscReason(
        latestAnalysis?.humanEscalationReason ||
          'Customer requested assistance from a human support representative.',
      );
    }
    setShowEscalationModal(true);
  };

  const handleConfirmEscalation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingEscalation) return;
    setEscalationFormError(null);
    setIsSubmittingEscalation(true);
    try {
      await onRequestHumanEscalation({
        customerName: escName.trim(),
        customerEmail: escEmail.trim(),
        escalationReason: escReason.trim() || undefined,
      });
      setShowEscalationModal(false);
    } catch (err) {
      setEscalationFormError(
        err instanceof Error
          ? err.message
          : 'Unable to forward your request right now.',
      );
    } finally {
      setIsSubmittingEscalation(false);
    }
  };

  const handleQuickTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingTicket) return;
    setTicketFormError(null);
    setIsSubmittingTicket(true);
    try {
      await onCreateTicketFromChat({
        customerName: ticketName.trim(),
        customerEmail: ticketEmail.trim(),
      });
      setTicketName('');
      setTicketEmail('');
    } catch (err) {
      setTicketFormError(
        err instanceof Error ? err.message : 'Unable to create support ticket.',
      );
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  const handleManualLiveRefresh = async () => {
    if (isRefreshingLive) return;
    setIsRefreshingLive(true);
    try {
      await onRefreshLiveMessages();
    } finally {
      setIsRefreshingLive(false);
    }
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, errorMessage, showEscalationModal]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const nextHeight = Math.min(textarea.scrollHeight, 136);
    textarea.style.height = `${nextHeight}px`;
  }, [inputValue]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isLoading) return;
    onSendMessage(trimmed);
    setInputValue('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full">
      <header className="flex items-center justify-between gap-3 bg-white px-4 sm:px-6 py-3.5 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
            aria-label="Open conversation navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <AgentAvatar size="sm" />

          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {handoverMode === 'human_active' && assignedAgentName
                ? `${assignedAgentName} · Human Support`
                : handoverMode === 'waiting_human'
                  ? 'Human Support Queue'
                  : 'Customer Support Assistant'}
            </h1>
            <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
              <span>
                {handoverMode === 'human_active'
                  ? 'Live human specialist conversation (AI paused)'
                  : handoverMode === 'waiting_human'
                    ? 'Forwarded to human support team (AI paused)'
                    : latestAnalysis
                      ? latestAnalysis.category
                      : 'Ready to help with orders, accounts, refunds & tech issues'}
              </span>
              {!isHumanHandover && latestAnalysis?.intent && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{latestAnalysis.intent}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isHumanHandover && (
            <button
              type="button"
              onClick={openEscalationConfirmation}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 text-xs font-semibold text-sky-800 hover:bg-sky-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
            >
              <Headphones className="h-3.5 w-3.5 shrink-0" />
              <span>Talk to a Human Agent</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearChat}
            disabled={!hasCustomerMessages && !errorMessage && !isHumanHandover}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-45 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Clear Chat</span>
          </button>

          <button
            type="button"
            onClick={onOpenInspector}
            className="xl:hidden inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
            aria-label="Open case context panel"
          >
            <PanelRight className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Context</span>
          </button>
        </div>
      </header>

      {isHumanHandover && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50/80 border-b border-emerald-200 px-4 sm:px-6 py-2.5 text-xs text-emerald-950 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Headphones className="h-4 w-4 text-emerald-700 shrink-0" />
            <span className="font-semibold">
              {handoverMode === 'human_active'
                ? assignedAgentName
                  ? `Connected with ${assignedAgentName}`
                  : 'Connected with Human Support'
                : 'Forwarded to Human Support Team'}
            </span>
            {escalationNumber && (
              <span className="font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
                · {escalationNumber}
              </span>
            )}
            {linkedTicket?.ticketNumber && (
              <span className="font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
                · {linkedTicket.ticketNumber}
              </span>
            )}
            <span className="text-emerald-800">
              · Automated AI replies paused
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-[11px] text-emerald-800 tabular-nums">
              {wsStatus === 'connected'
                ? 'Live Sync On'
                : wsStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Manual Sync'}
            </span>
            <button
              type="button"
              onClick={() => void handleManualLiveRefresh()}
              disabled={isRefreshingLive}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100/60 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3 w-3 ${isRefreshingLive ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="mx-auto max-w-3xl space-y-6">
          {messages.map((message, index) => {
            const isUser = message.role === 'user';
            const isHumanAgentMsg = message.senderType === 'agent';
            const isSystemNotice = message.senderType === 'system';
            const timeLabel = formatMessageTime(message.timestamp);

            if (isSystemNotice) {
              return (
                <motion.div
                  key={message.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="mx-auto max-w-xl rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-900">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-sky-700" />
                      <span>Support Update</span>
                    </span>
                    {timeLabel && (
                      <span className="text-slate-500 font-normal tabular-nums">
                        {timeLabel}
                      </span>
                    )}
                  </div>
                  <div className="text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap">
                    {message.content}
                  </div>
                </motion.div>
              );
            }

            return (
              <motion.div
                key={message.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`flex items-start gap-3 ${
                  isUser ? 'justify-end' : 'justify-start'
                }`}
              >
                {!isUser && (
                  <div className="pt-0.5 shrink-0">
                    {isHumanAgentMsg ? (
                      <div
                        className="h-8 w-8 rounded-full bg-emerald-600 text-white flex items-center justify-center text-xs font-bold"
                        aria-hidden="true"
                      >
                        {(
                          message.senderName ||
                          assignedAgentName ||
                          'H'
                        )
                          .charAt(0)
                          .toUpperCase()}
                      </div>
                    ) : (
                      <AgentAvatar size="sm" />
                    )}
                  </div>
                )}

                <div
                  className={`flex flex-col ${
                    isUser
                      ? 'items-end max-w-[85%] sm:max-w-[75%]'
                      : 'items-start max-w-[88%] sm:max-w-[80%]'
                  }`}
                >
                  <div
                    className={
                      isUser
                        ? 'rounded-2xl rounded-tr-sm bg-sky-600 px-4 py-3 text-sm sm:text-[15px] text-white shadow-xs'
                        : isHumanAgentMsg
                          ? 'rounded-2xl rounded-tl-sm bg-emerald-50/70 border border-emerald-200 px-4 py-3.5 text-sm sm:text-[15px] text-slate-900 shadow-2xs'
                          : 'rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-4 py-3.5 text-sm sm:text-[15px] text-slate-800 shadow-2xs'
                    }
                  >
                    {renderFormattedText(message.content)}
                  </div>

                  {!isUser && message.createdTicket && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-slate-800 w-full">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                          <span>Support Ticket Created:</span>
                          <span className="font-mono tabular-nums">
                            {message.createdTicket.ticketNumber}
                          </span>
                        </div>
                        <div className="text-slate-600 capitalize">
                          Status: {message.createdTicket.status.replace('_', ' ')} · Priority:{' '}
                          {message.createdTicket.priority} ·{' '}
                          {message.createdTicket.customerName}
                        </div>
                      </div>
                      {canViewStaffTickets && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenTicket(message.createdTicket!.id)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100/50 whitespace-nowrap shrink-0"
                        >
                          <span>View Ticket</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {!isUser &&
                    !isHumanHandover &&
                    !message.createdTicket &&
                    message.analysis?.requiresHumanAssistance && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-xs text-slate-700 w-full">
                        <div className="flex items-center gap-2 min-w-0">
                          <UserCheck className="h-4 w-4 text-sky-700 shrink-0" />
                          <span className="font-medium text-slate-900">
                            Human support recommended
                          </span>
                          {message.analysis.humanEscalationReason && (
                            <span className="text-slate-600">
                              — {message.analysis.humanEscalationReason}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={openEscalationConfirmation}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
                          >
                            <Headphones className="h-3 w-3" />
                            <span>Talk to a Human Agent</span>
                          </button>
                          <button
                            type="button"
                            onClick={onOpenInspector}
                            className="xl:hidden inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-800 whitespace-nowrap"
                          >
                            <span>Summary</span>
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                  <div className="mt-1.5 px-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400 tabular-nums">
                    <span className={isHumanAgentMsg ? 'font-medium text-emerald-700' : ''}>
                      {isUser
                        ? 'You'
                        : isHumanAgentMsg
                          ? `${message.senderName || assignedAgentName || 'Support Specialist'} · Human Agent`
                          : 'Clara · Support Assistant'}
                    </span>
                    {timeLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{timeLabel}</span>
                      </>
                    )}
                    {!isUser && !isHumanAgentMsg && message.analysis && index > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          {message.analysis.category}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}

          {!hasCustomerMessages && !isLoading && !isHumanHandover && (
            <div className="pt-2 pl-11">
              <div className="mb-2.5 text-xs font-medium text-slate-500">
                Suggested questions to get started
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SUGGESTED_QUESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => onSendMessage(question)}
                    className="group flex items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-white px-4 py-3 text-left text-sm font-medium text-slate-800 hover:border-sky-400 hover:bg-sky-50/70 transition-colors focus-visible:outline-2 focus-visible:outline-sky-600"
                  >
                    <span className="leading-snug">{question}</span>
                    <ArrowUpRight className="h-4 w-4 text-sky-600 shrink-0 opacity-75 group-hover:opacity-100 transition-opacity" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {showEscalationModal && !isHumanHandover && (
            <form
              onSubmit={handleConfirmEscalation}
              className="ml-0 sm:ml-11 rounded-2xl border border-sky-300 bg-white p-5 space-y-3.5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Headphones className="h-4 w-4 text-sky-600 shrink-0" />
                  <span>Confirm Human Support Escalation</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowEscalationModal(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Cancel escalation"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Your full conversation history, detected category (
                <span className="font-semibold text-slate-800">
                  {latestAnalysis?.category || 'Human Escalation'}
                </span>
                ){linkedTicket ? `, and existing ticket (${linkedTicket.ticketNumber})` : ''} will be transferred to a human support representative.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={escName}
                    onChange={(e) => setEscName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={escEmail}
                    onChange={(e) => setEscEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Reason for Human Assistance
                </label>
                <input
                  type="text"
                  value={escReason}
                  onChange={(e) => setEscReason(e.target.value)}
                  placeholder="Briefly describe how a specialist can help"
                  className="w-full h-9 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              {escalationFormError && (
                <p className="text-xs text-red-700">{escalationFormError}</p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEscalationModal(false)}
                  className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isSubmittingEscalation ||
                    !escName.trim() ||
                    !escEmail.trim()
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Headphones className="h-3.5 w-3.5" />
                  <span>
                    {isSubmittingEscalation
                      ? 'Forwarding Request...'
                      : 'Confirm & Connect to Human Agent'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {shouldOfferQuickTicketForm && !showEscalationModal && (
            <form
              onSubmit={handleQuickTicketSubmit}
              className="ml-11 rounded-2xl border border-sky-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Ticket className="h-4 w-4 text-sky-600 shrink-0" />
                <span>Create a Support Ticket Now</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Share your name and email below (or type them directly in chat) to open a tracked support ticket with your conversation summary.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={ticketName}
                  onChange={(e) => setTicketName(e.target.value)}
                  placeholder="Your full name"
                  aria-label="Your full name"
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                />
                <input
                  type="email"
                  required
                  value={ticketEmail}
                  onChange={(e) => setTicketEmail(e.target.value)}
                  placeholder="Your email address"
                  aria-label="Your email address"
                  className="h-9 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-xs text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                />
              </div>
              {ticketFormError && (
                <p className="text-xs text-red-700">{ticketFormError}</p>
              )}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmittingTicket || !ticketName.trim() || !ticketEmail.trim()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Ticket className="h-3.5 w-3.5" />
                  <span>
                    {isSubmittingTicket ? 'Creating Ticket...' : 'Create Support Ticket'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {isLoading && !isHumanHandover && (
            <div className="flex items-start gap-3">
              <div className="pt-0.5 shrink-0">
                <AgentAvatar size="sm" />
              </div>
              <div
                className="rounded-2xl rounded-tl-sm bg-white border border-slate-200 px-4 py-3 text-sm text-slate-600 flex items-center gap-3"
                role="status"
                aria-live="polite"
              >
                <span className="flex items-center gap-1" aria-hidden="true">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500 animate-bounce [animation-delay:-0.24s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500 animate-bounce [animation-delay:-0.12s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-500 animate-bounce" />
                </span>
                <span className="text-xs font-medium text-slate-500">
                  Support Assistant is typing...
                </span>
              </div>
            </div>
          )}

          {errorMessage && !isLoading && (
            <div
              className="ml-11 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex flex-wrap items-center justify-between gap-3"
              role="alert"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 text-red-600 mt-0.5 shrink-0" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={onRetryLast}
                className="inline-flex items-center rounded-lg bg-white border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100/60 transition-colors whitespace-nowrap shrink-0"
              >
                Try Again
              </button>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      <div className="bg-white border-t border-slate-200 px-4 sm:px-6 py-3.5 shrink-0">
        <div className="mx-auto max-w-3xl">
          {hasCustomerMessages && followUpSuggestions.length > 0 && !isLoading && (
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-400 mr-1">Quick replies:</span>
              {followUpSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => onSendMessage(suggestion)}
                  className="rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs font-medium text-sky-900 hover:bg-sky-100/80 transition-colors text-left"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/50 p-2 focus-within:border-sky-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-sky-100 transition-all"
          >
            <label htmlFor="support-message-input" className="sr-only">
              Type your support question
            </label>
            <textarea
              id="support-message-input"
              ref={textareaRef}
              rows={1}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isHumanHandover
                  ? assignedAgentName
                    ? `Send a live message to ${assignedAgentName}...`
                    : 'Add details or message the human support team...'
                  : 'Ask about an order, account help, refund, or technical issue...'
              }
              disabled={isLoading}
              className="flex-1 resize-none bg-transparent px-2.5 py-2 text-sm sm:text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60 max-h-36"
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || isLoading}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 text-sm font-semibold text-white hover:bg-sky-700 active:bg-sky-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
              aria-label="Send message"
            >
              <span className="hidden sm:inline">Send</span>
              <SendHorizontal className="h-4 w-4 shrink-0" />
            </button>
          </form>

          <div className="mt-2 flex items-center justify-between gap-3 px-1 text-xs text-slate-400">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-600 shrink-0" />
              <span>
                For your safety, please do not share passwords, one-time codes, or card numbers.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
