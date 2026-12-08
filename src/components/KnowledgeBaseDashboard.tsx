import {
  AlertCircle,
  BookText,
  CheckCircle2,
  Clock,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Menu,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createKnowledgeArticle,
  createKnowledgeCategory,
  deleteKnowledgeArticle,
  deleteKnowledgeCategory,
  deleteKnowledgeDocument,
  fetchDocumentDetail,
  fetchKnowledgeOverview,
  KbApiError,
  searchKnowledge,
  updateKnowledgeArticle,
  uploadKnowledgeDocument,
} from '../services/kbApi.ts';
import type {
  KnowledgeArticle,
  KnowledgeBaseOverview,
  KnowledgeDocumentDetail,
  KnowledgeDocumentStatus,
  KnowledgeDocumentSummary,
  KnowledgeSearchResult,
} from '../types/support.ts';

interface KnowledgeBaseDashboardProps {
  onOpenMobileMenu: () => void;
}

type KbTab = 'documents' | 'articles' | 'categories' | 'search';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.csv'];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getStatusDisplay(status: KnowledgeDocumentStatus) {
  switch (status) {
    case 'processed':
      return {
        label: 'Processed',
        className: 'text-emerald-700',
        Icon: CheckCircle2,
      };
    case 'failed':
      return {
        label: 'Failed',
        className: 'text-red-700',
        Icon: XCircle,
      };
    case 'processing':
      return {
        label: 'Processing',
        className: 'text-amber-700',
        Icon: Clock,
      };
  }
}

