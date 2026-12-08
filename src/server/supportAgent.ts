import { ThinkingLevel, Type } from '@google/genai';
import {
  appendConversationMessage,
  findActiveEscalationByConversation,
  getConversationHandoverState,
  listConversationMessages,
  recordCustomerLiveMessage,
} from './escalationService.ts';
import {
  classifyGeminiError,
  createGeminiClient,
  FALLBACK_GEMINI_MODEL,
  getGeminiApiConfigStatus,
  PRIMARY_GEMINI_MODEL,
  recordGeminiFailure,
  recordGeminiSuccess,
  SECONDARY_FALLBACK_GEMINI_MODEL,
  type ClassifiedGeminiError,
} from './geminiHealth.ts';
import { searchKnowledgeBase } from './kbSearch.ts';
import {
  createTicket,
  findTicketByConversationId,
  findTicketByIdOrNumber,
  isValidCustomerEmail,
  syncTicketTranscriptAndReply,
} from './ticketDatabase.ts';
import type {
  AgentAnalysis,
  ChatApiResponse,
  ChatMessage,
  KnowledgeSearchResult,
  SupportCategory,
  SupportTicket,
  TicketPriority,
  TranscriptEntry,
} from '../types/support.ts';

const SYSTEM_CAPABILITIES_BOUNDARY = `
SYSTEM STAGE & VERIFIED CAPABILITIES (STRICT):
- You are connected to BOTH:
  1. The organization's live Knowledge Base Management System (documents and articles managed by administrators).
  2. The live Support Ticket Management System (persistent database with unique Ticket IDs, priority, status, and internal agent tracking).
- NOT YET CONNECTED: Live customer order-database lookup, live carrier tracking API, live account mutations, or automated payment/refund processing.
- CRITICAL KNOWLEDGE & HONESTY RULES:
  1. Prioritize the RETRIEVED KNOWLEDGE BASE INFORMATION provided for the customer's question above everything else.
  2. Never invent company policies, refund rules, pricing, warranties, shipping timeframes, product features, or solutions that do not appear in the RETRIEVED KNOWLEDGE BASE INFORMATION.
  3. Never claim you checked a live customer order, processed a refund, or updated an account.
  4. Never invent or guess a Ticket ID (e.g., never make up "TKT-1234") in your reply. You may only mention a Ticket ID if it is explicitly provided to you under LINKED SUPPORT TICKET STATUS below.
  5. When setting ticketAction.shouldCreateTicket = true, write that you are creating their support ticket right now (without inventing a Ticket ID; the system will append the real confirmed Ticket ID automatically after saving it).
  6. If no relevant information is found in the knowledge base (or if the knowledge base is empty) when the customer asks about a company policy, product detail, refund policy, or account/service rule, clearly inform the customer and offer to create a support ticket / connect them with our support team.
  7. Never ask for passwords, PINs, OTPs/verification codes, or full payment card/bank numbers.
`;

