import { formatBytes } from './format';
import type { UploadError, UploadErrorCode } from './types';

/**
 * Matches a file against an <input accept> string:
 * MIME wildcards ("image/*"), exact MIME ("image/png") and extensions (".heic").
 * Files with an empty MIME type (common for HEIC) only match by extension or "*".
 */
export function matchesAccept(file: Pick<File, 'name' | 'type'>, accept: string | undefined): boolean {
  if (!accept || !accept.trim()) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || '').toLowerCase();
  return accept
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) => {
      if (rule === '*' || rule === '*/*') return true;
      if (rule.startsWith('.')) return name.endsWith(rule);
      if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
      return type === rule;
    });
}

export function checkFile(
  file: File,
  opts: { accept?: string; maxSize?: number; minSize?: number },
): UploadError | null {
  if (!matchesAccept(file, opts.accept)) {
    return { code: 'file-invalid-type', message: `${file.name} is not a supported file type` };
  }
  if (opts.maxSize != null && file.size > opts.maxSize) {
    return { code: 'file-too-large', message: `File is larger than ${formatBytes(opts.maxSize)}` };
  }
  if (opts.minSize != null && file.size < opts.minSize) {
    return { code: 'file-too-small', message: `File is smaller than ${formatBytes(opts.minSize)}` };
  }
  return null;
}

const UPLOAD_ERROR_CODES: ReadonlySet<string> = new Set<UploadErrorCode>([
  'file-invalid-type',
  'file-too-large',
  'file-too-small',
  'upload-failed',
  'aborted',
  'too-many-files',
  'custom',
]);

function isUploadErrorCode(code: unknown): code is UploadErrorCode {
  return typeof code === 'string' && UPLOAD_ERROR_CODES.has(code);
}

export function toUploadError(e: unknown, fallback: UploadError['code'] = 'upload-failed'): UploadError {
  // Check AbortError first: DOMException has a numeric `code` (20) that would otherwise pass the check below.
  if (e && typeof e === 'object' && (e as { name?: unknown }).name === 'AbortError') {
    return { code: 'aborted', message: 'Upload cancelled', cause: e };
  }
  if (typeof e === 'string') return { code: 'custom', message: e };
  // Only pass through objects that are already UploadErrors, not Node-style errors like { code: 'ECONNRESET' }.
  if (e && typeof e === 'object' && isUploadErrorCode((e as { code?: unknown }).code) && typeof (e as { message?: unknown }).message === 'string') {
    return e as UploadError;
  }
  if (e instanceof Error) return { code: fallback, message: e.message, cause: e };
  return { code: fallback, message: 'Upload failed', cause: e };
}
