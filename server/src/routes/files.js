import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import mime from 'mime-types';
import { ApiError, asyncHandler } from '../errors.js';
import { BlobStore } from '../storage/blobStore.js';
import {
  ROOT_ID,
  commitUpload,
  deleteNode,
  disableShare,
  enableShare,
  getBreadcrumb,
  getFileOrThrow,
  getNodeOrThrow,
  getShareState,
  resolveFolder,
  rootItem,
  serializeNode,
  updateNode,
} from '../services/nodeService.js';
import { toIso } from '../utils/dates.js';
import { sendNodeFile } from '../utils/fileResponse.js';
import { fileNameFromUpload, parseClientDate, sanitizeName } from '../utils/names.js';

// Column names or expressions from a fixed whitelist — never raw user input.
const SORT_COLUMNS = {
  name: 'name_key',
  modified: 'modified_at',
  size: 'size',
  type: "COALESCE(mime_type, '')",
};

function intParam(value, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

/** Escape LIKE wildcards using "!" as the escape character (ESCAPE '!'). */
function escapeLike(input) {
  return input.replace(/[!%_]/g, '!$&');
}

function isTruthy(value) {
  return ['true', '1', 'yes', 'on'].includes(String(value ?? '').toLowerCase());
}

function normalizeMime(candidate, filename) {
  // Generic octet-stream usually means the client did not know the type, so
  // prefer the extension-derived type in that case.
  if (
    typeof candidate === 'string' &&
    /^[\w.+-]+\/[\w.+-]+$/.test(candidate) &&
    candidate.toLowerCase() !== 'application/octet-stream'
  ) {
    return candidate.toLowerCase();
  }
  return mime.lookup(filename) || 'application/octet-stream';
}

export function createFilesRouter({ db, config }) {
  const router = Router();
  const blobStore = new BlobStore(config);

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, config.tmpDir),
      filename: (_req, _file, cb) => cb(null, `${randomUUID()}.upload`),
    }),
    limits: {
      fileSize: config.maxFileSizeBytes,
      files: 1,
      fields: 20,
      fieldSize: 64 * 1024,
    },
  });

  function singleFile(req, res, next) {
    upload.single('file')(req, res, (err) => {
      if (!err) {
        next();
        return;
      }
      if (req.file?.path) blobStore.removeTemp(req.file.path);
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(
            new ApiError(
              413,
              'file_too_large',
              `File exceeds the configured ${config.maxFileSizeMb} MB limit.`,
              { maxBytes: config.maxFileSizeBytes },
            ),
          );
          return;
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          next(new ApiError(400, 'unexpected_file', 'Upload exactly one file in the "file" field.'));
          return;
        }
        next(new ApiError(400, 'upload_error', err.message));
        return;
      }
      next(err);
    });
  }

  // ---------------------------------------------------------------------------
  // GET /api/files — list a folder, or search across all folders
  // ---------------------------------------------------------------------------
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const ownerId = req.auth.userId;
      const sort = String(req.query.sort ?? 'name').toLowerCase();
      const order = String(req.query.order ?? 'asc').toLowerCase();
      const type = String(req.query.type ?? 'all').toLowerCase();
      const search = String(req.query.search ?? '').trim().slice(0, 200);
      const limit = intParam(req.query.limit, 200, { min: 1, max: 500 });
      const offset = intParam(req.query.offset, 0, { min: 0 });

      if (!SORT_COLUMNS[sort]) {
        throw new ApiError(400, 'invalid_sort', 'sort must be one of: name, modified, size, type.');
      }
      if (order !== 'asc' && order !== 'desc') {
        throw new ApiError(400, 'invalid_order', 'order must be "asc" or "desc".');
      }
      if (!['all', 'file', 'folder'].includes(type)) {
        throw new ApiError(400, 'invalid_type', 'type must be one of: all, file, folder.');
      }

      // Folders always sort before files; the chosen column orders within each group.
      const direction = order === 'desc' ? 'DESC' : 'ASC';
      const orderBy = `CASE WHEN type = 'folder' THEN 0 ELSE 1 END ASC,
        ${SORT_COLUMNS[sort]} ${direction}, name_key ASC, id ASC`;
      const itemColumns = `id, parent_id, type, name, size, mime_type, hash, version, created_at,
        updated_at, modified_at, change_seq, share_token`;

      if (search !== '') {
        const like = `%${escapeLike(search)}%`;
        const where = `owner_id = ? AND deleted_at IS NULL AND name LIKE ? ESCAPE '!'
          AND (? = 'all' OR type = ?)`;
        const params = [ownerId, like, type, type];
        const [countRows] = await db.execute(
          `SELECT COUNT(*) AS count FROM nodes WHERE ${where}`,
          params,
        );
        const [rows] = await db.execute(
          `SELECT ${itemColumns} FROM nodes WHERE ${where} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`,
          params,
        );
        res.json({
          folder: null,
          breadcrumb: [rootItem()],
          items: rows.map(serializeNode),
          total: Number(countRows[0].count),
          limit,
          offset,
          sort,
          order,
          type,
          query: search,
        });
        return;
      }

      const folder = await resolveFolder(db, ownerId, req.query.folderId);
      const parentId = folder.id ?? null;
      const where = `owner_id = ? AND parent_id <=> ? AND deleted_at IS NULL
        AND (? = 'all' OR type = ?)`;
      const params = [ownerId, parentId, type, type];
      const [countRows] = await db.execute(
        `SELECT COUNT(*) AS count FROM nodes WHERE ${where}`,
        params,
      );
      const [rows] = await db.execute(
        `SELECT ${itemColumns} FROM nodes WHERE ${where} ORDER BY ${orderBy} LIMIT ${limit} OFFSET ${offset}`,
        params,
      );

      res.json({
        folder: folder.is_root ? rootItem() : serializeNode(folder),
        breadcrumb: await getBreadcrumb(db, ownerId, folder),
        items: rows.map(serializeNode),
        total: Number(countRows[0].count),
        limit,
        offset,
        sort,
        order,
        type,
        query: '',
      });
    }),
  );

  // ---------------------------------------------------------------------------
  // POST /api/files/upload — multipart/form-data, field name "file"
  // Optional fields: folderId, overwrite, clientModifiedAt
  // ---------------------------------------------------------------------------
  router.post(
    '/upload',
    singleFile,
    asyncHandler(async (req, res) => {
      const file = req.file;
      let storedKey = null;
      try {
        if (!file) {
          throw new ApiError(400, 'file_required', 'Attach a file in the multipart field named "file".');
        }
        const ownerId = req.auth.userId;
        const body = req.body ?? {};
        const folderId = req.query.folderId ?? body.folderId ?? body.parentId ?? ROOT_ID;
        const parent = await resolveFolder(db, ownerId, folderId);
        const overwrite = isTruthy(req.query.overwrite ?? body.overwrite);
        const clientModifiedAt = parseClientDate(body.clientModifiedAt ?? req.query.clientModifiedAt);
        // The upload's basename (never a path) is sanitized before it reaches the database.
        const name = fileNameFromUpload(file.originalname);
        sanitizeName(name); // defense in depth

        const hash = await blobStore.hashFile(file.path);
        const mimeType = normalizeMime(file.mimetype, name);
        storedKey = await blobStore.storeFromTemp(file.path, hash, ownerId);

        const result = await commitUpload(db, ownerId, {
          parent,
          name,
          size: file.size,
          mimeType,
          hash,
          storageKey: storedKey,
          modifiedAt: clientModifiedAt,
          overwrite,
        });
        storedKey = null; // ownership transferred to the database
        if (result.replacedStorageKey) {
          await blobStore.remove(result.replacedStorageKey);
        }
        res.status(result.created ? 201 : 200).json(result.item);
      } catch (err) {
        if (storedKey) await blobStore.remove(storedKey);
        if (file?.path) await blobStore.removeTemp(file.path);
        throw err;
      }
    }),
  );

  // ---------------------------------------------------------------------------
  // GET /api/files/:id/download — stream/download a file
  // ?inline=1 requests inline rendering for safe preview types (images, PDF, text, media)
  // Supports Range requests via res.sendFile.
  // ---------------------------------------------------------------------------
  router.get(
    '/:id/download',
    asyncHandler(async (req, res, next) => {
      const node = await getFileOrThrow(db, req.auth.userId, req.params.id);
      await sendNodeFile({
        res,
        next,
        blobStore,
        node,
        inline: isTruthy(req.query.inline),
      });
    }),
  );

  // ---------------------------------------------------------------------------
  // GET /api/files/:id — metadata for a file or folder (root is "root")
  // ---------------------------------------------------------------------------
  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      if (req.params.id === ROOT_ID) {
        res.json(rootItem());
        return;
      }
      const node = await getNodeOrThrow(db, req.auth.userId, req.params.id);
      res.json(serializeNode(node));
    }),
  );

  // ---------------------------------------------------------------------------
  // PATCH /api/files/:id — rename and/or move { name?, parentId?, expectedVersion? }
  // Works for both files and folders.
  // ---------------------------------------------------------------------------
  router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      const patch = {};
      if (Object.prototype.hasOwnProperty.call(body, 'name')) patch.name = body.name;
      if (Object.prototype.hasOwnProperty.call(body, 'parentId')) patch.parentId = body.parentId;
      if (Object.prototype.hasOwnProperty.call(body, 'expectedVersion')) {
        patch.expectedVersion = body.expectedVersion;
      }
      const item = await updateNode(db, req.auth.userId, req.params.id, patch);
      res.json(item);
    }),
  );

  // ---------------------------------------------------------------------------
  // POST /api/files/:id/move — dedicated move endpoint { parentId, expectedVersion? }
  // ---------------------------------------------------------------------------
  router.post(
    '/:id/move',
    asyncHandler(async (req, res) => {
      const body = req.body ?? {};
      if (!Object.prototype.hasOwnProperty.call(body, 'parentId')) {
        throw new ApiError(400, 'parent_required', 'parentId is required (use "root" for the top level).');
      }
      const item = await updateNode(db, req.auth.userId, req.params.id, {
        parentId: body.parentId === null ? null : body.parentId,
        expectedVersion: body.expectedVersion,
      });
      res.json(item);
    }),
  );

  // ---------------------------------------------------------------------------
  // Public share links (files only)
  //   GET    /api/files/:id/share  — current state + link
  //   POST   /api/files/:id/share  — make public (idempotent, keeps existing link)
  //   DELETE /api/files/:id/share  — revoke the link (idempotent)
  // The link points at the anonymous /s/:token page on this server.
  // ---------------------------------------------------------------------------
  function sharePayload(req, state) {
    const base = config.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
    return {
      fileId: req.params.id,
      shared: state.shared,
      shareUrl: state.shared && state.shareToken ? `${base}/s/${state.shareToken}` : null,
      sharedAt: state.shared ? toIso(state.sharedAt) : null,
    };
  }

  router.get(
    '/:id/share',
    asyncHandler(async (req, res) => {
      const state = await getShareState(db, req.auth.userId, req.params.id);
      res.json(sharePayload(req, state));
    }),
  );

  router.post(
    '/:id/share',
    asyncHandler(async (req, res) => {
      const state = await enableShare(db, req.auth.userId, req.params.id);
      res.json(sharePayload(req, state));
    }),
  );

  router.delete(
    '/:id/share',
    asyncHandler(async (req, res) => {
      const state = await disableShare(db, req.auth.userId, req.params.id);
      res.json(sharePayload(req, state));
    }),
  );

  // ---------------------------------------------------------------------------
  // DELETE /api/files/:id?recursive=true — delete a file or folder
  // ---------------------------------------------------------------------------
  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const recursive = isTruthy(req.query.recursive) || req.body?.recursive === true;
      const result = await deleteNode(db, req.auth.userId, req.params.id, { recursive });
      await Promise.allSettled(result.blobKeys.map((key) => blobStore.remove(key)));
      res.json({ deleted: true, id: result.id, deletedIds: result.deletedIds });
    }),
  );

  return router;
}
