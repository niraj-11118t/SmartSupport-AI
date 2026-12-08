export type SupportCategory =
  | 'Order Tracking'
  | 'Account Assistance'
  | 'Refunds & Returns'
  | 'Technical Support'
  | 'Human Escalation'
  | 'Product & Service Info'
  | 'General Inquiry'
  | 'Out of Scope';

export type ConfidenceLevel = 'high' | 'needs_clarification' | 'unavailable';

export type UrgencyLevel = 'low' | 'normal' | 'high';

export type TicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_customer'
  | 'resolved'
  | 'closed';

export type EscalationStatus = 'none' | 'recommended' | 'escalated';

export interface TranscriptEntry {
  role: 'user' | 'assistant';
  content: string;
  timestamp?: string;
}

export interface SupportTicket {
  id: string;
  ticketNumber: string;
  conversationId?: string;
  customerName: string;
  customerEmail: string;
  subject: string;
  category: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  source: 'chatbot' | 'admin';
  orderReference?: string;
  conversationSummary?: string;
  assignedAgent?: string;
  assignedAgentId?: string;
  isEscalated: boolean;
  escalationStatus: EscalationStatus;
  escalationReason?: string;
  reopenedCount: number;
  reopenedAt?: string;
  solutionFailedReported: boolean;
  resolvedAt?: string;
  lastCustomerReplyAt?: string;
  conversationTranscript: TranscriptEntry[];
  noteCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TicketNote {
  id: string;
  ticketId: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface TicketMetrics {
  totalTickets: number;
  openTickets: number;
  inProgressTickets: number;
  waitingCustomerTickets: number;
  resolvedTickets: number;
  closedTickets: number;
  highPriorityTickets: number;
}

export interface TicketOverviewResponse {
  metrics: TicketMetrics;
  tickets: SupportTicket[];
}

export type AgingBucketId = 'lt_24h' | '1_2_days' | '3_5_days' | '6_7_days' | 'gt_7_days';

export interface ResolutionTargets {
  urgent: number;
  high: number;
  medium: number;
  low: number;
  updatedAt?: string;
}

export type FollowUpStatus = 'pending' | 'completed' | 'cancelled';

export interface TicketFollowUp {
  id: string;
  ticketId: string;
  ticketNumber?: string;
  ticketSubject?: string;
  customerName?: string;
  scheduledFor: string;
  status: FollowUpStatus;
  note: string;
  createdBy: string;
  completedAt?: string;
  createdAt: string;
  isDue?: boolean;
}

export interface TicketFollowUpMessage {
  id: string;
  ticketId: string;
  recipientEmail: string;
  subject: string;
  body: string;
  deliveryStatus: 'draft' | 'sent';
  createdBy: string;
  createdAt: string;
}

export interface TicketStatusHistoryEntry {
  id: string;
  ticketId: string;
  previousStatus?: string;
  newStatus: string;
  changedBy: string;
  reason?: string;
  createdAt: string;
}

export interface TicketEscalationRecord {
  id: string;
  ticketId: string;
  actionType: 'recommended' | 'approved' | 'manual';
  reason: string;
  triggeredBy: string;
  approvedBy?: string;
  createdAt: string;
}

export type AdminNotificationType =
  | 'urgent_ticket'
  | 'overdue'
  | 'customer_reply'
  | 'reopened'
  | 'followup_due'
  | 'escalation_recommended'
  | 'extended_unresolved'
  | 'escalation_waiting'
  | 'escalation_assigned';

export interface AdminNotification {
  id: string;
  ticketId?: string;
  ticketNumber?: string;
  notificationType: AdminNotificationType;
  title: string;
  description: string;
  isRead: boolean;
  createdAt: string;
}

export interface UnresolvedIssueItem extends SupportTicket {
  targetHours: number;
  expectedResolutionDate: string;
  elapsedMs: number;
  overdueMs: number;
  isOverdue: boolean;
  daysUnresolved: number;
  agingBucket: AgingBucketId;
  nextFollowUpAt?: string;
  pendingFollowUpCount: number;
  escalationRecommendedReason?: string;
}

export interface UnresolvedIssuesMetrics {
  totalUnresolved: number;
  openIssues: number;
  inProgressIssues: number;
  pendingIssues: number;
  escalatedIssues: number;
  overdueIssues: number;
  escalationRecommendedCount: number;
  dueFollowUpsCount: number;
}

export interface ChartCountItem {
  key: string;
  label: string;
  count: number;
}

export interface UnresolvedIssuesCharts {
  byAge: ChartCountItem[];
  byPriority: ChartCountItem[];
  byCategory: ChartCountItem[];
  byStatus: ChartCountItem[];
}

export interface UnresolvedOverviewResponse {
  metrics: UnresolvedIssuesMetrics;
  issues: UnresolvedIssueItem[];
  overdueIssues: UnresolvedIssueItem[];
  escalationAlerts: UnresolvedIssueItem[];
  followUps: TicketFollowUp[];
  targets: ResolutionTargets;
  charts: UnresolvedIssuesCharts;
  unreadNotificationsCount: number;
  emailServiceConfigured: boolean;
}

export interface FullTicketDetailResponse {
  ticket: SupportTicket;
  monitoring: {
    isUnresolved: boolean;
    targetHours: number;
    expectedResolutionDate: string;
    elapsedMs: number;
    overdueMs: number;
    isOverdue: boolean;
    daysUnresolved: number;
  };
  notes: TicketNote[];
  followUps: TicketFollowUp[];
  followUpMessages: TicketFollowUpMessage[];
  statusHistory: TicketStatusHistoryEntry[];
  escalationHistory: TicketEscalationRecord[];
  emailServiceConfigured: boolean;
}

export interface CollectedCustomerDetails {
  customerName?: string;
  customerEmail?: string;
  orderReference?: string;
  accountIdentifier?: string;
  productOrTopic?: string;
  issueSummary?: string;
  deviceOrEnvironment?: string;
  preferredResolution?: string;
}

export interface TicketReadinessDraft {
  readyForHandoff: boolean;
  suggestedTitle: string;
  category: SupportCategory;
  intent: string;
  urgency: UrgencyLevel;
  missingDetails: string[];
  summaryNotes: string;
}

export interface AgentAnalysis {
  category: SupportCategory;
  intent: string;
  confidence: ConfidenceLevel;
  requiresHumanAssistance: boolean;
  humanEscalationReason?: string;
  empathyApplied: boolean;
  collectedDetails: CollectedCustomerDetails;
  ticketDraft: TicketReadinessDraft;
  followUpSuggestions: string[];
  knowledgeSearched?: boolean;
  knowledgeMatchCount?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  senderType?: ConversationSenderType;
  senderName?: string;
  analysis?: AgentAnalysis;
  createdTicket?: SupportTicket;
  isError?: boolean;
}

export interface ConversationSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  latestAnalysis?: AgentAnalysis;
  ticketNumber?: string;
  ticketId?: string;
  escalationId?: string;
  escalationNumber?: string;
  handoverMode?: HandoverMode;
  assignedAgentName?: string;
}

export interface ChatApiRequest {
  conversationId?: string;
  existingTicketNumber?: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
  }>;
}

