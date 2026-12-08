import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FileText,
  Headphones,
  HelpCircle,
  Ticket,
  UserCheck,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type {
  AgentAnalysis,
  ConfidenceLevel,
  HandoverMode,
  SupportTicket,
} from '../types/support.ts';

interface CaseIntelligencePanelProps {
  analysis?: AgentAnalysis;
  linkedTicket?: SupportTicket;
  handoverMode?: HandoverMode;
  escalationNumber?: string;
  assignedAgentName?: string;
  canViewStaffTickets?: boolean;
  onOpenTicket: (ticketIdOrNumber: string) => void;
  onOpenLiveSupport?: () => void;
  isOpenDrawer: boolean;
  onCloseDrawer: () => void;
}

function getConfidenceMeta(confidence: ConfidenceLevel) {
  switch (confidence) {
    case 'high':
      return {
        label: 'Verified Guidance Match',
        className: 'text-emerald-700',
        Icon: CheckCircle2,
      };
    case 'needs_clarification':
      return {
        label: 'Needs More Details',
        className: 'text-amber-700',
        Icon: HelpCircle,
      };
    case 'unavailable':
      return {
        label: 'Live Data / Policy Unavailable',
        className: 'text-slate-700',
        Icon: AlertTriangle,
      };
  }
}

function formatCollectedEntries(analysis?: AgentAnalysis) {
  if (!analysis) return [];
  const d = analysis.collectedDetails;
  const entries: Array<{ label: string; value: string }> = [];
  if (d.customerName) entries.push({ label: 'Customer Name', value: d.customerName });
  if (d.customerEmail) entries.push({ label: 'Customer Email', value: d.customerEmail });
  if (d.orderReference) entries.push({ label: 'Order Reference', value: d.orderReference });
  if (d.accountIdentifier) entries.push({ label: 'Account Info', value: d.accountIdentifier });
  if (d.productOrTopic) entries.push({ label: 'Product / Topic', value: d.productOrTopic });
  if (d.deviceOrEnvironment) entries.push({ label: 'Device / Browser', value: d.deviceOrEnvironment });
  if (d.issueSummary) entries.push({ label: 'Issue Summary', value: d.issueSummary });
  if (d.preferredResolution) entries.push({ label: 'Preferred Outcome', value: d.preferredResolution });
  return entries;
}

