import { ApiError } from '../errors.js';
import { isDuplicateKeyError, withTransaction } from '../db/database.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { validatePassword, validateUsername } from '../utils/names.js';
import { normalizeOptionalPhone } from '../utils/phone.js';
import { toIso } from '../utils/dates.js';

// Valid-format scrypt hash (16-byte salt, 64-byte derived key) verified against
// unknown usernames so a missing user costs roughly the same time as a wrong
// password. The format must match hashPassword() so scrypt actually runs.
const DUMMY_PASSWORD_HASH = `scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$${'A'.repeat(86)}`;

export const USER_ROLES = ['user', 'super_admin'];

export function validateRole(input) {
  if (typeof input !== 'string' || !USER_ROLES.includes(input)) {
    throw new ApiError(400, 'invalid_role', 'role must be "user" or "super_admin".');
  }
  return input;
}

export function publicUser(row) {
  return {
    id: Number(row.id),
    username: row.username,
    role: row.role === 'super_admin' ? 'super_admin' : 'user',
    phone: row.phone ?? null,
    createdAt: toIso(row.created_at ?? row.createdAt),
  };
}

export async function countUsers(db) {
  const [rows] = await db.execute('SELECT COUNT(*) AS count FROM users');
  return Number(rows[0].count);
}

export async function countSuperAdmins(db) {
  const [rows] = await db.execute(
    "SELECT COUNT(*) AS count FROM users WHERE `role` = 'super_admin'",
  );
  return Number(rows[0].count);
}

export async function findUserByUsername(db, username) {
  // The username column uses a case-insensitive collation.
  const [rows] = await db.execute(
    'SELECT id, username, phone, password_hash, `role`, created_at FROM users WHERE username = ? LIMIT 1',
    [String(username).trim()],
  );
  return rows[0] ?? null;
}

export async function findUserById(db, id) {
  const [rows] = await db.execute(
    'SELECT id, username, phone, `role`, created_at FROM users WHERE id = ? LIMIT 1',
    [id],
  );
  return rows[0] ?? null;
}

/** Look up the account linked to a normalized (digits-only) phone number. */
export async function findUserByPhone(db, phone) {
  const [rows] = await db.execute(
    'SELECT id, username, phone, `role`, created_at FROM users WHERE phone = ? LIMIT 1',
    [phone],
  );
  return rows[0] ?? null;
}

/**
 * Create a user. When `role` is omitted the first account on an empty server
 * becomes the super admin and every later account is a regular user, so a
 * fresh install (or `npm run create-user`) always has exactly one manager.
 */
export async function createUser(db, usernameInput, passwordInput, { role } = {}) {
  const username = validateUsername(usernameInput);
  const password = validatePassword(passwordInput);
  const explicitRole = role === undefined || role === null ? null : validateRole(role);
  if (await findUserByUsername(db, username)) {
    throw new ApiError(409, 'user_exists', 'A user with that username already exists.');
  }
  const finalRole = explicitRole ?? ((await countUsers(db)) === 0 ? 'super_admin' : 'user');
  const passwordHash = await hashPassword(password);
  const createdAt = new Date();
  try {
    const [result] = await db.execute(
      'INSERT INTO users (username, password_hash, `role`, created_at) VALUES (?, ?, ?, ?)',
      [username, passwordHash, finalRole, createdAt],
    );
    return {
      id: Number(result.insertId),
      username,
      role: finalRole,
      phone: null,
      createdAt: createdAt.toISOString(),
    };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new ApiError(409, 'user_exists', 'A user with that username already exists.');
    }
    throw err;
  }
}

/**
 * Replace a user's password and revoke every existing session for that user.
 * Used by the `set-password` maintenance script (e.g. rotating the admin
 * password before exposing a server to the internet).
 */
export async function setUserPassword(db, usernameInput, passwordInput) {
  const username = validateUsername(usernameInput);
  const password = validatePassword(passwordInput);
  const existing = await findUserByUsername(db, username);
  if (!existing) {
    throw new ApiError(404, 'user_not_found', `No user named "${username}".`);
  }
  const passwordHash = await hashPassword(password);
  await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, existing.id]);
  const [revoked] = await db.execute('DELETE FROM sessions WHERE user_id = ?', [existing.id]);
  return {
    id: Number(existing.id),
    username: existing.username,
    role: existing.role === 'super_admin' ? 'super_admin' : 'user',
    revokedSessions: Number(revoked.affectedRows ?? 0),
  };
}

