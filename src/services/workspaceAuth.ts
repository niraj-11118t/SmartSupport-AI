import type {
  AgentAvailability,
  AgentRole,
  WorkspaceRole,
  WorkspaceSessionContext,
} from '../types/support.ts';

export interface DirectoryAgentItem {
  id: string;
  agentCode: string;
  name: string;
  department: string;
  role: AgentRole;
  availability: AgentAvailability;
  isActive: boolean;
}

export interface SupportRealtimeEvent {
  type:
    | 'ws:connected'
    | 'conversation:message'
    | 'escalation:created'
    | 'escalation:updated'
    | 'handover:changed';
  conversationId?: string;
  escalationId?: string;
  assignedAgentId?: string;
  payload?: Record<string, unknown>;
}

// Keep workspace Bearer token strictly in memory (never localStorage)
let currentSession: WorkspaceSessionContext | null = null;

export function getCurrentWorkspaceSession(): WorkspaceSessionContext | null {
  return currentSession;
}

export function getAuthHeaders(): Record<string, string> {
  if (!currentSession?.token) {
    return {};
  }
  return {
    Authorization: `Bearer ${currentSession.token}`,
  };
}

export async function fetchAgentDirectory(): Promise<{
  agents: DirectoryAgentItem[];
  departments: string[];
}> {
  const res = await fetch('/api/agents/directory');
  const data = (await res.json().catch(() => ({}))) as {
    agents?: DirectoryAgentItem[];
    departments?: string[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load support agent directory.');
  }
  return {
    agents: data.agents ?? [],
    departments: data.departments ?? [],
  };
}

export async function initWorkspaceSession(options?: {
  role?: WorkspaceRole;
  agentId?: string;
  conversationIds?: string[];
}): Promise<WorkspaceSessionContext> {
  const res = await fetch('/api/auth/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      role: options?.role ?? 'admin',
      agentId: options?.agentId,
      conversationIds: options?.conversationIds ?? [],
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<WorkspaceSessionContext> & {
    error?: string;
  };
  if (!res.ok || !data.token || !data.role) {
    throw new Error(data.error || 'Unable to initialize workspace session.');
  }
  currentSession = {
    token: data.token,
    role: data.role,
    agentId: data.agentId,
    agentName: data.agentName,
    agentCode: data.agentCode,
    conversationIds: data.conversationIds ?? [],
  };
  return currentSession;
}

export async function switchWorkspaceRole(
  role: WorkspaceRole,
  options?: { agentId?: string; conversationIds?: string[] },
): Promise<WorkspaceSessionContext> {
  const conversationIds =
    options?.conversationIds ?? currentSession?.conversationIds ?? [];
  return initWorkspaceSession({
    role,
    agentId: options?.agentId,
    conversationIds,
  });
}

export async function registerConversationOwnership(
  conversationId: string,
): Promise<WorkspaceSessionContext | null> {
  if (!conversationId.trim()) return currentSession;
  const res = await fetch('/api/auth/register-conversation', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({ conversationId }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<WorkspaceSessionContext>;
  if (!res.ok || !data.token || !data.role) {
    return currentSession;
  }
  currentSession = {
    token: data.token,
    role: data.role,
    agentId: currentSession?.agentId,
    agentName: currentSession?.agentName,
    agentCode: currentSession?.agentCode,
    conversationIds: data.conversationIds ?? currentSession?.conversationIds ?? [],
  };
  return currentSession;
}

export function createSupportWebSocketClient(options: {
  token: string;
  watchedConversationIds?: string[];
  onEvent: (event: SupportRealtimeEvent) => void;
  onStatusChange?: (status: 'connecting' | 'connected' | 'disconnected') => void;
}): {
  watchConversation: (conversationId: string) => void;
  close: () => void;
} {
  let ws: WebSocket | null = null;
  let closedManually = false;
  let reconnectTimer: number | null = null;
  const watched = new Set(options.watchedConversationIds ?? []);

  const connect = () => {
    if (closedManually) return;
    options.onStatusChange?.('connecting');
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(
      options.token,
    )}`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      options.onStatusChange?.('connected');
      for (const cid of watched) {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'watch', conversationId: cid }));
        }
      }
    };

    ws.onmessage = (msgEvent) => {
      try {
        const parsed = JSON.parse(String(msgEvent.data)) as SupportRealtimeEvent;
        options.onEvent(parsed);
      } catch {
        // Ignore non-JSON frames
      }
    };

    ws.onclose = () => {
      options.onStatusChange?.('disconnected');
      if (!closedManually) {
        reconnectTimer = window.setTimeout(connect, 2500);
      }
    };

    ws.onerror = () => {
      // Handled by onclose reconnect
    };
  };

  connect();

  return {
    watchConversation: (conversationId: string) => {
      if (!conversationId.trim()) return;
      watched.add(conversationId);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'watch', conversationId }));
      }
    },
    close: () => {
      closedManually = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws) {
        ws.close();
      }
    },
  };
}
