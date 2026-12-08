import type {
  ChatApiRequest,
  ChatApiResponse,
  ChatMessage,
  GeminiConnectivityTestResult,
  GeminiHealthReport,
} from '../types/support.ts';
import { getAuthHeaders } from './workspaceAuth.ts';

export class ChatApiError extends Error {
  status: number;
  code?: string;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ChatApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const CHAT_REQUEST_TIMEOUT_MS = 45_000;
const MAX_TRANSIENT_FETCH_RETRIES = 1;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function classifyHttpErrorMessage(status: number, serverMessage?: string): string {
  if (serverMessage && serverMessage.trim()) {
    return serverMessage.trim();
  }
  switch (status) {
    case 400:
      return 'Invalid request format (HTTP 400). Please check your message and try again.';
    case 401:
    case 403:
      return 'AI service authentication or permission error (HTTP 401/403). Please ask an administrator to check the API key in Settings > Secrets.';
    case 404:
      return 'The requested AI endpoint or model was not found (HTTP 404). Please verify the backend model configuration.';
    case 408:
      return 'The support assistant took too long to respond (HTTP 408). Please click Try Again.';
    case 429:
      return 'API quota or rate limit exceeded (HTTP 429). Please wait a few seconds and click Try Again.';
    case 500:
      return 'The backend or AI service encountered an internal server error (HTTP 500). Please click Try Again in a moment.';
    case 503:
      return 'The AI support service is temporarily unavailable (HTTP 503). Please wait a moment and click Try Again.';
    default:
      return `Unable to complete the support request (HTTP ${status}). Please click Try Again.`;
  }
}

async function executeSingleChatFetch(
  payload: ChatApiRequest,
): Promise<ChatApiResponse> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => {
    controller.abort();
  }, CHAT_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...getAuthHeaders(),
      },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err: unknown) {
    window.clearTimeout(timeoutId);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ChatApiError(
        'The support request timed out while waiting for a response. Please click Try Again.',
        408,
        'REQUEST_TIMEOUT',
      );
    }
    throw new ChatApiError(
      'Network error: unable to connect to the support backend. Please check your connection and click Try Again.',
      0,
      'NETWORK_ERROR',
    );
  } finally {
    window.clearTimeout(timeoutId);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ChatApiError(
      response.status === 404
        ? 'Support chat endpoint was not found (HTTP 404).'
        : 'The support backend is temporarily unavailable or restarting. Please wait a moment and click Try Again.',
      response.status || 503,
      response.status === 404 ? 'ENDPOINT_NOT_FOUND' : 'SERVER_UNAVAILABLE',
    );
  }

  const data = (await response.json().catch(() => null)) as
    | (Partial<ChatApiResponse> & {
        error?: string;
        code?: string;
        retryAfterSeconds?: number;
      })
    | null;

  if (!data) {
    throw new ChatApiError(
      'Received an unreadable response from the support server. Please click Try Again.',
      response.status || 500,
      'INVALID_RESPONSE',
    );
  }

  if (!response.ok) {
    const retryAfterHeader = response.headers.get('Retry-After');
    const retryAfterSecs =
      typeof data.retryAfterSeconds === 'number'
        ? data.retryAfterSeconds
        : retryAfterHeader
          ? Number.parseInt(retryAfterHeader, 10) || undefined
          : undefined;

    throw new ChatApiError(
      classifyHttpErrorMessage(response.status, data.error),
      response.status,
      data.code,
      retryAfterSecs,
    );
  }

  if (data.aiPaused) {
    return {
      reply: data.reply || '',
      analysis: data.analysis!,
      createdTicket: data.createdTicket,
      linkedTicket: data.linkedTicket,
      escalation: data.escalation,
      handoverMode: data.handoverMode,
      aiPaused: true,
    };
  }

  if (!data.reply || !data.analysis) {
    throw new ChatApiError(
      'Received an incomplete response from the support server. Please click Try Again.',
      500,
      'INCOMPLETE_RESPONSE',
    );
  }

  return {
    reply: data.reply,
    analysis: data.analysis,
    createdTicket: data.createdTicket,
    linkedTicket: data.linkedTicket,
    escalation: data.escalation,
    handoverMode: data.handoverMode,
    aiPaused: data.aiPaused,
  };
}

export async function sendSupportMessage(
  history: ChatMessage[],
  options?: {
    conversationId?: string;
    existingTicketNumber?: string;
  },
): Promise<ChatApiResponse> {
  const payload: ChatApiRequest = {
    conversationId: options?.conversationId,
    existingTicketNumber: options?.existingTicketNumber,
    messages: history
      .filter((msg) => !msg.isError)
      .map((msg) => ({
        role: msg.role,
        content: msg.content,
      })),
  };

  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_TRANSIENT_FETCH_RETRIES; attempt++) {
    try {
      return await executeSingleChatFetch(payload);
    } catch (err: unknown) {
      lastError = err;
      const isRetryableTransport =
        err instanceof ChatApiError &&
        (err.status === 0 || err.status === 502 || err.status === 504);

      if (!isRetryableTransport || attempt >= MAX_TRANSIENT_FETCH_RETRIES) {
        throw err;
      }

      const backoffMs = 800 * Math.pow(2, attempt);
      await sleep(backoffMs);
    }
  }

  throw lastError;
}

export async function fetchAdminGeminiHealth(): Promise<GeminiHealthReport> {
  const response = await fetch('/api/health/gemini', {
    headers: {
      Accept: 'application/json',
      ...getAuthHeaders(),
    },
    credentials: 'same-origin',
  });
  const data = (await response.json().catch(() => null)) as
    | (GeminiHealthReport & { error?: string })
    | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || 'Unable to load Gemini health diagnostics.');
  }
  return data;
}

export async function testGeminiConnection(
  model?: string,
): Promise<GeminiConnectivityTestResult> {
  const response = await fetch('/api/health/gemini/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...getAuthHeaders(),
    },
    credentials: 'same-origin',
    body: JSON.stringify(model ? { model } : {}),
  });
  const data = (await response.json().catch(() => null)) as
    | (GeminiConnectivityTestResult & { error?: string })
    | null;
  if (!data) {
    throw new Error('Unable to parse Gemini connectivity test response.');
  }
  return data;
}
