import {
  Activity,
  AlertCircle,
  BarChart3,
  Bell,
  BookOpen,
  Database,
  Headphones,
  ListChecks,
  MessageSquare,
  Plus,
  Shield,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { DirectoryAgentItem } from '../services/workspaceAuth.ts';
import type { ConversationSession, WorkspaceRole } from '../types/support.ts';

export type ActiveView =
  | 'chat'
  | 'live_support'
  | 'escalations'
  | 'tickets'
  | 'unresolved'
  | 'notifications'
  | 'agents'
  | 'performance'
  | 'kb'
  | 'health'
  | 'help';

interface SidebarProps {
  activeView: ActiveView;
  onChangeView: (view: ActiveView) => void;
  sessions: ConversationSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onDeleteSession: (id: string) => void;
  unreadNotificationsCount?: number;
  waitingEscalationsCount?: number;
  workspaceRole: WorkspaceRole;
  currentAgentId?: string;
  directoryAgents: DirectoryAgentItem[];
  onSwitchWorkspaceRole: (role: WorkspaceRole, agentId?: string) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function Sidebar({
  activeView,
  onChangeView,
  sessions,
  activeSessionId,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  unreadNotificationsCount = 0,
  waitingEscalationsCount = 0,
  workspaceRole,
  currentAgentId,
  directoryAgents,
  onSwitchWorkspaceRole,
  isOpenMobile,
  onCloseMobile,
}: SidebarProps) {
  const navBtnClass = (isActive: boolean) =>
    `w-full inline-flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600 ${
      isActive
        ? 'bg-sky-50 text-sky-800 border border-sky-200'
        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
    }`;

  const go = (view: ActiveView) => {
    onChangeView(view);
    onCloseMobile();
  };

  const sidebarBody = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            go(workspaceRole === 'agent' ? 'live_support' : 'chat');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          ClaraDesk
        </a>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-600"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="p-4 space-y-2 border-b border-slate-100">
        <button
          type="button"
          onClick={() => {
            onCreateSession();
            go('chat');
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 active:bg-sky-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>New Conversation</span>
        </button>

        <nav className="space-y-1 pt-1" aria-label="Workspace views">
          <button
            type="button"
            onClick={() => go('chat')}
            className={navBtnClass(activeView === 'chat')}
          >
            <span className="inline-flex items-center gap-2.5">
              <MessageSquare className="h-3.5 w-3.5 shrink-0" />
              <span>Support Chat</span>
            </span>
          </button>

          {(workspaceRole === 'admin' || workspaceRole === 'agent') && (
            <button
              type="button"
              onClick={() => go('live_support')}
              className={navBtnClass(activeView === 'live_support')}
            >
              <span className="inline-flex items-center gap-2.5">
                <Headphones className="h-3.5 w-3.5 shrink-0" />
                <span>Live Support</span>
              </span>
            </button>
          )}

          {workspaceRole === 'admin' && (
            <button
              type="button"
              onClick={() => go('escalations')}
              className={navBtnClass(activeView === 'escalations')}
            >
              <span className="inline-flex items-center gap-2.5">
                <ListChecks className="h-3.5 w-3.5 shrink-0" />
                <span>Escalation Queue</span>
              </span>
              {waitingEscalationsCount > 0 && (
                <span className="text-[11px] font-semibold text-amber-700 tabular-nums">
                  {waitingEscalationsCount}
                </span>
              )}
            </button>
          )}

          {(workspaceRole === 'admin' || workspaceRole === 'agent') && (
            <button
              type="button"
              onClick={() => go('tickets')}
              className={navBtnClass(activeView === 'tickets')}
            >
              <span className="inline-flex items-center gap-2.5">
                <Ticket className="h-3.5 w-3.5 shrink-0" />
                <span>Support Tickets</span>
              </span>
            </button>
          )}

          {workspaceRole === 'admin' && (
            <>
              <button
                type="button"
                onClick={() => go('unresolved')}
                className={navBtnClass(activeView === 'unresolved')}
              >
                <span className="inline-flex items-center gap-2.5">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>Unresolved Issues</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => go('notifications')}
                className={navBtnClass(activeView === 'notifications')}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Bell className="h-3.5 w-3.5 shrink-0" />
                  <span>Notifications</span>
                </span>
                {unreadNotificationsCount > 0 && (
                  <span className="text-[11px] font-semibold text-red-700 tabular-nums">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => go('agents')}
                className={navBtnClass(activeView === 'agents')}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span>Agent Management</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => go('performance')}
                className={navBtnClass(activeView === 'performance')}
              >
                <span className="inline-flex items-center gap-2.5">
                  <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                  <span>Agent Performance</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => go('kb')}
                className={navBtnClass(activeView === 'kb')}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Database className="h-3.5 w-3.5 shrink-0" />
                  <span>Knowledge Base</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => go('health')}
                className={navBtnClass(activeView === 'health')}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Activity className="h-3.5 w-3.5 shrink-0" />
                  <span>System Health</span>
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => go('help')}
            className={navBtnClass(activeView === 'help')}
          >
            <span className="inline-flex items-center gap-2.5">
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Help Topics</span>
            </span>
          </button>
        </nav>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="px-2 pb-2 text-xs font-semibold text-slate-500">
          Conversation History
        </div>
        <ul className="space-y-1">
          {sessions.map((session) => {
            const isActive =
              session.id === activeSessionId && activeView === 'chat';
            const messageCount = Math.max(0, session.messages.length - 1);
            const categoryText = session.latestAnalysis?.category;

            return (
              <li key={session.id} className="group relative">
                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(session.id);
                    go('chat');
                  }}
                  className={`w-full text-left rounded-xl px-3 py-2.5 pr-9 transition-colors focus-visible:outline-2 focus-visible:outline-sky-600 ${
                    isActive
                      ? 'bg-sky-50/90 text-slate-900 border border-sky-200'
                      : 'text-slate-700 hover:bg-slate-50 border border-transparent'
                  }`}
                >
                  <div className="truncate text-sm font-medium text-slate-900">
                    {session.title}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 truncate tabular-nums">
                    {session.ticketNumber && (
                      <>
                        <span className="font-mono font-medium text-sky-700">
                          {session.ticketNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    {session.handoverMode && session.handoverMode !== 'ai' && (
                      <>
                        <span className="font-medium text-emerald-700">
                          {session.handoverMode === 'human_active'
                            ? 'Live Agent'
                            : 'Queued'}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>{categoryText || 'General'}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {messageCount === 0
                        ? 'Starter'
                        : `${messageCount} ${messageCount === 1 ? 'msg' : 'msgs'}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatShortDate(session.updatedAt)}</span>
                  </div>
                </button>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteSession(session.id);
                    }}
                    className="absolute right-2 top-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 hover:bg-slate-200/70 hover:text-slate-700 transition-opacity focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sky-600"
                    aria-label={`Delete conversation ${session.title}`}
                    title="Remove conversation"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Workspace Role Switcher */}
      <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-sky-600" />
            <span>Workspace View</span>
          </span>
          <span className="capitalize text-sky-700">{workspaceRole}</span>
        </div>
        <select
          aria-label="Switch workspace role"
          value={
            workspaceRole === 'agent' && currentAgentId
              ? `agent:${currentAgentId}`
              : workspaceRole
          }
          onChange={(e) => {
            const val = e.target.value;
            if (val.startsWith('agent:')) {
              onSwitchWorkspaceRole('agent', val.slice('agent:'.length));
            } else {
              onSwitchWorkspaceRole(val as WorkspaceRole);
            }
          }}
          className="w-full h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none"
        >
          <option value="admin">Administrator (Full Access)</option>
          <option value="customer">Customer View (Chat Only)</option>
          {directoryAgents.map((a) => (
            <option key={a.id} value={`agent:${a.id}`}>
              Agent: {a.name} ({a.availability})
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-72 lg:shrink-0 h-full">
        {sidebarBody}
      </aside>

      {isOpenMobile && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[85vw] h-full shadow-xl">
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
}
