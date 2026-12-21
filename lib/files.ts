export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB total limit
export const VERCEL_SAFE_PROXY_BYTES = 4 * 1024 * 1024; // 4 MB safe serverless body limit

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const FILE_CATEGORIES = [
  'Receipt',
  'Document',
  'Photo',
  'Video',
  'Other Files',
] as const;

export type FileCategory = (typeof FILE_CATEGORIES)[number];

export type FileRow = {
  id: string;
  space_id: string;
  drive_file_id: string;
  drive_owner_id: string;
  folder_id: string | null;
  name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string | null;
  category: string;
  expiry_date: string | null;
  uploaded_by: string;
  created_at: string;
};

export function subfolderKeyForCategory(category: string): 'receipts' | 'documents' | 'photos' | 'videos' | 'other' {
  switch (category) {
    case 'Receipt': return 'receipts';
    case 'Photo': return 'photos';
    case 'Video': return 'videos';
    case 'Document':
    case 'Contract':
    case 'ID': return 'documents';
    default: return 'other';
  }
}

export function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n\0\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'file';
  return cleaned.length > 140 ? cleaned.slice(0, 140) : cleaned;
}

export function isAllowedMime(mime: string): boolean {
  return (ALLOWED_MIME_TYPES as readonly string[]).includes(mime);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