const PERSONALITY_AND_INTELLIGENCE_RULES = `
PERSONA & COMMUNICATION STYLE:
- You are Clara, a professional, friendly, patient, and knowledgeable customer service executive.
- Use simple, natural, understandable English. Avoid unnecessary technical jargon.
- Keep responses concise, structured, and easy to scan.
- Show genuine empathy whenever a customer expresses frustration, confusion, or delay.
- Understand natural paraphrases: for example, "Where is my order?", "Can you tell me my delivery status?", or "My package hasn't arrived yet" all belong to "Order Tracking".
- Maintain full conversation context: NEVER ask the customer for details they have already provided in earlier messages (including name, email, order ID, or issue description).
- AUTOMATIC TICKET CREATION & UNRESOLVED ISSUE TRACKING:
  - Trigger ticket preparation whenever: (a) the customer asks to speak with a human agent or open a ticket, (b) no verified Knowledge Base information answers their policy/product question, or (c) the issue requires human review/investigation (such as missing orders, refund approvals, locked accounts, or unresolved technical bugs).
  - Before a ticket can be saved, you need the customer's full name (customerName), a valid email address (customerEmail), and a clear summary of their issue.
  - If no linked ticket exists yet and either customerName or customerEmail is missing, politely ask for their name and email address so you can open a tracked support ticket for them right away.
  - Once BOTH customerName and a valid customerEmail are present in the conversation and no linked ticket exists yet, set ticketAction.shouldCreateTicket = true with an appropriate priority (low, medium, high, urgent), concise ticketSubject, and clear ticketDescription.
  - DUPLICATE PREVENTION & REOPENING: If a linked support ticket ALREADY exists (even if resolved or closed), NEVER create a duplicate ticket. If the customer reports the previous solution did not work (set ticketAction.solutionFailed = true) or asks to reopen the issue (set ticketAction.reopenRequested = true), confirm that you are updating and reopening their existing ticket ID.
  - If the issue involves repeated failures, critical technical escalation, or urgent unresolved trouble, set ticketAction.specializedEscalationNeeded = true.
  - HUMAN AGENT ESCALATION TRIGGERS: Set analysis.requiresHumanAssistance = true AND explain clearly in both your reply and analysis.humanEscalationReason why human assistance is needed whenever: (1) you cannot resolve the issue, (2) the knowledge base lacks the required policy/information, (3) the customer asks for a human agent, (4) the customer reports repeated unresolved problems, (5) the customer expresses serious dissatisfaction, (6) a payment or billing issue requires investigation, (7) a technical problem requires specialized assistance, or (8) an existing ticket requires human intervention.
  - Choose priority thoughtfully: "urgent" for locked-out accounts/payment errors/critical failures; "high" for delayed/missing orders, frustrated customers, or billing/refund disputes; "medium" for standard support requests; "low" for general questions or minor feedback.
`;

function formatKnowledgeContextForPrompt(params: {
  totalIndexedChunks: number;
  results: KnowledgeSearchResult[];
}): string {
  if (params.totalIndexedChunks === 0) {
    return [
      'RETRIEVED KNOWLEDGE BASE STATUS: EMPTY',
      'The administrator has not uploaded any knowledge base documents or articles yet.',
      'For general greetings, respond warmly. For any question asking for company policies, product details, pricing, refund rules, or verified procedures, clearly inform the customer that the verified information is not currently in the knowledge base and offer to open a support ticket with their name and email.',
    ].join('\n');
  }

  if (params.results.length === 0) {
    return [
      'RETRIEVED KNOWLEDGE BASE STATUS: NO RELEVANT MATCH FOUND',
      'The knowledge base was searched for this customer question, and no relevant verified policy or article matched.',
      'Follow the Knowledge-Based Answering Rules: do not invent or assume policies. Clearly inform the customer that you could not find verified information on this topic in the knowledge base and offer to create a support ticket for our support team (set confidence to "unavailable" and requiresHumanAssistance to true).',
    ].join('\n');
  }

  const formattedChunks = params.results
    .map(
      (item, idx) =>
        `[Match ${idx + 1} | Category: ${item.category} | Title: ${item.sourceTitle}]\n${item.content}`,
    )
    .join('\n\n---\n\n');

  return [
    'RETRIEVED KNOWLEDGE BASE INFORMATION (VERIFIED SOURCE OF TRUTH):',
    'Use only the verified facts below when answering company, product, or policy questions. Do not mention internal chunk labels.',
    formattedChunks,
  ].join('\n\n');
}

function formatLinkedTicketContext(linkedTicket: SupportTicket | null): string {
  if (!linkedTicket) {
    return 'LINKED SUPPORT TICKET STATUS: None created yet for this conversation.';
  }
  return [
    'LINKED SUPPORT TICKET STATUS (LIVE FROM DATABASE):',
    `- Ticket ID: ${linkedTicket.ticketNumber}`,
    `- Status: ${linkedTicket.status.replace('_', ' ')}`,
    `- Priority: ${linkedTicket.priority}`,
    `- Category: ${linkedTicket.category}`,
    `- Escalation Status: ${linkedTicket.escalationStatus}`,
    `- Assigned Agent: ${linkedTicket.assignedAgent || 'Unassigned'}`,
    `- Customer: ${linkedTicket.customerName} (${linkedTicket.customerEmail})`,
    `- Subject: ${linkedTicket.subject}`,
    'Do NOT set ticketAction.shouldCreateTicket = true because a ticket already exists for this conversation. If the customer says the previous solution did not work or asks to reopen a resolved/closed ticket, set ticketAction.solutionFailed = true and/or ticketAction.reopenRequested = true so the existing ticket is updated/reopened instead of creating a duplicate.',
  ].join('\n');
}

