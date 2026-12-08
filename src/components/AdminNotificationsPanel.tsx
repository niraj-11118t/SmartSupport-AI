import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  Flame,
  Headphones,
  Menu,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../services/unresolvedApi.ts';
import type {
  AdminNotification,
  AdminNotificationType,
} from '../types/support.ts';

interface AdminNotificationsPanelProps {
  onOpenTicket: (ticketIdOrNumber: string) => void;
  onOpenMobileMenu: () => void;
  onUnreadCountChanged?: (count: number) => void;
}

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

function getNotificationMeta(type: AdminNotificationType) {
  switch (type) {
    case 'urgent_ticket':
      return {
        label: 'Urgent Ticket',
        className: 'text-red-700',
        Icon: Flame,
      };
    case 'overdue':
      return {
        label: 'Overdue Issue',
        className: 'text-red-700',
        Icon: AlertTriangle,
      };
    case 'escalation_recommended':
      return {
        label: 'Escalation Alert',
        className: 'text-orange-700',
        Icon: ShieldAlert,
      };
    case 'reopened':
      return {
        label: 'Reopened Issue',
        className: 'text-orange-700',
        Icon: RotateCcw,
      };
    case 'customer_reply':
      return {
        label: 'Customer Reply',
        className: 'text-sky-700',
        Icon: MessageSquare,
      };
    case 'followup_due':
      return {
        label: 'Follow-up Due',
        className: 'text-amber-700',
        Icon: CalendarClock,
      };
    case 'extended_unresolved':
      return {
        label: 'Extended Unresolved',
        className: 'text-amber-700',
        Icon: AlertTriangle,
      };
    case 'escalation_waiting':
      return {
        label: 'Escalation Waiting',
        className: 'text-amber-700',
        Icon: Headphones,
      };
    case 'escalation_assigned':
      return {
        label: 'Agent Assigned',
        className: 'text-emerald-700',
        Icon: UserCheck,
      };
  }
}

export function AdminNotificationsPanel({
  onOpenTicket,
  onOpenMobileMenu,
  onUnreadCountChanged,
}: AdminNotificationsPanelProps) {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    setError(null);
    try {
      const res = await fetchNotifications(false);
      setNotifications(res.notifications);
      onUnreadCountChanged?.(res.unreadCount);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load notifications.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [onUnreadCountChanged]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationAsRead(id);
      setNotifications((prev) => {
        const next = prev.map((n) =>
          n.id === id ? { ...n, isRead: true } : n,
        );
        onUnreadCountChanged?.(next.filter((n) => !n.isRead).length);
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update notification.',
      );
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onUnreadCountChanged?.(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to mark all as read.',
      );
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const visible =
    filterMode === 'unread'
      ? notifications.filter((n) => !n.isRead)
      : notifications;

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
              Admin Notification Center
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Alerts for urgent tickets, overdue issues, reopened cases, customer replies, and due follow-ups
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <CheckCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Mark All Read</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadNotifications()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 py-6 space-y-5">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`h-9 rounded-xl px-3.5 text-xs font-semibold border transition-colors ${
                filterMode === 'all'
                  ? 'border-sky-500 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unread')}
              className={`h-9 rounded-xl px-3.5 text-xs font-semibold border transition-colors ${
                filterMode === 'unread'
                  ? 'border-sky-500 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {isLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-14 rounded-xl bg-slate-100 animate-pulse"
                />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div className="mx-auto h-11 w-11 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-700 mb-3">
                <Bell className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900">
                {filterMode === 'unread'
                  ? 'No unread notifications'
                  : 'No notifications yet'}
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Alerts appear automatically when urgent tickets arrive, SLA targets expire, customers reply, or follow-ups become due.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {visible.map((notif) => {
                const meta = getNotificationMeta(notif.notificationType);
                return (
                  <li
                    key={notif.id}
                    className={`p-4 flex flex-wrap items-start justify-between gap-4 transition-colors ${
                      notif.isRead ? 'bg-white' : 'bg-sky-50/40'
                    }`}
                  >
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${meta.className}`}
                        >
                          <meta.Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{meta.label}</span>
                        </span>
                        {notif.ticketNumber && (
                          <button
                            type="button"
                            onClick={() => onOpenTicket(notif.ticketNumber!)}
                            className="font-mono font-semibold text-sky-700 hover:underline tabular-nums"
                          >
                            {notif.ticketNumber}
                          </button>
                        )}
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-500 tabular-nums">
                          {formatDateTime(notif.createdAt)}
                        </span>
                        {!notif.isRead && (
                          <span className="text-[11px] font-semibold text-sky-700">
                            · Unread
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {notif.title}
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {notif.description}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {notif.ticketNumber && (
                        <button
                          type="button"
                          onClick={() => onOpenTicket(notif.ticketNumber!)}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Open Ticket
                        </button>
                      )}
                      {!notif.isRead ? (
                        <button
                          type="button"
                          onClick={() => void handleMarkRead(notif.id)}
                          className="h-8 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                        >
                          Mark Read
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-400 px-2">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Read
                        </span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
