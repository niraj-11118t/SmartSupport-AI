import { ArrowRight, Menu, ShieldAlert } from 'lucide-react';
import { VERIFIED_SUPPORT_KNOWLEDGE } from '../constants/supportKnowledge.ts';

interface HelpTopicsViewProps {
  onAskInChat: (prompt: string) => void;
  onOpenMobileMenu: () => void;
}

export function HelpTopicsView({
  onAskInChat,
  onOpenMobileMenu,
}: HelpTopicsViewProps) {
  return (
    <div className="flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full overflow-y-auto">
      <header className="flex items-center justify-between gap-4 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900">
              Verified Support Topics
            </h1>
            <p className="text-xs text-slate-500">
              Approved guidance and scope used by our AI Customer Support Assistant
            </p>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 space-y-6">
        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 px-5 py-4 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-sky-700 mt-0.5 shrink-0" />
          <div className="text-sm text-slate-700 leading-relaxed">
            <span className="font-semibold text-slate-900">
              Transparent Support Scope:
            </span>{' '}
            Our assistant answers strictly from verified policies below. It never guesses unverified return deadlines, invents order statuses, or requests passwords, OTPs, or payment card numbers.
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {VERIFIED_SUPPORT_KNOWLEDGE.map((topic) => (
            <article
              key={topic.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6"
            >
              <div>
                <div className="text-xs font-medium text-sky-700">
                  {topic.category}
                </div>
                <h2 className="mt-1 text-base font-semibold text-slate-900">
                  {topic.title}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {topic.summary}
                </p>

                <div className="mt-4 pt-4 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-700 mb-2">
                    Verified Guidance
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4 leading-relaxed">
                    {topic.verifiedGuidance.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>

                <div className="mt-4 pt-4 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-700 mb-1">
                    When Human Support Helps
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {topic.humanHandoffCriteria}
                  </p>
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onAskInChat(topic.starterPrompt)}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-50 border border-sky-200 px-4 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
                >
                  <span>Ask Assistant: “{topic.starterPrompt}”</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
