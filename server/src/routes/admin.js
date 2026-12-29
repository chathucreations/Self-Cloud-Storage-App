import { Router } from 'express';
import { asyncHandler, ApiError } from '../errors.js';
import { createSession } from '../auth/sessions.js';
import { BlobStore } from '../storage/blobStore.js';
import {
  applySmsSettings,
  getEffectiveSmsSettings,
  publicSmsSettings,
  saveSmsSettings,
} from '../services/smsSettings.js';
import {
  createUser,
  deleteUser,
  findUserById,
  listUsersWithStats,
  publicUser,
  setUserPasswordById,
  setUserRole,
} from '../services/users.js';

function parseUserId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ApiError(404, 'user_not_found', 'User not found.');
  }
  return id;
}

/**
 * Super-admin user management. Mounted behind requireAuth + requireSuperAdmin
 * in app.js. Every route here is only available to accounts with role
 * "super_admin"; regular users receive 403 forbidden.
 */
export function createAdminRouter({ db, config }) {
  const router = Router();
  const blobStore = new BlobStore(config);

  // GET /api/admin/sms: effective SMS/OTP settings without the secret token.
  router.get(
    '/sms',
    asyncHandler(async (_req, res) => {
      const effective = await getEffectiveSmsSettings(db, config);
      applySmsSettings(config, effective);
      res.json({ sms: publicSmsSettings(effective, config) });
    }),
  );

  // PUT /api/admin/sms: save SMS/OTP overrides (the token is write-only).
  router.put(
    '/sms',
    asyncHandler(async (req, res) => {
      const effective = await saveSmsSettings(db, config, req.body, req.auth.userId);
      res.json({ sms: publicSmsSettings(effective, config) });
    }),
  );

  // GET /api/admin/users — all accounts with their storage and folders
  router.get(
    '/users',
    asyncHandler(async (req, res) => {
      const data = await listUsersWithStats(db, req.auth.userId);
      res.json({
        ...data,
        server: { version: '1.0.0', time: new Date().toISOString() },
      });
    }),
  );

  // POST /api/admin/users { username, password, role? }
  router.post(
    '/users',
    asyncHandler(async (req, res) => {
      const { username, password, role } = req.body ?? {};
      const user = await createUser(db, username, password, { role: role ?? 'user' });
      // Give every new account its own folder on disk immediately.
      blobStore.ensureUserDir(user.id);
      res.status(201).json({ user: publicUser(user) });
    }),
  );

  // PATCH /api/admin/users/:id { role } — promote/demote (never the last admin)
  router.patch(
    '/users/:id',
    asyncHandler(async (req, res) => {
      const id = parseUserId(req.params.id);
      const { role } = req.body ?? {};
      if (role === undefined) {
        throw new ApiError(400, 'nothing_to_update', 'Provide a new role.');
      }
      if (id === Number(req.auth.userId)) {
        throw new ApiError(400, 'cannot_change_own_role', 'You cannot change your own role.');
      }
      const user = await setUserRole(db, id, role);
      res.json({ user });
    }),
  );

  // PUT /api/admin/users/:id/password { password } — reset, revoking sessions
  router.put(
    '/users/:id/password',
    asyncHandler(async (req, res) => {
      const id = parseUserId(req.params.id);
      const { password } = req.body ?? {};
      const updated = await setUserPasswordById(db, id, password);
      res.json({ user: updated, revokedSessions: updated.revokedSessions });
    }),
  );

  // POST /api/admin/users/:id/impersonate — issue a session for another user.
  // Lets a super admin open that user's private drive without their password;
  // the caller's own token stays valid so the UI can offer "Return to admin".
  router.post(
    '/users/:id/impersonate',
    asyncHandler(async (req, res) => {
      const id = parseUserId(req.params.id);
      if (id === Number(req.auth.userId)) {
        throw new ApiError(
          400,
          'cannot_impersonate_self',
          'You are already signed in as this account.',
        );
      }
      const target = await findUserById(db, id);
      if (!target) {
        throw new ApiError(404, 'user_not_found', 'User not found.');
      }
      const session = await createSession(db, id, config.tokenTtlDays);
      res.json({
        token: session.token,
        tokenType: 'Bearer',
        expiresAt: session.expiresAt,
        user: publicUser(target),
        impersonatedBy: { id: Number(req.auth.userId), username: req.auth.username },
      });
    }),
  );

  // DELETE /api/admin/users/:id — removes the account, its rows and its blobs
  router.delete(
    '/users/:id',
    asyncHandler(async (req, res) => {
      const id = parseUserId(req.params.id);
      const result = await deleteUser(db, id, req.auth.userId);
      await Promise.allSettled(result.blobKeys.map((key) => blobStore.remove(key)));
      await blobStore.removeUserDir(id);
      const user = await findUserById(db, id);
      res.json({
        deleted: !user,
        id: result.id,
        username: result.username,
        removedFiles: result.blobKeys.length,
      });
    }),
  );

  return router;
}