export function CaseIntelligencePanel({
  analysis,
  linkedTicket,
  handoverMode = 'ai',
  escalationNumber,
  assignedAgentName,
  canViewStaffTickets = true,
  onOpenTicket,
  onOpenLiveSupport,
  isOpenDrawer,
  onCloseDrawer,
}: CaseIntelligencePanelProps) {
  const [copied, setCopied] = useState(false);

  const collectedEntries = formatCollectedEntries(analysis);
  const confidenceMeta = analysis ? getConfidenceMeta(analysis.confidence) : null;

  const handleCopySummary = async () => {
    if (!analysis) return;
    const lines = [
      `Case Summary Draft (Not yet submitted)`,
      `Title: ${analysis.ticketDraft.suggestedTitle}`,
      `Category: ${analysis.ticketDraft.category}`,
      `Intent: ${analysis.ticketDraft.intent}`,
      `Urgency: ${analysis.ticketDraft.urgency}`,
      `Human Assistance Needed: ${analysis.requiresHumanAssistance ? 'Yes' : 'No'}`,
      ...collectedEntries.map((item) => `${item.label}: ${item.value}`),
      `Notes: ${analysis.ticketDraft.summaryNotes}`,
      analysis.ticketDraft.missingDetails.length > 0
        ? `Still Needed: ${analysis.ticketDraft.missingDetails.join(', ')}`
        : '',
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors silently
    }
  };

  const panelContent = (
    <div className="flex h-full flex-col bg-white border-l border-slate-200">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Conversation Context
          </h2>
          <p className="text-xs text-slate-500">
            Live intent & intake preparation
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseDrawer}
          className="xl:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-600"
          aria-label="Close case context panel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {!analysis ? (
        <div className="flex-1 px-5 py-8 flex flex-col items-start justify-start text-left">
          <div className="h-10 w-10 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-700 mb-3">
            <FileText className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            Waiting for your first message
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            As you chat with the assistant, this panel tracks the detected topic, remembers details you have already provided, and prepares a structured summary in case a human specialist is needed.
          </p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          <section className="px-5 py-4 space-y-3">
            <div className="text-xs font-semibold text-slate-500">
              Detected Understanding
            </div>
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-slate-500 shrink-0">Category</dt>
                <dd className="text-xs font-semibold text-slate-900 text-right">
                  {analysis.category}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-slate-500 shrink-0">Intent</dt>
                <dd className="text-xs font-medium text-slate-800 text-right">
                  {analysis.intent}
                </dd>
              </div>
              {confidenceMeta && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-xs text-slate-500 shrink-0">Guidance</dt>
                  <dd
                    className={`inline-flex items-center gap-1.5 text-xs font-medium text-right ${confidenceMeta.className}`}
                  >
                    <confidenceMeta.Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{confidenceMeta.label}</span>
                  </dd>
                </div>
              )}
              <div className="flex items-start justify-between gap-3">
                <dt className="text-xs text-slate-500 shrink-0">Escalation</dt>
                <dd
                  className={`inline-flex items-center gap-1.5 text-xs font-medium text-right ${
                    analysis.requiresHumanAssistance
                      ? 'text-sky-700'
                      : 'text-slate-700'
                  }`}
                >
                  {analysis.requiresHumanAssistance && (
                    <UserCheck className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {analysis.requiresHumanAssistance
                      ? 'Human Agent Recommended'
                      : 'Handled by Assistant'}
                  </span>
                </dd>
              </div>
              {analysis.knowledgeSearched && (
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-xs text-slate-500 shrink-0">
                    Knowledge Base
                  </dt>
                  <dd className="text-xs font-medium text-slate-800 text-right tabular-nums">
                    {analysis.knowledgeMatchCount && analysis.knowledgeMatchCount > 0
                      ? `${analysis.knowledgeMatchCount} ${
                          analysis.knowledgeMatchCount === 1
                            ? 'section'
                            : 'sections'
                        } matched`
                      : 'No matching entry'}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          <section className="px-5 py-4 space-y-3">
            <div className="text-xs font-semibold text-slate-500">
              Remembered Details
            </div>
            {collectedEntries.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                No specific order, device, or case details shared yet. Any details you share will be remembered here so you will not be asked twice.
              </p>
            ) : (
              <dl className="space-y-2.5">
                {collectedEntries.map((item) => (
                  <div key={item.label} className="space-y-0.5">
                    <dt className="text-[11px] font-medium text-slate-500">
                      {item.label}
                    </dt>
                    <dd className="text-xs font-medium text-slate-900 break-words">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          <section className="px-5 py-4 space-y-3">
            {linkedTicket ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-500">
                    Support Ticket
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-700 tabular-nums">
                    {linkedTicket.ticketNumber}
                  </span>
                </div>

                <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-900">
                    <Ticket className="h-4 w-4 text-emerald-700 shrink-0" />
                    <span className="truncate">{linkedTicket.subject}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700 capitalize">
                    <span>Status: {linkedTicket.status.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span>Priority: {linkedTicket.priority}</span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {linkedTicket.customerName} ({linkedTicket.customerEmail})
                  </div>
                  {handoverMode !== 'ai' && (
                    <div className="pt-2 border-t border-emerald-200/80 space-y-1 text-[11px] text-emerald-900">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Headphones className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        <span>
                          {handoverMode === 'human_active'
                            ? 'Human Handover Active'
                            : 'Queued for Human Agent'}
                        </span>
                      </div>
                      {escalationNumber && (
                        <div className="font-mono text-emerald-800">
                          Escalation: {escalationNumber}
                        </div>
                      )}
                      {assignedAgentName && (
                        <div>Assigned: {assignedAgentName}</div>
                      )}
                    </div>
                  )}
                </div>

                {canViewStaffTickets && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => onOpenTicket(linkedTicket.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Open Ticket Details</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    {handoverMode !== 'ai' && onOpenLiveSupport && (
                      <button
                        type="button"
                        onClick={onOpenLiveSupport}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Headphones className="h-3.5 w-3.5 text-sky-600" />
                        <span>Open in Live Support</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-500">
                    Prepared Case Summary
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Draft · Not submitted
                  </span>
                </div>

                <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3.5 space-y-2.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {analysis.ticketDraft.suggestedTitle}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-600 capitalize">
                      <span>{analysis.ticketDraft.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Priority: {analysis.ticketDraft.urgency}</span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed">
                    {analysis.ticketDraft.summaryNotes}
                  </p>

                  {analysis.ticketDraft.missingDetails.length > 0 && (
                    <div className="pt-1 border-t border-sky-200/70">
                      <div className="text-[11px] font-medium text-slate-600 mb-1">
                        Helpful details still needed:
                      </div>
                      <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                        {analysis.ticketDraft.missingDetails.map((detail) => (
                          <li key={detail}>{detail}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Summary Copied</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5 text-slate-600" />
                      <span>Copy Case Summary</span>
                    </>
                  )}
                </button>

                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Share your name and email in the chat whenever you are ready to create a tracked support ticket.
                </p>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside className="hidden xl:block xl:w-80 xl:shrink-0 h-full">
        {panelContent}
      </aside>

      {isOpenDrawer && (
        <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={onCloseDrawer}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-80 max-w-[90vw] h-full shadow-xl">
            {panelContent}
          </aside>
        </div>
      )}
    </>
  );
}
