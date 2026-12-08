import { GoogleGenAI } from '@google/genai';
import type {
  GeminiConnectivityTestResult,
  GeminiHealthErrorInfo,
  GeminiHealthReport,
} from '../types/support.ts';

export const PRIMARY_GEMINI_MODEL =
  process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const SECONDARY_FALLBACK_GEMINI_MODEL = 'gemini-3-flash-preview';
export const EMBEDDING_GEMINI_MODEL = 'gemini-embedding-2';

export type GeminiErrorCategory =
  | 'missing_api_key'
  | 'invalid_request'
  | 'auth_permission'
  | 'not_found'
  | 'rate_limit'
  | 'server_unavailable'
  | 'network'
  | 'timeout'
  | 'unknown';

export interface ClassifiedGeminiError {
  httpStatus: number;
  upstreamStatus: number | null;
  code: string;
  category: GeminiErrorCategory;
  customerMessage: string;
  diagnosticMessage: string;
  retryable: boolean;
  retryAfterMs?: number;
}

interface GeminiTelemetryState {
  lastSuccessfulRequestAt: string | null;
  lastSuccessfulModel: string | null;
  lastLatencyMs: number | null;
  lastError: GeminiHealthErrorInfo | null;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
}

const telemetry: GeminiTelemetryState = {
  lastSuccessfulRequestAt: null,
  lastSuccessfulModel: null,
  lastLatencyMs: null,
  lastError: null,
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
};

export function sanitizeErrorText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

export function getGeminiApiConfigStatus(): 'configured' | 'missing' | 'placeholder' {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return 'missing';
  if (key === 'MY_GEMINI_API_KEY' || key.startsWith('MY_')) return 'placeholder';
  return 'configured';
}