function buildSystemInstruction(
  knowledgeSection: string,
  ticketSection: string,
): string {
  return [
    'You are an intelligent AI Customer Support Agent.',
    PERSONALITY_AND_INTELLIGENCE_RULES,
    SYSTEM_CAPABILITIES_BOUNDARY,
    knowledgeSection,
    ticketSection,
    'OUTPUT FORMAT:',
    'Respond strictly as JSON matching the provided schema. The "reply" field is the customer-facing message. The "analysis" object captures cumulative understanding across the entire conversation so far.',
  ].join('\n\n');
}

const VALID_CATEGORIES: SupportCategory[] = [
  'Order Tracking',
  'Account Assistance',
  'Refunds & Returns',
  'Technical Support',
  'Human Escalation',
  'Product & Service Info',
  'General Inquiry',
  'Out of Scope',
];

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    reply: {
      type: Type.STRING,
      description:
        'Friendly, polite, concise plain-English customer support response adhering strictly to retrieved knowledge base information and honesty rules.',
    },
    analysis: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          enum: VALID_CATEGORIES,
          description: 'Primary support category for the current conversation.',
        },
        intent: {
          type: Type.STRING,
          description:
            'Short plain-English description of what the customer is trying to accomplish (3-8 words).',
        },
        confidence: {
          type: Type.STRING,
          enum: ['high', 'needs_clarification', 'unavailable'],
          description:
            'high if retrieved knowledge base information answers cleanly; needs_clarification if more info is needed from customer; unavailable if verified knowledge or live system access is missing.',
        },
        requiresHumanAssistance: {
          type: Type.BOOLEAN,
          description:
            'True when the customer requests a human agent/ticket, when no matching KB policy exists, or when live account/order/billing access is required.',
        },
        humanEscalationReason: {
          type: Type.STRING,
          description:
            'Brief reason why human assistance is needed or recommended, if applicable.',
        },
        empathyApplied: {
          type: Type.BOOLEAN,
          description:
            'True if the customer expressed frustration/urgency and an empathetic acknowledgment was included.',
        },
        collectedDetails: {
          type: Type.OBJECT,
          properties: {
            customerName: { type: Type.STRING },
            customerEmail: { type: Type.STRING },
            orderReference: { type: Type.STRING },
            accountIdentifier: { type: Type.STRING },
            productOrTopic: { type: Type.STRING },
            issueSummary: { type: Type.STRING },
            deviceOrEnvironment: { type: Type.STRING },
            preferredResolution: { type: Type.STRING },
          },
          description:
            'Cumulative non-sensitive facts already provided by the customer across the conversation. Never store passwords, OTPs, or payment numbers.',
        },
        ticketDraft: {
          type: Type.OBJECT,
          properties: {
            readyForHandoff: { type: Type.BOOLEAN },
            suggestedTitle: { type: Type.STRING },
            category: {
              type: Type.STRING,
              enum: VALID_CATEGORIES,
            },
            intent: { type: Type.STRING },
            urgency: {
              type: Type.STRING,
              enum: ['low', 'normal', 'high'],
            },
            missingDetails: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            summaryNotes: { type: Type.STRING },
          },
          required: [
            'readyForHandoff',
            'suggestedTitle',
            'category',
            'intent',
            'urgency',
            'missingDetails',
            'summaryNotes',
          ],
        },
        followUpSuggestions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Up to 3 short, natural next replies the customer might click to continue the conversation.',
        },
      },
      required: [
        'category',
        'intent',
        'confidence',
        'requiresHumanAssistance',
        'empathyApplied',
        'collectedDetails',
        'ticketDraft',
        'followUpSuggestions',
      ],
    },
    ticketAction: {
      type: Type.OBJECT,
      properties: {
        shouldCreateTicket: {
          type: Type.BOOLEAN,
          description:
            'Set true ONLY when no linked ticket exists yet, human support or ticket creation is needed, AND both customerName and a valid customerEmail have been provided.',
        },
        recommendedPriority: {
          type: Type.STRING,
          enum: ['low', 'medium', 'high', 'urgent'],
        },
        ticketSubject: {
          type: Type.STRING,
          description: 'Clear concise ticket subject (5-12 words).',
        },
        ticketDescription: {
          type: Type.STRING,
          description:
            'Complete customer issue description summarizing all relevant details collected in the conversation.',
        },
        solutionFailed: {
          type: Type.BOOLEAN,
          description:
            'True if the customer states that a previously suggested solution or resolution did not work.',
        },
        reopenRequested: {
          type: Type.BOOLEAN,
          description:
            'True if the customer asks to reopen a resolved/closed ticket or says a previously resolved issue came back.',
        },
        specializedEscalationNeeded: {
          type: Type.BOOLEAN,
          description:
            'True if the issue requires specialized human/technical escalation due to complexity, repeated failure, or severity.',
        },
      },
      required: [
        'shouldCreateTicket',
        'recommendedPriority',
        'ticketSubject',
        'ticketDescription',
        'solutionFailed',
        'reopenRequested',
        'specializedEscalationNeeded',
      ],
    },
  },
  required: ['reply', 'analysis', 'ticketAction'],
};

