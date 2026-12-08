import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminNotificationsPanel } from './components/AdminNotificationsPanel.tsx';
import { AgentManagementView } from './components/AgentManagementView.tsx';
import { AgentPerformanceDashboard } from './components/AgentPerformanceDashboard.tsx';
import { CaseIntelligencePanel } from './components/CaseIntelligencePanel.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { EscalationQueueDashboard } from './components/EscalationQueueDashboard.tsx';
import { HelpTopicsView } from './components/HelpTopicsView.tsx';
import { KnowledgeBaseDashboard } from './components/KnowledgeBaseDashboard.tsx';
import { LiveSupportView } from './components/LiveSupportView.tsx';
import { type ActiveView, Sidebar } from './components/Sidebar.tsx';
import { SystemHealthView } from './components/SystemHealthView.tsx';
import { TicketDashboard } from './components/TicketDashboard.tsx';
import { TicketDetailView } from './components/TicketDetailView.tsx';
import { UnresolvedIssuesDashboard } from './components/UnresolvedIssuesDashboard.tsx';
import { sendSupportMessage } from './services/chatApi.ts';
import {
  fetchEscalationsQueue,
  fetchLiveConversation,
  postLiveCustomerMessage,
  requestCustomerEscalation,
} from './services/escalationApi.ts';
import {
  createId,
  createNewSession,
  createWelcomeMessage,
  deriveSessionTitle,
  loadSessions,
  saveSessions,
} from './services/sessionStorage.ts';
import { createSupportTicket, fetchTicketDetail } from './services/ticketApi.ts';
import { fetchNotifications } from './services/unresolvedApi.ts';
import {
  createSupportWebSocketClient,
  type DirectoryAgentItem,
  fetchAgentDirectory,
  initWorkspaceSession,
  registerConversationOwnership,
  type SupportRealtimeEvent,
  switchWorkspaceRole,
} from './services/workspaceAuth.ts';
import type {
  ChatMessage,
  ConversationMessageRecord,
  ConversationSession,
  HandoverMode,
  SupportTicket,
  TicketPriority,
  WorkspaceRole,
  WorkspaceSessionContext,
} from './types/support.ts';

function mapLiveRecordToChatMessage(
  rec: ConversationMessageRecord,
): ChatMessage {
  return {
    id: rec.id,
    role: rec.senderType === 'customer' ? 'user' : 'assistant',
    content: rec.content,
    timestamp: rec.createdAt,
    senderType: rec.senderType,
    senderName: rec.senderName,
  };
}

function mergeLiveMessages(
  existing: ChatMessage[],
  liveRecords: ConversationMessageRecord[],
): ChatMessage[] {
  if (liveRecords.length === 0) return existing;

  const existingById = new Map(existing.map((m) => [m.id, m]));
  const welcome = existing.find(
    (m) => m.id === 'welcome' || m.id.startsWith('welcome'),
  );

  // Deduplicate live records against existing client-generated IDs by content+senderType+approximate time
  const mappedLive = liveRecords.map((rec) => {
    const exactMatch = existingById.get(rec.id);
    if (exactMatch) {
      return {
        ...exactMatch,
        senderType: rec.senderType,
        senderName: rec.senderName,
      };
    }
    const nearMatch = existing.find(
      (m) =>
        m.content.trim() === rec.content.trim() &&
        ((rec.senderType === 'customer' && m.role === 'user') ||
          (rec.senderType !== 'customer' && m.role === 'assistant')),
    );
    if (nearMatch) {
      return {
        ...nearMatch,
        id: rec.id,
        senderType: rec.senderType,
        senderName: rec.senderName,
      };
    }
    return mapLiveRecordToChatMessage(rec);
  });

  if (welcome && !mappedLive.some((m) => m.id === welcome.id)) {
    return [welcome, ...mappedLive];
  }
  return mappedLive;
}