export function KnowledgeBaseDashboard({
  onOpenMobileMenu,
}: KnowledgeBaseDashboardProps) {
  const [overview, setOverview] = useState<KnowledgeBaseOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<KbTab>('documents');

  // Filters
  const [docSearch, setDocSearch] = useState('');
  const [docCategoryFilter, setDocCategoryFilter] = useState('all');
  const [docStatusFilter, setDocStatusFilter] = useState<'all' | 'processed' | 'failed'>('all');

  const [articleSearch, setArticleSearch] = useState('');
  const [articleCategoryFilter, setArticleCategoryFilter] = useState('all');

  // Upload modal state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadCategory, setUploadCategory] = useState('Frequently Asked Questions (FAQs)');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Article modal state
  const [isArticleModalOpen, setIsArticleModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<KnowledgeArticle | null>(null);
  const [articleTitle, setArticleTitle] = useState('');
  const [articleCategory, setArticleCategory] = useState('Frequently Asked Questions (FAQs)');
  const [articleContent, setArticleContent] = useState('');
  const [isSavingArticle, setIsSavingArticle] = useState(false);
  const [articleError, setArticleError] = useState<string | null>(null);

  // Document viewer modal state
  const [viewingDoc, setViewingDoc] = useState<KnowledgeDocumentDetail | null>(null);
  const [isViewingLoading, setIsViewingLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: 'document'; id: string; label: string }
    | { type: 'article'; id: string; label: string }
    | { type: 'category'; id: string; label: string }
    | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Category creation state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  // Semantic search state
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticCategory, setSemanticCategory] = useState('all');
  const [semanticResults, setSemanticResults] = useState<KnowledgeSearchResult[]>([]);
  const [semanticIndexedCount, setSemanticIndexedCount] = useState<number | null>(null);
  const [hasSearchedSemantic, setHasSearchedSemantic] = useState(false);
  const [isSearchingSemantic, setIsSearchingSemantic] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoadError(null);
    try {
      const data = await fetchKnowledgeOverview();
      setOverview(data);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load Knowledge Base data.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const categories = overview?.categories ?? [];
  const documents = overview?.documents ?? [];
  const articles = overview?.articles ?? [];
  const metrics = overview?.metrics ?? {
    totalDocuments: 0,
    totalArticles: 0,
    totalCategories: 0,
    processedDocuments: 0,
    failedDocuments: 0,
  };

  const filteredDocuments = useMemo(() => {
    const query = docSearch.trim().toLowerCase();
    return documents.filter((doc) => {
      if (docCategoryFilter !== 'all' && doc.category !== docCategoryFilter) {
        return false;
      }
      if (docStatusFilter !== 'all' && doc.status !== docStatusFilter) {
        return false;
      }
      if (query) {
        return (
          doc.filename.toLowerCase().includes(query) ||
          doc.category.toLowerCase().includes(query) ||
          doc.fileType.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [documents, docSearch, docCategoryFilter, docStatusFilter]);

  const filteredArticles = useMemo(() => {
    const query = articleSearch.trim().toLowerCase();
    return articles.filter((art) => {
      if (articleCategoryFilter !== 'all' && art.category !== articleCategoryFilter) {
        return false;
      }
      if (query) {
        return (
          art.title.toLowerCase().includes(query) ||
          art.content.toLowerCase().includes(query) ||
          art.category.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [articles, articleSearch, articleCategoryFilter]);

  const validateSelectedFile = (file: File): string | null => {
    const lowerName = file.name.toLowerCase();
    const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      return 'Unsupported file format. Please choose a PDF, DOCX, TXT, or CSV file.';
    }
    if (file.size === 0) {
      return 'This file is empty. Please choose a file containing readable text.';
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return `File size (${formatFileSize(file.size)}) exceeds the 10 MB limit.`;
    }
    return null;
  };

  const handleFilePicked = (file: File | null) => {
    setUploadError(null);
    setUploadSuccess(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const validationErr = validateSelectedFile(file);
    if (validationErr) {
      setSelectedFile(null);
      setUploadError(validationErr);
      return;
    }
    setSelectedFile(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || isUploading) return;

    const validationErr = validateSelectedFile(selectedFile);
    if (validationErr) {
      setUploadError(validationErr);
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setUploadSuccess(null);

    try {
      const { document } = await uploadKnowledgeDocument(
        selectedFile,
        uploadCategory,
      );
      await loadOverview();
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setUploadSuccess(
        `Processed "${document.filename}" into ${document.chunkCount} searchable section(s).`,
      );
      setActionBanner({
        type: 'success',
        message: `"${document.filename}" was uploaded and indexed into ${document.category}.`,
      });
      setIsUploadOpen(false);
    } catch (err) {
      await loadOverview();
      if (err instanceof KbApiError && err.document?.status === 'failed') {
        setUploadError(
          `${err.message} (Recorded in Documents table under Failed status.)`,
        );
      } else {
        setUploadError(
          err instanceof Error ? err.message : 'Unable to upload document.',
        );
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleOpenViewDocument = async (doc: KnowledgeDocumentSummary) => {
    setViewerError(null);
    setViewingDoc(null);
    setIsViewingLoading(true);
    try {
      const { document } = await fetchDocumentDetail(doc.id);
      setViewingDoc(document);
    } catch (err) {
      setViewerError(
        err instanceof Error ? err.message : 'Unable to load document content.',
      );
    } finally {
      setIsViewingLoading(false);
    }
  };

  const openNewArticleModal = () => {
    setEditingArticle(null);
    setArticleTitle('');
    setArticleCategory(
      categories[0]?.name || 'Frequently Asked Questions (FAQs)',
    );
    setArticleContent('');
    setArticleError(null);
    setIsArticleModalOpen(true);
  };

  const openEditArticleModal = (article: KnowledgeArticle) => {
    setEditingArticle(article);
    setArticleTitle(article.title);
    setArticleCategory(article.category);
    setArticleContent(article.content);
    setArticleError(null);
    setIsArticleModalOpen(true);
  };

  const handleArticleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingArticle) return;

    const trimmedTitle = articleTitle.trim();
    const trimmedContent = articleContent.trim();
    if (!trimmedTitle) {
      setArticleError('Please enter an article title.');
      return;
    }
    if (trimmedContent.length < 10) {
      setArticleError('Please enter at least 10 characters of article content.');
      return;
    }

    setIsSavingArticle(true);
    setArticleError(null);

    try {
      if (editingArticle) {
        await updateKnowledgeArticle(editingArticle.id, {
          title: trimmedTitle,
          category: articleCategory,
          content: trimmedContent,
        });
        setActionBanner({
          type: 'success',
          message: `Updated knowledge article "${trimmedTitle}".`,
        });
      } else {
        await createKnowledgeArticle({
          title: trimmedTitle,
          category: articleCategory,
          content: trimmedContent,
        });
        setActionBanner({
          type: 'success',
          message: `Added knowledge article "${trimmedTitle}".`,
        });
      }
      await loadOverview();
      setIsArticleModalOpen(false);
      setActiveTab('articles');
    } catch (err) {
      setArticleError(
        err instanceof Error ? err.message : 'Unable to save article.',
      );
    } finally {
      setIsSavingArticle(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.type === 'document') {
        await deleteKnowledgeDocument(deleteTarget.id);
      } else if (deleteTarget.type === 'article') {
        await deleteKnowledgeArticle(deleteTarget.id);
      } else {
        await deleteKnowledgeCategory(deleteTarget.id);
      }
      await loadOverview();
      setActionBanner({
        type: 'success',
        message: `Removed "${deleteTarget.label}".`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setActionBanner({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to delete item.',
      });
      setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreatingCategory) return;
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setCategoryError('Please enter a category name.');
      return;
    }
    setIsCreatingCategory(true);
    setCategoryError(null);
    try {
      const { category } = await createKnowledgeCategory(trimmed);
      setNewCategoryName('');
      await loadOverview();
      setActionBanner({
        type: 'success',
        message: `Created category "${category.name}".`,
      });
    } catch (err) {
      setCategoryError(
        err instanceof Error ? err.message : 'Unable to create category.',
      );
    } finally {
      setIsCreatingCategory(false);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = semanticQuery.trim();
    if (!query || isSearchingSemantic) return;
    setIsSearchingSemantic(true);
    setSemanticError(null);
    setHasSearchedSemantic(true);
    try {
      const res = await searchKnowledge(
        query,
        semanticCategory === 'all' ? undefined : semanticCategory,
      );
      setSemanticResults(res.results);
      setSemanticIndexedCount(res.totalIndexedChunks);
    } catch (err) {
      setSemanticError(
        err instanceof Error ? err.message : 'Search failed. Please try again.',
      );
    } finally {
      setIsSearchingSemantic(false);
    }
  };

  return (
    <div className="flex flex-1 min-w-0 flex-col bg-slate-50/70 h-full overflow-y-auto">
      <header className="flex flex-wrap items-center justify-between gap-4 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
            aria-label="Open navigation menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              Knowledge Base Management
            </h1>
            <p className="text-xs text-slate-500 truncate">
              Upload company documents, manage articles, and power AI customer answers
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setUploadError(null);
              setUploadSuccess(null);
              setSelectedFile(null);
              if (categories.length > 0 && !categories.some((c) => c.name === uploadCategory)) {
                setUploadCategory(categories[0].name);
              }
              setIsUploadOpen(true);
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 text-xs font-semibold text-sky-800 hover:bg-sky-100 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-sky-600"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>Upload Document</span>
          </button>

          <button
            type="button"
            onClick={openNewArticleModal}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>New Article</span>
          </button>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 space-y-6">
        {actionBanner && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm flex items-center justify-between gap-3 ${
              actionBanner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
            role="status"
          >
            <div className="flex items-center gap-2.5">
              {actionBanner.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 text-red-700 shrink-0" />
              )}
              <span>{actionBanner.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              className="text-slate-500 hover:text-slate-900 p-1 rounded-lg"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {loadError && (
          <div
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-3"
            role="alert"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadOverview()}
              className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100/50 whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Metrics Summary Row */}
        <section aria-label="Knowledge Base Metrics">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Uploaded Documents</span>
                <FileText className="h-4 w-4 text-sky-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.totalDocuments}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Knowledge Articles</span>
                <BookText className="h-4 w-4 text-sky-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.totalArticles}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Total Categories</span>
                <FolderOpen className="h-4 w-4 text-sky-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.totalCategories}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Successfully Processed</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.processedDocuments}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 col-span-2 sm:col-span-1">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                <span>Failed Uploads</span>
                <XCircle className="h-4 w-4 text-red-600 shrink-0" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {isLoading ? '—' : metrics.failedDocuments}
              </div>
            </div>
          </div>
        </section>

        {/* Segmented Tab Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center gap-1 rounded-xl bg-slate-200/70 p-1 overflow-x-auto max-w-full"
            role="tablist"
            aria-label="Knowledge Base sections"
          >
            {(
              [
                { id: 'documents', label: `Documents (${documents.length})` },
                { id: 'articles', label: `Articles (${articles.length})` },
                { id: 'categories', label: `Categories (${categories.length})` },
                { id: 'search', label: 'Search Knowledge' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-2 focus-visible:outline-sky-600 ${
                  activeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab 1: Searchable Uploaded Documents Table */}
        {activeTab === 'documents' && (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Search documents by name or type..."
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={docCategoryFilter}
                  onChange={(e) => setDocCategoryFilter(e.target.value)}
                  aria-label="Filter documents by category"
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>

                <select
                  value={docStatusFilter}
                  onChange={(e) =>
                    setDocStatusFilter(
                      e.target.value as 'all' | 'processed' | 'failed',
                    )
                  }
                  aria-label="Filter documents by status"
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="processed">Processed</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
            </div>

            {isLoading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-12 rounded-xl bg-slate-100 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredDocuments.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto h-11 w-11 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-700 mb-3">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {documents.length === 0
                    ? 'No documents uploaded yet'
                    : 'No documents match your filters'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  {documents.length === 0
                    ? 'Upload PDF, DOCX, TXT, or CSV files containing policies, FAQs, or product guides so the AI assistant can answer customer questions accurately.'
                    : 'Try clearing your search text or changing the category/status filter.'}
                </p>
                {documents.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setIsUploadOpen(true)}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Upload First Document</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 sm:px-5">Document Name</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Upload Date</th>
                      <th className="py-3 px-4">Processing Status</th>
                      <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredDocuments.map((doc) => {
                      const statusMeta = getStatusDisplay(doc.status);
                      return (
                        <tr
                          key={doc.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-4 sm:px-5">
                            <div className="font-medium text-slate-900 break-all">
                              {doc.filename}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                              <span className="uppercase">{doc.fileType}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatFileSize(doc.fileSize)}</span>
                              {doc.status === 'processed' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {doc.chunkCount}{' '}
                                    {doc.chunkCount === 1 ? 'section' : 'sections'}
                                  </span>
                                </>
                              )}
                            </div>
                            {doc.status === 'failed' && doc.errorMessage && (
                              <div className="mt-1 text-xs text-red-700">
                                {doc.errorMessage}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-medium text-slate-700">
                            {doc.category}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDate(doc.createdAt)}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${statusMeta.className}`}
                            >
                              <statusMeta.Icon className="h-3.5 w-3.5 shrink-0" />
                              <span>{statusMeta.label}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleOpenViewDocument(doc)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    type: 'document',
                                    id: doc.id,
                                    label: doc.filename,
                                  })
                                }
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* Tab 2: Knowledge Articles */}
        {activeTab === 'articles' && (
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={articleSearch}
                  onChange={(e) => setArticleSearch(e.target.value)}
                  placeholder="Search articles by title or content..."
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </div>

              <div className="flex items-center gap-2.5">
                <select
                  value={articleCategoryFilter}
                  onChange={(e) => setArticleCategoryFilter(e.target.value)}
                  aria-label="Filter articles by category"
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredArticles.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto h-11 w-11 rounded-xl bg-sky-50 border border-sky-100 flex items-center justify-center text-sky-700 mb-3">
                  <BookText className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {articles.length === 0
                    ? 'No knowledge articles created yet'
                    : 'No articles match your search'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  {articles.length === 0
                    ? 'Write concise policy articles, FAQ entries, or troubleshooting guides directly in the dashboard.'
                    : 'Try adjusting your search keywords or category filter.'}
                </p>
                {articles.length === 0 && (
                  <button
                    type="button"
                    onClick={openNewArticleModal}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Create First Article</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredArticles.map((article) => (
                  <div
                    key={article.id}
                    className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                        <span className="font-medium text-sky-700">
                          {article.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Updated {formatDate(article.updatedAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {article.chunkCount}{' '}
                          {article.chunkCount === 1 ? 'section' : 'sections'}
                        </span>
                      </div>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900">
                        {article.title}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {article.content}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditArticleModal(article)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            type: 'article',
                            id: article.id,
                            label: article.title,
                          })
                        }
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Tab 3: Categories */}
        {activeTab === 'categories' && (
          <section className="space-y-5">
            <form
              onSubmit={handleCreateCategory}
              className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-[220px]">
                <label
                  htmlFor="new-category-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Create Additional Category
                </label>
                <input
                  id="new-category-input"
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => {
                    setNewCategoryName(e.target.value);
                    setCategoryError(null);
                  }}
                  placeholder="e.g., Warranty & Repairs or Enterprise Plans"
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
                {categoryError && (
                  <p className="mt-1.5 text-xs text-red-700">{categoryError}</p>
                )}
              </div>
              <button
                type="submit"
                disabled={isCreatingCategory}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>{isCreatingCategory ? 'Adding...' : 'Add Category'}</span>
              </button>
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4 sm:px-5">Category Name</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Documents</th>
                    <th className="py-3 px-4 text-right">Articles</th>
                    <th className="py-3 px-4 sm:px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {categories.map((cat) => {
                    const inUse = cat.documentCount + cat.articleCount > 0;
                    return (
                      <tr key={cat.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 sm:px-5 font-medium text-slate-900">
                          {cat.name}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500">
                          {cat.isPredefined ? 'Predefined' : 'Custom'}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 text-right tabular-nums">
                          {cat.documentCount}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 text-right tabular-nums">
                          {cat.articleCount}
                        </td>
                        <td className="py-3 px-4 sm:px-5 text-right">
                          {cat.isPredefined ? (
                            <span className="text-xs text-slate-400">System</span>
                          ) : (
                            <button
                              type="button"
                              disabled={inUse}
                              title={
                                inUse
                                  ? 'Reassign or delete items in this category first'
                                  : 'Delete custom category'
                              }
                              onClick={() =>
                                setDeleteTarget({
                                  type: 'category',
                                  id: cat.id,
                                  label: cat.name,
                                })
                              }
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40 disabled:pointer-events-none"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Tab 4: Semantic Search Tester */}
        {activeTab === 'search' && (
          <section className="space-y-4">
            <form
              onSubmit={handleSemanticSearch}
              className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3"
            >
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Search Knowledge Base
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Test semantic and keyword retrieval across all processed documents and articles—the same search used automatically by the AI Support Assistant.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={semanticQuery}
                    onChange={(e) => setSemanticQuery(e.target.value)}
                    placeholder="Ask a question (e.g., What is your refund policy?)"
                    className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                  />
                </div>
                <select
                  value={semanticCategory}
                  onChange={(e) => setSemanticCategory(e.target.value)}
                  aria-label="Filter search by category"
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-sky-500 focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!semanticQuery.trim() || isSearchingSemantic}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>{isSearchingSemantic ? 'Searching...' : 'Search'}</span>
                </button>
              </div>
              {semanticError && (
                <p className="text-xs text-red-700">{semanticError}</p>
              )}
            </form>

            {hasSearchedSemantic && !isSearchingSemantic && (
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                {semanticIndexedCount === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    The knowledge base is currently empty. Upload a document or create an article first.
                  </div>
                ) : semanticResults.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No relevant sections matched "{semanticQuery}". The AI chatbot will inform customers that verified information is unavailable and offer human support.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {semanticResults.map((result) => (
                      <div key={result.chunkId} className="p-4 sm:px-5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {result.sourceTitle}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-sky-700 font-medium">
                              {result.category}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-500 capitalize">
                              {result.sourceType}
                            </span>
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            Match {Math.round(result.score * 100)}%
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                          {result.content}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Upload Document Modal */}
      {isUploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-doc-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 id="upload-doc-title" className="text-base font-semibold text-slate-900">
                Upload Knowledge Document
              </h2>
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close upload dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="upload-category-select"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Category
                </label>
                <select
                  id="upload-category-select"
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="kb-file-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Document File (PDF, DOCX, TXT, CSV · max 10 MB)
                </label>
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const dropped = e.dataTransfer.files?.[0] ?? null;
                    handleFilePicked(dropped);
                  }}
                  className="rounded-xl border border-dashed border-sky-300 bg-sky-50/50 p-5 text-center"
                >
                  <Upload className="h-6 w-6 text-sky-600 mx-auto mb-2" />
                  <p className="text-xs text-slate-700">
                    {selectedFile ? (
                      <span className="font-semibold text-slate-900">
                        {selectedFile.name} ({formatFileSize(selectedFile.size)})
                      </span>
                    ) : (
                      'Drag and drop a file here, or click below to browse'
                    )}
                  </p>
                  <input
                    id="kb-file-input"
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.csv"
                    onChange={(e) =>
                      handleFilePicked(e.target.files?.[0] ?? null)
                    }
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3 inline-flex items-center rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-50"
                  >
                    {selectedFile ? 'Choose Different File' : 'Select File'}
                  </button>
                </div>
              </div>

              {uploadError && (
                <div
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2"
                  role="alert"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              {uploadSuccess && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                  {uploadSuccess}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsUploadOpen(false)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!selectedFile || isUploading}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {isUploading ? 'Extracting & Indexing...' : 'Upload & Process'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Article Modal */}
      {isArticleModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="article-modal-title"
        >
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h2 id="article-modal-title" className="text-base font-semibold text-slate-900">
                {editingArticle ? 'Edit Knowledge Article' : 'New Knowledge Article'}
              </h2>
              <button
                type="button"
                onClick={() => setIsArticleModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close article dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleArticleSubmit} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="article-title-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Article Title
                </label>
                <input
                  id="article-title-input"
                  type="text"
                  value={articleTitle}
                  onChange={(e) => setArticleTitle(e.target.value)}
                  placeholder="e.g., Standard Refund & Return Eligibility"
                  className="w-full h-10 rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                />
              </div>

              <div>
                <label
                  htmlFor="article-category-select"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Category
                </label>
                <select
                  id="article-category-select"
                  value={articleCategory}
                  onChange={(e) => setArticleCategory(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="article-content-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Article Content
                </label>
                <textarea
                  id="article-content-input"
                  rows={7}
                  value={articleContent}
                  onChange={(e) => setArticleContent(e.target.value)}
                  placeholder="Write clear, accurate policy details, step-by-step instructions, or FAQ answers..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-sm text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100 leading-relaxed"
                />
              </div>

              {articleError && (
                <div
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-center gap-2"
                  role="alert"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{articleError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsArticleModalOpen(false)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingArticle}
                  className="h-10 rounded-xl bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {isSavingArticle
                    ? 'Saving...'
                    : editingArticle
                      ? 'Save Changes'
                      : 'Publish Article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Document Detail Viewer Modal */}
      {(viewingDoc || isViewingLoading || viewerError) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="viewer-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
              <div className="min-w-0 pr-3">
                <h2
                  id="viewer-modal-title"
                  className="text-base font-semibold text-slate-900 truncate"
                >
                  {viewingDoc ? viewingDoc.filename : 'Document Details'}
                </h2>
                {viewingDoc && (
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                    <span>{viewingDoc.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="uppercase">{viewingDoc.fileType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatFileSize(viewingDoc.fileSize)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Uploaded {formatDate(viewingDoc.createdAt)}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setViewingDoc(null);
                  setViewerError(null);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"
                aria-label="Close document viewer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {isViewingLoading && (
                <div className="py-8 text-center text-xs text-slate-500">
                  Loading extracted document content...
                </div>
              )}
              {viewerError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
                  {viewerError}
                </div>
              )}
              {viewingDoc && viewingDoc.status === 'failed' && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <div className="font-semibold">Document processing failed</div>
                  <p className="mt-1 text-xs">
                    {viewingDoc.errorMessage ||
                      'Text could not be extracted from this file.'}
                  </p>
                </div>
              )}
              {viewingDoc && viewingDoc.status === 'processed' && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-600">
                    Extracted Text ({viewingDoc.chunkCount}{' '}
                    {viewingDoc.chunkCount === 1 ? 'section' : 'sections'} indexed)
                  </div>
                  <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800 leading-relaxed font-sans">
                    {viewingDoc.extractedText}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl p-5 space-y-4">
            <h2 id="delete-modal-title" className="text-base font-semibold text-slate-900">
              Confirm Deletion
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Are you sure you want to delete{' '}
              <span className="font-semibold text-slate-900">
                "{deleteTarget.label}"
              </span>
              ? The AI support assistant will immediately stop using this content.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={isDeleting}
                className="h-10 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
