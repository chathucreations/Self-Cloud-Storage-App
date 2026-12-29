import fsp from 'node:fs/promises';
import fs from 'node:fs';
import { ApiError } from '../errors.js';

/**
 * Types a browser can render safely inline. Everything else is always sent as
 * an attachment. SVG is deliberately excluded because it can carry scripts.
 */
export function isInlineSafe(mimeType) {
  const value = (mimeType || '').toLowerCase();
  if (value === 'application/pdf' || value === 'text/plain') return true;
  if (value.startsWith('image/') && value !== 'image/svg+xml') return true;
  if (value.startsWith('audio/') || value.startsWith('video/')) return true;
  return false;
}

export function contentDisposition(kind, filename) {
  const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download';
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Stream a stored file to the response. Shared by the authenticated download
 * route and the public share-link download route.
 *
 * `cacheControl` defaults to the private cache policy of authenticated
 * downloads; public share downloads pass "no-store" so revoking a link takes
 * effect immediately.
 */
export async function sendNodeFile({
  res,
  next,
  blobStore,
  node,
  inline = false,
  cacheControl = 'private, no-cache',
}) {
  const absolutePath = blobStore.absolutePath(node.storage_key);
  try {
    await fsp.access(absolutePath, fs.constants.R_OK);
  } catch {
    throw new ApiError(404, 'blob_missing', 'File content is missing on the server.');
  }

  const mimeType = node.mime_type || 'application/octet-stream';
  const kind = inline && isInlineSafe(mimeType) ? 'inline' : 'attachment';
  const headers = {
    'Content-Type': mimeType,
    'Content-Disposition': contentDisposition(kind, node.name),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': cacheControl,
    ETag: `"sha256-${node.hash}"`,
    'Last-Modified': new Date(node.modified_at).toUTCString(),
  };
  if (kind === 'inline') {
    headers['Content-Security-Policy'] =
      "default-src 'none'; img-src 'self' data: blob:; media-src 'self'; style-src 'unsafe-inline'; object-src 'self'";
  }
  res.sendFile(
    absolutePath,
    { acceptRanges: true, cacheControl: false, dotfiles: 'deny', headers },
    (err) => {
      if (!err) return;
      if (res.headersSent) {
        res.destroy();
      } else {
        next(err);
      }
    },
  );
}
