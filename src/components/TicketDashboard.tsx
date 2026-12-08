import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  Flame,
  Inbox,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Ticket,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  createSupportTicket,
  fetchTicketsOverview,
  updateSupportTicket,
} from '../services/ticketApi.ts';
import type {
  SupportTicket,
  TicketMetrics,
  TicketPriority,
  TicketStatus,
} from '../types/support.ts';

interface TicketDashboardProps {
  onOpenTicket: (ticketIdOrNumber: string) => void;
  onOpenMobileMenu: () => void;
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

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getStatusDisplay(status: TicketStatus) {
  switch (status) {
    case 'open':
      return {
        label: 'Open',
        className: 'text-sky-700',
        Icon: Inbox,
      };
    case 'in_progress':
      return {
        label: 'In Progress',
        className: 'text-amber-700',
        Icon: Clock,
      };
    case 'waiting_customer':
      return {
        label: 'Waiting on Customer',
        className: 'text-slate-700',
        Icon: AlertCircle,
      };
    case 'resolved':
      return {
        label: 'Resolved',
        className: 'text-emerald-700',
        Icon: CheckCircle2,
      };
    case 'closed':
      return {
        label: 'Closed',
        className: 'text-slate-500',
        Icon: CheckCircle2,
      };
  }
}

function getPriorityDisplay(priority: TicketPriority) {
  switch (priority) {
    case 'urgent':
      return { label: 'Urgent', className: 'text-red-700', Icon: Flame };
    case 'high':
      return {
        label: 'High',
        className: 'text-amber-700',
        Icon: AlertTriangle,
      };
    case 'medium':
      return { label: 'Medium', className: 'text-sky-700', Icon: Clock };
    case 'low':
      return { label: 'Low', className: 'text-slate-500', Icon: Clock };
  }
}

export function TicketDashboard({
  onOpenTicket,
  onOpenMobileMenu,
}: TicketDashboardProps) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [metrics, setMetrics] = useState<TicketMetrics>({
    totalTickets: 0,
    openTickets: 0,
    inProgressTickets: 0,
    waitingCustomerTickets: 0,
    resolvedTickets: 0,
    closedTickets: 0,
    highPriorityTickets: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  // Create Ticket modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('General Inquiry');
  const [priority, setPriority] = useState<TicketPriority>('medium');
  const [description, setDescription] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await fetchTicketsOverview({
        search: searchQuery,
        status: statusFilter,
        priority: priorityFilter,
        category: categoryFilter,
      });
      setTickets(data.tickets);
      setMetrics(data.metrics);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load support tickets.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, statusFilter, priorityFilter, categoryFilter]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const handleQuickStatusChange = async (
    ticketId: string,
    nextStatus: TicketStatus,
  ) => {
    try {
      await updateSupportTicket(ticketId, { status: nextStatus });
      await loadTickets();
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to update status.',
      );
    }
  };