/** Replace a user's password by id (super admin action). Revokes all their sessions. */
export async function setUserPasswordById(db, id, passwordInput) {
  const password = validatePassword(passwordInput);
  const existing = await findUserById(db, id);
  if (!existing) {
    throw new ApiError(404, 'user_not_found', 'User not found.');
  }
  const passwordHash = await hashPassword(password);
  await db.execute('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, existing.id]);
  const [revoked] = await db.execute('DELETE FROM sessions WHERE user_id = ?', [existing.id]);
  return {
    ...publicUser(existing),
    revokedSessions: Number(revoked.affectedRows ?? 0),
  };
}

/** Change a user's role. The last super admin can never be demoted. */
export async function setUserRole(db, id, roleInput) {
  const role = validateRole(roleInput);
  const existing = await findUserById(db, id);
  if (!existing) {
    throw new ApiError(404, 'user_not_found', 'User not found.');
  }
  const currentRole = existing.role === 'super_admin' ? 'super_admin' : 'user';
  if (currentRole === role) return publicUser(existing);
  if (currentRole === 'super_admin' && (await countSuperAdmins(db)) <= 1) {
    throw new ApiError(
      409,
      'last_super_admin',
      'The last super admin cannot be demoted. Promote another user first.',
    );
  }
  await db.execute('UPDATE users SET `role` = ? WHERE id = ?', [role, existing.id]);
  return publicUser({ ...existing, role });
}

/**
 * Update the signed-in user's own profile: username and/or phone number.
 * Sending `phone: null` or `phone: ""` removes the phone number. Duplicate
 * usernames and phone numbers are rejected with 409.
 */
export async function updateProfile(db, userId, updates = {}) {
  const existing = await findUserById(db, userId);
  if (!existing) {
    throw new ApiError(404, 'user_not_found', 'User not found.');
  }
  const hasUsername = Object.hasOwn(updates, 'username') && updates.username !== undefined;
  const hasPhone = Object.hasOwn(updates, 'phone') && updates.phone !== undefined;
  if (!hasUsername && !hasPhone) {
    throw new ApiError(400, 'nothing_to_update', 'Provide a new username or phone number.');
  }

  const sets = [];
  const params = [];
  let username = existing.username;
  let phone = existing.phone ?? null;
  let phoneChanged = false;

  if (hasUsername) {
    username = validateUsername(updates.username);
    if (username !== existing.username) {
      const [taken] = await db.execute(
        'SELECT id FROM users WHERE username = ? AND id <> ? LIMIT 1',
        [username, existing.id],
      );
      if (taken.length > 0) {
        throw new ApiError(409, 'username_taken', 'That username is already taken.');
      }
      sets.push('username = ?');
      params.push(username);
    }
  }

  if (hasPhone) {
    phone = normalizeOptionalPhone(updates.phone);
    if (phone !== (existing.phone ?? null)) {
      if (phone !== null) {
        const [taken] = await db.execute(
          'SELECT id FROM users WHERE phone = ? AND id <> ? LIMIT 1',
          [phone, existing.id],
        );
        if (taken.length > 0) {
          throw new ApiError(
            409,
            'phone_taken',
            'That phone number is already linked to another account.',
          );
        }
      }
      sets.push('phone = ?');
      params.push(phone);
      phoneChanged = true;
    }
  }

  if (sets.length === 0) return existing;

  params.push(existing.id);
  try {
    await db.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      const message = String(err.message || '');
      if (/phone/i.test(message)) {
        throw new ApiError(
          409,
          'phone_taken',
          'That phone number is already linked to another account.',
        );
      }
      throw new ApiError(409, 'username_taken', 'That username is already taken.');
    }
    throw err;
  }

  // Codes requested for the previous number must stop working immediately.
  if (phoneChanged) {
    await db.execute(
      'UPDATE otp_codes SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL',
      [new Date(), existing.id],
    );
  }

  return {
    ...existing,
    username,
    phone,
    role: existing.role === 'super_admin' ? 'super_admin' : 'user',
  };
}

/**
 * Delete a user, their sessions, change feed and file/folder rows (all cascade
 * from users). Returns the blob storage keys the caller must remove from disk.
 */
export async function deleteUser(db, id, actorId) {
  if (Number(id) === Number(actorId)) {
    throw new ApiError(400, 'cannot_delete_self', 'You cannot delete your own account.');
  }
  const existing = await findUserById(db, id);
  if (!existing) {
    throw new ApiError(404, 'user_not_found', 'User not found.');
  }
  if (
    existing.role === 'super_admin' &&
    (await countSuperAdmins(db)) <= 1
  ) {
    throw new ApiError(409, 'last_super_admin', 'The last super admin cannot be deleted.');
  }

  return withTransaction(db, async (conn) => {
    const [nodeRows] = await conn.execute(
      "SELECT storage_key FROM nodes WHERE owner_id = ? AND type = 'file' AND storage_key IS NOT NULL",
      [existing.id],
    );
    await conn.execute('DELETE FROM users WHERE id = ?', [existing.id]);
    return {
      deleted: true,
      id: Number(existing.id),
      username: existing.username,
      blobKeys: nodeRows.map((row) => row.storage_key).filter(Boolean),
    };
  });
}

