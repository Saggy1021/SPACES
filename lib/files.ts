export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB bounded limit

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const FILE_CATEGORIES = ['Document', 'Receipt', 'Contract', 'ID', 'Other'] as const;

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
  category: (typeof FILE_CATEGORIES)[number];
  expiry_date: string | null;
  uploaded_by: string;
  created_at: string;
};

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
