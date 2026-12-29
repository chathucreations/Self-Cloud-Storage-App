import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

function userSegment(userId) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Invalid user id for blob storage');
  }
  return String(id);
}

/**
 * Content-addressed-lite blob store: each upload gets an unguessable storage
 * key derived from a UUID, never from the user-supplied filename. The original
 * filename lives only in MySQL, which eliminates path-traversal risk here.
 *
 * New uploads live in a per-user folder:
 *   <DATA_DIR>/blobs/users/<userId>/<hash2>/<uuid>
 * so every account's files are physically separated on disk. Storage keys
 * created by older versions (`<hash2>/<uuid>` directly under blobs/) keep
 * working and are still resolved by absolutePath().
 */
export class BlobStore {
  constructor(config) {
    this.blobsDir = config.blobsDir;
    this.tmpDir = config.tmpDir;
    fs.mkdirSync(this.blobsDir, { recursive: true });
    fs.mkdirSync(this.tmpDir, { recursive: true });
  }

  /** Absolute directory that holds one user's blobs. */
  userDir(userId) {
    return path.join(this.blobsDir, 'users', userSegment(userId));
  }

  /** Create the per-user folder ahead of the first upload. Returns its path. */
  ensureUserDir(userId) {
    const dir = this.userDir(userId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** Compute SHA-256 of a file on disk using a streaming read. */
  hashFile(filePath) {
    return new Promise((resolve, reject) => {
      const hash = createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('error', reject);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
    });
  }

  /** Move a temp upload into the blob store and return its storage key. */
  async storeFromTemp(tempPath, hash, ownerId) {
    const prefix = /^[0-9a-f]{2}/.test(hash || '') ? hash.slice(0, 2) : '00';
    const baseKey = `${prefix}/${randomUUID()}`;
    // New uploads always belong to a user and go into that user's folder.
    const storageKey =
      ownerId === undefined || ownerId === null
        ? baseKey
        : `users/${userSegment(ownerId)}/${baseKey}`;
    const target = this.absolutePath(storageKey);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    try {
      await fsp.rename(tempPath, target);
    } catch (err) {
      if (err.code !== 'EXDEV') throw err;
      await fsp.copyFile(tempPath, target);
      await fsp.rm(tempPath, { force: true });
    }
    return storageKey;
  }

  /** Resolve a storage key to an absolute path, refusing anything outside blobs/. */
  absolutePath(storageKey) {
    if (typeof storageKey !== 'string' || storageKey.length === 0) {
      throw new Error('Invalid storage key');
    }
    const resolved = path.resolve(this.blobsDir, storageKey);
    const root = path.resolve(this.blobsDir) + path.sep;
    if (!resolved.startsWith(root)) {
      throw new Error('Storage key escapes blob directory');
    }
    return resolved;
  }

  async remove(storageKey) {
    if (!storageKey) return;
    try {
      await fsp.rm(this.absolutePath(storageKey), { force: true });
    } catch {
      // Blob cleanup is best-effort after the database commit.
    }
  }

  /** Remove a user's entire per-user folder (best-effort, after DB deletion). */
  async removeUserDir(userId) {
    let dir;
    try {
      dir = this.userDir(userId);
    } catch {
      return;
    }
    try {
      await fsp.rm(dir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup; orphaned files are never reachable without DB rows.
    }
  }

  async removeTemp(tempPath) {
    if (!tempPath) return;
    try {
      await fsp.rm(tempPath, { force: true });
    } catch {
      // Ignore cleanup errors for temp files.
    }
  }
}
