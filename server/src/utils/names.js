import { ApiError } from '../errors.js';

export const MAX_NAME_LENGTH = 200;

/** Lowercase, Unicode-normalized key used for case-insensitive uniqueness. */
export function nameKey(name) {
  return name.normalize('NFC').toLowerCase();
}

/**
 * Validate and canonicalize a single file/folder name.
 *
 * Rules:
 *  - Unicode NFC, no control characters, trimmed, no trailing dots/spaces
 *  - must not be empty, "." or ".."
 *  - must not contain "/" or "\" (path separators are never accepted)
 *  - at most 200 characters
 *
 * Uploads pass their original filename through `fileNameFromUpload`, which
 * takes the basename first; create/rename/move return 400 for unsafe input.
 */
export function sanitizeName(input) {
  if (typeof input !== 'string') {
    throw new ApiError(400, 'invalid_name', 'Name must be a string.');
  }
  let name = input
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/[. ]+$/g, '');

  if (name === '' || name === '.' || name === '..') {
    throw new ApiError(400, 'invalid_name', 'Name is empty or reserved.');
  }
  if (/[\\/]/.test(name)) {
    throw new ApiError(400, 'invalid_name', 'Name cannot contain path separators.');
  }
  if ([...name].length > MAX_NAME_LENGTH) {
    throw new ApiError(
      400,
      'invalid_name',
      `Name must be at most ${MAX_NAME_LENGTH} characters long.`,
    );
  }
  return name;
}

/** Fix common mojibake when multipart filenames arrive as latin1-decoded UTF-8. */
export function decodeOriginalName(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return '';
  // Already decoded to real Unicode beyond latin1 -> leave untouched.
  for (const ch of raw) {
    if (ch.codePointAt(0) > 0xff) return raw;
  }
  const bytes = Buffer.from(raw, 'latin1');
  const decoded = bytes.toString('utf8');
  if (!decoded.includes('\ufffd') && decoded !== raw) return decoded;
  return raw;
}

/** Derive a safe filename from a multipart upload; only the basename is kept. */
export function fileNameFromUpload(originalName) {
  const decoded = decodeOriginalName(originalName);
  const normalized = decoded.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  try {
    return sanitizeName(base);
  } catch {
    return 'file';
  }
}

/**
 * Normalize a client relative sync path ("Photos/2025/a.jpg").
 * Every segment is sanitized; absolute paths and "." / ".." segments fail.
 */
export function normalizeSyncPath(input) {
  if (typeof input !== 'string' || input.length === 0) {
    throw new ApiError(400, 'invalid_path', 'Path must be a non-empty string.');
  }
  if (input.includes('\0') || input.startsWith('/') || input.startsWith('\\')) {
    throw new ApiError(400, 'invalid_path', 'Path must be relative.');
  }
  const rawSegments = input.replace(/\\/g, '/').split('/');
  if (rawSegments.length > 64) {
    throw new ApiError(400, 'invalid_path', 'Path is nested too deeply.');
  }
  const segments = [];
  for (const raw of rawSegments) {
    if (raw === '' || raw === '.' || raw === '..') {
      throw new ApiError(400, 'invalid_path', 'Path contains an unsafe segment.');
    }
    segments.push(sanitizeName(raw));
  }
  const normalized = segments.join('/');
  if (normalized.length > 1024) {
    throw new ApiError(400, 'invalid_path', 'Path is too long.');
  }
  return normalized;
}

export function validateUsername(input) {
  if (typeof input !== 'string') {
    throw new ApiError(400, 'invalid_username', 'Username is required.');
  }
  const username = input.trim();
  if (!/^[A-Za-z0-9._@-]{2,64}$/.test(username)) {
    throw new ApiError(
      400,
      'invalid_username',
      'Username must be 2-64 characters using letters, digits, ".", "_", "@" or "-".',
    );
  }
  return username;
}

export function validatePassword(input) {
  if (typeof input !== 'string' || input.length < 8) {
    throw new ApiError(400, 'invalid_password', 'Password must be at least 8 characters.');
  }
  if (input.length > 256) {
    throw new ApiError(400, 'invalid_password', 'Password is too long.');
  }
  return input;
}

/** Accept an ISO-8601 string or epoch milliseconds and return an ISO string. */
export function parseClientDate(value, fieldName = 'modifiedAt') {
  if (value === undefined || value === null || value === '') return null;
  let date;
  if (typeof value === 'number' && Number.isFinite(value)) {
    date = new Date(value);
  } else if (typeof value === 'string') {
    date = new Date(value);
  } else {
    throw new ApiError(400, 'invalid_date', `${fieldName} must be an ISO-8601 date.`);
  }
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(400, 'invalid_date', `${fieldName} is not a valid date.`);
  }
  // Sanity bounds guard against accidental millisecond/second mix-ups.
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2200) {
    throw new ApiError(400, 'invalid_date', `${fieldName} is outside the supported range.`);
  }
  return date.toISOString();
}