  const handleQuickPriorityChange = async (
    ticketId: string,
    nextPriority: TicketPriority,
  ) => {
    try {
      await updateSupportTicket(ticketId, { priority: nextPriority });
      await loadTickets();
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to update priority.',
      );
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setIsCreating(true);
    setCreateError(null);

    try {
      const { ticket } = await createSupportTicket({
        customerName,
        customerEmail,
        subject,
        category,
        priority,
        description,
        source: 'admin',
      });
      setIsCreateOpen(false);
      setCustomerName('');
      setCustomerEmail('');
      setSubject('');
      setDescription('');
      setPriority('medium');
      await loadTickets();
      onOpenTicket(ticket.id);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Unable to create support ticket.',
      );
    } finally {
      setIsCreating(false);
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
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              Support Ticket Management
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Track customer escalations, update priorities and statuses, and record internal notes
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadTickets()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setIsCreateOpen(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>New Ticket</span>
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 space-y-6">
        {loadError && (
          <div
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-3"
            role="alert"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadTickets()}
              className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700"
            >
              Retry
            </button>
          </div>
        )}

        {/* Metrics Summary Row */}
        <section aria-label="Ticket Metrics">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Total Tickets</span>
                <Ticket className="h-4 w-4 text-sky-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.totalTickets}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Open</span>
                <Inbox className="h-4 w-4 text-sky-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.openTickets}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>In Progress</span>
                <Clock className="h-4 w-4 text-amber-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.inProgressTickets}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Resolved & Closed</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading
                  ? '—'
                  : metrics.resolvedTickets + metrics.closedTickets}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>High / Urgent</span>
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.highPriorityTickets}
              </div>
            </div>
          </div>
        </section>

        {/* Search & Filter Toolbar + Tickets Table */}
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by Ticket ID, customer, email, or subject..."
                className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter tickets by status"
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="waiting_customer">Waiting on Customer</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                aria-label="Filter tickets by priority"
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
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
                aria-label="Filter tickets by category"
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
              >
                <option value="all">All Categories</option>
                {TICKET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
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
          ) : tickets.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <div className="mx-auto h-11 w-11 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-700 mb-3">
                <Ticket className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900">
                {metrics.totalTickets === 0
                  ? 'No support tickets yet'
                  : 'No tickets match your filters'}
              </h2>
              <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                {metrics.totalTickets === 0
                  ? 'Tickets created automatically during customer chatbot conversations or manually by support staff will appear here.'
                  : 'Try clearing your search or selecting different status, priority, or category filters.'}
              </p>
              {metrics.totalTickets === 0 && (
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create First Ticket</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 sm:px-5">Ticket ID</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Subject & Category</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Updated</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {tickets.map((ticket) => {
                    const statusDisplay = getStatusDisplay(ticket.status);
                    const priorityDisplay = getPriorityDisplay(ticket.priority);

                    return (
                      <tr
                        key={ticket.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3.5 px-4 sm:px-5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenTicket(ticket.id)}
                            className="font-mono text-xs font-semibold text-sky-700 hover:underline tabular-nums"
                          >
                            {ticket.ticketNumber}
                          </button>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {ticket.source === 'chatbot' ? 'Chatbot' : 'Admin'}
                            {ticket.noteCount > 0 && (
                              <>
                                {' '}
                                · {ticket.noteCount}{' '}
                                {ticket.noteCount === 1 ? 'note' : 'notes'}
                              </>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="text-xs font-semibold text-slate-900">
                            {ticket.customerName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {ticket.customerEmail}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 max-w-xs">
                          <button
                            type="button"
                            onClick={() => onOpenTicket(ticket.id)}
                            className="text-left text-xs font-semibold text-slate-900 hover:text-sky-700 line-clamp-1"
                          >
                            {ticket.subject}
                          </button>
                          <div className="mt-0.5 text-xs text-slate-500 truncate">
                            {ticket.category}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <priorityDisplay.Icon
                              className={`h-3.5 w-3.5 shrink-0 ${priorityDisplay.className}`}
                            />
                            <select
                              value={ticket.priority}
                              onChange={(e) =>
                                void handleQuickPriorityChange(
                                  ticket.id,
                                  e.target.value as TicketPriority,
                                )
                              }
                              aria-label={`Priority for ${ticket.ticketNumber}`}
                              className={`bg-transparent text-xs font-semibold focus:outline-none cursor-pointer ${priorityDisplay.className}`}
                            >
                              <option value="low">Low</option>
                              <option value="medium">Medium</option>
                              <option value="high">High</option>
                              <option value="urgent">Urgent</option>
                            </select>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <statusDisplay.Icon
                              className={`h-3.5 w-3.5 shrink-0 ${statusDisplay.className}`}
                            />
                            <select
                              value={ticket.status}
                              onChange={(e) =>
                                void handleQuickStatusChange(
                                  ticket.id,
                                  e.target.value as TicketStatus,
                                )
                              }
                              aria-label={`Status for ${ticket.ticketNumber}`}
                              className={`bg-transparent text-xs font-semibold focus:outline-none cursor-pointer ${statusDisplay.className}`}
                            >
                              <option value="open">Open</option>
                              <option value="in_progress">In Progress</option>
                              <option value="waiting_customer">
                                Waiting on Customer
                              </option>
                              <option value="resolved">Resolved</option>
                              <option value="closed">Closed</option>
                            </select>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDate(ticket.updatedAt)}
                        </td>

                        <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenTicket(ticket.id)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Details</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Create Ticket Modal */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-ticket-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2
                id="create-ticket-title"
                className="text-base font-semibold text-slate-900"
              >
                Create Support Ticket
              </h2>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close create ticket modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="admin-ticket-name"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Customer Name
                  </label>
                  <input
                    id="admin-ticket-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Alex Morgan"
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-ticket-email"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Customer Email
                  </label>
                  <input
                    id="admin-ticket-email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="alex@example.com"
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-ticket-subject"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Subject
                </label>
                <input
                  id="admin-ticket-subject"
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of the customer issue"
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 px-3 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="admin-ticket-category"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="admin-ticket-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    {TICKET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="admin-ticket-priority"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Priority
                  </label>
                  <select
                    id="admin-ticket-priority"
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as TicketPriority)
                    }
                    className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-ticket-description"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Issue Description
                </label>
                <textarea
                  id="admin-ticket-description"
                  rows={4}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the customer's issue and any relevant order or account context..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
                />
              </div>

              {createError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  {createError}
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {isCreating ? 'Creating...' : 'Create Ticket'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