export interface ChatApiResponse {
  reply: string;
  analysis: AgentAnalysis;
  createdTicket?: SupportTicket;
  linkedTicket?: SupportTicket;
  escalation?: EscalationRecord;
  handoverMode?: HandoverMode;
  aiPaused?: boolean;
}

export type KnowledgeDocumentStatus = 'processing' | 'processed' | 'failed';
export type KnowledgeFileType = 'pdf' | 'docx' | 'txt' | 'csv';

export interface KnowledgeCategoryItem {
  id: string;
  name: string;
  isPredefined: boolean;
  createdAt: string;
  documentCount: number;
  articleCount: number;
}

export interface KnowledgeDocumentSummary {
  id: string;
  filename: string;
  fileType: KnowledgeFileType;
  fileSize: number;
  category: string;
  status: KnowledgeDocumentStatus;
  errorMessage?: string;
  chunkCount: number;
  textLength: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeDocumentDetail extends KnowledgeDocumentSummary {
  extractedText: string;
}

export interface KnowledgeArticle {
  id: string;
  title: string;
  category: string;
  content: string;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeBaseMetrics {
  totalDocuments: number;
  totalArticles: number;
  totalCategories: number;
  processedDocuments: number;
  failedDocuments: number;
}

export interface KnowledgeBaseOverview {
  metrics: KnowledgeBaseMetrics;
  categories: KnowledgeCategoryItem[];
  documents: KnowledgeDocumentSummary[];
  articles: KnowledgeArticle[];
}

export interface KnowledgeSearchResult {
  chunkId: string;
  sourceType: 'document' | 'article';
  sourceId: string;
  sourceTitle: string;
  category: string;
  content: string;
  score: number;
}

// --- Part 5: Human Agent Escalation, Live Support Handover & Performance ---

export type WorkspaceRole = 'admin' | 'agent' | 'customer';

export type AgentAvailability = 'available' | 'busy' | 'offline';

export type AgentRole =
  | 'Support Agent'
  | 'Senior Support Specialist'
  | 'Support Team Lead'
  | 'Administrator';

export type HandoverMode = 'ai' | 'waiting_human' | 'human_active';

export type ConversationSenderType = 'customer' | 'ai' | 'agent' | 'system';

export type EscalationQueueStatus =
  | 'waiting_for_agent'
  | 'assigned'
  | 'in_progress'
  | 'waiting_customer'
  | 'resolved'
  | 'closed';

export interface SupportAgent {
  id: string;
  agentCode: string;
  name: string;
  email: string;
  department: string;
  role: AgentRole;
  availability: AgentAvailability;
  isActive: boolean;
  maxWorkload: number;
  activeTicketCount: number;
  activeEscalationCount: number;
  createdAt: string;
  updatedAt: string;
  assignedTickets?: Array<{
    id: string;
    ticketNumber: string;
    subject: string;
    priority: TicketPriority;
    status: TicketStatus;
    updatedAt: string;
  }>;
}

export interface KbReferenceSnippet {
  title: string;
  category: string;
  excerpt: string;
}

export interface EscalationRecord {
  id: string;
  escalationNumber: string;
  ticketId: string;
  ticketNumber: string;
  conversationId: string;
  customerName: string;
  customerEmail: string;
  issueSubject: string;
  issueCategory: string;
  department: string;
  priority: TicketPriority;
  escalationReason: string;
  aiSummary: string;
  troubleshootingSteps: string[];
  kbReferences: KbReferenceSnippet[];
  originalAiTranscript: TranscriptEntry[];
  status: EscalationQueueStatus;
  handoverMode: HandoverMode;
  assignedAgentId?: string;
  assignedAgentName?: string;
  assignedAt?: string;
  takenOverAt?: string;
  firstAgentResponseAt?: string;
  resolutionDetails?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  closedAt?: string;
  createdAt: string;
  updatedAt: string;
  ticketStatus?: TicketStatus;
  orderReference?: string;
}

export interface EscalationTimelineEvent {
  id: string;
  escalationId: string;
  ticketId: string;
  eventType: string;
  actorType: 'customer' | 'ai' | 'agent' | 'admin' | 'system';
  actorName: string;
  previousValue?: string;
  newValue?: string;
  details?: string;
  createdAt: string;
}

export interface ConversationMessageRecord {
  id: string;
  conversationId: string;
  ticketId?: string;
  escalationId?: string;
  senderType: ConversationSenderType;
  senderId?: string;
  senderName: string;
  content: string;
  createdAt: string;
}

export interface CustomerEscalationResponse {
  escalation: EscalationRecord;
  ticket: SupportTicket;
  assignedAgent?: {
    id: string;
    name: string;
    department: string;
    availability: AgentAvailability;
  } | null;
  handoverMode: HandoverMode;
  customerMessage: ConversationMessageRecord;
  assignmentMessage?: ConversationMessageRecord;
}

export interface EscalationDetailResponse {
  escalation: EscalationRecord;
  ticket: SupportTicket;
  messages: ConversationMessageRecord[];
  notes: TicketNote[];
  timeline: EscalationTimelineEvent[];
  assignedAgent?: SupportAgent | null;
}

export interface EscalationQueueOverview {
  metrics: {
    total: number;
    waitingForAgent: number;
    assigned: number;
    inProgress: number;
    waitingCustomer: number;
    resolved: number;
    closed: number;
  };
  escalations: EscalationRecord[];
  agents: SupportAgent[];
  departments: string[];
}

export interface AgentPerformanceRow {
  agentId: string;
  agentCode: string;
  agentName: string;
  email: string;
  department: string;
  role: AgentRole;
  availability: AgentAvailability;
  isActive: boolean;
  totalAssignedTickets: number;
  activeTickets: number;
  resolvedTickets: number;
  avgResolutionMinutes: number | null;
  pendingEscalations: number;
  avgFirstResponseMinutes: number | null;
  totalAgentResponses: number;
}

export interface AgentPerformanceOverview {
  summary: {
    totalAssignedTickets: number;
    activeTickets: number;
    resolvedTickets: number;
    avgResolutionMinutes: number | null;
    pendingEscalations: number;
    avgFirstResponseMinutes: number | null;
  };
  agents: AgentPerformanceRow[];
}

export interface WorkspaceSessionContext {
  token: string;
  role: WorkspaceRole;
  agentId?: string;
  agentName?: string;
  agentCode?: string;
  conversationIds: string[];
}

export interface GeminiHealthErrorInfo {
  timestamp: string;
  httpStatus: number | null;
  code: string;
  category: string;
  message: string;
  model?: string;
  retryable: boolean;
}

export interface GeminiHealthReport {
  backendStatus: 'connected';
  geminiStatus: 'connected' | 'degraded' | 'error' | 'unconfigured' | 'untested';
  apiConfigStatus: 'configured' | 'missing' | 'placeholder';
  configuredModel: string;
  fallbackModel: string;
  embeddingModel: string;
  lastSuccessfulRequestAt: string | null;
  lastSuccessfulModel: string | null;
  lastLatencyMs: number | null;
  lastError: GeminiHealthErrorInfo | null;
  stats: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
  };
  checkedAt: string;
}

export interface GeminiConnectivityTestResult {
  ok: boolean;
  prompt: string;
  model: string;
  latencyMs: number;
  responseText?: string;
  httpStatus: number;
  errorCode?: string;
  errorMessage?: string;
  health: GeminiHealthReport;
}



