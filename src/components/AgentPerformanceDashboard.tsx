import {
  AlertCircle,
  BarChart3,
  Clock,
  Menu,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchAgentPerformance,
  fetchAgents,
} from '../services/escalationApi.ts';
import type {
  AgentPerformanceOverview,
  SupportAgent,
} from '../types/support.ts';

interface AgentPerformanceDashboardProps {
  onOpenMobileMenu: () => void;
}

function formatDurationMinutes(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function AgentPerformanceDashboard({
  onOpenMobileMenu,
}: AgentPerformanceDashboardProps) {
  const [data, setData] = useState<AgentPerformanceOverview | null>(null);
  const [agentOptions, setAgentOptions] = useState<SupportAgent[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [perf, agentsRes] = await Promise.all([
        fetchAgentPerformance({
          agentId: selectedAgentId,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        }),
        fetchAgents({ includeInactive: true }),
      ]);
      setData(perf);
      setAgentOptions(agentsRes.agents);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to load agent performance metrics.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [selectedAgentId, dateFrom, dateTo]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const summary = data?.summary;
  const rows = data?.agents ?? [];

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
              Agent Performance Analytics
            </h1>
            <p className="text-xs text-slate-500">
              Real-time ticket throughput, escalation queue load, and response times calculated from database records
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 space-y-6">
        {/* Filters */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              Support Agent
            </label>
            <select
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900"
            >
              <option value="all">All Support Agents</option>
              {agentOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.agentCode})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              From Date
            </label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 mb-1">
              To Date
            </label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900"
            />
          </div>

          {(selectedAgentId !== 'all' || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSelectedAgentId('all');
                setDateFrom('');
                setDateTo('');
              }}
              className="h-10 rounded-xl border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Clear Filters
            </button>
          )}
        </div>

        {/* Summary KPI Strip */}
        {summary && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Assigned Tickets</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {summary.totalAssignedTickets}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-sky-700 font-medium">
                Active Tickets
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {summary.activeTickets}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-emerald-700 font-medium">
                Resolved Tickets
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {summary.resolvedTickets}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Avg Resolution</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {formatDurationMinutes(summary.avgResolutionMinutes)}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-amber-700 font-medium">
                Pending Escalations
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {summary.pendingEscalations}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Avg First Response</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {formatDurationMinutes(summary.avgFirstResponseMinutes)}
              </div>
            </div>
          </div>
        )}

        {/* Per-Agent Table */}
        {isLoading ? (
          <div className="h-48 rounded-2xl border border-slate-200 bg-white animate-pulse" />
        ) : errorMsg ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800 flex items-center gap-2">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
            <BarChart3 className="h-8 w-8 text-slate-400 mx-auto" />
            <h2 className="text-sm font-semibold text-slate-900">
              No agent performance data for this selection
            </h2>
            <p className="text-xs text-slate-500">
              Add support agents and handle escalated tickets to see live database performance metrics.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[880px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-3 px-4">Support Agent</th>
                  <th className="py-3 px-4">Department & Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Assigned</th>
                  <th className="py-3 px-4 text-right">Active</th>
                  <th className="py-3 px-4 text-right">Resolved</th>
                  <th className="py-3 px-4 text-right">Pending Esc.</th>
                  <th className="py-3 px-4 text-right">Responses</th>
                  <th className="py-3 px-4 text-right">First Response</th>
                  <th className="py-3 px-4 text-right">Avg Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {rows.map((row) => (
                  <tr key={row.agentId} className="hover:bg-slate-50/60">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        {row.agentName}
                      </div>
                      <div className="font-mono text-[11px] text-sky-700">
                        {row.agentCode}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-800">{row.department}</div>
                      <div className="text-[11px] text-slate-500">{row.role}</div>
                    </td>
                    <td className="py-3.5 px-4 capitalize">
                      <span
                        className={`inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${
                          !row.isActive
                            ? 'border-slate-200 bg-slate-100 text-slate-500'
                            : row.availability === 'available'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                              : row.availability === 'busy'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-slate-200 bg-slate-100 text-slate-600'
                        }`}
                      >
                        {row.isActive ? row.availability : 'inactive'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-semibold text-slate-900 tabular-nums">
                      {row.totalAssignedTickets}
                    </td>
                    <td className="py-3.5 px-4 text-right text-sky-700 font-semibold tabular-nums">
                      {row.activeTickets}
                    </td>
                    <td className="py-3.5 px-4 text-right text-emerald-700 font-semibold tabular-nums">
                      {row.resolvedTickets}
                    </td>
                    <td className="py-3.5 px-4 text-right text-amber-700 font-semibold tabular-nums">
                      {row.pendingEscalations}
                    </td>
                    <td className="py-3.5 px-4 text-right text-slate-700 tabular-nums">
                      {row.totalAgentResponses}
                    </td>
                    <td className="py-3.5 px-4 text-right text-slate-700 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3 text-slate-400" />
                        {formatDurationMinutes(row.avgFirstResponseMinutes)}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-medium text-slate-900 tabular-nums">
                      {formatDurationMinutes(row.avgResolutionMinutes)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
