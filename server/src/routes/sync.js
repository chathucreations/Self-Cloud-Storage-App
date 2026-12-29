import { Router } from 'express';
import { ApiError, asyncHandler } from '../errors.js';
import { compareSync, getChanges } from '../services/syncService.js';

function parseIntParam(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function createSyncRouter({ db }) {
  const router = Router();

  // GET /api/sync/changes?cursor=0&limit=200
  router.get(
    '/changes',
    asyncHandler(async (req, res) => {
      const cursor = parseIntParam(req.query.cursor, 0, { min: 0 });
      const limit = parseIntParam(req.query.limit, 200, { min: 1, max: 500 });
      res.json(await getChanges(db, req.auth.userId, { cursor, limit }));
    }),
  );

  // POST /api/sync/compare  { folderId?, mode?, localItems: [...] }
  router.post(
    '/compare',
    asyncHandler(async (req, res) => {
      if (!req.is('application/json')) {
        throw new ApiError(415, 'unsupported_media_type', 'Send JSON with Content-Type: application/json.');
      }
      res.json(await compareSync(db, req.auth.userId, req.body));
    }),
  );

  return router;
}
