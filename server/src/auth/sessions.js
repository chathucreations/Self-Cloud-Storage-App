import { createHash, randomBytes } from 'node:crypto';
import { ApiError, asyncHandler } from '../errors.js';

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Issue a new opaque bearer token. Only its SHA-256 hash is stored in MySQL,
 * so a leaked database does not directly expose usable session tokens.
 */
export async function createSession(db, userId, ttlDays) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  await db.execute(
    `INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_used_at)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, hashToken(token), now, expiresAt, now],
  );
  // Opportunistic cleanup of expired sessions.
  await db.execute('DELETE FROM sessions WHERE expires_at <= ?', [now]);
  return { token, expiresAt: expiresAt.toISOString() };
}

export async function revokeSession(db, tokenHash) {
  await db.execute('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
}

export async function revokeAllSessions(db, userId) {
  await db.execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

/**
 * Express middleware enforcing `Authorization: Bearer <token>`.
 * Every protected route uses this; the only anonymous file access is through
 * an owner-created public share link (/s/<token>).
 */
export function requireAuth(db) {
  return asyncHandler(async (req, _res, next) => {
    const header = req.get('authorization') || '';
    const match = /^Bearer\s+([A-Za-z0-9_-]{20,256})$/i.exec(header.trim());
    if (!match) {
      throw new ApiError(401, 'unauthorized', 'Missing or malformed bearer token.');
    }
    const tokenHash = hashToken(match[1]);
    const [rows] = await db.execute(
      `SELECT s.id AS session_id, s.token_hash, s.expires_at, s.last_used_at,
              u.id AS user_id, u.username, u.\`role\` AS user_role
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
        LIMIT 1`,
      [tokenHash],
    );
    const session = rows[0];
    const now = Date.now();
    if (!session) {
      throw new ApiError(401, 'unauthorized', 'Invalid or revoked token.');
    }
    if (new Date(session.expires_at).getTime() <= now) {
      await db.execute('DELETE FROM sessions WHERE id = ?', [session.session_id]);
      throw new ApiError(401, 'token_expired', 'Session has expired. Please sign in again.');
    }
    // Throttle last_used_at writes to at most once every five minutes per session.
    if (!session.last_used_at || now - new Date(session.last_used_at).getTime() > 5 * 60 * 1000) {
      await db.execute('UPDATE sessions SET last_used_at = ? WHERE id = ?', [
        new Date(now),
        session.session_id,
      ]);
    }
    req.auth = {
      userId: session.user_id,
      username: session.username,
      role: session.user_role === 'super_admin' ? 'super_admin' : 'user',
      sessionId: session.session_id,
      tokenHash,
    };
    next();
  });
}

/**
 * Allow only super admins. Must run after requireAuth(); the role is read from
 * the users table on every request, so role changes take effect immediately.
 */
export function requireSuperAdmin() {
  return (req, _res, next) => {
    if (req.auth?.role !== 'super_admin') {
      next(new ApiError(403, 'forbidden', 'Super admin access is required.'));
      return;
    }
    next();
  };
}
