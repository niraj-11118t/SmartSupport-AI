import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import type {
  KnowledgeArticle,
  KnowledgeBaseMetrics,
  KnowledgeBaseOverview,
  KnowledgeCategoryItem,
  KnowledgeDocumentDetail,
  KnowledgeDocumentStatus,
  KnowledgeDocumentSummary,
  KnowledgeFileType,
} from '../types/support.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'knowledge_base.db');

export const PREDEFINED_KB_CATEGORIES: readonly string[] = [
  'Frequently Asked Questions (FAQs)',
  'Products and Services',
  'Orders and Delivery',
  'Payments and Billing',
  'Refunds and Returns',
  'Account and Login Issues',
  'Technical Support',
  'Company Policies',
  'General Information',
];

export interface StoredChunkRow {
  id: string;
  sourceType: 'document' | 'article';
  sourceId: string;
  sourceTitle: string;
  category: string;
  chunkIndex: number;
  content: string;
  embedding: number[] | null;
}

let dbInstance: DatabaseSync | null = null;

function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function getKnowledgeDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS kb_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      is_predefined INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kb_documents (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT,
      extracted_text TEXT NOT NULL DEFAULT '',
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kb_articles (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kb_chunks (
      id TEXT PRIMARY KEY,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_title TEXT NOT NULL,
      category TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      embedding TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_kb_chunks_source
      ON kb_chunks(source_type, source_id);

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT NOT NULL UNIQUE,
      conversation_id TEXT,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'open',
      source TEXT NOT NULL DEFAULT 'chatbot',
      order_reference TEXT,
      conversation_summary TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_support_tickets_status
      ON support_tickets(status);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_priority
      ON support_tickets(priority);
    CREATE INDEX IF NOT EXISTS idx_support_tickets_conversation
      ON support_tickets(conversation_id);

    CREATE TABLE IF NOT EXISTS ticket_notes (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_ticket_notes_ticket
      ON ticket_notes(ticket_id, created_at);

    CREATE TABLE IF NOT EXISTS resolution_targets (
      priority TEXT PRIMARY KEY,
      target_hours REAL NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_followups (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      scheduled_for TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT NOT NULL,
      created_by TEXT NOT NULL,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_ticket_followups_ticket
      ON ticket_followups(ticket_id, scheduled_for);

    CREATE TABLE IF NOT EXISTS ticket_followup_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'draft',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ticket_status_history (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      changed_by TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ticket_escalations (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      triggered_by TEXT NOT NULL,
      approved_by TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS admin_notifications (
      id TEXT PRIMARY KEY,
      ticket_id TEXT,
      ticket_number TEXT,
      notification_type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      dedupe_key TEXT UNIQUE,
      created_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_admin_notifications_created
      ON admin_notifications(is_read, created_at DESC);

    CREATE TABLE IF NOT EXISTS support_agents (
      id TEXT PRIMARY KEY,
      agent_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      department TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Support Agent',
      availability TEXT NOT NULL DEFAULT 'available',
      is_active INTEGER NOT NULL DEFAULT 1,
      max_workload INTEGER NOT NULL DEFAULT 5,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      conversation_id TEXT PRIMARY KEY,
      handover_mode TEXT NOT NULL DEFAULT 'ai',
      active_escalation_id TEXT,
      assigned_agent_id TEXT,
      ticket_id TEXT,
      customer_name TEXT,
      customer_email TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      ticket_id TEXT,
      escalation_id TEXT,
      sender_type TEXT NOT NULL,
      sender_id TEXT,
      sender_name TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_conv_messages_conv
      ON conversation_messages(conversation_id, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_conv_messages_esc
      ON conversation_messages(escalation_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS escalations (
      id TEXT PRIMARY KEY,
      escalation_number TEXT NOT NULL UNIQUE,
      ticket_id TEXT NOT NULL,
      ticket_number TEXT NOT NULL,
      conversation_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      issue_subject TEXT NOT NULL,
      issue_category TEXT NOT NULL,
      department TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      escalation_reason TEXT NOT NULL,
      ai_summary TEXT NOT NULL,
      troubleshooting_steps TEXT NOT NULL DEFAULT '[]',
      kb_references TEXT NOT NULL DEFAULT '[]',
      original_ai_transcript TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'waiting_for_agent',
      assigned_agent_id TEXT,
      assigned_agent_name TEXT,
      assigned_at TEXT,
      taken_over_at TEXT,
      first_agent_response_at TEXT,
      resolution_details TEXT,
      resolved_by TEXT,
      resolved_at TEXT,
      closed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_agent_id) REFERENCES support_agents(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_escalations_status
      ON escalations(status, priority, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_escalations_agent
      ON escalations(assigned_agent_id, status);
    CREATE INDEX IF NOT EXISTS idx_escalations_conv
      ON escalations(conversation_id);

    CREATE TABLE IF NOT EXISTS escalation_timeline_events (
      id TEXT PRIMARY KEY,
      escalation_id TEXT NOT NULL,
      ticket_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      actor_type TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      details TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (escalation_id) REFERENCES escalations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_esc_timeline_esc
      ON escalation_timeline_events(escalation_id, created_at ASC);
  `);

  // Safe incremental column migrations for existing support_tickets databases
  const existingCols = db
    .prepare('PRAGMA table_info(support_tickets)')
    .all() as Array<{ name: string }>;
  const colNames = new Set(existingCols.map((c) => c.name));

  const migrations: Array<[string, string]> = [
    ['assigned_agent', 'TEXT'],
    ['assigned_agent_id', 'TEXT'],
    ['is_escalated', 'INTEGER NOT NULL DEFAULT 0'],
    ['escalation_status', "TEXT NOT NULL DEFAULT 'none'"],
    ['escalation_reason', 'TEXT'],
    ['reopened_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['reopened_at', 'TEXT'],
    ['solution_failed_reported', 'INTEGER NOT NULL DEFAULT 0'],
    ['resolved_at', 'TEXT'],
    ['last_customer_reply_at', 'TEXT'],
    ['conversation_transcript', 'TEXT'],
  ];

  for (const [colName, colDef] of migrations) {
    if (!colNames.has(colName)) {
      db.exec(`ALTER TABLE support_tickets ADD COLUMN ${colName} ${colDef}`);
    }
  }

  const now = new Date().toISOString();

  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO kb_categories (id, name, is_predefined, created_at)
    VALUES (?, ?, 1, ?)
  `);
  for (const name of PREDEFINED_KB_CATEGORIES) {
    insertCat.run(createId('cat'), name, now);
  }

  const insertTarget = db.prepare(`
    INSERT OR IGNORE INTO resolution_targets (priority, target_hours, updated_at)
    VALUES (?, ?, ?)
  `);
  const defaultTargets: Array<[string, number]> = [
    ['urgent', 4],
    ['high', 24],
    ['medium', 48],
    ['low', 72],
  ];
  for (const [priority, hours] of defaultTargets) {
    insertTarget.run(priority, hours, now);
  }

  dbInstance = db;
  return db;
}

export function listCategories(): KnowledgeCategoryItem[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        c.id,
        c.name,
        c.is_predefined AS isPredefined,
        c.created_at AS createdAt,
        (SELECT COUNT(*) FROM kb_documents d WHERE LOWER(d.category) = LOWER(c.name)) AS documentCount,
        (SELECT COUNT(*) FROM kb_articles a WHERE LOWER(a.category) = LOWER(c.name)) AS articleCount
      FROM kb_categories c
      ORDER BY c.is_predefined DESC, c.name ASC
      `,
    )
    .all() as Array<{
    id: string;
    name: string;
    isPredefined: number;
    createdAt: string;
    documentCount: number;
    articleCount: number;
  }>;

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    isPredefined: Boolean(row.isPredefined),
    createdAt: row.createdAt,
    documentCount: Number(row.documentCount),
    articleCount: Number(row.articleCount),
  }));
}

export function createCategory(name: string): KnowledgeCategoryItem {
  const db = getKnowledgeDb();
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.length > 80) {
    throw new Error('Category name must be between 1 and 80 characters.');
  }

  const existing = db
    .prepare('SELECT id FROM kb_categories WHERE LOWER(name) = LOWER(?)')
    .get(trimmed) as { id: string } | undefined;
  if (existing) {
    throw new Error(`Category "${trimmed}" already exists.`);
  }

  const id = createId('cat');
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO kb_categories (id, name, is_predefined, created_at) VALUES (?, ?, 0, ?)',
  ).run(id, trimmed, now);

  return {
    id,
    name: trimmed,
    isPredefined: false,
    createdAt: now,
    documentCount: 0,
    articleCount: 0,
  };
}

export function deleteCategory(id: string): void {
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      'SELECT id, name, is_predefined AS isPredefined FROM kb_categories WHERE id = ?',
    )
    .get(id) as { id: string; name: string; isPredefined: number } | undefined;

  if (!row) {
    throw new Error('Category not found.');
  }
  if (row.isPredefined) {
    throw new Error('Predefined categories cannot be deleted.');
  }

  const docCount = (
    db
      .prepare('SELECT COUNT(*) AS count FROM kb_documents WHERE LOWER(category) = LOWER(?)')
      .get(row.name) as { count: number }
  ).count;
  const articleCount = (
    db
      .prepare('SELECT COUNT(*) AS count FROM kb_articles WHERE LOWER(category) = LOWER(?)')
      .get(row.name) as { count: number }
  ).count;

  if (docCount > 0 || articleCount > 0) {
    throw new Error(
      `Cannot delete "${row.name}" while ${docCount + articleCount} item(s) still use this category.`,
    );
  }

  db.prepare('DELETE FROM kb_categories WHERE id = ?').run(id);
}

export function ensureCategoryExists(categoryName: string): string {
  const db = getKnowledgeDb();
  const trimmed = categoryName.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return 'General Information';
  }
  const existing = db
    .prepare('SELECT name FROM kb_categories WHERE LOWER(name) = LOWER(?)')
    .get(trimmed) as { name: string } | undefined;
  if (existing) {
    return existing.name;
  }
  const created = createCategory(trimmed);
  return created.name;
}

export function getMetrics(): KnowledgeBaseMetrics {
  const db = getKnowledgeDb();
  const docStats = db
    .prepare(
      `
      SELECT
        COUNT(*) AS totalDocuments,
        SUM(CASE WHEN status = 'processed' THEN 1 ELSE 0 END) AS processedDocuments,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failedDocuments
      FROM kb_documents
      `,
    )
    .get() as {
    totalDocuments: number;
    processedDocuments: number | null;
    failedDocuments: number | null;
  };

  const articleCount = (
    db.prepare('SELECT COUNT(*) AS count FROM kb_articles').get() as {
      count: number;
    }
  ).count;

  const categoryCount = (
    db.prepare('SELECT COUNT(*) AS count FROM kb_categories').get() as {
      count: number;
    }
  ).count;

  return {
    totalDocuments: Number(docStats.totalDocuments || 0),
    totalArticles: Number(articleCount || 0),
    totalCategories: Number(categoryCount || 0),
    processedDocuments: Number(docStats.processedDocuments || 0),
    failedDocuments: Number(docStats.failedDocuments || 0),
  };
}

export function listDocuments(): KnowledgeDocumentSummary[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        filename,
        file_type AS fileType,
        file_size AS fileSize,
        category,
        status,
        error_message AS errorMessage,
        chunk_count AS chunkCount,
        LENGTH(extracted_text) AS textLength,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM kb_documents
      ORDER BY created_at DESC
      `,
    )
    .all() as Array<{
    id: string;
    filename: string;
    fileType: KnowledgeFileType;
    fileSize: number;
    category: string;
    status: KnowledgeDocumentStatus;
    errorMessage: string | null;
    chunkCount: number;
    textLength: number;
    createdAt: string;
    updatedAt: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    filename: row.filename,
    fileType: row.fileType,
    fileSize: Number(row.fileSize),
    category: row.category,
    status: row.status,
    errorMessage: row.errorMessage || undefined,
    chunkCount: Number(row.chunkCount),
    textLength: Number(row.textLength || 0),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export function getDocumentDetail(id: string): KnowledgeDocumentDetail | null {
  const db = getKnowledgeDb();
  const row = db
    .prepare(
      `
      SELECT
        id,
        filename,
        file_type AS fileType,
        file_size AS fileSize,
        category,
        status,
        error_message AS errorMessage,
        extracted_text AS extractedText,
        chunk_count AS chunkCount,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM kb_documents
      WHERE id = ?
      `,
    )
    .get(id) as
    | {
        id: string;
        filename: string;
        fileType: KnowledgeFileType;
        fileSize: number;
        category: string;
        status: KnowledgeDocumentStatus;
        errorMessage: string | null;
        extractedText: string;
        chunkCount: number;
        createdAt: string;
        updatedAt: string;
      }
    | undefined;

  if (!row) {
    return null;
  }

  return {
    id: row.id,
    filename: row.filename,
    fileType: row.fileType,
    fileSize: Number(row.fileSize),
    category: row.category,
    status: row.status,
    errorMessage: row.errorMessage || undefined,
    extractedText: row.extractedText || '',
    chunkCount: Number(row.chunkCount),
    textLength: (row.extractedText || '').length,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function insertDocumentRecord(params: {
  id?: string;
  filename: string;
  fileType: KnowledgeFileType;
  fileSize: number;
  category: string;
  status: KnowledgeDocumentStatus;
  errorMessage?: string;
  extractedText?: string;
  chunkCount?: number;
}): KnowledgeDocumentSummary {
  const db = getKnowledgeDb();
  const id = params.id || createId('doc');
  const now = new Date().toISOString();
  const extractedText = params.extractedText ?? '';
  const chunkCount = params.chunkCount ?? 0;

  db.prepare(
    `
    INSERT INTO kb_documents (
      id, filename, file_type, file_size, category, status,
      error_message, extracted_text, chunk_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    id,
    params.filename,
    params.fileType,
    params.fileSize,
    params.category,
    params.status,
    params.errorMessage ?? null,
    extractedText,
    chunkCount,
    now,
    now,
  );

  return {
    id,
    filename: params.filename,
    fileType: params.fileType,
    fileSize: params.fileSize,
    category: params.category,
    status: params.status,
    errorMessage: params.errorMessage,
    chunkCount,
    textLength: extractedText.length,
    createdAt: now,
    updatedAt: now,
  };
}

export function deleteDocument(id: string): boolean {
  const db = getKnowledgeDb();
  db.prepare(
    "DELETE FROM kb_chunks WHERE source_type = 'document' AND source_id = ?",
  ).run(id);
  const result = db.prepare('DELETE FROM kb_documents WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function listArticles(): KnowledgeArticle[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        title,
        category,
        content,
        chunk_count AS chunkCount,
        created_at AS createdAt,
        updated_at AS updatedAt
      FROM kb_articles
      ORDER BY updated_at DESC
      `,
    )
    .all() as Array<{
    id: string;
    title: string;
    category: string;
    content: string;
    chunkCount: number;
    createdAt: string;
    updatedAt: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    category: row.category,
    content: row.content,
    chunkCount: Number(row.chunkCount),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export function insertArticleRecord(params: {
  id?: string;
  title: string;
  category: string;
  content: string;
  chunkCount: number;
}): KnowledgeArticle {
  const db = getKnowledgeDb();
  const id = params.id || createId('art');
  const now = new Date().toISOString();

  db.prepare(
    `
    INSERT INTO kb_articles (id, title, category, content, chunk_count, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(id, params.title, params.category, params.content, params.chunkCount, now, now);

  return {
    id,
    title: params.title,
    category: params.category,
    content: params.content,
    chunkCount: params.chunkCount,
    createdAt: now,
    updatedAt: now,
  };
}

export function updateArticleRecord(params: {
  id: string;
  title: string;
  category: string;
  content: string;
  chunkCount: number;
}): KnowledgeArticle | null {
  const db = getKnowledgeDb();
  const existing = db
    .prepare('SELECT created_at AS createdAt FROM kb_articles WHERE id = ?')
    .get(params.id) as { createdAt: string } | undefined;

  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  db.prepare(
    `
    UPDATE kb_articles
    SET title = ?, category = ?, content = ?, chunk_count = ?, updated_at = ?
    WHERE id = ?
    `,
  ).run(
    params.title,
    params.category,
    params.content,
    params.chunkCount,
    now,
    params.id,
  );

  return {
    id: params.id,
    title: params.title,
    category: params.category,
    content: params.content,
    chunkCount: params.chunkCount,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}

export function deleteArticle(id: string): boolean {
  const db = getKnowledgeDb();
  db.prepare(
    "DELETE FROM kb_chunks WHERE source_type = 'article' AND source_id = ?",
  ).run(id);
  const result = db.prepare('DELETE FROM kb_articles WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function replaceSourceChunks(params: {
  sourceType: 'document' | 'article';
  sourceId: string;
  sourceTitle: string;
  category: string;
  chunks: Array<{ content: string; embedding: number[] | null }>;
}): void {
  const db = getKnowledgeDb();
  const now = new Date().toISOString();

  db.prepare(
    'DELETE FROM kb_chunks WHERE source_type = ? AND source_id = ?',
  ).run(params.sourceType, params.sourceId);

  const insertStmt = db.prepare(
    `
    INSERT INTO kb_chunks (
      id, source_type, source_id, source_title, category, chunk_index, content, embedding, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  );

  params.chunks.forEach((chunk, index) => {
    insertStmt.run(
      createId('chk'),
      params.sourceType,
      params.sourceId,
      params.sourceTitle,
      params.category,
      index,
      chunk.content,
      chunk.embedding ? JSON.stringify(chunk.embedding) : null,
      now,
    );
  });
}

export function listAllChunks(): StoredChunkRow[] {
  const db = getKnowledgeDb();
  const rows = db
    .prepare(
      `
      SELECT
        id,
        source_type AS sourceType,
        source_id AS sourceId,
        source_title AS sourceTitle,
        category,
        chunk_index AS chunkIndex,
        content,
        embedding
      FROM kb_chunks
      ORDER BY created_at DESC, chunk_index ASC
      `,
    )
    .all() as Array<{
    id: string;
    sourceType: 'document' | 'article';
    sourceId: string;
    sourceTitle: string;
    category: string;
    chunkIndex: number;
    content: string;
    embedding: string | null;
  }>;

  return rows.map((row) => {
    let parsedEmbedding: number[] | null = null;
    if (row.embedding) {
      try {
        const parsed = JSON.parse(row.embedding) as unknown;
        if (Array.isArray(parsed)) {
          parsedEmbedding = parsed.map(Number);
        }
      } catch {
        parsedEmbedding = null;
      }
    }
    return {
      id: row.id,
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      sourceTitle: row.sourceTitle,
      category: row.category,
      chunkIndex: Number(row.chunkIndex),
      content: row.content,
      embedding: parsedEmbedding,
    };
  });
}

export function getKnowledgeBaseOverview(): KnowledgeBaseOverview {
  return {
    metrics: getMetrics(),
    categories: listCategories(),
    documents: listDocuments(),
    articles: listArticles(),
  };
}