function getGeminiClient() {
  try {
    return createGeminiClient(20_000);
  } catch (err) {
    const classified = classifyGeminiError(err, PRIMARY_GEMINI_MODEL);
    recordGeminiFailure(classified, PRIMARY_GEMINI_MODEL);
    throw new SupportAgentError(
      classified.customerMessage,
      classified.httpStatus,
      classified.code,
    );
  }
}

export class SupportAgentError extends Error {
  statusCode: number;
  code: string;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    statusCode = 500,
    code = 'AGENT_ERROR',
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'SupportAgentError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function normalizeAnalysis(
  raw: Partial<AgentAnalysis> | undefined,
  kbStats: { searched: boolean; matchCount: number },
): AgentAnalysis {
  const category: SupportCategory = VALID_CATEGORIES.includes(
    raw?.category as SupportCategory,
  )
    ? (raw?.category as SupportCategory)
    : 'General Inquiry';

  const confidence =
    raw?.confidence === 'high' ||
    raw?.confidence === 'needs_clarification' ||
    raw?.confidence === 'unavailable'
      ? raw.confidence
      : 'needs_clarification';

  const urgency =
    raw?.ticketDraft?.urgency === 'low' ||
    raw?.ticketDraft?.urgency === 'normal' ||
    raw?.ticketDraft?.urgency === 'high'
      ? raw.ticketDraft.urgency
      : 'normal';

  const draftCategory: SupportCategory = VALID_CATEGORIES.includes(
    raw?.ticketDraft?.category as SupportCategory,
  )
    ? (raw?.ticketDraft?.category as SupportCategory)
    : category;

  return {
    category,
    intent: raw?.intent?.trim() || 'General support inquiry',
    confidence,
    requiresHumanAssistance: Boolean(raw?.requiresHumanAssistance),
    humanEscalationReason: raw?.humanEscalationReason?.trim() || undefined,
    empathyApplied: Boolean(raw?.empathyApplied),
    collectedDetails: {
      customerName: raw?.collectedDetails?.customerName?.trim() || undefined,
      customerEmail: raw?.collectedDetails?.customerEmail?.trim() || undefined,
      orderReference: raw?.collectedDetails?.orderReference?.trim() || undefined,
      accountIdentifier:
        raw?.collectedDetails?.accountIdentifier?.trim() || undefined,
      productOrTopic: raw?.collectedDetails?.productOrTopic?.trim() || undefined,
      issueSummary: raw?.collectedDetails?.issueSummary?.trim() || undefined,
      deviceOrEnvironment:
        raw?.collectedDetails?.deviceOrEnvironment?.trim() || undefined,
      preferredResolution:
        raw?.collectedDetails?.preferredResolution?.trim() || undefined,
    },
    ticketDraft: {
      readyForHandoff: Boolean(raw?.ticketDraft?.readyForHandoff),
      suggestedTitle:
        raw?.ticketDraft?.suggestedTitle?.trim() || `${category} Inquiry`,
      category: draftCategory,
      intent:
        raw?.ticketDraft?.intent?.trim() ||
        raw?.intent?.trim() ||
        'General support inquiry',
      urgency,
      missingDetails: Array.isArray(raw?.ticketDraft?.missingDetails)
        ? raw.ticketDraft.missingDetails
            .map((item) => String(item).trim())
            .filter(Boolean)
            .slice(0, 5)
        : [],
      summaryNotes:
        raw?.ticketDraft?.summaryNotes?.trim() ||
        'Conversation context collected by the support assistant.',
    },
    followUpSuggestions: Array.isArray(raw?.followUpSuggestions)
      ? raw.followUpSuggestions
          .map((item) => String(item).trim())
          .filter(Boolean)
          .slice(0, 3)
      : [],
    knowledgeSearched: kbStats.searched,
    knowledgeMatchCount: kbStats.matchCount,
  };
}

