import { ApiError } from '../errors.js';
import {
  ROOT_ID,
  resolveFolder,
  rootItem,
  serializeNode,
} from './nodeService.js';
import { normalizeSyncPath, parseClientDate } from '../utils/names.js';
import { toIso } from '../utils/dates.js';

const MAX_LOCAL_ITEMS = 10000;

async function latestCursor(db) {
  const [rows] = await db.execute('SELECT COALESCE(MAX(id), 0) AS max_id FROM changes');
  return Number(rows[0].max_id);
}

function basename(relativePath) {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1 ? relativePath : relativePath.slice(slash + 1);
}

function dirname(relativePath) {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1 ? '' : relativePath.slice(0, slash);
}

function depthOf(relativePath) {
  return relativePath === '' ? 0 : relativePath.split('/').length;
}

function ancestorsOf(relativePath) {
  const parts = relativePath.split('/');
  const ancestors = [];
  for (let i = 1; i < parts.length; i += 1) {
    ancestors.push(parts.slice(0, i).join('/'));
  }
  return ancestors;
}

/**
 * GET /api/sync/changes — ordered delta feed backed by the `changes` table.
 * Cursors are opaque integers: store `nextCursor` and send it as `cursor` next time.
 */
export async function getChanges(db, ownerId, { cursor = 0, limit = 200 } = {}) {
  const safeLimit = Math.min(500, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 200));
  const safeCursor = Math.max(0, Number.isFinite(cursor) ? Math.floor(cursor) : 0);
  const [rows] = await db.execute(
    `SELECT id, node_id, action, item_type, name, parent_id, version, size, mime_type, hash,
            modified_at, created_at, updated_at, changed_at
       FROM changes
      WHERE owner_id = ? AND id > ?
      ORDER BY id ASC
      LIMIT ${safeLimit + 1}`,
    [ownerId, safeCursor],
  );
  const hasMore = rows.length > safeLimit;
  const page = hasMore ? rows.slice(0, safeLimit) : rows;
  const newest = await latestCursor(db);

  const changes = page.map((row) => {
    if (row.action === 'delete') {
      return {
        seq: Number(row.id),
        action: 'delete',
        id: row.node_id,
        type: row.item_type,
        name: row.name,
        parentId: row.parent_id ?? null,
        version: row.version,
        deletedAt: toIso(row.changed_at),
      };
    }
    return {
      seq: Number(row.id),
      action: 'upsert',
      item: {
        id: row.node_id,
        type: row.item_type,
        name: row.name,
        parentId: row.parent_id ?? null,
        size: Number(row.size ?? 0),
        mimeType: row.mime_type ?? null,
        hash: row.hash ?? null,
        version: Number(row.version ?? 1),
        syncStatus: 'synced',
        createdAt: toIso(row.created_at),
        updatedAt: toIso(row.updated_at),
        modifiedAt: toIso(row.modified_at),
        changeSeq: Number(row.id),
      },
    };
  });

  // When the page is complete, jump the cursor to the global head so events
  // belonging to other users are skipped instead of re-scanned forever.
  const nextCursor = hasMore ? Number(page[page.length - 1].id) : Math.max(newest, safeCursor);
  return {
    cursor: safeCursor,
    nextCursor,
    latestCursor: newest,
    hasMore,
    changes,
  };
}

/**
 * POST /api/sync/compare — compare a client's local tree with a server folder.
 *
 * `mode: "backup"` (default) is local -> server: local new/changed files are
 * queued for upload and extra remote files are reported in `remoteOnly`.
 *
 * `mode: "two-way"` additionally queues remote-only/newer files in `toDownload`
 * and reports equal-timestamp content mismatches as conflicts.
 */