export function createGeminiClient(timeoutMs = 20_000): GoogleGenAI {
  const configStatus = getGeminiApiConfigStatus();
  if (configStatus !== 'configured') {
    throw new GeminiConfigurationError(
      configStatus === 'placeholder'
        ? 'GEMINI_API_KEY is still set to the placeholder value. Please configure a valid API key in Settings > Secrets.'
        : 'GEMINI_API_KEY is missing from server environment variables. Please configure GEMINI_API_KEY in Settings > Secrets.',
      configStatus === 'placeholder' ? 'PLACEHOLDER_API_KEY' : 'MISSING_API_KEY',
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!.trim(),
    httpOptions: {
      timeout: timeoutMs,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export class GeminiConfigurationError extends Error {
  code: string;
  constructor(message: string, code = 'MISSING_API_KEY') {
    super(message);
    this.name = 'GeminiConfigurationError';
    this.code = code;
  }
}

function extractNumericStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const record = err as Record<string, unknown>;
  if (typeof record.status === 'number' && Number.isFinite(record.status)) {
    return record.status;
  }
  if (typeof record.statusCode === 'number' && Number.isFinite(record.statusCode)) {
    return record.statusCode;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const jsonCodeMatch = msg.match(/"code"\s*:\s*(\d{3})/);
  if (jsonCodeMatch) {
    return Number.parseInt(jsonCodeMatch[1], 10);
  }
  const httpMatch = msg.match(/\bHTTP\s+(\d{3})\b/i);
  if (httpMatch) {
    return Number.parseInt(httpMatch[1], 10);
  }
  return null;
}

function extractRetryAfterMs(err: unknown, message: string): number | undefined {
  if (err && typeof err === 'object') {
    const headers = (err as { headers?: Record<string, string> }).headers;
    const retryHeader = headers?.['retry-after'] || headers?.['Retry-After'];
    if (retryHeader) {
      const secs = Number(retryHeader);
      if (Number.isFinite(secs) && secs > 0) {
        return Math.min(secs * 1000, 8000);
      }
    }
  }
  const delaySecMatch = message.match(/retry(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s/i);
  if (delaySecMatch) {
    const secs = Number.parseFloat(delaySecMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.round(secs * 1000), 8000);
    }
  }
  const retryDelayJsonMatch = message.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelayJsonMatch) {
    const secs = Number.parseFloat(retryDelayJsonMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(Math.round(secs * 1000), 8000);
    }
  }
  return undefined;
}

export function classifyGeminiError(
  err: unknown,
  model?: string,
): ClassifiedGeminiError {
  if (err instanceof GeminiConfigurationError) {
    return {
      httpStatus: 503,
      upstreamStatus: null,
      code: err.code,
      category: 'missing_api_key',
      customerMessage:
        'The AI support assistant is not configured yet (missing server GEMINI_API_KEY). Please ask an administrator to configure the API key in Settings > Secrets.',
      diagnosticMessage: err.message,
      retryable: false,
    };
  }

  const errName = err instanceof Error ? err.name : '';
  const rawMessage =
    err instanceof Error
      ? err.message
      : err &&
          typeof err === 'object' &&
          typeof (err as { message?: unknown }).message === 'string'
        ? String((err as { message: string }).message)
        : String(err ?? '');
  const sanitized = sanitizeErrorText(rawMessage);
  const lower = sanitized.toLowerCase();
  const upstreamStatus = extractNumericStatus(err);
  const causeCode =
    err && typeof err === 'object' && 'cause' in err && (err as { cause?: { code?: string } }).cause?.code
      ? String((err as { cause?: { code?: string } }).cause?.code)
      : '';
  const directCode =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? String((err as { code: string }).code)
      : '';
  const combinedNetCodes = `${causeCode} ${directCode} ${sanitized}`;

  // 1. Timeout errors
  if (
    errName === 'TimeoutError' ||
    errName === 'AbortError' ||
    upstreamStatus === 408 ||
    upstreamStatus === 504 ||
    lower.includes('deadline_exceeded') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted due to timeout')
  ) {
    return {
      httpStatus: 408,
      upstreamStatus: upstreamStatus ?? 408,
      code: 'REQUEST_TIMEOUT',
      category: 'timeout',
      customerMessage:
        'The AI support assistant took too long to respond. Please click Try Again.',
      diagnosticMessage: sanitized || 'Gemini request timed out.',
      retryable: true,
    };
  }

  // 2. Network / connectivity errors
  if (
    /\b(ECONNRESET|ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)\b/i.test(
      combinedNetCodes,
    ) ||
    lower.includes('fetch failed') ||
    lower.includes('network error') ||
    lower.includes('socket hang up')
  ) {
    return {
      httpStatus: 503,
      upstreamStatus,
      code: 'NETWORK_ERROR',
      category: 'network',
      customerMessage:
        'A network connectivity issue prevented the backend from reaching the AI service. Please click Try Again in a moment.',
      diagnosticMessage: sanitized || 'Network connectivity failure contacting Gemini API.',
      retryable: true,
    };
  }

  // 3. Authentication & Permission errors (401 / 403 / API_KEY_INVALID)
  if (
    upstreamStatus === 401 ||
    upstreamStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('access_token_scope_insufficient')
  ) {
    const status = upstreamStatus === 403 ? 403 : 401;
    return {
      httpStatus: status,
      upstreamStatus: upstreamStatus ?? status,
      code: lower.includes('api_key_invalid') ? 'API_KEY_INVALID' : 'AUTH_PERMISSION_ERROR',
      category: 'auth_permission',
      customerMessage:
        'The AI service rejected authentication or lacks permission for this model (HTTP 401/403). Please ask an administrator to check GEMINI_API_KEY in Settings > Secrets.',
      diagnosticMessage: sanitized || 'Authentication or permission denied by Gemini API.',
      retryable: false,
    };
  }

  // 4. Endpoint or Model Not Found (404)
  if (
    upstreamStatus === 404 ||
    lower.includes('not_found') ||
    (lower.includes('model') && lower.includes('not found'))
  ) {
    return {
      httpStatus: 404,
      upstreamStatus: 404,
      code: 'MODEL_OR_ENDPOINT_NOT_FOUND',
      category: 'not_found',
      customerMessage:
        'The configured AI model or API endpoint could not be found (HTTP 404). Please contact support or verify the model configuration.',
      diagnosticMessage: sanitized || `Model or endpoint not found (${model || PRIMARY_GEMINI_MODEL}).`,
      retryable: false,
    };
  }

  // 5. Rate Limit / Quota Exceeded (429)
  if (
    upstreamStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota exceeded')
  ) {
    return {
      httpStatus: 429,
      upstreamStatus: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      category: 'rate_limit',
      customerMessage:
        'The AI support quota or rate limit was exceeded (HTTP 429). Please wait a few seconds and click Try Again.',
      diagnosticMessage: sanitized || 'Gemini API rate limit or quota exceeded (429).',
      retryable: true,
      retryAfterMs: extractRetryAfterMs(err, sanitized),
    };
  }

  // 6. Invalid Request (400) — distinct from API key issues!
  if (
    upstreamStatus === 400 ||
    lower.includes('invalid_argument') ||
    lower.includes('bad request')
  ) {
    return {
      httpStatus: 400,
      upstreamStatus: 400,
      code: 'INVALID_REQUEST',
      category: 'invalid_request',
      customerMessage:
        'The support message could not be processed due to an invalid request format (HTTP 400). Please try rephrasing your question.',
      diagnosticMessage: sanitized || 'Gemini rejected request payload (HTTP 400).',
      retryable: false,
    };
  }

  // 7. Server / Service Availability Issues (500 / 502 / 503)
  if (
    upstreamStatus === 500 ||
    upstreamStatus === 502 ||
    upstreamStatus === 503 ||
    lower.includes('unavailable') ||
    lower.includes('internal error') ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable')
  ) {
    const status = upstreamStatus === 500 ? 500 : 503;
    return {
      httpStatus: status,
      upstreamStatus: upstreamStatus ?? status,
      code: status === 500 ? 'UPSTREAM_SERVER_ERROR' : 'SERVICE_UNAVAILABLE',
      category: 'server_unavailable',
      customerMessage:
        status === 500
          ? 'The AI service encountered an internal server error (HTTP 500). Please wait a moment and click Try Again.'
          : 'The Gemini AI service is temporarily unavailable (HTTP 503). Please wait a moment and click Try Again.',
      diagnosticMessage: sanitized || `Upstream Gemini server error (${status}).`,
      retryable: true,
      retryAfterMs: extractRetryAfterMs(err, sanitized),
    };
  }

  return {
    httpStatus: 500,
    upstreamStatus,
    code: 'UPSTREAM_ERROR',
    category: 'unknown',
    customerMessage:
      'An unexpected error occurred while communicating with the AI service. Please click Try Again.',
    diagnosticMessage: sanitized || 'Unexpected Gemini API error.',
    retryable: true,
  };
}

export function recordGeminiSuccess(model: string, latencyMs: number): void {
  telemetry.totalRequests += 1;
  telemetry.successfulRequests += 1;
  telemetry.lastSuccessfulRequestAt = new Date().toISOString();
  telemetry.lastSuccessfulModel = model;
  telemetry.lastLatencyMs = Math.round(latencyMs);
  telemetry.lastError = null;
}

export function recordGeminiFailure(
  classified: ClassifiedGeminiError,
  model?: string,
): void {
  telemetry.totalRequests += 1;
  telemetry.failedRequests += 1;
  telemetry.lastError = {
    timestamp: new Date().toISOString(),
    httpStatus: classified.upstreamStatus ?? classified.httpStatus,
    code: classified.code,
    category: classified.category,
    message: classified.diagnosticMessage,
    model,
    retryable: classified.retryable,
  };
}

export function getGeminiHealthReport(): GeminiHealthReport {
  const apiConfigStatus = getGeminiApiConfigStatus();
  let geminiStatus: GeminiHealthReport['geminiStatus'] = 'untested';

  if (apiConfigStatus !== 'configured') {
    geminiStatus = 'unconfigured';
  } else if (telemetry.lastError && !telemetry.lastSuccessfulRequestAt) {
    geminiStatus = 'error';
  } else if (telemetry.lastError && telemetry.lastSuccessfulRequestAt) {
    const errTs = Date.parse(telemetry.lastError.timestamp);
    const okTs = Date.parse(telemetry.lastSuccessfulRequestAt);
    geminiStatus = errTs > okTs ? 'degraded' : 'connected';
  } else if (telemetry.lastSuccessfulRequestAt) {
    geminiStatus = 'connected';
  }

  return {
    backendStatus: 'connected',
    geminiStatus,
    apiConfigStatus,
    configuredModel: PRIMARY_GEMINI_MODEL,
    fallbackModel: FALLBACK_GEMINI_MODEL,
    embeddingModel: EMBEDDING_GEMINI_MODEL,
    lastSuccessfulRequestAt: telemetry.lastSuccessfulRequestAt,
    lastSuccessfulModel: telemetry.lastSuccessfulModel,
    lastLatencyMs: telemetry.lastLatencyMs,
    lastError: telemetry.lastError,
    stats: {
      totalRequests: telemetry.totalRequests,
      successfulRequests: telemetry.successfulRequests,
      failedRequests: telemetry.failedRequests,
    },
    checkedAt: new Date().toISOString(),
  };
}

export const LIVE_CONNECTIVITY_TEST_PROMPT =
  'Hello, respond with: ClaraDesk AI connection successful.';

export async function runLiveGeminiConnectivityTest(
  model = PRIMARY_GEMINI_MODEL,
): Promise<GeminiConnectivityTestResult> {
  const startedAt = Date.now();
  try {
    const ai = createGeminiClient(15_000);
    const response = await ai.models.generateContent({
      model,
      contents: LIVE_CONNECTIVITY_TEST_PROMPT,
      config: {
        abortSignal: AbortSignal.timeout(15_000),
      },
    });
    const text = (response.text ?? '').trim();
    const latencyMs = Date.now() - startedAt;

    if (!text) {
      const emptyErr: ClassifiedGeminiError = {
        httpStatus: 502,
        upstreamStatus: 200,
        code: 'EMPTY_RESPONSE',
        category: 'server_unavailable',
        customerMessage: 'Gemini returned an empty response.',
        diagnosticMessage: `Model ${model} returned HTTP 200 with empty text.`,
        retryable: true,
      };
      recordGeminiFailure(emptyErr, model);
      return {
        ok: false,
        prompt: LIVE_CONNECTIVITY_TEST_PROMPT,
        model,
        latencyMs,
        httpStatus: 502,
        errorCode: emptyErr.code,
        errorMessage: emptyErr.diagnosticMessage,
        health: getGeminiHealthReport(),
      };
    }

    recordGeminiSuccess(model, latencyMs);
    return {
      ok: true,
      prompt: LIVE_CONNECTIVITY_TEST_PROMPT,
      model,
      latencyMs,
      responseText: text,
      httpStatus: 200,
      health: getGeminiHealthReport(),
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - startedAt;
    const classified = classifyGeminiError(err, model);
    recordGeminiFailure(classified, model);
    return {
      ok: false,
      prompt: LIVE_CONNECTIVITY_TEST_PROMPT,
      model,
      latencyMs,
      httpStatus: classified.upstreamStatus ?? classified.httpStatus,
      errorCode: classified.code,
      errorMessage: classified.diagnosticMessage,
      health: getGeminiHealthReport(),
    };
  }
}
