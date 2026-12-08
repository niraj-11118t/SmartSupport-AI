import { WELCOME_MESSAGE } from '../constants/supportKnowledge.ts';
import type { ChatMessage, ConversationSession } from '../types/support.ts';

const STORAGE_KEY = 'claradesk_support_sessions_v1';

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createWelcomeMessage(): ChatMessage {
  return {
    id: createId('msg'),
    role: 'assistant',
    content: WELCOME_MESSAGE,
    timestamp: new Date().toISOString(),
  };
}

export function createNewSession(): ConversationSession {
  const now = new Date().toISOString();
  return {
    id: createId('conv'),
    title: 'New Support Chat',
    createdAt: now,
    updatedAt: now,
    messages: [createWelcomeMessage()],
  };
}

export function loadSessions(): ConversationSession[] {
  if (typeof window === 'undefined') {
    return [createNewSession()];
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [createNewSession()];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createNewSession()];
    }
    const valid = parsed.filter(
      (item): item is ConversationSession =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as ConversationSession).id === 'string' &&
        Array.isArray((item as ConversationSession).messages) &&
        (item as ConversationSession).messages.length > 0,
    );
    return valid.length > 0 ? valid : [createNewSession()];
  } catch {
    return [createNewSession()];
  }
}

export function saveSessions(sessions: ConversationSession[]): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 20)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function deriveSessionTitle(firstUserMessage: string): string {
  const cleaned = firstUserMessage.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return 'Support Conversation';
  }
  return cleaned.length > 42 ? `${cleaned.slice(0, 40)}...` : cleaned;
}
