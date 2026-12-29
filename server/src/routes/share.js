import { Router } from 'express';
import { asyncHandler } from '../errors.js';
import { BlobStore } from '../storage/blobStore.js';
import { findSharedFile } from '../services/nodeService.js';
import { sendNodeFile } from '../utils/fileResponse.js';

const DEVELOPER = {
  name: 'Buddhika Chathuranga',
  role: 'Senior Software Engineer',
  avatarUrl: 'https://avatars.githubusercontent.com/u/185432816?v=4',
};

function isTruthy(value) {
  return ['true', '1', 'yes', 'on'].includes(String(value ?? '').toLowerCase());
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 100 ? size.toFixed(0) : size >= 10 ? size.toFixed(1) : size.toFixed(2)} ${units[unit]}`;
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const text = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(date);
    return `${text} UTC`;
  } catch {
    return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  }
}

/** How a shared file can be previewed safely in the browser. */
function previewKind(node) {
  const mime = String(node.mime_type || '').toLowerCase();
  if (mime === 'image/svg+xml') return null; // scripts inside SVG must never run
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'text/plain') return 'text';
  return null;
}

function typeLabel(node) {
  const kind = previewKind(node);
  if (kind === 'image') return 'Image';
  if (kind === 'video') return 'Video';
  if (kind === 'audio') return 'Audio';
  if (kind === 'pdf') return 'PDF document';
  if (kind === 'text') return 'Text file';
  return 'File';
}

function iconSvg() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/><path d="M14 2v6h6"/></svg>';
}

function brandSvg() {
  return '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#2563eb"/><path d="M20 43a11 11 0 0 1-1.3-21.9A13 13 0 0 1 43 22.5 10 10 0 0 1 44 43H20z" fill="none" stroke="white" stroke-width="4" stroke-linejoin="round"/></svg>';
}

function previewHtml(node, token) {
  const kind = previewKind(node);
  const name = escapeHtml(node.name);
  const src = `/s/${encodeURIComponent(token)}/download?inline=1`;
  if (kind === 'image') {
    return `<img class="share-image" src="${src}" alt="${name}">`;
  }
  if (kind === 'video') {
    return `<video class="share-media" controls preload="metadata" src="${src}"></video>`;
  }
  if (kind === 'audio') {
    return `<div class="share-audio-wrap"><div class="share-audio-icon">${iconSvg()}</div><audio class="share-audio" controls preload="metadata" src="${src}"></audio></div>`;
  }
  if (kind === 'pdf' || kind === 'text') {
    return `<iframe class="share-frame" src="${src}" title="${name}"></iframe>`;
  }
  return `<div class="share-fallback"><div class="share-fallback-icon">${iconSvg()}</div><p class="share-fallback-title">${name}</p><p>Preview isn’t available for this file type.<br>Download it to open it on your device.</p></div>`;
}

function pageShell({ title, body }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#2563eb">
  <meta name="robots" content="noindex, nofollow">
  <title>${escapeHtml(title)}</title>
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%232563eb'/%3E%3Cpath d='M20 43a11 11 0 0 1-1.3-21.9A13 13 0 0 1 43 22.5 10 10 0 0 1 44 43H20z' fill='none' stroke='white' stroke-width='4' stroke-linejoin='round'/%3E%3C/svg%3E">
  <link rel="stylesheet" href="/share.css?v=20261229">
</head>
<body>
  <header class="share-header">
    <a class="share-brand" href="/" title="SelfCloud">${brandSvg()}<span>SelfCloud</span></a>
    <span class="share-tag">Shared file</span>
  </header>
  ${body}
  <footer class="share-footer">
    <div>Shared with SelfCloud · Private self-hosted storage</div>
    <div class="share-dev">
      <img class="share-dev-avatar" src="${DEVELOPER.avatarUrl}" alt="${escapeHtml(DEVELOPER.name)}" width="26" height="26" referrerpolicy="no-referrer">
      <span>Developed by <strong>${escapeHtml(DEVELOPER.name)}</strong> · ${escapeHtml(DEVELOPER.role)}</span>
    </div>
  </footer>
</body>
</html>
`;
}

function sharePage(node, token) {
  const name = escapeHtml(node.name);
  const meta = [typeLabel(node), formatBytes(node.size), `Modified ${formatDate(node.modified_at)}`]
    .filter(Boolean)
    .join(' · ');
  const body = `<main class="share-main">
    <article class="share-card">
      <div class="share-file-head">
        <span class="share-file-icon">${iconSvg()}</span>
        <div class="share-file-meta">
          <h1>${name}</h1>
          <p>${escapeHtml(meta)}</p>
        </div>
      </div>
      <div class="share-preview">${previewHtml(node, token)}</div>
      <div class="share-actions">
        <a class="share-btn" href="/s/${encodeURIComponent(token)}/download" download>Download</a>
      </div>
      <p class="share-note">Anyone with this link can view and download this file. The owner can stop sharing at any time.</p>
    </article>
  </main>`;
  return pageShell({ title: `${node.name} · SelfCloud`, body });
}

function notFoundPage() {
  const body = `<main class="share-main">
    <article class="share-card share-missing">
      <div class="share-fallback-icon">${iconSvg()}</div>
      <h1>Link not available</h1>
      <p>This share link is invalid or is no longer shared.</p>
      <div class="share-actions">
        <a class="share-btn share-btn-secondary" href="/">Go to SelfCloud</a>
      </div>
    </article>
  </main>`;
  return pageShell({ title: 'Link not available · SelfCloud', body });
}

/**
 * Anonymous public share pages:
 *   GET /s/:token           HTML page with preview + download button
 *   GET /s/:token/download  the file itself (inline preview with ?inline=1)
 *
 * Unknown, revoked and deleted share tokens all answer the same 404.
 */
export function createShareRouter({ db, config }) {
  const router = Router();
  const blobStore = new BlobStore(config);

  router.get(
    '/:token',
    asyncHandler(async (req, res) => {
      const token = String(req.params.token || '');
      const node = await findSharedFile(db, token);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.type('html');
      if (!node) {
        res.status(404).send(notFoundPage());
        return;
      }
      res.status(200).send(sharePage(node, token));
    }),
  );

  router.get(
    '/:token/download',
    asyncHandler(async (req, res, next) => {
      const token = String(req.params.token || '');
      const node = await findSharedFile(db, token);
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      if (!node) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(404).json({
          error: { code: 'share_not_found', message: 'This link is invalid or is no longer shared.' },
        });
        return;
      }
      await sendNodeFile({
        res,
        next,
        blobStore,
        node,
        inline: isTruthy(req.query.inline),
        cacheControl: 'no-store',
      });
    }),
  );

  return router;
}