export async function compareSync(db, ownerId, body = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'invalid_body', 'Request body must be a JSON object.');
  }
  const mode = body.mode === 'two-way' ? 'two-way' : 'backup';
  if (body.mode !== undefined && body.mode !== 'backup' && body.mode !== 'two-way') {
    throw new ApiError(400, 'invalid_mode', 'mode must be "backup" or "two-way".');
  }
  const localItems = body.localItems ?? [];
  if (!Array.isArray(localItems)) {
    throw new ApiError(400, 'invalid_items', 'localItems must be an array.');
  }
  if (localItems.length > MAX_LOCAL_ITEMS) {
    throw new ApiError(413, 'too_many_items', `At most ${MAX_LOCAL_ITEMS} local items are allowed per comparison.`);
  }

  const scope = await resolveFolder(db, ownerId, body.folderId ?? ROOT_ID);
  const scopeId = scope.id ?? null;

  // ---- Build the remote subtree index, keyed by lowercase relative path ----
  const selectChildrenSql = `SELECT id, owner_id, parent_id, type, name, size, mime_type, storage_key, hash,
            version, created_at, updated_at, modified_at, change_seq, share_token, shared_at
       FROM nodes
      WHERE owner_id = ? AND parent_id <=> ? AND deleted_at IS NULL
      ORDER BY name_key ASC`;
  const remoteByKey = new Map();
  const remoteFolders = [];
  const queue = [{ parentId: scopeId, prefix: '' }];
  while (queue.length > 0) {
    const { parentId, prefix } = queue.shift();
    const [children] = await db.execute(selectChildrenSql, [ownerId, parentId]);
    for (const row of children) {
      const path = prefix ? `${prefix}/${row.name}` : row.name;
      const key = path.toLowerCase();
      remoteByKey.set(key, { path, row });
      if (row.type === 'folder') {
        remoteFolders.push({ path, row });
        queue.push({ parentId: row.id, prefix: path });
      }
    }
  }

  const conflicts = [];
  const conflictKeys = new Set();
  const addConflict = (path, reason, message, extra = {}) => {
    const key = `${path.toLowerCase()}|${reason}`;
    if (conflictKeys.has(key)) return;
    conflictKeys.add(key);
    conflicts.push({ path, reason, message, ...extra });
  };

  // ---- Normalize local entries ----
  const localByKey = new Map();
  for (const raw of localItems) {
    const rawPath = raw && typeof raw.path === 'string' ? raw.path : '';
    try {
      if (!raw || typeof raw !== 'object') throw new ApiError(400, 'invalid_item', 'Item must be an object.');
      const path = normalizeSyncPath(raw.path);
      const key = path.toLowerCase();
      const type = raw.type === undefined ? 'file' : raw.type;
      if (type !== 'file' && type !== 'folder') {
        throw new ApiError(400, 'invalid_item', 'type must be "file" or "folder".');
      }
      if (localByKey.has(key)) {
        addConflict(path, 'duplicate_local_path', 'Two local items map to the same server path.');
        continue;
      }
      let hash = null;
      if (type === 'file' && raw.hash !== undefined && raw.hash !== null && raw.hash !== '') {
        if (typeof raw.hash !== 'string' || !/^[0-9a-fA-F]{64}$/.test(raw.hash)) {
          throw new ApiError(400, 'invalid_hash', 'hash must be a 64-character hex SHA-256 digest.');
        }
        hash = raw.hash.toLowerCase();
      }
      let size = 0;
      if (type === 'file' && raw.size !== undefined && raw.size !== null) {
        const parsedSize = Number(raw.size);
        if (!Number.isFinite(parsedSize) || parsedSize < 0) {
          throw new ApiError(400, 'invalid_size', 'size must be a non-negative number.');
        }
        size = Math.floor(parsedSize);
      }
      let modifiedAt = null;
      if (type === 'file' && raw.modifiedAt !== undefined && raw.modifiedAt !== null) {
        modifiedAt = parseClientDate(raw.modifiedAt, 'modifiedAt');
      }
      localByKey.set(key, { path, key, type, hash, size, modifiedAt });
    } catch (err) {
      addConflict(rawPath, 'invalid_item', err.message || 'Invalid local item.');
    }
  }

  // Infer missing parent directories from explicit file/folder paths.
  for (const entry of [...localByKey.values()]) {
    let hierarchyOk = true;
    for (const ancestor of ancestorsOf(entry.path)) {
      const key = ancestor.toLowerCase();
      const existing = localByKey.get(key);
      if (existing && existing.type === 'file') {
        addConflict(entry.path, 'invalid_hierarchy', `"${ancestor}" is both a file and a parent folder.`);
        hierarchyOk = false;
        break;
      }
      if (!existing) {
        localByKey.set(key, {
          path: ancestor,
          key,
          type: 'folder',
          hash: null,
          size: 0,
          modifiedAt: null,
          implicit: true,
        });
      }
    }
    if (!hierarchyOk) entry.invalid = true;
  }

  const localEntries = [...localByKey.values()].sort((a, b) => {
    const depthDiff = depthOf(a.path) - depthOf(b.path);
    return depthDiff !== 0 ? depthDiff : a.path.localeCompare(b.path);
  });

  const toCreateFolders = [];
  const toUpload = [];
  const toDownload = [];
  const remoteOnly = [];
  const blockedDirs = new Set();
  let unchanged = 0;

  const hasBlockedAncestor = (relativePath) =>
    ancestorsOf(relativePath).some((ancestor) => blockedDirs.has(ancestor.toLowerCase()));

  // ---- Local folders: decide whether they exist remotely ----
  for (const entry of localEntries) {
    if (entry.type !== 'folder') continue;
    if (hasBlockedAncestor(entry.path)) {
      blockedDirs.add(entry.key);
      continue;
    }
    const remote = remoteByKey.get(entry.key);
    if (!remote) {
      toCreateFolders.push({ path: entry.path });
    } else if (remote.row.type !== 'folder') {
      blockedDirs.add(entry.key);
      addConflict(entry.path, 'type_mismatch', 'A local folder has the same path as a remote file.', {
        remoteId: remote.row.id,
      });
    }
  }

  const sameContent = (entry, remoteRow) => {
    if (entry.hash && remoteRow.hash) {
      return entry.hash === String(remoteRow.hash).toLowerCase();
    }
    // Fallback when the client does not hash: compare size and modification time.
    if (entry.size !== Number(remoteRow.size)) return false;
    if (!entry.modifiedAt) return true;
    return new Date(remoteRow.modified_at).getTime() >= new Date(entry.modifiedAt).getTime();
  };

  // ---- Local files ----
  for (const entry of localEntries) {
    if (entry.type !== 'file') continue;
    if (entry.invalid) continue;
    if (hasBlockedAncestor(entry.path)) continue;

    const remote = remoteByKey.get(entry.key);
    if (!remote) {
      toUpload.push({
        path: entry.path,
        parentPath: dirname(entry.path),
        name: basename(entry.path),
        existingId: null,
        overwrite: false,
        reason: 'new',
        size: entry.size,
        hash: entry.hash,
        modifiedAt: entry.modifiedAt,
      });
      continue;
    }
    if (remote.row.type !== 'file') {
      addConflict(entry.path, 'type_mismatch', 'A local file has the same path as a remote folder.', {
        remoteId: remote.row.id,
      });
      continue;
    }
    if (sameContent(entry, remote.row)) {
      unchanged += 1;
      continue;
    }

    if (mode === 'backup') {
      toUpload.push({
        path: entry.path,
        parentPath: dirname(entry.path),
        name: basename(entry.path),
        existingId: remote.row.id,
        overwrite: true,
        reason: 'modified',
        size: entry.size,
        hash: entry.hash,
        modifiedAt: entry.modifiedAt,
      });
      continue;
    }

    // two-way conflict resolution: newer modification time wins.
    if (!entry.modifiedAt) {
      addConflict(entry.path, 'conflict', 'Content differs and the local item has no modifiedAt timestamp.', {
        remoteId: remote.row.id,
      });
      continue;
    }
    const localTime = new Date(entry.modifiedAt).getTime();
    const remoteTime = new Date(remote.row.modified_at).getTime();
    if (localTime > remoteTime) {
      toUpload.push({
        path: entry.path,
        parentPath: dirname(entry.path),
        name: basename(entry.path),
        existingId: remote.row.id,
        overwrite: true,
        reason: 'modified_local',
        size: entry.size,
        hash: entry.hash,
        modifiedAt: entry.modifiedAt,
      });
    } else if (remoteTime > localTime) {
      toDownload.push({
        path: remote.path,
        reason: 'modified_remote',
        item: serializeNode(remote.row),
      });
    } else {
      addConflict(entry.path, 'conflict', 'Content differs but local and remote modification times are equal.', {
        remoteId: remote.row.id,
      });
    }
  }

  // ---- Remote-only entries ----
  for (const [key, remote] of remoteByKey) {
    if (localByKey.has(key)) continue;
    if (mode === 'backup') {
      remoteOnly.push({ path: remote.path, item: serializeNode(remote.row) });
    } else if (remote.row.type === 'folder') {
      toDownload.push({ path: remote.path, reason: 'new_folder', item: serializeNode(remote.row) });
    } else {
      toDownload.push({ path: remote.path, reason: 'new', item: serializeNode(remote.row) });
    }
  }
  if (mode === 'two-way') {
    // Create parent folders before child files and folders before files at the same depth.
    toDownload.sort((a, b) => {
      const aFolder = a.item.type === 'folder' ? 0 : 1;
      const bFolder = b.item.type === 'folder' ? 0 : 1;
      if (aFolder !== bFolder) return aFolder - bFolder;
      const depthDiff = depthOf(a.path) - depthOf(b.path);
      return depthDiff !== 0 ? depthDiff : a.path.localeCompare(b.path);
    });
  }

  const folders = [
    { id: scope.is_root ? ROOT_ID : scope.id, path: '' },
    ...remoteFolders.map((f) => ({ id: f.row.id, path: f.path })),
  ];

  return {
    mode,
    scopeFolder: scope.is_root ? rootItem() : serializeNode(scope),
    folders,
    toCreateFolders,
    toUpload,
    toDownload,
    remoteOnly,
    conflicts,
    unchanged,
    cursor: await latestCursor(db),
    summary: {
      localItems: localEntries.length,
      remoteItems: remoteByKey.size,
      toCreateFolders: toCreateFolders.length,
      toUpload: toUpload.length,
      toDownload: toDownload.length,
      remoteOnly: remoteOnly.length,
      conflicts: conflicts.length,
      unchanged,
    },
  };
}
