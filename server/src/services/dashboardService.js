import { serializeNode } from './nodeService.js';
import { toIso } from '../utils/dates.js';

const RECENT_FILES_LIMIT = 8;
const ACTIVITY_LIMIT = 12;

// Storage categories in display order. File classification is done in SQL so
// totals are computed in the database, not by loading every row into Node.
const TYPE_KINDS = ['images', 'videos', 'audio', 'documents', 'archives', 'other'];

const TYPE_CASE_SQL = `
  CASE
    WHEN mime_type LIKE 'image/%' THEN 'images'
    WHEN mime_type LIKE 'video/%' THEN 'videos'
    WHEN mime_type LIKE 'audio/%' THEN 'audio'
    WHEN mime_type = 'application/pdf'
      OR mime_type LIKE 'text/%'
      OR mime_type LIKE 'application/msword'
      OR mime_type LIKE 'application/vnd.ms-%'
      OR mime_type LIKE 'application/vnd.openxmlformats-%'
      OR mime_type LIKE 'application/vnd.oasis.%'
      OR mime_type = 'application/rtf'
      OR name LIKE '%.pdf' OR name LIKE '%.doc' OR name LIKE '%.docx'
      OR name LIKE '%.xls' OR name LIKE '%.xlsx' OR name LIKE '%.ppt' OR name LIKE '%.pptx'
      OR name LIKE '%.odt' OR name LIKE '%.ods' OR name LIKE '%.odp'
      OR name LIKE '%.txt' OR name LIKE '%.md' OR name LIKE '%.csv' OR name LIKE '%.rtf'
      THEN 'documents'
    WHEN mime_type IN ('application/zip', 'application/x-zip-compressed', 'application/x-rar-compressed',
                       'application/vnd.rar', 'application/x-7z-compressed', 'application/x-tar',
                       'application/gzip', 'application/x-gzip', 'application/x-bzip2', 'application/x-xz')
      OR name LIKE '%.zip' OR name LIKE '%.rar' OR name LIKE '%.7z' OR name LIKE '%.tar'
      OR name LIKE '%.gz' OR name LIKE '%.bz2' OR name LIKE '%.xz'
      THEN 'archives'
    ELSE 'other'
  END`;

async function firstRow(db, sql, params) {
  const [rows] = await db.execute(sql, params);
  return rows[0] ?? null;
}

/**
 * GET /api/dashboard — overview scoped to the authenticated user.
 * Aggregates storage usage, file-type breakdown, recent files and the latest
 * change-feed activity. Nothing here exposes other users' data or server paths.
 */
export async function getDashboard(db, config, auth) {
  const ownerId = auth.userId;

  const [totalsRows] = await db.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'file' THEN size ELSE 0 END), 0) AS used_bytes,
       COALESCE(SUM(type = 'file'), 0) AS file_count,
       COALESCE(SUM(type = 'folder'), 0) AS folder_count
     FROM nodes
     WHERE owner_id = ? AND deleted_at IS NULL`,
    [ownerId],
  );
  const totals = totalsRows[0] ?? {};

  const [typeRows] = await db.execute(
    `SELECT ${TYPE_CASE_SQL} AS kind, COUNT(*) AS count, COALESCE(SUM(size), 0) AS bytes
       FROM nodes
      WHERE owner_id = ? AND deleted_at IS NULL AND type = 'file'
      GROUP BY kind`,
    [ownerId],
  );
  const byKind = new Map(
    typeRows.map((row) => [row.kind, { count: Number(row.count), bytes: Number(row.bytes) }]),
  );
  const types = TYPE_KINDS.map((kind) => ({
    kind,
    count: byKind.get(kind)?.count ?? 0,
    bytes: byKind.get(kind)?.bytes ?? 0,
  }));

  const [recentRows] = await db.execute(
    `SELECT id, owner_id, parent_id, type, name, name_key, size, mime_type,
            storage_key, hash, version, created_at, updated_at, modified_at,
            change_seq, deleted_at, share_token, shared_at
       FROM nodes
      WHERE owner_id = ? AND deleted_at IS NULL AND type = 'file'
      ORDER BY updated_at DESC, name_key ASC, id ASC
      LIMIT ${RECENT_FILES_LIMIT}`,
    [ownerId],
  );

  const [activityRows] = await db.execute(
    `SELECT id, node_id, action, item_type, name, parent_id, version, size, mime_type,
            hash, modified_at, created_at, updated_at, changed_at
       FROM changes
      WHERE owner_id = ?
      ORDER BY id DESC
      LIMIT ${ACTIVITY_LIMIT}`,
    [ownerId],
  );

  const activityCountRow = await firstRow(
    db,
    'SELECT COUNT(*) AS count FROM changes WHERE owner_id = ?',
    [ownerId],
  );

  const userRow = await firstRow(
    db,
    'SELECT id, username, phone, `role`, created_at FROM users WHERE id = ? LIMIT 1',
    [ownerId],
  );
  const sessionRow = await firstRow(
    db,
    'SELECT expires_at FROM sessions WHERE id = ? LIMIT 1',
    [auth.sessionId],
  );

  return {
    user: {
      id: userRow ? Number(userRow.id) : ownerId,
      username: userRow?.username ?? auth.username,
      role: userRow?.role === 'super_admin' ? 'super_admin' : 'user',
      phone: userRow?.phone ?? null,
      createdAt: toIso(userRow?.created_at),
    },
    session: {
      expiresAt: toIso(sessionRow?.expires_at),
    },
    storage: {
      usedBytes: Number(totals.used_bytes ?? 0),
      fileCount: Number(totals.file_count ?? 0),
      folderCount: Number(totals.folder_count ?? 0),
      types,
    },
    limits: {
      maxUploadBytes: config.maxFileSizeBytes,
    },
    recentFiles: recentRows.map(serializeNode),
    activity: activityRows.map((row) => ({
      seq: Number(row.id),
      action: row.action,
      id: row.node_id,
      type: row.item_type,
      name: row.name ?? null,
      parentId: row.parent_id ?? null,
      version: row.version === null || row.version === undefined ? null : Number(row.version),
      size: row.size === null || row.size === undefined ? null : Number(row.size),
      mimeType: row.mime_type ?? null,
      at: toIso(row.changed_at),
    })),
    activityCount: Number(activityCountRow?.count ?? 0),
    server: {
      version: '1.0.0',
      time: new Date().toISOString(),
    },
  };
}
