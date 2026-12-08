import path from 'node:path';
import { parse as parseCsv } from 'csv-parse/sync';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import type { KnowledgeFileType } from '../types/support.ts';

export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_EXTENSIONS: Record<string, KnowledgeFileType> = {
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.txt': 'txt',
  '.csv': 'csv',
};

const ALLOWED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/octet-stream', // Some browsers send octet-stream for .csv/.docx
]);

export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'document');
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 140) || 'uploaded_document';
}

export function detectAllowedFileType(
  filename: string,
  mimeType?: string,
): KnowledgeFileType | null {
  const ext = path.extname(filename).toLowerCase();
  const mappedType = ALLOWED_EXTENSIONS[ext];
  if (!mappedType) {
    return null;
  }
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())) {
    // Allow if extension matches known safe document types only when browser sets generic/empty MIME,
    // reject clearly unrelated MIME types (e.g., image/*, video/*, application/x-msdownload)
    const lowerMime = mimeType.toLowerCase();
    if (
      lowerMime.startsWith('image/') ||
      lowerMime.startsWith('video/') ||
      lowerMime.startsWith('audio/') ||
      lowerMime.includes('executable') ||
      lowerMime.includes('javascript')
    ) {
      return null;
    }
  }
  return mappedType;
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractReadableTextFromBuffer(
  buffer: Buffer,
  fileType: KnowledgeFileType,
): Promise<string> {
  if (!buffer || buffer.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    throw new Error('File exceeds the 10 MB maximum upload limit.');
  }

  switch (fileType) {
    case 'pdf': {
      const header = buffer.subarray(0, 5).toString('ascii');
      if (!header.startsWith('%PDF')) {
        throw new Error(
          'This file does not appear to be a valid PDF document.',
        );
      }
      const { text } = await extractText(new Uint8Array(buffer), {
        mergePages: true,
      });
      const normalized = normalizeExtractedText(
        typeof text === 'string' ? text : '',
      );
      if (!normalized) {
        throw new Error(
          'No readable text could be extracted from this PDF. Scanned image-only PDFs require OCR text first.',
        );
      }
      return normalized;
    }

    case 'docx': {
      // DOCX files are ZIP archives starting with PK\x03\x04
      if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        throw new Error(
          'This file does not appear to be a valid DOCX Word document.',
        );
      }
      const result = await mammoth.extractRawText({ buffer });
      const normalized = normalizeExtractedText(result.value || '');
      if (!normalized) {
        throw new Error(
          'The DOCX document appears to contain no readable text.',
        );
      }
      return normalized;
    }

    case 'txt': {
      if (buffer.includes(0x00)) {
        throw new Error(
          'This TXT file appears to contain binary data rather than plain text.',
        );
      }
      const normalized = normalizeExtractedText(buffer.toString('utf-8'));
      if (!normalized) {
        throw new Error('The TXT file contains no readable text.');
      }
      return normalized;
    }

    case 'csv': {
      if (buffer.includes(0x00)) {
        throw new Error(
          'This CSV file appears to contain binary data rather than text.',
        );
      }
      const rawText = buffer.toString('utf-8').replace(/^\uFEFF/, '').trim();
      if (!rawText) {
        throw new Error('The CSV file is empty.');
      }
      const records = parseCsv(rawText, {
        skip_empty_lines: true,
        relax_column_count: true,
      }) as string[][];

      if (!records || records.length === 0) {
        throw new Error('No readable rows were found in the CSV file.');
      }

      const headers = records[0].map((cell) => String(cell).trim());
      const hasHeader =
        records.length > 1 && headers.some((h) => h.length > 0 && h.length < 60);

      const formattedRows = (hasHeader ? records.slice(1) : records).map(
        (row, idx) => {
          if (hasHeader) {
            const pairs = row
              .map((val, colIdx) => {
                const key = headers[colIdx] || `Column ${colIdx + 1}`;
                const cleanVal = String(val ?? '').trim();
                return cleanVal ? `${key}: ${cleanVal}` : '';
              })
              .filter(Boolean);
            return pairs.join(' | ');
          }
          const cleanCells = row
            .map((val) => String(val ?? '').trim())
            .filter(Boolean);
          return cleanCells.length > 0
            ? `Row ${idx + 1}: ${cleanCells.join(' | ')}`
            : '';
        },
      );

      const normalized = normalizeExtractedText(
        formattedRows.filter(Boolean).join('\n\n'),
      );
      if (!normalized) {
        throw new Error('No readable cell values were found in the CSV file.');
      }
      return normalized;
    }
  }
}

export function splitTextIntoChunks(
  text: string,
  maxChunkChars = 1000,
  overlapChars = 150,
): string[] {
  const normalized = normalizeExtractedText(text);
  if (!normalized) {
    return [];
  }
  if (normalized.length <= maxChunkChars) {
    return [normalized];
  }

  const paragraphs = normalized.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const chunks: string[] = [];
  let current = '';

  const pushChunk = (value: string) => {
    const trimmed = value.trim();
    if (trimmed) {
      chunks.push(trimmed);
    }
  };

  for (const para of paragraphs) {
    if (para.length > maxChunkChars) {
      if (current.trim()) {
        pushChunk(current);
        current = '';
      }
      // Split oversized paragraph by sentence or fixed window with overlap
      let start = 0;
      while (start < para.length) {
        let end = Math.min(start + maxChunkChars, para.length);
        if (end < para.length) {
          const sentenceBreak = para.lastIndexOf('. ', end);
          const spaceBreak = para.lastIndexOf(' ', end);
          if (sentenceBreak > start + maxChunkChars * 0.5) {
            end = sentenceBreak + 1;
          } else if (spaceBreak > start + maxChunkChars * 0.5) {
            end = spaceBreak;
          }
        }
        pushChunk(para.slice(start, end));
        if (end >= para.length) break;
        start = Math.max(end - overlapChars, start + 1);
      }
      continue;
    }

    const candidate = current ? `${current}\n\n${para}` : para;
    if (candidate.length <= maxChunkChars) {
      current = candidate;
    } else {
      pushChunk(current);
      const tail =
        overlapChars > 0 && current.length > overlapChars
          ? current.slice(-overlapChars).trimStart()
          : '';
      current = tail && `${tail}\n\n${para}`.length <= maxChunkChars
        ? `${tail}\n\n${para}`
        : para;
    }
  }

  if (current.trim()) {
    pushChunk(current);
  }

  return chunks;
}