/**
 * Accounts with per-user storage totals, active session counts and top-level
 * folders, for the super-admin Users page.
 */
export async function listUsersWithStats(db, actorId) {
  const [userRows] = await db.execute(
    'SELECT id, username, phone, `role`, created_at FROM users ORDER BY id ASC',
  );
  const [statRows] = await db.execute(
    `SELECT owner_id,
            COALESCE(SUM(CASE WHEN type = 'file' THEN size ELSE 0 END), 0) AS used_bytes,
            COALESCE(SUM(type = 'file'), 0) AS file_count,
            COALESCE(SUM(type = 'folder'), 0) AS folder_count
       FROM nodes
      WHERE deleted_at IS NULL
      GROUP BY owner_id`,
  );
  const [sessionRows] = await db.execute(
    `SELECT user_id, COUNT(*) AS count
       FROM sessions
      WHERE expires_at > ?
      GROUP BY user_id`,
    [new Date()],
  );
  const [folderRows] = await db.execute(
    `SELECT id, owner_id, name, created_at
       FROM nodes
      WHERE parent_id IS NULL AND type = 'folder' AND deleted_at IS NULL
      ORDER BY name_key ASC, id ASC`,
  );

  const statsByOwner = new Map(
    statRows.map((row) => [
      Number(row.owner_id),
      {
        usedBytes: Number(row.used_bytes ?? 0),
        fileCount: Number(row.file_count ?? 0),
        folderCount: Number(row.folder_count ?? 0),
      },
    ]),
  );
  const sessionsByOwner = new Map(
    sessionRows.map((row) => [Number(row.user_id), Number(row.count ?? 0)]),
  );
  const foldersByOwner = new Map();
  for (const row of folderRows) {
    const ownerId = Number(row.owner_id);
    const list = foldersByOwner.get(ownerId) ?? [];
    list.push({ id: row.id, name: row.name, createdAt: toIso(row.created_at) });
    foldersByOwner.set(ownerId, list);
  }

  const totals = {
    userCount: userRows.length,
    superAdminCount: 0,
    activeSessions: 0,
    fileCount: 0,
    folderCount: 0,
    usedBytes: 0,
  };
  const users = userRows.map((row) => {
    const id = Number(row.id);
    const role = row.role === 'super_admin' ? 'super_admin' : 'user';
    const storage = statsByOwner.get(id) ?? { usedBytes: 0, fileCount: 0, folderCount: 0 };
    const activeSessions = sessionsByOwner.get(id) ?? 0;
    totals.superAdminCount += role === 'super_admin' ? 1 : 0;
    totals.activeSessions += activeSessions;
    totals.fileCount += storage.fileCount;
    totals.folderCount += storage.folderCount;
    totals.usedBytes += storage.usedBytes;
    return {
      id,
      username: row.username,
      phone: row.phone ?? null,
      role,
      isSuperAdmin: role === 'super_admin',
      isSelf: id === Number(actorId),
      createdAt: toIso(row.created_at),
      storage,
      activeSessions,
      folders: foldersByOwner.get(id) ?? [],
    };
  });

  return { users, totals };
}

/** Verify credentials. Returns the user row or null; never reveals which field failed. */
export async function verifyCredentials(db, usernameInput, passwordInput) {
  if (typeof usernameInput !== 'string' || typeof passwordInput !== 'string') return null;
  const user = await findUserByUsername(db, usernameInput);
  if (!user) {
    // Run a throwaway hash to reduce username-enumeration timing differences.
    await verifyPassword(passwordInput, DUMMY_PASSWORD_HASH);
    return null;
  }
  const ok = await verifyPassword(passwordInput, user.password_hash);
  return ok ? publicUser(user) : null;
}

/**
 * Create the first administrator from environment variables when the database
 * has no users yet. Intended for first boot / container provisioning.
 */
export async function bootstrapAdmin(db, config, logger = console) {
  if ((await countUsers(db)) > 0) return null;
  if (!config.adminUsername || !config.adminPassword) {
    logger.warn(
      '[selfcloud] No users exist. Set ADMIN_USERNAME and ADMIN_PASSWORD, or run `npm run create-user -- <username> <password>`.',
    );
    return null;
  }
  try {
    const user = await createUser(db, config.adminUsername, config.adminPassword, {
      role: 'super_admin',
    });
    logger.info(`[selfcloud] Created initial super admin "${user.username}".`);
    return user;
  } catch (err) {
    logger.warn(`[selfcloud] Could not create initial user: ${err.message}`);
    return null;
  }
}