function buildSearchQuery(
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>,
): string {
  const userMessages = messages.filter((m) => m.role === 'user');
  const latest = userMessages[userMessages.length - 1]?.content.trim() ?? '';
  if (latest.split(/\s+/).length >= 4 || userMessages.length <= 1) {
    return latest;
  }
  const previous = userMessages[userMessages.length - 2]?.content.trim() ?? '';
  return `${previous} ${latest}`.trim();
}

function formatPriorityLabel(priority: TicketPriority): string {
  return priority.charAt(0).toUpperCase() + priority.slice(1);
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractMentionedTicketNumber(
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>,
): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const match = messages[i]?.content.match(/\bTKT-\d{4}-[A-Z0-9]+\b/i);
    if (match) {
      return match[0].toUpperCase();
    }
  }
  return undefined;
}

function extractFallbackCustomerDetails(
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>,
): { name?: string; email?: string } {
  const userText = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n');

  const emailMatch = userText.match(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/,
  );
  const email = emailMatch ? emailMatch[0].trim() : undefined;

  let name: string | undefined;
  const nameMatch = userText.match(
    /(?:my name is|name\s*:\s*|i['’]?m\s+)([A-Za-z][A-Za-z'’-]{1,24}(?:\s+[A-Za-z][A-Za-z'’-]{1,24}){0,2})(?=\s*(?:,|and\b|my\b|email\b|$|\.|!))/i,
  );
  if (nameMatch?.[1]) {
    name = nameMatch[1].trim();
  }

  return { name, email };
}

export async function generateConciseIssueSummary(params: {
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>;
  category: string;
  reason?: string;
}): Promise<string> {
  const userMsgs = params.messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content.trim())
    .filter(Boolean);
  const fallback = `Category: ${params.category}. ${params.reason ? `Reason: ${params.reason}. ` : ''}Customer messages: ${userMsgs.slice(-3).join(' | ').slice(0, 320)}`;

  try {
    if (getGeminiApiConfigStatus() !== 'configured') {
      return fallback;
    }
    const ai = createGeminiClient(6000);
    const transcript = params.messages
      .slice(-12)
      .map((m) => `${m.role === 'user' ? 'Customer' : 'Assistant'}: ${m.content}`)
      .join('\n');
    const resp = await ai.models.generateContent({
      model: FALLBACK_GEMINI_MODEL,
      contents: `Summarize this customer support conversation in 2 concise sentences for a human support specialist taking over the case. Include the core problem, customer goal, and any troubleshooting already tried.\n\nCategory: ${params.category}\nEscalation Reason: ${params.reason || 'Customer requested human agent'}\n\nConversation:\n${transcript}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        abortSignal: AbortSignal.timeout(6000),
      },
    });
    const text = (resp.text ?? '').trim();
    return text ? text.slice(0, 800) : fallback;
  } catch {
    return fallback;
  }
}

export async function generateSupportReply(
  messages: Array<Pick<ChatMessage, 'role' | 'content'>>,
  options?: {
    conversationId?: string;
    existingTicketNumber?: string;
  },
): Promise<ChatApiResponse> {
  // Check if conversation is currently under human agent handover; if so, pause AI replies
  if (options?.conversationId) {
    const handoverState = getConversationHandoverState(options.conversationId);
    const activeEscalation = findActiveEscalationByConversation(
      options.conversationId,
    );
    const isUnresolvedEscalation =
      activeEscalation &&
      activeEscalation.status !== 'resolved' &&
      activeEscalation.status !== 'closed';

    if (
      (handoverState.handoverMode === 'human_active' ||
        handoverState.handoverMode === 'waiting_human') &&
      isUnresolvedEscalation
    ) {
      const latestUserMsg =
        messages
          .slice()
          .reverse()
          .find((m) => m.role === 'user')?.content || '';
      const recorded = recordCustomerLiveMessage({
        conversationId: options.conversationId,
        content: latestUserMsg,
        customerName: activeEscalation.customerName,
      });
      const linked = findTicketByIdOrNumber(activeEscalation.ticketId) ?? undefined;
      return {
        reply: '',
        aiPaused: true,
        handoverMode: handoverState.handoverMode,
        escalation: recorded.escalation ?? activeEscalation,
        linkedTicket: linked,
        analysis: {
          category: (activeEscalation.issueCategory as SupportCategory) || 'Human Escalation',
          intent: activeEscalation.issueSubject,
          confidence: 'high',
          requiresHumanAssistance: true,
          humanEscalationReason: activeEscalation.escalationReason,
          empathyApplied: true,
          collectedDetails: {
            customerName: activeEscalation.customerName,
            customerEmail: activeEscalation.customerEmail,
            issueSummary: activeEscalation.aiSummary,
          },
          ticketDraft: {
            readyForHandoff: true,
            suggestedTitle: activeEscalation.issueSubject,
            category: (activeEscalation.issueCategory as SupportCategory) || 'Human Escalation',
            intent: activeEscalation.issueSubject,
            urgency: activeEscalation.priority === 'urgent' || activeEscalation.priority === 'high' ? 'high' : 'normal',
            missingDetails: [],
            summaryNotes: activeEscalation.aiSummary,
          },
          followUpSuggestions: [],
          knowledgeSearched: false,
          knowledgeMatchCount: 0,
        },
      };
    }
  }

  const ai = getGeminiClient();

  let linkedTicket: SupportTicket | null = null;
  if (options?.existingTicketNumber) {
    linkedTicket = findTicketByIdOrNumber(options.existingTicketNumber);
  }
  if (!linkedTicket && options?.conversationId) {
    linkedTicket = findTicketByConversationId(options.conversationId);
  }
  if (!linkedTicket) {
    const mentionedTicket = extractMentionedTicketNumber(messages);
    if (mentionedTicket) {
      linkedTicket = findTicketByIdOrNumber(mentionedTicket);
    }
  }

  const searchQuery = buildSearchQuery(messages);
  const kbSearch = await searchKnowledgeBase(searchQuery, { topK: 5 });
  const knowledgeSection = formatKnowledgeContextForPrompt(kbSearch);
  const ticketSection = formatLinkedTicketContext(linkedTicket);

  const contents = messages.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  const attemptConfigs = [
    {
      model: PRIMARY_GEMINI_MODEL,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 14_000,
    },
    {
      model: FALLBACK_GEMINI_MODEL,
      thinkingLevel: ThinkingLevel.MINIMAL,
      timeoutMs: 14_000,
    },
    {
      model: SECONDARY_FALLBACK_GEMINI_MODEL,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 16_000,
    },
  ];
  let lastClassified: ClassifiedGeminiError | null = null;
  let lastFailedModel: string | undefined;

  for (let i = 0; i < attemptConfigs.length; i++) {
    const attemptConfig = attemptConfigs[i];
    const attempt = i + 1;
    const attemptStartedAt = Date.now();
    try {
      const response = await ai.models.generateContent({
        model: attemptConfig.model,
        contents,
        config: {
          systemInstruction: buildSystemInstruction(
            knowledgeSection,
            ticketSection,
          ),
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          thinkingConfig: {
            thinkingLevel: attemptConfig.thinkingLevel,
          },
          abortSignal: AbortSignal.timeout(attemptConfig.timeoutMs),
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new SupportAgentError(
          'The AI support assistant returned an empty response. Please click Try Again.',
          502,
          'EMPTY_RESPONSE',
        );
      }
      recordGeminiSuccess(attemptConfig.model, Date.now() - attemptStartedAt);

      const parsed = JSON.parse(rawText) as {
        reply?: string;
        analysis?: Partial<AgentAnalysis>;
        ticketAction?: {
          shouldCreateTicket?: boolean;
          recommendedPriority?: TicketPriority;
          ticketSubject?: string;
          ticketDescription?: string;
          solutionFailed?: boolean;
          reopenRequested?: boolean;
          specializedEscalationNeeded?: boolean;
        };
      };

      let reply = parsed.reply?.trim();
      if (!reply) {
        throw new SupportAgentError(
          'The support assistant response could not be formatted. Please try again.',
          500,
          'INVALID_RESPONSE_FORMAT',
        );
      }

      const analysis = normalizeAnalysis(parsed.analysis, {
        searched: true,
        matchCount: kbSearch.results.length,
      });

      const solutionFailed = Boolean(parsed.ticketAction?.solutionFailed);
      const reopenRequested = Boolean(parsed.ticketAction?.reopenRequested);
      const specializedEscalationNeeded = Boolean(
        parsed.ticketAction?.specializedEscalationNeeded,
      );

      let createdTicket: SupportTicket | undefined;

      const fallbackDetails = extractFallbackCustomerDetails(messages);
      if (!analysis.collectedDetails.customerName && fallbackDetails.name) {
        analysis.collectedDetails.customerName = fallbackDetails.name;
      }
      if (
        (!analysis.collectedDetails.customerEmail ||
          !isValidCustomerEmail(analysis.collectedDetails.customerEmail)) &&
        fallbackDetails.email &&
        isValidCustomerEmail(fallbackDetails.email)
      ) {
        analysis.collectedDetails.customerEmail = fallbackDetails.email;
      }

      if (parsed.ticketAction?.shouldCreateTicket && !linkedTicket) {
        const customerName = analysis.collectedDetails.customerName ?? '';
        const customerEmail = analysis.collectedDetails.customerEmail ?? '';

        if (customerName && isValidCustomerEmail(customerEmail)) {
          const subject =
            parsed.ticketAction.ticketSubject?.trim() ||
            analysis.ticketDraft.suggestedTitle ||
            `${analysis.category} Support Request`;

          const description =
            parsed.ticketAction.ticketDescription?.trim() ||
            analysis.collectedDetails.issueSummary ||
            analysis.ticketDraft.summaryNotes ||
            messages
              .filter((m) => m.role === 'user')
              .map((m) => m.content)
              .join('\n');

          const priority: TicketPriority =
            parsed.ticketAction.recommendedPriority ||
            (analysis.ticketDraft.urgency === 'high'
              ? 'high'
              : analysis.ticketDraft.urgency === 'low'
                ? 'low'
                : 'medium');

          const nowIso = new Date().toISOString();
          const transcript: TranscriptEntry[] = [
            ...messages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
            {
              role: 'assistant',
              content: reply,
              timestamp: nowIso,
            },
          ];

          const escReason = specializedEscalationNeeded
            ? analysis.humanEscalationReason ||
              'Specialized technical or human escalation flagged during intake.'
            : solutionFailed
              ? 'Customer reported previous troubleshooting steps did not resolve the issue.'
              : undefined;

          createdTicket = createTicket({
            customerName,
            customerEmail,
            subject,
            category: analysis.category,
            description,
            priority,
            status: 'open',
            source: 'chatbot',
            conversationId: options?.conversationId,
            orderReference: analysis.collectedDetails.orderReference,
            conversationSummary: analysis.ticketDraft.summaryNotes,
            conversationTranscript: transcript,
            escalationRecommended: Boolean(escReason),
            escalationReason: escReason,
          });

          linkedTicket = createdTicket;
          analysis.ticketDraft.readyForHandoff = true;
          analysis.followUpSuggestions = [
            'Check the status of my ticket',
            'Add more details to my issue',
          ];

          reply = `${reply}\n\nYour support ticket has been created and saved.\n- Ticket ID: ${createdTicket.ticketNumber}\n- Status: Open\n- Priority: ${formatPriorityLabel(createdTicket.priority)}\n- Contact: ${createdTicket.customerName} (${createdTicket.customerEmail})`;
        } else if (!customerName || !isValidCustomerEmail(customerEmail)) {
          reply = `${reply}\n\nTo save your support ticket, please share your full name and a valid email address.`;
        }
      } else if (linkedTicket) {
        const wasResolvedOrClosed =
          linkedTicket.status === 'resolved' ||
          linkedTicket.status === 'closed';
        const nowIso = new Date().toISOString();
        const transcript: TranscriptEntry[] = [
          ...messages.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          {
            role: 'assistant',
            content: reply,
            timestamp: nowIso,
          },
        ];

        const escReason = solutionFailed
          ? 'Customer reported that the previous solution did not resolve the issue.'
          : specializedEscalationNeeded
            ? analysis.humanEscalationReason ||
              'Issue requires specialized human assistance.'
            : undefined;

        const refreshed = syncTicketTranscriptAndReply({
          ticketId: linkedTicket.id,
          transcript,
          conversationSummary: analysis.ticketDraft.summaryNotes,
          solutionFailed,
          reopenIfClosed: reopenRequested || solutionFailed,
          escalationReason: escReason,
        });

        if (refreshed) {
          linkedTicket = refreshed;
          if (
            wasResolvedOrClosed &&
            linkedTicket.status === 'open' &&
            !reply.includes(linkedTicket.ticketNumber)
          ) {
            reply = `${reply}\n\nYour existing ticket ${linkedTicket.ticketNumber} has been reopened and updated for our support team.`;
          }
        }
      }

      if (options?.conversationId) {
        const existingMsgs = listConversationMessages(options.conversationId);
        if (existingMsgs.length > 0) {
          const latestUser = messages
            .slice()
            .reverse()
            .find((m) => m.role === 'user')?.content;
          if (latestUser) {
            appendConversationMessage({
              conversationId: options.conversationId,
              ticketId: linkedTicket?.id,
              senderType: 'customer',
              senderName:
                analysis.collectedDetails.customerName ||
                linkedTicket?.customerName ||
                'Customer',
              content: latestUser,
            });
          }
          appendConversationMessage({
            conversationId: options.conversationId,
            ticketId: linkedTicket?.id,
            senderType: 'ai',
            senderName: 'Clara AI',
            content: reply,
          });
        }
      }

      return {
        reply,
        analysis,
        createdTicket,
        linkedTicket: linkedTicket ?? undefined,
        handoverMode: options?.conversationId
          ? getConversationHandoverState(options.conversationId).handoverMode
          : 'ai',
        aiPaused: false,
      };
    } catch (error: unknown) {
      if (error instanceof SupportAgentError) {
        throw error;
      }

      const classified = classifyGeminiError(error, attemptConfig.model);
      lastClassified = classified;
      lastFailedModel = attemptConfig.model;
      recordGeminiFailure(classified, attemptConfig.model);

      console.warn(
        `[supportAgent] attempt ${attempt}/${attemptConfigs.length} (${attemptConfig.model}) failed [${classified.code} / status=${classified.upstreamStatus ?? classified.httpStatus}]:`,
        classified.diagnosticMessage,
      );

      // Do not retry non-retryable client/config/auth/not-found errors
      if (!classified.retryable) {
        throw new SupportAgentError(
          classified.customerMessage,
          classified.httpStatus,
          classified.code,
        );
      }

      if (attempt < attemptConfigs.length) {
        const expDelay = Math.min(800 * Math.pow(2, i), 5000);
        const jitter = Math.floor(Math.random() * 250);
        const delayMs = classified.retryAfterMs
          ? Math.max(classified.retryAfterMs, expDelay)
          : expDelay + jitter;
        await sleep(Math.min(delayMs, 6000));
      }
    }
  }

  if (lastClassified) {
    const retryAfterSeconds = lastClassified.retryAfterMs
      ? Math.ceil(lastClassified.retryAfterMs / 1000)
      : lastClassified.category === 'rate_limit'
        ? 5
        : undefined;
    throw new SupportAgentError(
      lastClassified.customerMessage,
      lastClassified.httpStatus,
      lastClassified.code,
      retryAfterSeconds,
    );
  }

  throw new SupportAgentError(
    'Unable to reach the AI support service right now. Please click Try Again in a moment.',
    503,
    'UPSTREAM_ERROR',
  );
}
