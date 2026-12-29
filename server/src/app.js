import express from 'express';
import helmet from 'helmet';
import { ApiError } from './errors.js';
import { isDuplicateKeyError } from './db/database.js';
import { requireAuth, requireSuperAdmin } from './auth/sessions.js';
import { createAuthRouter } from './routes/auth.js';
import { createFilesRouter } from './routes/files.js';
import { createFoldersRouter } from './routes/folders.js';
import { createSyncRouter } from './routes/sync.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createAdminRouter } from './routes/admin.js';
import { createShareRouter } from './routes/share.js';
import { createSmsSender } from './services/sms.js';
import { loadSmsSettings } from './services/smsSettings.js';

/**
 * Build the Express application around an initialized database + config.
 * Kept separate from server.js so tests can start it on an ephemeral port.
 * `smsSender` can be injected so tests never send real SMS messages.
 */
export function createApp({ config, db, smsSender }) {
  const app = express();
  const sms = smsSender ?? createSmsSender(config);
  // Super-admin SMS overrides live in MySQL. Hydrate them once before serving
  // API traffic so OTP sign-in uses the saved settings right after a restart.
  const smsSettingsReady = loadSmsSettings(db, config).catch((err) => {
    console.error('[selfcloud] Could not load admin SMS settings:', err.message);
  });
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          // Developer credit avatar is the only external image allowed.
          imgSrc: ["'self'", 'data:', 'blob:', 'https://avatars.githubusercontent.com'],
          mediaSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'data:'],
          objectSrc: ["'self'", 'blob:'],
          frameSrc: ["'self'", 'blob:'],
          // Helmet enables this by default, but on a plain-HTTP LAN deployment
          // it makes browsers rewrite the UI's assets and API calls to https://
          // and the app stops loading. HTTPS is handled by the reverse proxy.
          upgradeInsecureRequests: null,
        },
      },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );

  // Optional CORS for a separately hosted web frontend. The bundled web UI and
  // Android app are same-origin/no-origin and do not need this.
  if (config.corsOrigins.length > 0) {
    app.use((req, res, next) => {
      const origin = req.get('origin');
      if (origin && config.corsOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Max-Age', '600');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '1mb' }));
  app.use((_req, _res, next) => {
    smsSettingsReady.then(() => next());
  });

  if (config.logRequests) {
    app.use((req, res, next) => {
      const started = Date.now();
      res.on('finish', () => {
        if (req.path.startsWith('/api/')) {
          console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started} ms)`);
        }
      });
      next();
    });
  }

  // Public health probe (no credentials or file data exposed).
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', name: 'SelfCloud', version: '1.0.0', time: new Date().toISOString() });
  });

  app.use('/api/auth', createAuthRouter({ db, config, smsSender: sms }));

  const auth = requireAuth(db);
  app.use('/api/files', auth, createFilesRouter({ db, config }));
  app.use('/api/folders', auth, createFoldersRouter({ db }));
  app.use('/api/sync', auth, createSyncRouter({ db }));
  app.use('/api/dashboard', auth, createDashboardRouter({ db, config }));
  // Super-admin only: user accounts and per-user storage management.
  app.use('/api/admin', auth, requireSuperAdmin(), createAdminRouter({ db, config }));

  app.use('/api', (_req, _res, next) => {
    next(new ApiError(404, 'not_found', 'API route not found.'));
  });

  // Public share links (/s/<token>): anonymous access to explicitly shared files only.
  app.use('/s', createShareRouter({ db, config }));

  // Bundled zero-build web UI (HTML + CSS + vanilla JS).
  app.use(
    express.static(config.publicDir, {
      index: 'index.html',
      etag: true,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  // 404 for unknown non-API paths.
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      res.status(404).send('Not found');
      return;
    }
    next(new ApiError(404, 'not_found', 'Route not found.'));
  });

  // Central JSON error handler.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }

    let error = err;
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      error = new ApiError(400, 'invalid_json', 'Request body is not valid JSON.');
    } else if (err?.type === 'entity.too.large') {
      error = new ApiError(413, 'payload_too_large', 'JSON request body is too large.');
    } else if (isDuplicateKeyError(err)) {
      // Services translate the known unique indexes themselves; this is a safety net.
      error = new ApiError(409, 'conflict', 'The operation conflicts with existing data.');
    }

    let status = 500;
    let code = 'internal_error';
    let message = 'An unexpected server error occurred.';
    let details;
    if (error instanceof ApiError) {
      status = error.status;
      code = error.code;
      message = error.message;
      details = error.details;
    } else if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
      status = err.status;
      code = err.code || 'request_error';
      message = err.message;
    } else {
      console.error('[selfcloud] Unhandled error:', err);
    }

    const payload = { error: { code, message } };
    if (details !== undefined) payload.error.details = details;
    res.status(status).json(payload);
  });

  app.locals.db = db;
  app.locals.config = config;
  return app;
}
