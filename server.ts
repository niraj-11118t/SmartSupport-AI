import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import {
  AGENT_DEPARTMENTS,
  createAgent,
  findBestAvailableAgent,
  getAgentById,
  getAgentPerformance,
  listAgents,
  updateAgent,
} from './src/server/agentService.ts';
import {
  canCustomerAccessConversation,
  getAuthContext,
  requireRole,
  resolveRequestAuth,
  signSessionToken,
  verifySessionToken,
  type RequestAuthContext,
} from './src/server/authContext.ts';
import {
  detectAllowedFileType,
  extractReadableTextFromBuffer,
  MAX_DOCUMENT_SIZE_BYTES,
  sanitizeFilename,
  splitTextIntoChunks,
} from './src/server/documentProcessor.ts';
import {
  assignEscalationAgent,
  createCustomerEscalationRequest,
  findActiveEscalationByConversation,
  findEscalationByIdOrNumber,
  getConversationHandoverState,
  getEscalationDetail,
  listConversationMessages,
  listEscalations,
  recordCustomerLiveMessage,
  registerRealtimeBroadcaster,
  returnEscalationToAiMode,
  sendHumanAgentReply,
  takeOverEscalation,
  updateEscalationStatus,
} from './src/server/escalationService.ts';
import {
  createCategory,
  deleteArticle,
  deleteCategory,
  deleteDocument,
  ensureCategoryExists,
  getDocumentDetail,
  getKnowledgeBaseOverview,
  getKnowledgeDb,
  insertArticleRecord,
  insertDocumentRecord,
  listCategories,
  replaceSourceChunks,
  updateArticleRecord,
} from './src/server/kbDatabase.ts';
import {
  getGeminiHealthReport,
  PRIMARY_GEMINI_MODEL,
  runLiveGeminiConnectivityTest,
} from './src/server/geminiHealth.ts';
import { embedTexts, searchKnowledgeBase } from './src/server/kbSearch.ts';
import {
  generateConciseIssueSummary,
  generateSupportReply,
  SupportAgentError,
} from './src/server/supportAgent.ts';
import {
  addTicketNote,
  createTicket,
  deleteTicket,
  findTicketByIdOrNumber,
  listTickets,
  updateTicket,
} from './src/server/ticketDatabase.ts';
import {
  escalateTicket,
  getFullTicketDetail,
  getResolutionTargets,
  getUnresolvedOverview,
  listFollowUps,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveFollowUpMessage,
  scheduleFollowUp,
  updateFollowUpStatus,
  updateResolutionTargets,
} from './src/server/unresolvedMonitor.ts';
import type {
  AgentAvailability,
  AgentRole,
  ChatApiRequest,
  EscalationQueueStatus,
  FollowUpStatus,
  TicketPriority,
  TicketStatus,
  TranscriptEntry,
  WorkspaceRole,
} from './src/types/support.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_DOCUMENT_SIZE_BYTES,
    files: 1,
  },
});

