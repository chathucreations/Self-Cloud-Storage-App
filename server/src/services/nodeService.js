import { randomBytes, randomUUID } from 'node:crypto';
import { ApiError } from '../errors.js';
import { isDuplicateKeyError, withTransaction } from '../db/database.js';
import { toIso } from '../utils/dates.js';
import { nameKey, sanitizeName } from '../utils/names.js';

export const ROOT_ID = 'root';

const NODE_COLUMNS = `id, owner_id, parent_id, type, name, name_key, size, mime_type,
  storage_key, hash, version, created_at, updated_at, modified_at, change_seq, deleted_at,
  share_token, shared_at`;

/** Public JSON representation shared by every item returned from the API. */
export function serializeNode(row) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    parentId: row.parent_id ?? null,
    size: Number(row.size ?? 0),
    mimeType: row.mime_type ?? null,
    hash: row.hash ?? null,
    version: Number(row.version ?? 1),
    syncStatus: 'synced',
    isPublic: Boolean(row.share_token),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    modifiedAt: toIso(row.modified_at),
    changeSeq: Number(row.change_seq ?? 0),
  };
}

export function rootItem() {
  return {
    id: ROOT_ID,
    type: 'folder',
    name: 'My Drive',
    parentId: null,
    size: 0,
    mimeType: null,
    hash: null,
    version: 0,
    syncStatus: 'synced',
    isPublic: false,
    createdAt: null,
    updatedAt: null,
    modifiedAt: null,
    changeSeq: 0,
  };
}

async function firstRow(db, sql, params) {
  const [rows] = await db.execute(sql, params);
  return rows[0] ?? null;
}

export async function findActiveNode(db, ownerId, id) {
  return firstRow(
    db,
    `SELECT ${NODE_COLUMNS} FROM nodes WHERE id = ? AND owner_id = ? AND deleted_at IS NULL LIMIT 1`,
    [id, ownerId],
  );
}

export async function getNodeOrThrow(db, ownerId, id) {
  const node = await findActiveNode(db, ownerId, id);
  if (!node) throw new ApiError(404, 'node_not_found', 'File or folder not found.');
  return node;
}

export async function getFileOrThrow(db, ownerId, id) {
  const node = await getNodeOrThrow(db, ownerId, id);
  if (node.type !== 'file') {
    throw new ApiError(400, 'not_a_file', 'This item is a folder, not a file.');
  }
  return node;
}

/**
 * Resolve a folder id from a request. "root", null, undefined and "" all mean
 * the user's root folder, represented by `{ id: null, is_root: true }`.
 */
export async function resolveFolder(db, ownerId, folderId) {
  if (
    folderId === undefined ||
    folderId === null ||
    folderId === '' ||
    folderId === ROOT_ID
  ) {
    return { id: null, is_root: true, name: 'My Drive', parent_id: null };
  }
  const folder = await findActiveNode(db, ownerId, String(folderId));
  if (!folder) throw new ApiError(404, 'folder_not_found', 'Target folder not found.');
  if (folder.type !== 'folder') {
    throw new ApiError(400, 'not_a_folder', 'Target item is not a folder.');
  }
  return folder;
}

export async function getBreadcrumb(db, ownerId, folderRow) {
  const crumbs = [{ id: ROOT_ID, name: 'My Drive' }];
  if (!folderRow || folderRow.is_root) return crumbs;

  const chain = [];
  let current = folderRow;
  let guard = 0;
  while (current && !current.is_root && guard < 100) {
    chain.unshift({ id: current.id, name: current.name });
    if (current.parent_id === null || current.parent_id === undefined) break;
    current = await findActiveNode(db, ownerId, current.parent_id);
    guard += 1;
  }
  return crumbs.concat(chain);
}

export async function findActiveByName(db, ownerId, parentId, key, excludeId = null) {
  // `<=>` is MySQL's NULL-safe equality, so parentId = null matches top-level rows.
  const row = await firstRow(
    db,
    `SELECT ${NODE_COLUMNS} FROM nodes
      WHERE owner_id = ? AND parent_id <=> ? AND name_key = ? AND deleted_at IS NULL
      LIMIT 1`,
    [ownerId, parentId, key],
  );
  if (row && excludeId && row.id === excludeId) return null;
  return row ?? null;
}

/**
 * Lock the single change-counter row for the rest of the transaction. Every
 * mutating transaction calls this before writing, so writers serialize and:
 *  - change feed ids become visible strictly in commit order (a polling client
 *    can never advance its cursor past an event that commits later), and
 *  - name checks made after the lock see every previously committed mutation.
 */
