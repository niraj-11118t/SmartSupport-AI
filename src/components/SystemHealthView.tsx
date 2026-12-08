import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Menu,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchAdminGeminiHealth,
  testGeminiConnection,
} from '../services/chatApi.ts';
import type {
  GeminiConnectivityTestResult,
  GeminiHealthReport,
} from '../types/support.ts';

interface SystemHealthViewProps {
  onOpenMobileMenu: () => void;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'None yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function statusBadge(
  status: GeminiHealthReport['geminiStatus'],
): { label: string; cls: string } {
  switch (status) {
    case 'connected':
      return {
        label: 'Connected',
        cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      };
    case 'degraded':
      return {
        label: 'Degraded',
        cls: 'bg-amber-50 text-amber-800 border-amber-200',
      };
    case 'error':
      return {
        label: 'Connection Error',
        cls: 'bg-red-50 text-red-800 border-red-200',
      };
    case 'unconfigured':
      return {
        label: 'API Key Missing',
        cls: 'bg-red-50 text-red-800 border-red-200',
      };
    default:
      return {
        label: 'Not Tested Yet',
        cls: 'bg-slate-100 text-slate-700 border-slate-200',
      };
  }
}

export function SystemHealthView({ onOpenMobileMenu }: SystemHealthViewProps) {
  const [health, setHealth] = useState<GeminiHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] =
    useState<GeminiConnectivityTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const report = await fetchAdminGeminiHealth();
      setHealth(report);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to fetch backend health diagnostics.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const handleRunLiveTest = async () => {
    if (testing) return;
    setTesting(true);
    setTestError(null);
    try {
      const result = await testGeminiConnection();
      setTestResult(result);
      if (result.health) {
        setHealth(result.health);
      }
    } catch (err) {
      setTestError(
        err instanceof Error
          ? err.message
          : 'Unable to execute live Gemini connectivity test.',
      );
    } finally {
      setTesting(false);
    }
  };

  const badge = health ? statusBadge(health.geminiStatus) : null;

  return (
    <div className="flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900">
              AI &amp; Backend Health Check
            </h1>
            <p className="text-xs text-slate-500">
              Live server diagnostics, Gemini API connection status, and error telemetry
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRunLiveTest()}
            disabled={testing}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{testing ? 'Testing Gemini...' : 'Run Live Gemini Test'}</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          {loadError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
              {loadError}
            </div>
          )}

          {health && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Backend Server</span>
                    <Server className="h-4 w-4 text-emerald-600" />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Connected
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Checked {formatTimestamp(health.checkedAt)}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Gemini API Status</span>
                    <Activity className="h-4 w-4 text-sky-600" />
                  </div>
                  {badge && (
                    <span
                      className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  )}
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {health.stats.successfulRequests} ok · {health.stats.failedRequests} failed
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Configured Model</span>
                    <Cpu className="h-4 w-4 text-sky-600" />
                  </div>
                  <div className="text-sm font-bold font-mono text-slate-900 truncate">
                    {health.configuredModel}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    Fallback: {health.fallbackModel}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>API Configuration</span>
                    <ShieldCheck className="h-4 w-4 text-slate-600" />
                  </div>
                  <div className="text-sm font-semibold text-slate-900 capitalize">
                    {health.apiConfigStatus === 'configured'
                      ? 'Server Secret Configured'
                      : health.apiConfigStatus === 'placeholder'
                        ? 'Placeholder Value'
                        : 'Missing GEMINI_API_KEY'}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Server-side environment only
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Last Successful API Request
                  </h2>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-slate-500">Timestamp</dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {formatTimestamp(health.lastSuccessfulRequestAt)}
                      </dd>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <dt className="text-slate-500">Model &amp; Latency</dt>
                      <dd className="mt-0.5 font-medium text-slate-900 font-mono">
                        {health.lastSuccessfulModel || '—'}
                        {health.lastLatencyMs !== null
                          ? ` (${health.lastLatencyMs} ms)`
                          : ''}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Last API Error
                  </h2>
                  {health.lastError ? (
                    <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 space-y-1.5 text-xs text-red-900">
                      <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                          <span>
                            {health.lastError.code}
                            {health.lastError.httpStatus
                              ? ` (HTTP ${health.lastError.httpStatus})`
                              : ''}
                          </span>
                        </span>
                        <span className="text-[11px] font-normal text-red-700">
                          {formatTimestamp(health.lastError.timestamp)}
                        </span>
                      </div>
                      <p className="text-red-800 break-words">
                        {health.lastError.message}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs text-emerald-800 flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>No recent Gemini API errors recorded.</span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Gemini Connectivity Test
                </h2>
                <p className="text-xs text-slate-500">
                  Sends the verification prompt directly from the backend to Gemini without caching or simulation.
                </p>
              </div>
            </div>

            {testError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                {testError}
              </div>
            )}

            {testResult && (
              <div
                className={`rounded-xl border p-4 space-y-2 text-xs ${
                  testResult.ok
                    ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                    : 'border-red-200 bg-red-50/70 text-red-900'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    {testResult.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <XCircle className="h-4 w-4 text-red-600" />
                    )}
                    <span>
                      {testResult.ok
                        ? `Connection Verified (HTTP ${testResult.httpStatus})`
                        : `Connection Failed (HTTP ${testResult.httpStatus}${testResult.errorCode ? ` · ${testResult.errorCode}` : ''})`}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {testResult.model} · {testResult.latencyMs} ms
                  </span>
                </div>
                <div className="text-[11px] opacity-80">
                  Prompt: &ldquo;{testResult.prompt}&rdquo;
                </div>
                {testResult.responseText && (
                  <div className="rounded-lg bg-white border border-emerald-200 px-3 py-2 font-medium text-slate-900">
                    {testResult.responseText}
                  </div>
                )}
                {testResult.errorMessage && (
                  <div className="rounded-lg bg-white border border-red-200 px-3 py-2 text-red-800 break-words">
                    {testResult.errorMessage}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