async function startServer() {
  // Initialize SQLite knowledge base schema and predefined categories on startup
  getKnowledgeDb();

  const app = express();
  app.set('trust proxy', 1);

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
    const appUrl = process.env.APP_URL;
    let isAllowedOrigin = false;
    if (origin) {
      try {
        const parsedOrigin = new URL(origin);
        const appHost = appUrl ? new URL(appUrl).host : null;
        if (
          parsedOrigin.hostname === 'localhost' ||
          parsedOrigin.hostname === '127.0.0.1' ||
          (hostHeader && parsedOrigin.host === hostHeader) ||
          (appHost && parsedOrigin.host === appHost)
        ) {
          isAllowedOrigin = true;
        }
      } catch {
        isAllowedOrigin = false;
      }
    }

    if (origin && isAllowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With',
    );
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const report = getGeminiHealthReport();
    res.json({
      ok: true,
      backendStatus: report.backendStatus,
      geminiStatus: report.geminiStatus,
      apiConfigStatus: report.apiConfigStatus,
      configuredModel: report.configuredModel,
      checkedAt: report.checkedAt,
    });
  });

  app.get('/api/health/gemini', requireRole(['admin']), (_req, res) => {
    res.json(getGeminiHealthReport());
  });

  app.post('/api/health/gemini/test', requireRole(['admin']), async (req, res) => {
    try {
      const requestedModel =
        typeof req.body?.model === 'string' && req.body.model.trim()
          ? req.body.model.trim()
          : PRIMARY_GEMINI_MODEL;
      const result = await runLiveGeminiConnectivityTest(requestedModel);
      res.status(result.ok ? 200 : result.httpStatus >= 400 ? result.httpStatus : 502).json(result);
    } catch (error) {
      console.error('Error running Gemini connectivity test:', error);
      res.status(500).json({
        ok: false,
        errorMessage: 'Unexpected error running Gemini connectivity test.',
        health: getGeminiHealthReport(),
      });
    }
  });

  // --- Part 5: Role-Based Workspace Session & Agent Directory ---
  app.get('/api/agents/directory', (_req, res) => {
    try {
      const agents = listAgents({ includeInactive: false }).map((a) => ({
        id: a.id,
        agentCode: a.agentCode,
        name: a.name,
        department: a.department,
        role: a.role,
        availability: a.availability,
        isActive: a.isActive,
      }));
      res.json({ agents, departments: AGENT_DEPARTMENTS });
    } catch (error) {
      console.error('Error loading agent directory:', error);
      res.status(500).json({ error: 'Unable to load agent directory.' });
    }
  });

  app.post('/api/auth/session', (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const requestedRole = body?.role;
      const role: WorkspaceRole =
        requestedRole === 'agent' || requestedRole === 'customer'
          ? requestedRole
          : 'admin';

      const conversationIds = Array.isArray(body?.conversationIds)
        ? body.conversationIds
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => c.trim())
            .slice(0, 50)
        : [];

      if (role === 'agent') {
        const agentIdRaw =
          typeof body?.agentId === 'string' ? body.agentId.trim() : '';
        if (!agentIdRaw) {
          res.status(400).json({
            error: 'Please select a support agent profile to enter Agent view.',
          });
          return;
        }
        const agent = getAgentById(agentIdRaw);
        if (!agent || !agent.isActive) {
          res.status(404).json({
            error: 'Selected support agent is inactive or not found.',
          });
          return;
        }
        const token = signSessionToken({
          role: 'agent',
          agentId: agent.id,
          agentName: agent.name,
          conversationIds,
        });
        res.json({
          token,
          role: 'agent',
          agentId: agent.id,
          agentName: agent.name,
          agentCode: agent.agentCode,
          conversationIds,
        });
        return;
      }

      const token = signSessionToken({
        role,
        conversationIds,
      });
      res.json({
        token,
        role,
        conversationIds,
      });
    } catch (error) {
      console.error('Error creating workspace session:', error);
      res.status(500).json({ error: 'Unable to create workspace session.' });
    }
  });

  app.post('/api/auth/register-conversation', (req, res) => {
    try {
      const existingAuth = resolveRequestAuth(req);
      const conversationId =
        typeof req.body?.conversationId === 'string'
          ? req.body.conversationId.trim()
          : '';
      if (!conversationId) {
        res.status(400).json({ error: 'conversationId is required.' });
        return;
      }
      const role: WorkspaceRole = existingAuth?.role || 'customer';
      const nextIds = Array.from(
        new Set([...(existingAuth?.conversationIds || []), conversationId]),
      ).slice(-50);
      const token = signSessionToken({
        role,
        agentId: existingAuth?.agentId,
        agentName: existingAuth?.agentName,
        conversationIds: nextIds,
      });
      res.json({ token, role, conversationIds: nextIds });
    } catch (error) {
      console.error('Error registering conversation:', error);
      res.status(500).json({ error: 'Unable to register conversation.' });
    }
  });

  // --- Part 1 & 2: AI Support Chat Endpoint (with automatic KB RAG) ---
  app.post('/api/chat', async (req, res) => {
    try {
      const body = req.body as Partial<ChatApiRequest> | undefined;
      if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
        res.status(400).json({
          error: 'Please provide at least one message in the conversation.',
        });
        return;
      }

      const sanitizedMessages = body.messages
        .slice(-30)
        .filter(
          (m) =>
            m &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0,
        )
        .map((m) => ({
          role: m.role,
          content: m.content.trim().slice(0, 4000),
        }));

      if (
        sanitizedMessages.length === 0 ||
        sanitizedMessages[sanitizedMessages.length - 1].role !== 'user'
      ) {
        res.status(400).json({
          error: 'The latest message must be a non-empty customer message.',
        });
        return;
      }

      const result = await generateSupportReply(sanitizedMessages, {
        conversationId:
          typeof body.conversationId === 'string'
            ? body.conversationId.trim()
            : undefined,
        existingTicketNumber:
          typeof body.existingTicketNumber === 'string'
            ? body.existingTicketNumber.trim()
            : undefined,
      });
      res.json(result);
    } catch (error: unknown) {
      if (error instanceof SupportAgentError) {
        if (error.retryAfterSeconds && error.retryAfterSeconds > 0) {
          res.setHeader('Retry-After', String(error.retryAfterSeconds));
        }
        res.status(error.statusCode).json({
          error: error.message,
          code: error.code,
          retryAfterSeconds: error.retryAfterSeconds,
        });
        return;
      }

      console.error('Unexpected /api/chat error:', error);
      res.status(500).json({
        error:
          'We ran into an unexpected problem while generating a reply. Please try again.',
      });
    }
  });

  // --- Part 2: Knowledge Base Overview & Categories ---
  app.get('/api/kb/overview', (_req, res) => {
    try {
      res.json(getKnowledgeBaseOverview());
    } catch (error) {
      console.error('Error loading KB overview:', error);
      res.status(500).json({ error: 'Unable to load Knowledge Base overview.' });
    }
  });

  app.get('/api/kb/categories', (_req, res) => {
    try {
      res.json({ categories: listCategories() });
    } catch (error) {
      console.error('Error listing categories:', error);
      res.status(500).json({ error: 'Unable to list categories.' });
    }
  });

  app.post('/api/kb/categories', requireRole(['admin']), (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const category = createCategory(name);
      res.status(201).json({ category });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to create category.';
      res.status(400).json({ error: message });
    }
  });

  app.delete('/api/kb/categories/:id', requireRole(['admin']), (req, res) => {
    try {
      deleteCategory(req.params.id);
      res.json({ ok: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to delete category.';
      res.status(400).json({ error: message });
    }
  });

  // --- Part 2: Document Upload, Extraction, Viewing & Deletion ---
  app.post('/api/kb/documents/upload', requireRole(['admin']), (req, res) => {
    upload.single('file')(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        if (
          uploadErr instanceof multer.MulterError &&
          uploadErr.code === 'LIMIT_FILE_SIZE'
        ) {
          res.status(400).json({
            error: 'File is too large. Maximum allowed file size is 10 MB.',
          });
          return;
        }
        res.status(400).json({
          error:
            uploadErr instanceof Error
              ? uploadErr.message
              : 'File upload failed.',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a document file to upload.' });
        return;
      }

      const safeFilename = sanitizeFilename(file.originalname);
      const detectedType = detectAllowedFileType(safeFilename, file.mimetype);
      const rawCategory =
        typeof req.body?.category === 'string'
          ? req.body.category
          : 'General Information';

      if (!detectedType) {
        res.status(400).json({
          error:
            'Unsupported file format. Please upload a PDF, DOCX, TXT, or CSV file.',
        });
        return;
      }

      let categoryName = 'General Information';
      try {
        categoryName = ensureCategoryExists(rawCategory);
      } catch {
        categoryName = 'General Information';
      }

      try {
        const extractedText = await extractReadableTextFromBuffer(
          file.buffer,
          detectedType,
        );
        const chunks = splitTextIntoChunks(extractedText);
        if (chunks.length === 0) {
          throw new Error(
            'No readable text sections could be extracted from this file.',
          );
        }

        const embeddings = await embedTexts(chunks);
        const docRecord = insertDocumentRecord({
          filename: safeFilename,
          fileType: detectedType,
          fileSize: file.size,
          category: categoryName,
          status: 'processed',
          extractedText,
          chunkCount: chunks.length,
        });

        replaceSourceChunks({
          sourceType: 'document',
          sourceId: docRecord.id,
          sourceTitle: docRecord.filename,
          category: docRecord.category,
          chunks: chunks.map((content, idx) => ({
            content,
            embedding: embeddings[idx] ?? null,
          })),
        });

        res.status(201).json({ document: docRecord });
      } catch (processingError: unknown) {
        const reason =
          processingError instanceof Error
            ? processingError.message
            : 'Document processing failed.';

        const failedRecord = insertDocumentRecord({
          filename: safeFilename,
          fileType: detectedType,
          fileSize: file.size,
          category: categoryName,
          status: 'failed',
          errorMessage: reason,
          extractedText: '',
          chunkCount: 0,
        });

        res.status(422).json({
          error: reason,
          document: failedRecord,
        });
      }
    });
  });

  app.get('/api/kb/documents/:id', (req, res) => {
    try {
      const detail = getDocumentDetail(req.params.id);
      if (!detail) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      res.json({ document: detail });
    } catch (error) {
      console.error('Error loading document detail:', error);
      res.status(500).json({ error: 'Unable to load document details.' });
    }
  });

  app.delete('/api/kb/documents/:id', requireRole(['admin']), (req, res) => {
    try {
      const deleted = deleteDocument(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Document not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting document:', error);
      res.status(500).json({ error: 'Unable to delete document.' });
    }
  });

  // --- Part 2: Knowledge Articles CRUD ---
  app.post('/api/kb/articles', requireRole(['admin']), async (req, res) => {
    try {
      const title =
        typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const content =
        typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const rawCategory =
        typeof req.body?.category === 'string'
          ? req.body.category
          : 'General Information';

      if (!title || title.length > 180) {
        res.status(400).json({
          error: 'Article title is required and must be under 180 characters.',
        });
        return;
      }
      if (!content || content.length < 10) {
        res.status(400).json({
          error: 'Article content must be at least 10 characters.',
        });
        return;
      }

      const categoryName = ensureCategoryExists(rawCategory);
      const textForChunks = `${title}\n\n${content}`;
      const chunks = splitTextIntoChunks(textForChunks);
      const embeddings = await embedTexts(chunks);

      const article = insertArticleRecord({
        title,
        category: categoryName,
        content,
        chunkCount: chunks.length,
      });

      replaceSourceChunks({
        sourceType: 'article',
        sourceId: article.id,
        sourceTitle: article.title,
        category: article.category,
        chunks: chunks.map((chunkText, idx) => ({
          content: chunkText,
          embedding: embeddings[idx] ?? null,
        })),
      });

      res.status(201).json({ article });
    } catch (error) {
      console.error('Error creating article:', error);
      res.status(500).json({ error: 'Unable to save knowledge article.' });
    }
  });

  app.put('/api/kb/articles/:id', requireRole(['admin']), async (req, res) => {
    try {
      const title =
        typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const content =
        typeof req.body?.content === 'string' ? req.body.content.trim() : '';
      const rawCategory =
        typeof req.body?.category === 'string'
          ? req.body.category
          : 'General Information';

      if (!title || title.length > 180) {
        res.status(400).json({
          error: 'Article title is required and must be under 180 characters.',
        });
        return;
      }
      if (!content || content.length < 10) {
        res.status(400).json({
          error: 'Article content must be at least 10 characters.',
        });
        return;
      }

      const categoryName = ensureCategoryExists(rawCategory);
      const textForChunks = `${title}\n\n${content}`;
      const chunks = splitTextIntoChunks(textForChunks);
      const embeddings = await embedTexts(chunks);

      const updated = updateArticleRecord({
        id: req.params.id,
        title,
        category: categoryName,
        content,
        chunkCount: chunks.length,
      });

      if (!updated) {
        res.status(404).json({ error: 'Knowledge article not found.' });
        return;
      }

      replaceSourceChunks({
        sourceType: 'article',
        sourceId: updated.id,
        sourceTitle: updated.title,
        category: updated.category,
        chunks: chunks.map((chunkText, idx) => ({
          content: chunkText,
          embedding: embeddings[idx] ?? null,
        })),
      });

      res.json({ article: updated });
    } catch (error) {
      console.error('Error updating article:', error);
      res.status(500).json({ error: 'Unable to update knowledge article.' });
    }
  });

  app.delete('/api/kb/articles/:id', requireRole(['admin']), (req, res) => {
    try {
      const deleted = deleteArticle(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Knowledge article not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting article:', error);
      res.status(500).json({ error: 'Unable to delete knowledge article.' });
    }
  });

  // --- Part 2: Admin Semantic Knowledge Search Endpoint ---
  app.post('/api/kb/search', async (req, res) => {
    try {
      const query =
        typeof req.body?.query === 'string' ? req.body.query.trim() : '';
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim()
          : undefined;

      if (!query) {
        res.status(400).json({ error: 'Please enter a search query.' });
        return;
      }

      const searchResult = await searchKnowledgeBase(query, {
        category,
        topK: 8,
        includeWeakMatches: true,
      });

      res.json(searchResult);
    } catch (error) {
      console.error('Error searching knowledge base:', error);
      res.status(500).json({ error: 'Knowledge base search failed.' });
    }
  });

  // --- Part 3: Support Ticket Management API (RBAC Protected) ---
  app.get('/api/tickets', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const auth = getAuthContext(req)!;
      const search =
        typeof req.query.search === 'string' ? req.query.search : undefined;
      const status =
        typeof req.query.status === 'string' ? req.query.status : undefined;
      const priority =
        typeof req.query.priority === 'string' ? req.query.priority : undefined;
      const category =
        typeof req.query.category === 'string' ? req.query.category : undefined;

      const overview = listTickets({ search, status, priority, category });
      if (auth.role === 'agent') {
        const scopedTickets = overview.tickets.filter(
          (t) =>
            t.assignedAgentId === auth.agentId ||
            (!t.assignedAgentId &&
              Boolean(auth.agentName) &&
              t.assignedAgent?.toLowerCase() === auth.agentName?.toLowerCase()),
        );
        res.json({
          metrics: {
            totalTickets: scopedTickets.length,
            openTickets: scopedTickets.filter((t) => t.status === 'open').length,
            inProgressTickets: scopedTickets.filter(
              (t) => t.status === 'in_progress',
            ).length,
            waitingCustomerTickets: scopedTickets.filter(
              (t) => t.status === 'waiting_customer',
            ).length,
            resolvedTickets: scopedTickets.filter(
              (t) => t.status === 'resolved',
            ).length,
            closedTickets: scopedTickets.filter((t) => t.status === 'closed')
              .length,
            highPriorityTickets: scopedTickets.filter(
              (t) =>
                (t.priority === 'high' || t.priority === 'urgent') &&
                t.status !== 'resolved' &&
                t.status !== 'closed',
            ).length,
          },
          tickets: scopedTickets,
        });
        return;
      }

      res.json(overview);
    } catch (error) {
      console.error('Error listing support tickets:', error);
      res.status(500).json({ error: 'Unable to load support tickets.' });
    }
  });

  app.post('/api/tickets', (req, res) => {
    try {
      const auth = resolveRequestAuth(req);
      const body = req.body as Record<string, unknown> | undefined;
      if (auth?.role === 'customer' && body?.source === 'admin') {
        res.status(403).json({
          error: 'Customers cannot create admin-sourced tickets.',
          code: 'FORBIDDEN',
        });
        return;
      }
      const rawTranscript = Array.isArray(body?.conversationTranscript)
        ? (body.conversationTranscript as unknown[])
            .filter(
              (item): item is TranscriptEntry =>
                Boolean(item) &&
                typeof item === 'object' &&
                ((item as TranscriptEntry).role === 'user' ||
                  (item as TranscriptEntry).role === 'assistant') &&
                typeof (item as TranscriptEntry).content === 'string',
            )
            .map((item) => ({
              role: item.role,
              content: item.content.slice(0, 4000),
              timestamp:
                typeof item.timestamp === 'string' ? item.timestamp : undefined,
            }))
        : undefined;

      const ticket = createTicket({
        customerName:
          typeof body?.customerName === 'string' ? body.customerName : '',
        customerEmail:
          typeof body?.customerEmail === 'string' ? body.customerEmail : '',
        subject: typeof body?.subject === 'string' ? body.subject : '',
        category:
          typeof body?.category === 'string'
            ? body.category
            : 'General Inquiry',
        description:
          typeof body?.description === 'string' ? body.description : '',
        priority:
          typeof body?.priority === 'string'
            ? (body.priority as TicketPriority)
            : 'medium',
        status:
          typeof body?.status === 'string'
            ? (body.status as TicketStatus)
            : 'open',
        source: body?.source === 'admin' ? 'admin' : 'chatbot',
        conversationId:
          typeof body?.conversationId === 'string'
            ? body.conversationId
            : undefined,
        orderReference:
          typeof body?.orderReference === 'string'
            ? body.orderReference
            : undefined,
        conversationSummary:
          typeof body?.conversationSummary === 'string'
            ? body.conversationSummary
            : undefined,
        assignedAgent:
          typeof body?.assignedAgent === 'string'
            ? body.assignedAgent
            : undefined,
        conversationTranscript: rawTranscript,
        createdAtOverride:
          typeof body?.createdAtOverride === 'string'
            ? body.createdAtOverride
            : undefined,
      });

      res.status(201).json({ ticket });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to create support ticket.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/tickets/:id', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const auth = getAuthContext(req)!;
      const detail = getFullTicketDetail(req.params.id);
      if (!detail) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      if (auth.role === 'agent') {
        const isAssignedToAgent =
          detail.ticket.assignedAgentId === auth.agentId ||
          (!detail.ticket.assignedAgentId &&
            Boolean(auth.agentName) &&
            detail.ticket.assignedAgent?.toLowerCase() ===
              auth.agentName?.toLowerCase());
        if (!isAssignedToAgent) {
          res.status(403).json({
            error: 'Access denied. Agents can only view tickets assigned to them.',
            code: 'FORBIDDEN',
          });
          return;
        }
      }
      res.json(detail);
    } catch (error) {
      console.error('Error fetching ticket detail:', error);
      res.status(500).json({ error: 'Unable to load ticket details.' });
    }
  });

  app.patch('/api/tickets/:id', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const auth = getAuthContext(req)!;
      const existing = findTicketByIdOrNumber(req.params.id);
      if (!existing) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      if (auth.role === 'agent') {
        const isAssignedToAgent =
          existing.assignedAgentId === auth.agentId ||
          (!existing.assignedAgentId &&
            Boolean(auth.agentName) &&
            existing.assignedAgent?.toLowerCase() ===
              auth.agentName?.toLowerCase());
        if (!isAssignedToAgent) {
          res.status(403).json({
            error: 'Access denied. Agents can only update assigned tickets.',
            code: 'FORBIDDEN',
          });
          return;
        }
      }

      const body = req.body as Record<string, unknown> | undefined;
      const updated = updateTicket(req.params.id, {
        status:
          typeof body?.status === 'string'
            ? (body.status as TicketStatus)
            : undefined,
        priority:
          typeof body?.priority === 'string'
            ? (body.priority as TicketPriority)
            : undefined,
        category:
          typeof body?.category === 'string' ? body.category : undefined,
        subject: typeof body?.subject === 'string' ? body.subject : undefined,
        description:
          typeof body?.description === 'string' ? body.description : undefined,
        assignedAgent:
          auth.role === 'admin'
            ? body?.assignedAgent === null
              ? null
              : typeof body?.assignedAgent === 'string'
                ? body.assignedAgent
                : undefined
            : undefined,
        changedBy:
          typeof body?.changedBy === 'string'
            ? body.changedBy
            : auth.agentName || 'Support Admin',
        reason: typeof body?.reason === 'string' ? body.reason : undefined,
      });

      res.json({ ticket: updated });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to update support ticket.';
      res.status(400).json({ error: message });
    }
  });

  app.post(
    '/api/tickets/:id/notes',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const existing = findTicketByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Ticket not found.' });
          return;
        }
        if (auth.role === 'agent') {
          const isAssignedToAgent =
            existing.assignedAgentId === auth.agentId ||
            (!existing.assignedAgentId &&
              Boolean(auth.agentName) &&
              existing.assignedAgent?.toLowerCase() ===
                auth.agentName?.toLowerCase());
          if (!isAssignedToAgent) {
            res.status(403).json({
              error: 'Access denied. Agents can only add notes to assigned tickets.',
              code: 'FORBIDDEN',
            });
            return;
          }
        }
        const body = req.body as Record<string, unknown> | undefined;
        const note = addTicketNote(req.params.id, {
          authorName:
            typeof body?.authorName === 'string'
              ? body.authorName
              : auth.agentName || 'Support Admin',
          content: typeof body?.content === 'string' ? body.content : '',
        });
        res.status(201).json({ note });
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to add internal note.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.delete('/api/tickets/:id', requireRole(['admin']), (req, res) => {
    try {
      const deleted = deleteTicket(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error deleting ticket:', error);
      res.status(500).json({ error: 'Unable to delete support ticket.' });
    }
  });

  // --- Part 4: Unresolved Issue Tracking, Monitoring, Follow-ups & Notifications ---
  app.get('/api/unresolved/overview', requireRole(['admin']), (req, res) => {
    try {
      const q = (key: string) =>
        typeof req.query[key] === 'string' ? (req.query[key] as string) : undefined;
      const data = getUnresolvedOverview({
        search: q('search'),
        priority: q('priority'),
        category: q('category'),
        status: q('status'),
        assignedAgent: q('assignedAgent'),
        overdue: q('overdue'),
        createdDate: q('createdDate'),
        followUpDate: q('followUpDate'),
        summaryCard: q('summaryCard'),
        sort: q('sort'),
      });
      res.json(data);
    } catch (error) {
      console.error('Error loading unresolved issues overview:', error);
      res.status(500).json({ error: 'Unable to load unresolved issues dashboard.' });
    }
  });

  app.get('/api/unresolved/targets', requireRole(['admin']), (_req, res) => {
    try {
      res.json({ targets: getResolutionTargets() });
    } catch (error) {
      console.error('Error loading resolution targets:', error);
      res.status(500).json({ error: 'Unable to load resolution targets.' });
    }
  });

  app.put('/api/unresolved/targets', requireRole(['admin']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const targets = updateResolutionTargets({
        urgent: body?.urgent !== undefined ? Number(body.urgent) : undefined,
        high: body?.high !== undefined ? Number(body.high) : undefined,
        medium: body?.medium !== undefined ? Number(body.medium) : undefined,
        low: body?.low !== undefined ? Number(body.low) : undefined,
      });
      res.json({ targets });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to save resolution targets.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/unresolved/followups', requireRole(['admin']), (req, res) => {
    try {
      const status =
        typeof req.query.status === 'string' ? req.query.status : undefined;
      const search =
        typeof req.query.search === 'string' ? req.query.search : undefined;
      res.json({ followUps: listFollowUps({ status, search }) });
    } catch (error) {
      console.error('Error loading follow-ups:', error);
      res.status(500).json({ error: 'Unable to load follow-up reminders.' });
    }
  });

  app.post('/api/tickets/:id/followups', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const followUp = scheduleFollowUp(req.params.id, {
        scheduledFor:
          typeof body?.scheduledFor === 'string' ? body.scheduledFor : '',
        note: typeof body?.note === 'string' ? body.note : '',
        createdBy:
          typeof body?.createdBy === 'string' ? body.createdBy : 'Support Admin',
      });
      res.status(201).json({ followUp });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to schedule follow-up.';
      res.status(400).json({ error: message });
    }
  });

  app.patch('/api/unresolved/followups/:id', requireRole(['admin']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const followUp = updateFollowUpStatus(
        req.params.id,
        (typeof body?.status === 'string'
          ? body.status
          : 'completed') as FollowUpStatus,
        typeof body?.noteAppend === 'string' ? body.noteAppend : undefined,
      );
      res.json({ followUp });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to update follow-up.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/tickets/:id/followup-messages', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const result = saveFollowUpMessage(req.params.id, {
        subject: typeof body?.subject === 'string' ? body.subject : '',
        body: typeof body?.body === 'string' ? body.body : '',
        createdBy:
          typeof body?.createdBy === 'string' ? body.createdBy : 'Support Admin',
        addToTranscript: body?.addToTranscript !== false,
      });
      res.status(201).json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to save follow-up message.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/tickets/:id/escalate', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const ticket = escalateTicket(req.params.id, {
        reason: typeof body?.reason === 'string' ? body.reason : '',
        approvedBy:
          typeof body?.approvedBy === 'string'
            ? body.approvedBy
            : 'Support Admin',
        actionType:
          body?.actionType === 'approved' || body?.actionType === 'manual'
            ? body.actionType
            : undefined,
      });
      res.json({ ticket });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to escalate ticket.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/tickets/:id/assign', requireRole(['admin']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const agent =
        typeof body?.assignedAgent === 'string' ? body.assignedAgent.trim() : '';
      const updated = updateTicket(req.params.id, {
        assignedAgent: agent || null,
        changedBy:
          typeof body?.changedBy === 'string' ? body.changedBy : 'Support Admin',
        reason: agent ? `Assigned to ${agent}` : 'Unassigned support agent',
      });
      if (!updated) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      res.json({ ticket: updated });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to assign support agent.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/tickets/:id/reopen', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const updated = updateTicket(req.params.id, {
        status: 'open',
        changedBy:
          typeof body?.changedBy === 'string' ? body.changedBy : 'Support Admin',
        reason:
          typeof body?.reason === 'string' && body.reason.trim()
            ? body.reason.trim()
            : 'Reopened for further investigation',
      });
      if (!updated) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      res.json({ ticket: updated });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to reopen support ticket.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/notifications', requireRole(['admin']), (req, res) => {
    try {
      const onlyUnread = req.query.unread === 'true';
      const notifications = listNotifications(onlyUnread);
      const unreadCount = notifications.filter((n) => !n.isRead).length;
      res.json({ notifications, unreadCount });
    } catch (error) {
      console.error('Error loading notifications:', error);
      res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  app.post('/api/notifications/:id/read', requireRole(['admin']), (req, res) => {
    try {
      const updated = markNotificationRead(req.params.id);
      if (!updated) {
        res.status(404).json({ error: 'Notification not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Error marking notification read:', error);
      res.status(500).json({ error: 'Unable to mark notification as read.' });
    }
  });

  app.post('/api/notifications/read-all', requireRole(['admin']), (_req, res) => {
    try {
      markAllNotificationsRead();
      res.json({ ok: true });
    } catch (error) {
      console.error('Error marking all notifications read:', error);
      res.status(500).json({ error: 'Unable to mark notifications as read.' });
    }
  });

  // --- Part 5: Human Agent Management (Admin Only) ---
  app.get('/api/agents', requireRole(['admin']), (req, res) => {
    try {
      const includeInactive = req.query.includeInactive !== 'false';
      const includeAssignedTickets = req.query.includeTickets === 'true';
      const department =
        typeof req.query.department === 'string'
          ? req.query.department
          : undefined;
      const availability =
        typeof req.query.availability === 'string'
          ? req.query.availability
          : undefined;
      const search =
        typeof req.query.search === 'string' ? req.query.search : undefined;

      const agents = listAgents({
        includeInactive,
        department,
        availability,
        search,
        includeAssignedTickets,
      });
      res.json({ agents, departments: AGENT_DEPARTMENTS });
    } catch (error) {
      console.error('Error listing agents:', error);
      res.status(500).json({ error: 'Unable to load support agents.' });
    }
  });

  app.post('/api/agents', requireRole(['admin']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const agent = createAgent({
        name: typeof body?.name === 'string' ? body.name : '',
        email: typeof body?.email === 'string' ? body.email : '',
        department:
          typeof body?.department === 'string'
            ? body.department
            : 'General Support',
        role:
          typeof body?.role === 'string'
            ? (body.role as AgentRole)
            : 'Support Agent',
        availability:
          typeof body?.availability === 'string'
            ? (body.availability as AgentAvailability)
            : 'available',
        maxWorkload:
          body?.maxWorkload !== undefined ? Number(body.maxWorkload) : 5,
      });
      res.status(201).json({ agent });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to create support agent.';
      res.status(400).json({ error: message });
    }
  });

  app.patch('/api/agents/:id', requireRole(['admin']), (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      const updated = updateAgent(req.params.id, {
        name: typeof body?.name === 'string' ? body.name : undefined,
        email: typeof body?.email === 'string' ? body.email : undefined,
        department:
          typeof body?.department === 'string' ? body.department : undefined,
        role:
          typeof body?.role === 'string'
            ? (body.role as AgentRole)
            : undefined,
        availability:
          typeof body?.availability === 'string'
            ? (body.availability as AgentAvailability)
            : undefined,
        isActive:
          typeof body?.isActive === 'boolean' ? body.isActive : undefined,
        maxWorkload:
          body?.maxWorkload !== undefined
            ? Number(body.maxWorkload)
            : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Support agent not found.' });
        return;
      }
      res.json({ agent: updated });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to update support agent.';
      res.status(400).json({ error: message });
    }
  });

  // Agent availability self-toggle or admin performance view
  app.get('/api/agents/performance', requireRole(['admin']), (req, res) => {
    try {
      const agentId =
        typeof req.query.agentId === 'string' ? req.query.agentId : undefined;
      const dateFrom =
        typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo =
        typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      res.json(getAgentPerformance({ agentId, dateFrom, dateTo }));
    } catch (error) {
      console.error('Error calculating agent performance:', error);
      res.status(500).json({ error: 'Unable to calculate agent performance.' });
    }
  });

  // --- Part 5: Customer Escalation Request & Live Conversation Sync ---
  app.post('/api/escalations/request', async (req, res) => {
    try {
      const auth = resolveRequestAuth(req);
      const body = req.body as Record<string, unknown> | undefined;
      const conversationId =
        typeof body?.conversationId === 'string'
          ? body.conversationId.trim()
          : '';
      if (!conversationId) {
        res.status(400).json({ error: 'conversationId is required.' });
        return;
      }

      if (
        auth?.role === 'customer' &&
        auth.conversationIds.length > 0 &&
        !auth.conversationIds.includes(conversationId)
      ) {
        res.status(403).json({
          error: 'Access denied for this conversation.',
          code: 'FORBIDDEN',
        });
        return;
      }

      const rawMessages = Array.isArray(body?.messages)
        ? (body.messages as unknown[])
            .filter(
              (m): m is TranscriptEntry =>
                Boolean(m) &&
                typeof m === 'object' &&
                ((m as TranscriptEntry).role === 'user' ||
                  (m as TranscriptEntry).role === 'assistant') &&
                typeof (m as TranscriptEntry).content === 'string',
            )
            .map((m) => ({
              role: m.role,
              content: m.content.trim().slice(0, 4000),
              timestamp:
                typeof m.timestamp === 'string' ? m.timestamp : undefined,
            }))
        : [];

      const issueCategory =
        typeof body?.issueCategory === 'string' && body.issueCategory.trim()
          ? body.issueCategory.trim()
          : 'Human Escalation';
      const escalationReason =
        typeof body?.escalationReason === 'string' &&
        body.escalationReason.trim()
          ? body.escalationReason.trim()
          : 'Customer requested a human support representative.';

      const aiSummary = await generateConciseIssueSummary({
        messages: rawMessages,
        category: issueCategory,
        reason: escalationReason,
      });

      const result = await createCustomerEscalationRequest({
        conversationId,
        customerName:
          typeof body?.customerName === 'string'
            ? body.customerName
            : undefined,
        customerEmail:
          typeof body?.customerEmail === 'string'
            ? body.customerEmail
            : undefined,
        issueSubject:
          typeof body?.issueSubject === 'string'
            ? body.issueSubject
            : undefined,
        issueCategory,
        priority:
          typeof body?.priority === 'string'
            ? (body.priority as TicketPriority)
            : undefined,
        escalationReason,
        aiSummary,
        orderReference:
          typeof body?.orderReference === 'string'
            ? body.orderReference
            : undefined,
        messages: rawMessages,
        existingTicketIdOrNumber:
          typeof body?.existingTicketIdOrNumber === 'string'
            ? body.existingTicketIdOrNumber
            : undefined,
      });

      res.status(201).json(result);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unable to submit escalation request.';
      res.status(400).json({ error: message });
    }
  });

  app.get(
    '/api/conversations/:conversationId/live',
    requireRole(['customer', 'agent', 'admin']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const conversationId = req.params.conversationId.trim();
        const escalation = findActiveEscalationByConversation(conversationId);
        const handover = getConversationHandoverState(conversationId);

        if (auth.role === 'customer') {
          if (!canCustomerAccessConversation(auth, conversationId)) {
            res.status(403).json({
              error: 'Customers can only access their own conversations.',
              code: 'FORBIDDEN',
            });
            return;
          }
        } else if (auth.role === 'agent') {
          if (
            !escalation ||
            escalation.assignedAgentId !== auth.agentId
          ) {
            res.status(403).json({
              error: 'Agents can only view conversations assigned to them.',
              code: 'FORBIDDEN',
            });
            return;
          }
        }

        // Public conversation messages ONLY — internal notes are NEVER returned here
        const messages = listConversationMessages(conversationId);

        if (auth.role === 'customer') {
          const publicTicket = escalation
            ? (() => {
                const t = findTicketByIdOrNumber(escalation.ticketId);
                return t
                  ? {
                      id: t.id,
                      ticketNumber: t.ticketNumber,
                      subject: t.subject,
                      category: t.category,
                      priority: t.priority,
                      status: t.status,
                      assignedAgent: t.assignedAgent,
                      createdAt: t.createdAt,
                      updatedAt: t.updatedAt,
                    }
                  : null;
              })()
            : null;

          res.json({
            conversationId,
            handoverMode: handover.handoverMode,
            messages,
            escalation: escalation
              ? {
                  id: escalation.id,
                  escalationNumber: escalation.escalationNumber,
                  ticketId: escalation.ticketId,
                  ticketNumber: escalation.ticketNumber,
                  status: escalation.status,
                  handoverMode: escalation.handoverMode,
                  assignedAgentName: escalation.assignedAgentName,
                  createdAt: escalation.createdAt,
                  updatedAt: escalation.updatedAt,
                }
              : null,
            ticket: publicTicket,
          });
          return;
        }

        res.json({
          conversationId,
          handoverMode: handover.handoverMode,
          messages,
          escalation,
        });
      } catch (error) {
        console.error('Error loading live conversation:', error);
        res.status(500).json({ error: 'Unable to load conversation state.' });
      }
    },
  );

  app.post(
    '/api/conversations/:conversationId/messages',
    requireRole(['customer', 'admin']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const conversationId = req.params.conversationId.trim();
        if (
          auth.role === 'customer' &&
          !canCustomerAccessConversation(auth, conversationId)
        ) {
          res.status(403).json({
            error: 'Customers can only post to their own conversations.',
            code: 'FORBIDDEN',
          });
          return;
        }

        const content =
          typeof req.body?.content === 'string' ? req.body.content.trim() : '';
        if (!content) {
          res.status(400).json({ error: 'Message content cannot be empty.' });
          return;
        }

        const recorded = recordCustomerLiveMessage({
          conversationId,
          content,
          customerName:
            typeof req.body?.customerName === 'string'
              ? req.body.customerName
              : undefined,
        });

        res.status(201).json(recorded);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to send message.';
        res.status(400).json({ error: message });
      }
    },
  );

  // --- Part 5: Escalation Queue & Live Agent Handover Endpoints ---
  app.get('/api/escalations', requireRole(['admin', 'agent']), (req, res) => {
    try {
      const auth = getAuthContext(req)!;
      const q = (key: string) =>
        typeof req.query[key] === 'string'
          ? (req.query[key] as string)
          : undefined;

      const overview = listEscalations({
        status: q('status'),
        priority: q('priority'),
        department: q('department'),
        assignedAgentId: q('assignedAgentId'),
        search: q('search'),
        scopedAgentId: auth.role === 'agent' ? auth.agentId : undefined,
      });
      res.json(overview);
    } catch (error) {
      console.error('Error loading escalation queue:', error);
      res.status(500).json({ error: 'Unable to load escalation queue.' });
    }
  });

  app.get(
    '/api/escalations/:id',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const detail = getEscalationDetail(req.params.id);
        if (!detail) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        if (
          auth.role === 'agent' &&
          detail.escalation.assignedAgentId !== auth.agentId
        ) {
          res.status(403).json({
            error: 'Access denied. Support agents can only access assigned escalations.',
            code: 'FORBIDDEN',
          });
          return;
        }
        res.json(detail);
      } catch (error) {
        console.error('Error loading escalation detail:', error);
        res.status(500).json({ error: 'Unable to load escalation details.' });
      }
    },
  );

  app.post(
    '/api/escalations/:id/assign',
    requireRole(['admin']),
    (req, res) => {
      try {
        const body = req.body as Record<string, unknown> | undefined;
        const agentId =
          body?.agentId === null
            ? null
            : typeof body?.agentId === 'string' && body.agentId.trim()
              ? body.agentId.trim()
              : null;
        const detail = assignEscalationAgent(req.params.id, {
          agentId,
          actorName:
            typeof body?.actorName === 'string'
              ? body.actorName
              : 'Support Admin',
          actorType: 'admin',
        });
        res.json(detail);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to assign agent to escalation.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/escalations/:id/auto-assign',
    requireRole(['admin']),
    (req, res) => {
      try {
        const existing = findEscalationByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        const bestAgent = findBestAvailableAgent({
          category: existing.issueCategory,
          department: existing.department,
          priority: existing.priority,
        });
        if (!bestAgent) {
          res.status(409).json({
            error:
              'No available support agent currently has open capacity for automatic assignment.',
          });
          return;
        }
        const detail = assignEscalationAgent(req.params.id, {
          agentId: bestAgent.id,
          actorName: 'Auto-Assignment Engine',
          actorType: 'system',
        });
        res.json(detail);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to auto-assign escalation.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/escalations/:id/takeover',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const existing = findEscalationByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        if (
          auth.role === 'agent' &&
          existing.assignedAgentId !== auth.agentId
        ) {
          res.status(403).json({
            error: 'Access denied. You can only take over escalations assigned to you.',
            code: 'FORBIDDEN',
          });
          return;
        }
        const body = req.body as Record<string, unknown> | undefined;
        const actorName =
          auth.role === 'agent'
            ? auth.agentName || 'Support Agent'
            : typeof body?.actorName === 'string' && body.actorName.trim()
              ? body.actorName.trim()
              : existing.assignedAgentName || 'Support Admin';

        const detail = takeOverEscalation(req.params.id, {
          agentId:
            auth.role === 'agent'
              ? auth.agentId
              : typeof body?.agentId === 'string'
                ? body.agentId
                : undefined,
          actorName,
          actorType: auth.role === 'agent' ? 'agent' : 'admin',
        });
        res.json(detail);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to take over conversation.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/escalations/:id/return-to-ai',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const existing = findEscalationByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        if (
          auth.role === 'agent' &&
          existing.assignedAgentId !== auth.agentId
        ) {
          res.status(403).json({
            error: 'Access denied. You can only manage escalations assigned to you.',
            code: 'FORBIDDEN',
          });
          return;
        }
        const body = req.body as Record<string, unknown> | undefined;
        const detail = returnEscalationToAiMode(req.params.id, {
          actorName:
            auth.role === 'agent'
              ? auth.agentName || 'Support Agent'
              : 'Support Admin',
          actorType: auth.role === 'agent' ? 'agent' : 'admin',
          reason: typeof body?.reason === 'string' ? body.reason : undefined,
        });
        res.json(detail);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to return conversation to AI mode.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/escalations/:id/reply',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const existing = findEscalationByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        if (
          auth.role === 'agent' &&
          existing.assignedAgentId !== auth.agentId
        ) {
          res.status(403).json({
            error: 'Access denied. You can only reply to escalations assigned to you.',
            code: 'FORBIDDEN',
          });
          return;
        }
        const body = req.body as Record<string, unknown> | undefined;
        const senderName =
          auth.role === 'agent'
            ? auth.agentName || 'Support Agent'
            : typeof body?.senderName === 'string' && body.senderName.trim()
              ? body.senderName.trim()
              : existing.assignedAgentName || 'Support Specialist';

        const result = sendHumanAgentReply(req.params.id, {
          content: typeof body?.content === 'string' ? body.content : '',
          agentId:
            auth.role === 'agent'
              ? auth.agentId
              : existing.assignedAgentId,
          senderName,
          actorType: auth.role === 'agent' ? 'agent' : 'admin',
        });
        res.status(201).json(result);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to send agent reply.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/escalations/:id/status',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const existing = findEscalationByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        if (
          auth.role === 'agent' &&
          existing.assignedAgentId !== auth.agentId
        ) {
          res.status(403).json({
            error: 'Access denied. You can only update escalations assigned to you.',
            code: 'FORBIDDEN',
          });
          return;
        }
        const body = req.body as Record<string, unknown> | undefined;
        const detail = updateEscalationStatus(req.params.id, {
          status:
            typeof body?.status === 'string'
              ? (body.status as EscalationQueueStatus)
              : existing.status,
          resolutionDetails:
            typeof body?.resolutionDetails === 'string'
              ? body.resolutionDetails
              : undefined,
          actorName:
            auth.role === 'agent'
              ? auth.agentName || 'Support Agent'
              : 'Support Admin',
          actorType: auth.role === 'agent' ? 'agent' : 'admin',
        });
        res.json(detail);
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unable to update escalation status.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.post(
    '/api/escalations/:id/notes',
    requireRole(['admin', 'agent']),
    (req, res) => {
      try {
        const auth = getAuthContext(req)!;
        const existing = findEscalationByIdOrNumber(req.params.id);
        if (!existing) {
          res.status(404).json({ error: 'Escalation request not found.' });
          return;
        }
        if (
          auth.role === 'agent' &&
          existing.assignedAgentId !== auth.agentId
        ) {
          res.status(403).json({
            error: 'Access denied. You can only add internal notes to assigned escalations.',
            code: 'FORBIDDEN',
          });
          return;
        }
        const body = req.body as Record<string, unknown> | undefined;
        const note = addTicketNote(existing.ticketId, {
          authorName:
            auth.role === 'agent'
              ? auth.agentName || 'Support Agent'
              : typeof body?.authorName === 'string' && body.authorName.trim()
                ? body.authorName.trim()
                : 'Support Admin',
          content: typeof body?.content === 'string' ? body.content : '',
        });
        res.status(201).json({ note });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to save internal note.';
        res.status(400).json({ error: message });
      }
    },
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (!req.path.startsWith('/api')) {
        next(err);
        return;
      }
      if (res.headersSent) {
        return;
      }
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 400;
      const message =
        err instanceof SyntaxError
          ? 'Invalid JSON request payload.'
          : err instanceof Error
            ? err.message
            : 'Unexpected server error.';
      res.status(status >= 400 && status < 502 ? status : 500).json({
        error: message,
      });
    },
  );

  if (!IS_PRODUCTION) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  interface AuthedSocket {
    ws: WebSocket;
    auth: RequestAuthContext;
    watchedConversations: Set<string>;
  }

  const sockets = new Set<AuthedSocket>();

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws') {
        return;
      }
      const token = reqUrl.searchParams.get('token') || '';
      const verified = verifySessionToken(token);
      if (!verified) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        const client: AuthedSocket = {
          ws,
          auth: {
            authenticated: true,
            role: verified.role,
            agentId: verified.agentId,
            agentName: verified.agentName,
            conversationIds: verified.conversationIds,
          },
          watchedConversations: new Set(verified.conversationIds),
        };
        sockets.add(client);

        ws.send(
          JSON.stringify({
            type: 'ws:connected',
            role: client.auth.role,
            agentId: client.auth.agentId,
          }),
        );

        ws.on('message', (raw) => {
          try {
            const parsed = JSON.parse(raw.toString()) as {
              type?: string;
              conversationId?: string;
            };
            if (
              parsed.type === 'watch' &&
              typeof parsed.conversationId === 'string' &&
              parsed.conversationId.trim()
            ) {
              const cid = parsed.conversationId.trim();
              if (
                client.auth.role === 'admin' ||
                client.auth.role === 'agent' ||
                client.auth.conversationIds.includes(cid)
              ) {
                client.watchedConversations.add(cid);
              }
            }
          } catch {
            // Ignore malformed socket frames
          }
        });

        ws.on('close', () => {
          sockets.delete(client);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  registerRealtimeBroadcaster((event) => {
    const frame = JSON.stringify(event);
    for (const client of sockets) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.auth.role === 'admin') {
        client.ws.send(frame);
        continue;
      }

      if (client.auth.role === 'agent') {
        if (
          event.assignedAgentId &&
          client.auth.agentId === event.assignedAgentId
        ) {
          client.ws.send(frame);
        }
        continue;
      }

      if (client.auth.role === 'customer') {
        if (
          client.auth.conversationIds.includes(event.conversationId) ||
          client.watchedConversations.has(event.conversationId)
        ) {
          // Strip any internal agent metadata before sending to customer sockets
          const safePayload = { ...event.payload };
          if (
            safePayload.escalation &&
            typeof safePayload.escalation === 'object'
          ) {
            const esc = safePayload.escalation as Record<string, unknown>;
            safePayload.escalation = {
              id: esc.id,
              escalationNumber: esc.escalationNumber,
              ticketId: esc.ticketId,
              ticketNumber: esc.ticketNumber,
              status: esc.status,
              handoverMode: esc.handoverMode,
              assignedAgentName: esc.assignedAgentName,
              createdAt: esc.createdAt,
              updatedAt: esc.updatedAt,
            };
          }
          client.ws.send(
            JSON.stringify({
              type: event.type,
              conversationId: event.conversationId,
              escalationId: event.escalationId,
              payload: safePayload,
            }),
          );
        }
      }
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ClaraDesk Customer Support server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