async function lockChangeFeed(conn) {
  const [rows] = await conn.execute(
    "SELECT value FROM counters WHERE name = 'change_seq' FOR UPDATE",
  );
  if (rows.length !== 1) {
    throw new Error('Change sequence counter row is missing from the database.');
  }
}

/** Allocate the next change feed id. Caller must hold the change feed lock. */
async function nextChangeSeq(conn) {
  await conn.execute("UPDATE counters SET value = value + 1 WHERE name = 'change_seq'");
  const [rows] = await conn.execute("SELECT value FROM counters WHERE name = 'change_seq'");
  return Number(rows[0].value);
}

/** Insert an upsert/delete event with an explicit id allocated from the counter. */
async function insertChange(conn, seq, ownerId, nodeId, action, item, changedAt) {
  await conn.execute(
    `INSERT INTO changes
      (id, owner_id, node_id, action, item_type, name, parent_id, version, size, mime_type, hash,
       modified_at, created_at, updated_at, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      seq,
      ownerId,
      nodeId,
      action,
      item.type,
      item.name ?? null,
      item.parentId ?? null,
      item.version ?? null,
      item.type === 'file' ? item.size ?? 0 : 0,
      item.mimeType ?? null,
      item.hash ?? null,
      item.modifiedAt ?? null,
      item.createdAt ?? null,
      item.updatedAt ?? null,
      changedAt,
    ],
  );
}

/** Create a folder owned by `ownerId`. Duplicate names in one folder -> 409. */
export async function createFolder(db, ownerId, nameInput, parentIdInput) {
  const name = sanitizeName(nameInput);
  let conflictParentId = parentIdInput ?? ROOT_ID;
  try {
    return await withTransaction(db, async (conn) => {
      await lockChangeFeed(conn);
      const parent = await resolveFolder(conn, ownerId, parentIdInput);
      const parentId = parent.id ?? null;
      conflictParentId = parentId ?? ROOT_ID;
      const key = nameKey(name);
      if (await findActiveByName(conn, ownerId, parentId, key)) {
        throw new ApiError(409, 'name_conflict', 'An item with that name already exists here.', {
          name,
          parentId: conflictParentId,
        });
      }
      const id = randomUUID();
      const ts = new Date();
      await conn.execute(
        `INSERT INTO nodes
          (id, owner_id, parent_id, type, name, name_key, size, mime_type, storage_key, hash,
           version, created_at, updated_at, modified_at, change_seq)
         VALUES (?, ?, ?, 'folder', ?, ?, 0, NULL, NULL, NULL, 1, ?, ?, ?, 0)`,
        [id, ownerId, parentId, name, key, ts, ts, ts],
      );

      const item = {
        id,
        type: 'folder',
        name,
        parentId,
        size: 0,
        mimeType: null,
        hash: null,
        version: 1,
        createdAt: ts,
        updatedAt: ts,
        modifiedAt: ts,
      };
      const seq = await nextChangeSeq(conn);
      await insertChange(conn, seq, ownerId, id, 'upsert', item, ts);
      await conn.execute('UPDATE nodes SET change_seq = ? WHERE id = ?', [seq, id]);
      return serializeNode({
        id,
        parent_id: parentId,
        type: 'folder',
        name,
        size: 0,
        mime_type: null,
        hash: null,
        version: 1,
        created_at: ts,
        updated_at: ts,
        modified_at: ts,
        change_seq: seq,
      });
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ApiError(409, 'name_conflict', 'An item with that name already exists here.', {
        name,
        parentId: conflictParentId,
      });
    }
    throw err;
  }
}

/** Generate "name (1).ext", "name (2).ext"... until a free name is found. */
async function uniqueNameInFolder(db, ownerId, parentId, name, isFile) {
  if (!(await findActiveByName(db, ownerId, parentId, nameKey(name)))) return name;

  let base = name;
  let ext = '';
  if (isFile) {
    const dot = name.lastIndexOf('.');
    if (dot > 0) {
      base = name.slice(0, dot);
      ext = name.slice(dot);
    }
  }
  for (let i = 1; i <= 10000; i += 1) {
    const suffix = ` (${i})`;
    const maxBase = Math.max(1, 200 - suffix.length - [...ext].length);
    const trimmedBase = [...base].slice(0, maxBase).join('');
    const candidate = `${trimmedBase}${suffix}${ext}`;
    if (!(await findActiveByName(db, ownerId, parentId, nameKey(candidate)))) return candidate;
  }
  throw new ApiError(409, 'name_conflict', 'Could not find an available name in this folder.');
}

/**
 * Commit an uploaded blob into the database.
 *
 * - `overwrite: false` keeps existing items and auto-renames the new file.
 * - `overwrite: true` replaces an existing FILE of the same name (new version),
 *   but rejects replacing a folder.
 *
 * Returns the new item plus the previous storage key (if replaced), which the
 * caller removes from the blob store after the transaction commits.
 *
 * `modifiedAt` is an ISO-8601 string (or null).
 */
export async function commitUpload(
  db,
  ownerId,
  { parent, name, size, mimeType, hash, storageKey, modifiedAt = null, overwrite = false },
) {
  const safeName = sanitizeName(name);
  try {
    return await withTransaction(db, async (conn) => {
      await lockChangeFeed(conn);
      const parentId = parent.id ?? null;
      let key = nameKey(safeName);
      let finalName = safeName;
      const existing = await findActiveByName(conn, ownerId, parentId, key);

      if (existing && overwrite) {
        if (existing.type === 'folder') {
          throw new ApiError(409, 'name_conflict', 'Cannot overwrite a folder with a file.', {
            name: existing.name,
            parentId: parentId ?? ROOT_ID,
          });
        }
        const ts = new Date();
        const version = existing.version + 1;
        const nextModified = modifiedAt ? new Date(modifiedAt) : ts;
        const item = {
          id: existing.id,
          type: 'file',
          name: existing.name,
          parentId,
          size,
          mimeType,
          hash,
          version,
          createdAt: existing.created_at,
          updatedAt: ts,
          modifiedAt: nextModified,
        };
        const seq = await nextChangeSeq(conn);
        await insertChange(conn, seq, ownerId, existing.id, 'upsert', item, ts);
        await conn.execute(
          `UPDATE nodes
              SET size = ?, mime_type = ?, storage_key = ?, hash = ?, version = ?,
                  updated_at = ?, modified_at = ?, change_seq = ?
            WHERE id = ?`,
          [size, mimeType, storageKey, hash, version, ts, nextModified, seq, existing.id],
        );
        return {
          item: serializeNode({
            ...existing,
            size,
            mime_type: mimeType,
            storage_key: storageKey,
            hash,
            version,
            updated_at: ts,
            modified_at: nextModified,
            change_seq: seq,
          }),
          replacedStorageKey: existing.storage_key,
          created: false,
          overwritten: true,
        };
      }

      if (existing) {
        finalName = await uniqueNameInFolder(conn, ownerId, parentId, safeName, true);
        key = nameKey(finalName);
      }

      const id = randomUUID();
      const ts = new Date();
      const nextModified = modifiedAt ? new Date(modifiedAt) : ts;
      await conn.execute(
        `INSERT INTO nodes
          (id, owner_id, parent_id, type, name, name_key, size, mime_type, storage_key, hash,
           version, created_at, updated_at, modified_at, change_seq)
         VALUES (?, ?, ?, 'file', ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0)`,
        [id, ownerId, parentId, finalName, key, size, mimeType, storageKey, hash, ts, ts, nextModified],
      );

      const item = {
        id,
        type: 'file',
        name: finalName,
        parentId,
        size,
        mimeType,
        hash,
        version: 1,
        createdAt: ts,
        updatedAt: ts,
        modifiedAt: nextModified,
      };
      const seq = await nextChangeSeq(conn);
      await insertChange(conn, seq, ownerId, id, 'upsert', item, ts);
      await conn.execute('UPDATE nodes SET change_seq = ? WHERE id = ?', [seq, id]);
      return {
        item: serializeNode({
          id,
          parent_id: parentId,
          type: 'file',
          name: finalName,
          size,
          mime_type: mimeType,
          hash,
          version: 1,
          created_at: ts,
          updated_at: ts,
          modified_at: nextModified,
          change_seq: seq,
        }),
        replacedStorageKey: null,
        created: true,
        overwritten: false,
      };
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ApiError(409, 'name_conflict', 'An item with that name already exists here.', {
        name: safeName,
        parentId: parent.id ?? ROOT_ID,
      });
    }
    throw err;
  }
}

/** True when `candidateParentId` is `folderId` itself or one of its descendants. */
async function wouldCreateCycle(db, ownerId, folderId, candidateParentId) {
  let cursorId = candidateParentId;
  let guard = 0;
  while (cursorId && guard < 1000) {
    if (cursorId === folderId) return true;
    const cursor = await findActiveNode(db, ownerId, cursorId);
    if (!cursor) return false;
    cursorId = cursor.parent_id;
    guard += 1;
  }
  return false;
}

/**
 * Rename and/or move a file or folder. At least one of `name` or `parentId`
 * must be supplied. `expectedVersion` enables optimistic concurrency.
 */
export async function updateNode(db, ownerId, id, { name, parentId, expectedVersion } = {}) {
  if (id === ROOT_ID) {
    throw new ApiError(400, 'invalid_operation', 'The root folder cannot be modified.');
  }
  const hasName = name !== undefined;
  const hasParent = parentId !== undefined;
  if (!hasName && !hasParent) {
    throw new ApiError(400, 'nothing_to_update', 'Provide a new name and/or parentId.');
  }

  let conflictInfo = { name: undefined, parentId: ROOT_ID };
  try {
    return await withTransaction(db, async (conn) => {
      await lockChangeFeed(conn);
      const node = await getNodeOrThrow(conn, ownerId, id);
      if (expectedVersion !== undefined && expectedVersion !== null) {
        const expected = Number(expectedVersion);
        if (!Number.isInteger(expected) || expected !== node.version) {
          throw new ApiError(
            409,
            'version_conflict',
            'The item changed on the server. Refresh and try again.',
            { expectedVersion, currentVersion: node.version },
          );
        }
      }

      const nextName = hasName ? sanitizeName(name) : node.name;
      const nextKey = nameKey(nextName);
      let nextParentId = node.parent_id ?? null;

      if (hasParent) {
        if (parentId === null || parentId === '' || parentId === ROOT_ID) {
          nextParentId = null;
        } else {
          const target = await resolveFolder(conn, ownerId, parentId);
          nextParentId = target.id;
          if (node.type === 'folder' && (await wouldCreateCycle(conn, ownerId, node.id, nextParentId))) {
            throw new ApiError(400, 'invalid_move', 'A folder cannot be moved inside itself.');
          }
        }
      }

      if (nextName === node.name && nextParentId === (node.parent_id ?? null)) {
        return serializeNode(node);
      }

      conflictInfo = { name: nextName, parentId: nextParentId ?? ROOT_ID };
      const conflict = await findActiveByName(conn, ownerId, nextParentId, nextKey, node.id);
      if (conflict) {
        throw new ApiError(409, 'name_conflict', 'An item with that name already exists in the destination.', {
          name: nextName,
          parentId: nextParentId ?? ROOT_ID,
        });
      }

      const ts = new Date();
      const version = node.version + 1;
      const item = {
        id: node.id,
        type: node.type,
        name: nextName,
        parentId: nextParentId,
        size: node.size,
        mimeType: node.mime_type,
        hash: node.hash,
        version,
        createdAt: node.created_at,
        updatedAt: ts,
        modifiedAt: ts,
      };
      const seq = await nextChangeSeq(conn);
      await insertChange(conn, seq, ownerId, node.id, 'upsert', item, ts);
      await conn.execute(
        `UPDATE nodes
            SET name = ?, name_key = ?, parent_id = ?, version = ?,
                updated_at = ?, modified_at = ?, change_seq = ?
          WHERE id = ?`,
        [nextName, nextKey, nextParentId, version, ts, ts, seq, node.id],
      );

      return serializeNode({
        ...node,
        name: nextName,
        parent_id: nextParentId,
        version,
        updated_at: ts,
        modified_at: ts,
        change_seq: seq,
      });
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ApiError(409, 'name_conflict', 'An item with that name already exists in the destination.', {
        name: conflictInfo.name,
        parentId: conflictInfo.parentId,
      });
    }
    throw err;
  }
}

async function collectDescendants(db, ownerId, folderId) {
  const result = [];
  const queue = [folderId];
  while (queue.length > 0) {
    const currentParent = queue.shift();
    const [children] = await db.execute(
      `SELECT ${NODE_COLUMNS} FROM nodes
        WHERE owner_id = ? AND parent_id = ? AND deleted_at IS NULL`,
      [ownerId, currentParent],
    );
    for (const child of children) {
      result.push(child);
      if (child.type === 'folder') queue.push(child.id);
    }
  }
  return result;
}

/**
 * Delete a file, an empty folder, or (with `recursive: true`) a folder tree.
 * Rows are soft-deleted; every removed item emits a delete event and file
 * blobs are returned for physical removal after the transaction commits.
 */
export async function deleteNode(db, ownerId, id, { recursive = false } = {}) {
  if (id === ROOT_ID) {
    throw new ApiError(400, 'invalid_operation', 'The root folder cannot be deleted.');
  }
  return withTransaction(db, async (conn) => {
    await lockChangeFeed(conn);
    const node = await getNodeOrThrow(conn, ownerId, id);
    const targets = [node];
    if (node.type === 'folder') {
      const descendants = await collectDescendants(conn, ownerId, node.id);
      if (descendants.length > 0 && !recursive) {
        throw new ApiError(
          409,
          'folder_not_empty',
          'Folder is not empty. Pass recursive=true to delete it and its contents.',
          { descendantCount: descendants.length },
        );
      }
      targets.push(...descendants);
    }

    const ts = new Date();
    const blobKeys = [];
    for (const target of targets) {
      const seq = await nextChangeSeq(conn);
      await insertChange(
        conn,
        seq,
        ownerId,
        target.id,
        'delete',
        {
          type: target.type,
          name: target.name,
          parentId: target.parent_id ?? null,
          version: target.version,
          size: target.size,
          mimeType: target.mime_type,
          hash: target.hash,
          modifiedAt: target.modified_at,
          createdAt: target.created_at,
          updatedAt: target.updated_at,
        },
        ts,
      );
      // Deleting also revokes any public share link for the item.
      await conn.execute(
        `UPDATE nodes
            SET deleted_at = ?, updated_at = ?, change_seq = ?, share_token = NULL, shared_at = NULL
          WHERE id = ? AND deleted_at IS NULL`,
        [ts, ts, seq, target.id],
      );
      if (target.type === 'file' && target.storage_key) blobKeys.push(target.storage_key);
    }

    return { deleted: true, id: node.id, deletedIds: targets.map((t) => t.id), blobKeys };
  });
}

// -----------------------------------------------------------------------------
// Public share links (files only)
// -----------------------------------------------------------------------------

// 192 bits of randomness, URL-safe. The public URL is /s/<token>.
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

function newShareToken() {
  return randomBytes(24).toString('base64url');
}

async function getShareableFile(db, ownerId, id) {
  if (id === ROOT_ID) {
    throw new ApiError(400, 'not_a_file', 'Only files can be shared publicly.');
  }
  const node = await getNodeOrThrow(db, ownerId, id);
  if (node.type !== 'file') {
    throw new ApiError(400, 'not_a_file', 'Only files can be shared publicly.');
  }
  return node;
}

/** Current public-share state of a file owned by `ownerId`. */
export async function getShareState(db, ownerId, id) {
  const node = await getShareableFile(db, ownerId, id);
  return {
    shared: Boolean(node.share_token),
    shareToken: node.share_token ?? null,
    sharedAt: node.shared_at ?? null,
  };
}

/**
 * Make a file public. Idempotent: an already public file keeps its existing
 * link. Sharing does not bump the file version or emit a change-feed entry,
 * so sync clients never treat it as a content change.
 */
export async function enableShare(db, ownerId, id) {
  const node = await getShareableFile(db, ownerId, id);
  if (node.share_token) {
    return { shared: true, shareToken: node.share_token, sharedAt: node.shared_at ?? null };
  }
  const token = newShareToken();
  const ts = new Date();
  await db.execute(
    `UPDATE nodes SET share_token = ?, shared_at = ?
      WHERE id = ? AND owner_id = ? AND deleted_at IS NULL AND share_token IS NULL`,
    [token, ts, id, ownerId],
  );
  // Re-read: a concurrent request may have created the token first.
  const fresh = await getShareableFile(db, ownerId, id);
  return { shared: true, shareToken: fresh.share_token, sharedAt: fresh.shared_at ?? null };
}

/** Revoke a file's public link. Idempotent: a private file stays private. */
export async function disableShare(db, ownerId, id) {
  await getShareableFile(db, ownerId, id);
  await db.execute(
    `UPDATE nodes SET share_token = NULL, shared_at = NULL
      WHERE id = ? AND owner_id = ? AND deleted_at IS NULL`,
    [id, ownerId],
  );
  return { shared: false, shareToken: null, sharedAt: null };
}

/**
 * Resolve a public share token to its active file (no authentication).
 * Soft-deleted files and revoked tokens resolve to null.
 */
export async function findSharedFile(db, token) {
  if (typeof token !== 'string' || !SHARE_TOKEN_PATTERN.test(token)) return null;
  const [rows] = await db.execute(
    `SELECT ${NODE_COLUMNS} FROM nodes
      WHERE share_token = ? AND type = 'file' AND deleted_at IS NULL
      LIMIT 1`,
    [token],
  );
  return rows[0] ?? null;
}