export default function App() {
  const [sessions, setSessions] = useState<ConversationSession[]>(() =>
    loadSessions(),
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const initial = loadSessions();
    return initial[0]?.id ?? '';
  });
  const [workspaceSession, setWorkspaceSession] =
    useState<WorkspaceSessionContext | null>(null);
  const [directoryAgents, setDirectoryAgents] = useState<DirectoryAgentItem[]>(
    [],
  );
  const [wsStatus, setWsStatus] = useState<
    'connecting' | 'connected' | 'disconnected'
  >('disconnected');
  const [lastRealtimeEvent, setLastRealtimeEvent] =
    useState<SupportRealtimeEvent | null>(null);

  const [activeView, setActiveView] = useState<ActiveView>('chat');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [selectedEscalationId, setSelectedEscalationId] = useState<
    string | null
  >(null);
  const [ticketReturnView, setTicketReturnView] =
    useState<ActiveView>('tickets');
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [waitingEscalationsCount, setWaitingEscalationsCount] = useState(0);
  const [linkedTicket, setLinkedTicket] = useState<SupportTicket | undefined>(
    undefined,
  );
  const [loadingSessionId, setLoadingSessionId] = useState<string | null>(null);
  const [sessionErrors, setSessionErrors] = useState<
    Record<string, string | null>
  >({});
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);

  const wsClientRef = useRef<ReturnType<
    typeof createSupportWebSocketClient
  > | null>(null);

  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  const workspaceRole: WorkspaceRole = workspaceSession?.role ?? 'admin';
  const isStaff = workspaceRole === 'admin' || workspaceRole === 'agent';

  const refreshAgentDirectory = useCallback(() => {
    fetchAgentDirectory()
      .then((res) => setDirectoryAgents(res.agents))
      .catch(() => {});
  }, []);

  // Initialize workspace Bearer session on mount before admin/agent views query protected APIs
  useEffect(() => {
    let cancelled = false;
    const convIds = loadSessions().map((s) => s.id);
    Promise.all([
      initWorkspaceSession({ role: 'admin', conversationIds: convIds }),
      fetchAgentDirectory().catch(() => ({ agents: [], departments: [] })),
    ])
      .then(([sessionCtx, dir]) => {
        if (cancelled) return;
        setWorkspaceSession(sessionCtx);
        setDirectoryAgents(dir.agents);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // Refresh directory when visiting Agent Management or Escalation Queue
  useEffect(() => {
    if (activeView === 'agents' || activeView === 'escalations') {
      refreshAgentDirectory();
    }
  }, [activeView, refreshAgentDirectory]);

  const refreshAdminBadges = useCallback(() => {
    if (!workspaceSession || workspaceSession.role !== 'admin') return;
    fetchNotifications(true)
      .then((res) => setUnreadNotificationsCount(res.unreadCount))
      .catch(() => {});
    fetchEscalationsQueue()
      .then((res) => setWaitingEscalationsCount(res.metrics.waitingForAgent))
      .catch(() => {});
  }, [workspaceSession]);

  useEffect(() => {
    refreshAdminBadges();
  }, [refreshAdminBadges, activeView]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  const isLoadingCurrent = loadingSessionId === activeSession?.id;
  const errorMessage = activeSession
    ? (sessionErrors[activeSession.id] ?? null)
    : null;

  // Authenticated WebSocket listener for live human handover & real-time messaging
  useEffect(() => {
    if (!workspaceSession?.token) return;

    const client = createSupportWebSocketClient({
      token: workspaceSession.token,
      watchedConversationIds: sessions.map((s) => s.id),
      onStatusChange: (status) => setWsStatus(status),
      onEvent: (event) => {
        setLastRealtimeEvent(event);

        if (event.type === 'conversation:message' && event.conversationId) {
          const rec = event.payload?.message as
            | ConversationMessageRecord
            | undefined;
          const nextMode = event.payload?.handoverMode as
            | HandoverMode
            | undefined;
          const nextAgentName = event.payload?.assignedAgentName as
            | string
            | undefined;
          if (rec && rec.id) {
            setSessions((prev) =>
              prev.map((session) => {
                if (session.id !== event.conversationId) return session;
                const alreadyExists = session.messages.some(
                  (m) => m.id === rec.id,
                );
                if (alreadyExists) {
                  return {
                    ...session,
                    handoverMode: nextMode ?? session.handoverMode,
                    assignedAgentName:
                      nextAgentName ?? session.assignedAgentName,
                  };
                }
                const nextMsg = mapLiveRecordToChatMessage(rec);
                return {
                  ...session,
                  updatedAt: rec.createdAt,
                  handoverMode: nextMode ?? session.handoverMode,
                  assignedAgentName:
                    nextAgentName ?? session.assignedAgentName,
                  messages: [...session.messages, nextMsg],
                };
              }),
            );
          }
        }

        if (
          (event.type === 'handover:changed' ||
            event.type === 'escalation:updated' ||
            event.type === 'escalation:created') &&
          event.conversationId
        ) {
          const nextMode = event.payload?.handoverMode as
            | HandoverMode
            | undefined;
          const esc = event.payload?.escalation as
            | {
                id?: string;
                escalationNumber?: string;
                assignedAgentName?: string;
              }
            | undefined;
          setSessions((prev) =>
            prev.map((session) => {
              if (session.id !== event.conversationId) return session;
              return {
                ...session,
                escalationId: esc?.id ?? session.escalationId,
                escalationNumber:
                  esc?.escalationNumber ?? session.escalationNumber,
                assignedAgentName:
                  esc?.assignedAgentName !== undefined
                    ? esc.assignedAgentName
                    : session.assignedAgentName,
                handoverMode: nextMode ?? session.handoverMode,
              };
            }),
          );
          refreshAdminBadges();
        }
      },
    });

    wsClientRef.current = client;
    return () => {
      client.close();
      wsClientRef.current = null;
    };
  }, [workspaceSession?.token, refreshAdminBadges]);

  // Register newly created session IDs for customer WebSocket + live REST scoping
  useEffect(() => {
    if (!workspaceSession || !activeSession?.id) return;
    wsClientRef.current?.watchConversation(activeSession.id);
    if (!workspaceSession.conversationIds.includes(activeSession.id)) {
      void registerConversationOwnership(activeSession.id).then((updated) => {
        if (updated) setWorkspaceSession(updated);
      });
    }
  }, [activeSession?.id, workspaceSession]);

  // Synchronize live conversation & public-safe ticket status for the active session
  const syncActiveLiveConversation = useCallback(
    async (targetConversationId: string) => {
      if (!workspaceSession) return;
      try {
        const snapshot = await fetchLiveConversation(targetConversationId);
        setSessions((prev) =>
          prev.map((session) => {
            if (session.id !== targetConversationId) return session;
            const mergedMsgs =
              snapshot.messages.length > 0
                ? mergeLiveMessages(session.messages, snapshot.messages)
                : session.messages;
            return {
              ...session,
              handoverMode: snapshot.handoverMode ?? session.handoverMode,
              escalationId: snapshot.escalation?.id ?? session.escalationId,
              escalationNumber:
                snapshot.escalation?.escalationNumber ??
                session.escalationNumber,
              assignedAgentName:
                snapshot.escalation?.assignedAgentName ??
                session.assignedAgentName,
              ticketId: snapshot.ticket?.id ?? session.ticketId,
              ticketNumber:
                snapshot.ticket?.ticketNumber ?? session.ticketNumber,
              messages: mergedMsgs,
            };
          }),
        );
        if (snapshot.ticket && workspaceRole === 'customer') {
          setLinkedTicket({
            id: snapshot.ticket.id,
            ticketNumber: snapshot.ticket.ticketNumber,
            subject: snapshot.ticket.subject,
            category: snapshot.ticket.category,
            priority: snapshot.ticket.priority,
            status: snapshot.ticket.status as SupportTicket['status'],
            assignedAgent: snapshot.ticket.assignedAgent,
            customerName:
              activeSession?.latestAnalysis?.collectedDetails.customerName ||
              'Customer',
            customerEmail:
              activeSession?.latestAnalysis?.collectedDetails.customerEmail ||
              '',
            description: '',
            source: 'chatbot',
            isEscalated: true,
            escalationStatus: 'escalated',
            reopenedCount: 0,
            solutionFailedReported: false,
            conversationTranscript: [],
            noteCount: 0,
            createdAt: snapshot.ticket.createdAt,
            updatedAt: snapshot.ticket.updatedAt,
          });
        }
      } catch {
        // Conversation may not have persisted escalation/live records yet
      }
    },
    [
      workspaceSession,
      workspaceRole,
      activeSession?.latestAnalysis?.collectedDetails.customerName,
      activeSession?.latestAnalysis?.collectedDetails.customerEmail,
    ],
  );

  useEffect(() => {
    if (!workspaceSession || !activeSession?.id) return;
    if (
      activeSession.handoverMode &&
      activeSession.handoverMode !== 'ai' &&
      (workspaceRole === 'customer' || workspaceRole === 'admin')
    ) {
      void syncActiveLiveConversation(activeSession.id);
    }
  }, [
    workspaceSession,
    workspaceRole,
    activeSession?.id,
    activeSession?.handoverMode,
    syncActiveLiveConversation,
  ]);

  // Keep linked ticket synchronized for staff (admin/agent) ONLY; customers use sanitized /live endpoint
  useEffect(() => {
    let cancelled = false;
    if (!workspaceSession) return;
    const ticketRef = activeSession?.ticketId || activeSession?.ticketNumber;
    if (!ticketRef) {
      setLinkedTicket(undefined);
      return;
    }
    if (workspaceRole === 'customer') {
      return;
    }
    fetchTicketDetail(ticketRef)
      .then((res) => {
        if (!cancelled) {
          setLinkedTicket(res.ticket);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLinkedTicket(undefined);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    workspaceSession,
    workspaceRole,
    activeSession?.id,
    activeSession?.ticketId,
    activeSession?.ticketNumber,
    activeView,
  ]);

  const handleSwitchWorkspaceRole = async (
    nextRole: WorkspaceRole,
    agentId?: string,
  ) => {
    try {
      const updated = await switchWorkspaceRole(nextRole, {
        agentId,
        conversationIds: sessions.map((s) => s.id),
      });
      setWorkspaceSession(updated);
      setSelectedTicketId(null);
      setSelectedEscalationId(null);
      if (nextRole === 'customer') {
        setActiveView('chat');
      } else if (nextRole === 'agent') {
        setActiveView('live_support');
      }
    } catch (err) {
      console.error('Failed to switch workspace role:', err);
    }
  };

  const inFlightSessionsRef = useRef<Set<string>>(new Set());

  const submitConversation = async (
    targetSessionId: string,
    updatedMessages: ChatMessage[],
    existingTicketNumber?: string,
    handoverMode?: HandoverMode,
  ) => {
    if (inFlightSessionsRef.current.has(targetSessionId)) {
      return;
    }
    inFlightSessionsRef.current.add(targetSessionId);
    setLoadingSessionId(targetSessionId);
    setSessionErrors((prev) => ({ ...prev, [targetSessionId]: null }));

    try {
      // If conversation is currently in human handover mode, route customer message via live endpoint (AI paused)
      if (handoverMode && handoverMode !== 'ai') {
        const latestCustomerMsg = updatedMessages[updatedMessages.length - 1];
        if (workspaceRole === 'customer' || workspaceRole === 'admin') {
          await postLiveCustomerMessage(targetSessionId, {
            content: latestCustomerMsg.content,
            customerName:
              linkedTicket?.customerName ||
              activeSession?.latestAnalysis?.collectedDetails.customerName,
          });
        } else {
          await sendSupportMessage(updatedMessages, {
            conversationId: targetSessionId,
            existingTicketNumber,
          });
        }
        return;
      }

      const response = await sendSupportMessage(updatedMessages, {
        conversationId: targetSessionId,
        existingTicketNumber,
      });

      const resolvedTicket = response.createdTicket || response.linkedTicket;

      if (response.aiPaused) {
        setSessions((prev) =>
          prev.map((session) => {
            if (session.id !== targetSessionId) return session;
            return {
              ...session,
              handoverMode: response.handoverMode ?? session.handoverMode,
              escalationId: response.escalation?.id ?? session.escalationId,
              escalationNumber:
                response.escalation?.escalationNumber ??
                session.escalationNumber,
              assignedAgentName:
                response.escalation?.assignedAgentName ??
                session.assignedAgentName,
              ticketId: resolvedTicket?.id ?? session.ticketId,
              ticketNumber:
                resolvedTicket?.ticketNumber ?? session.ticketNumber,
            };
          }),
        );
        return;
      }

      const assistantMessage: ChatMessage = {
        id: createId('msg'),
        role: 'assistant',
        content: response.reply,
        timestamp: new Date().toISOString(),
        senderType: 'ai',
        senderName: 'Clara · Support Assistant',
        analysis: response.analysis,
        createdTicket: response.createdTicket,
      };

      if (resolvedTicket && targetSessionId === activeSession?.id) {
        setLinkedTicket(resolvedTicket);
      }

      setSessions((prev) =>
        prev.map((session) => {
          if (session.id !== targetSessionId) return session;
          return {
            ...session,
            updatedAt: assistantMessage.timestamp,
            messages: [...updatedMessages, assistantMessage],
            latestAnalysis: response.analysis,
            ticketId: resolvedTicket?.id ?? session.ticketId,
            ticketNumber:
              resolvedTicket?.ticketNumber ?? session.ticketNumber,
            escalationId: response.escalation?.id ?? session.escalationId,
            escalationNumber:
              response.escalation?.escalationNumber ?? session.escalationNumber,
            handoverMode: response.handoverMode ?? session.handoverMode,
            assignedAgentName:
              response.escalation?.assignedAgentName ??
              session.assignedAgentName,
          };
        }),
      );
      refreshAdminBadges();
    } catch (error: unknown) {
      const msg =
        error instanceof Error
          ? error.message
          : 'Unable to reach the support assistant right now. Please click Try Again.';
      setSessionErrors((prev) => ({ ...prev, [targetSessionId]: msg }));
    } finally {
      inFlightSessionsRef.current.delete(targetSessionId);
      setLoadingSessionId((prev) => (prev === targetSessionId ? null : prev));
    }
  };

  const handleSendMessage = async (rawText: string) => {
    if (
      !activeSession ||
      isLoadingCurrent ||
      inFlightSessionsRef.current.has(activeSession.id)
    ) {
      return;
    }
    const text = rawText.trim();
    if (!text) return;

    const userMessage: ChatMessage = {
      id: createId('msg'),
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      senderType: 'customer',
      senderName:
        linkedTicket?.customerName ||
        activeSession.latestAnalysis?.collectedDetails.customerName ||
        'Customer',
    };

    const isFirstUserMsg = !activeSession.messages.some(
      (m) => m.role === 'user',
    );
    const updatedMessages = [...activeSession.messages, userMessage];

    setSessions((prev) =>
      prev.map((session) => {
        if (session.id !== activeSession.id) return session;
        return {
          ...session,
          title: isFirstUserMsg ? deriveSessionTitle(text) : session.title,
          updatedAt: userMessage.timestamp,
          messages: updatedMessages,
        };
      }),
    );

    await submitConversation(
      activeSession.id,
      updatedMessages,
      activeSession.ticketNumber,
      activeSession.handoverMode,
    );
  };

  const handleCreateTicketFromChat = async (input: {
    customerName: string;
    customerEmail: string;
    priority?: TicketPriority;
  }) => {
    if (!activeSession) return;
    const analysis = activeSession.latestAnalysis;
    const derivedPriority: TicketPriority =
      input.priority ||
      (analysis?.ticketDraft.urgency === 'high'
        ? 'high'
        : analysis?.ticketDraft.urgency === 'low'
          ? 'low'
          : 'medium');

    const subject =
      analysis?.ticketDraft.suggestedTitle ||
      `${analysis?.category || 'General'} Support Request`;

    const description =
      analysis?.collectedDetails.issueSummary ||
      analysis?.ticketDraft.summaryNotes ||
      activeSession.messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content)
        .join('\n');

    const { ticket } = await createSupportTicket({
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      subject,
      category: analysis?.category || 'General Inquiry',
      description,
      priority: derivedPriority,
      source: 'chatbot',
      conversationId: activeSession.id,
      orderReference: analysis?.collectedDetails.orderReference,
      conversationSummary: analysis?.ticketDraft.summaryNotes,
      conversationTranscript: activeSession.messages.map((m) => ({
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
      })),
    });

    const confirmationMessage: ChatMessage = {
      id: createId('msg'),
      role: 'assistant',
      content: `Thank you, ${ticket.customerName}. Your support ticket has been created and saved.\n\n- Ticket ID: ${ticket.ticketNumber}\n- Status: Open\n- Priority: ${ticket.priority.charAt(0).toUpperCase() + ticket.priority.slice(1)}\n- Contact: ${ticket.customerEmail}`,
      timestamp: new Date().toISOString(),
      createdTicket: ticket,
      analysis,
    };

    setLinkedTicket(ticket);
    setSessions((prev) =>
      prev.map((session) => {
        if (session.id !== activeSession.id) return session;
        return {
          ...session,
          updatedAt: confirmationMessage.timestamp,
          ticketId: ticket.id,
          ticketNumber: ticket.ticketNumber,
          messages: [...session.messages, confirmationMessage],
        };
      }),
    );
    refreshAdminBadges();
  };

  const handleRequestHumanEscalation = async (input: {
    customerName: string;
    customerEmail: string;
    escalationReason?: string;
  }) => {
    if (!activeSession) return;
    const analysis = activeSession.latestAnalysis;
    const derivedPriority: TicketPriority =
      analysis?.ticketDraft.urgency === 'high'
        ? 'high'
        : analysis?.ticketDraft.urgency === 'low'
          ? 'low'
          : 'medium';

    const res = await requestCustomerEscalation({
      conversationId: activeSession.id,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      issueSubject:
        analysis?.ticketDraft.suggestedTitle ||
        `${analysis?.category || 'Human Escalation'} Support Request`,
      issueCategory: analysis?.category || 'Human Escalation',
      priority: derivedPriority,
      escalationReason:
        input.escalationReason ||
        analysis?.humanEscalationReason ||
        'Customer requested assistance from a human support representative.',
      orderReference: analysis?.collectedDetails.orderReference,
      existingTicketIdOrNumber:
        activeSession.ticketId || activeSession.ticketNumber,
      messages: activeSession.messages.map((m) => ({
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
      })),
    });

    const newSystemMessages: ChatMessage[] = [
      mapLiveRecordToChatMessage(res.customerMessage),
    ];
    if (res.assignmentMessage) {
      newSystemMessages.push(mapLiveRecordToChatMessage(res.assignmentMessage));
    }

    setLinkedTicket(res.ticket);
    setSessions((prev) =>
      prev.map((session) => {
        if (session.id !== activeSession.id) return session;
        const deduped = [...session.messages];
        for (const sm of newSystemMessages) {
          if (!deduped.some((m) => m.id === sm.id)) {
            deduped.push(sm);
          }
        }
        return {
          ...session,
          updatedAt: new Date().toISOString(),
          ticketId: res.ticket.id,
          ticketNumber: res.ticket.ticketNumber,
          escalationId: res.escalation.id,
          escalationNumber: res.escalation.escalationNumber,
          handoverMode: res.handoverMode,
          assignedAgentName: res.assignedAgent?.name,
          messages: deduped,
        };
      }),
    );
    refreshAdminBadges();
  };

  const handleRetryLast = async () => {
    if (
      !activeSession ||
      isLoadingCurrent ||
      inFlightSessionsRef.current.has(activeSession.id)
    ) {
      return;
    }
    await submitConversation(
      activeSession.id,
      activeSession.messages,
      activeSession.ticketNumber,
      activeSession.handoverMode,
    );
  };

  const handleClearChat = () => {
    if (!activeSession || isLoadingCurrent) return;
    const now = new Date().toISOString();
    setSessionErrors((prev) => ({ ...prev, [activeSession.id]: null }));
    setLinkedTicket(undefined);
    setSessions((prev) =>
      prev.map((session) => {
        if (session.id !== activeSession.id) return session;
        return {
          ...session,
          title: 'New Support Chat',
          updatedAt: now,
          messages: [createWelcomeMessage()],
          latestAnalysis: undefined,
          ticketId: undefined,
          ticketNumber: undefined,
          escalationId: undefined,
          escalationNumber: undefined,
          handoverMode: 'ai',
          assignedAgentName: undefined,
        };
      }),
    );
  };

  const handleCreateSession = () => {
    const newSession = createNewSession();
    setLinkedTicket(undefined);
    setSessions((prev) => [newSession, ...prev]);
    setActiveSessionId(newSession.id);
  };

  const handleSelectSession = (id: string) => {
    setActiveSessionId(id);
  };

  const handleDeleteSession = (id: string) => {
    setSessionErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createNewSession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (id === activeSessionId) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleAskFromHelpTopics = (prompt: string) => {
    setActiveView('chat');
    setSelectedTicketId(null);
    if (!activeSession) return;
    const hasMessages = activeSession.messages.some((m) => m.role === 'user');
    if (hasMessages) {
      const freshSession = createNewSession();
      const userMessage: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        content: prompt,
        timestamp: new Date().toISOString(),
        senderType: 'customer',
      };
      const updatedMessages = [...freshSession.messages, userMessage];
      const seededSession: ConversationSession = {
        ...freshSession,
        title: deriveSessionTitle(prompt),
        messages: updatedMessages,
      };
      setSessions((prev) => [seededSession, ...prev]);
      setActiveSessionId(seededSession.id);
      void submitConversation(seededSession.id, updatedMessages);
    } else {
      void handleSendMessage(prompt);
    }
  };

  const handleOpenTicket = (
    ticketIdOrNumber: string,
    returnView: ActiveView = activeView === 'chat' ? 'tickets' : activeView,
  ) => {
    if (!isStaff) return;
    setTicketReturnView(returnView);
    setSelectedTicketId(ticketIdOrNumber);
    setIsInspectorOpen(false);
  };

  const handleOpenLiveSupport = (escalationId?: string) => {
    if (!isStaff) return;
    if (escalationId) {
      setSelectedEscalationId(escalationId);
    }
    setSelectedTicketId(null);
    setActiveView('live_support');
    setIsInspectorOpen(false);
  };

  const handleChangeView = (view: ActiveView) => {
    if (workspaceRole === 'customer' && view !== 'chat' && view !== 'help') {
      setActiveView('chat');
      setSelectedTicketId(null);
      return;
    }
    if (
      workspaceRole === 'agent' &&
      !['chat', 'live_support', 'tickets', 'help'].includes(view)
    ) {
      setActiveView('live_support');
      setSelectedTicketId(null);
      return;
    }
    setActiveView(view);
    setSelectedTicketId(null);
  };

  if (!workspaceSession) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-slate-50 text-xs font-medium text-slate-500">
        Initializing ClaraDesk workspace...
      </div>
    );
  }

  return (
    <div id="top" className="flex h-dvh w-full overflow-hidden bg-slate-50">
      <Sidebar
        activeView={activeView}
        onChangeView={handleChangeView}
        sessions={sessions}
        activeSessionId={activeSession?.id ?? ''}
        onSelectSession={handleSelectSession}
        onCreateSession={handleCreateSession}
        onDeleteSession={handleDeleteSession}
        unreadNotificationsCount={unreadNotificationsCount}
        waitingEscalationsCount={waitingEscalationsCount}
        workspaceRole={workspaceRole}
        currentAgentId={workspaceSession.agentId}
        directoryAgents={directoryAgents}
        onSwitchWorkspaceRole={(role, agentId) =>
          void handleSwitchWorkspaceRole(role, agentId)
        }
        isOpenMobile={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      {selectedTicketId && isStaff ? (
        <TicketDetailView
          ticketIdOrNumber={selectedTicketId}
          backLabel={
            ticketReturnView === 'unresolved'
              ? 'Back to Unresolved Issues'
              : ticketReturnView === 'notifications'
                ? 'Back to Notifications'
                : ticketReturnView === 'escalations'
                  ? 'Back to Escalation Queue'
                  : ticketReturnView === 'live_support'
                    ? 'Back to Live Support'
                    : ticketReturnView === 'agents'
                      ? 'Back to Agent Management'
                      : 'Back to Tickets'
          }
          onBack={() => {
            setSelectedTicketId(null);
            setActiveView(ticketReturnView);
          }}
          onTicketDeleted={() => {
            setSelectedTicketId(null);
            setLinkedTicket(undefined);
            setActiveView(ticketReturnView);
          }}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onTicketChanged={refreshAdminBadges}
          onOpenLiveSupport={() => handleOpenLiveSupport()}
          canDeleteTicket={workspaceRole === 'admin'}
        />
      ) : activeView === 'live_support' && isStaff ? (
        <LiveSupportView
          workspaceRole={workspaceRole}
          currentAgentId={workspaceSession.agentId}
          currentAgentName={workspaceSession.agentName}
          initialEscalationId={selectedEscalationId}
          wsStatus={wsStatus}
          lastRealtimeEvent={lastRealtimeEvent}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenTicket={(id) => handleOpenTicket(id, 'live_support')}
          onEscalationUpdated={refreshAdminBadges}
        />
      ) : activeView === 'escalations' && workspaceRole === 'admin' ? (
        <EscalationQueueDashboard
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenLiveSupport={(eid) => handleOpenLiveSupport(eid)}
          onOpenTicket={(tid) => handleOpenTicket(tid, 'escalations')}
        />
      ) : activeView === 'agents' && workspaceRole === 'admin' ? (
        <AgentManagementView
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenTicket={(tid) => handleOpenTicket(tid, 'agents')}
        />
      ) : activeView === 'performance' && workspaceRole === 'admin' ? (
        <AgentPerformanceDashboard
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />
      ) : activeView === 'chat' ? (
        <>
          <ChatWorkspace
            messages={activeSession?.messages ?? []}
            latestAnalysis={activeSession?.latestAnalysis}
            linkedTicket={linkedTicket}
            handoverMode={activeSession?.handoverMode}
            escalationNumber={activeSession?.escalationNumber}
            assignedAgentName={activeSession?.assignedAgentName}
            wsStatus={wsStatus}
            canViewStaffTickets={isStaff}
            isLoading={isLoadingCurrent}
            errorMessage={errorMessage}
            onSendMessage={handleSendMessage}
            onClearChat={handleClearChat}
            onRetryLast={handleRetryLast}
            onCreateTicketFromChat={handleCreateTicketFromChat}
            onRequestHumanEscalation={handleRequestHumanEscalation}
            onRefreshLiveMessages={() =>
              activeSession?.id
                ? syncActiveLiveConversation(activeSession.id)
                : Promise.resolve()
            }
            onOpenTicket={(id) => handleOpenTicket(id, 'tickets')}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onOpenInspector={() => setIsInspectorOpen(true)}
          />

          <CaseIntelligencePanel
            analysis={activeSession?.latestAnalysis}
            linkedTicket={linkedTicket}
            handoverMode={activeSession?.handoverMode}
            escalationNumber={activeSession?.escalationNumber}
            assignedAgentName={activeSession?.assignedAgentName}
            canViewStaffTickets={isStaff}
            onOpenTicket={(id) => handleOpenTicket(id, 'tickets')}
            onOpenLiveSupport={() =>
              handleOpenLiveSupport(activeSession?.escalationId)
            }
            isOpenDrawer={isInspectorOpen}
            onCloseDrawer={() => setIsInspectorOpen(false)}
          />
        </>
      ) : activeView === 'tickets' && isStaff ? (
        <TicketDashboard
          onOpenTicket={(id) => handleOpenTicket(id, 'tickets')}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />
      ) : activeView === 'unresolved' && workspaceRole === 'admin' ? (
        <UnresolvedIssuesDashboard
          onOpenTicket={(id) => handleOpenTicket(id, 'unresolved')}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onNotificationsChanged={refreshAdminBadges}
        />
      ) : activeView === 'notifications' && workspaceRole === 'admin' ? (
        <AdminNotificationsPanel
          onOpenTicket={(id) => handleOpenTicket(id, 'notifications')}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onUnreadCountChanged={setUnreadNotificationsCount}
        />
      ) : activeView === 'kb' && workspaceRole === 'admin' ? (
        <KnowledgeBaseDashboard
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />
      ) : activeView === 'health' && workspaceRole === 'admin' ? (
        <SystemHealthView
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />
      ) : (
        <HelpTopicsView
          onAskInChat={handleAskFromHelpTopics}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />
      )}
    </div>
  );
}
