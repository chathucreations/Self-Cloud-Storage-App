import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler, ApiError } from '../errors.js';
import { verifyCredentials, findUserById, publicUser, updateProfile } from '../services/users.js';
import { requestOtp, verifyOtp } from '../services/otp.js';
import { createSession, requireAuth, revokeSession } from '../auth/sessions.js';
import { toIso } from '../utils/dates.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;

export function createAuthRouter({ db, config, smsSender }) {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    skip: () => !config.loginRateLimitEnabled,
    message: { error: { code: 'rate_limited', message: 'Too many login attempts. Try again later.' } },
  });

  // Requesting a code sends an SMS, so every accepted request counts.
  const otpRequestLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => !config.loginRateLimitEnabled,
    message: {
      error: {
        code: 'rate_limited',
        message: 'Too many verification code requests. Try again later.',
      },
    },
  });

  // Failed verifications count; successful sign-ins do not.
  const otpVerifyLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: 40,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    skip: () => !config.loginRateLimitEnabled,
    message: {
      error: {
        code: 'rate_limited',
        message: 'Too many verification attempts. Try again later.',
      },
    },
  });

  // POST /api/auth/login
  router.post(
    '/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      const { username, password } = req.body ?? {};
      if (typeof username !== 'string' || typeof password !== 'string') {
        throw new ApiError(400, 'invalid_credentials', 'username and password are required.');
      }
      const user = await verifyCredentials(db, username, password);
      if (!user) {
        throw new ApiError(401, 'invalid_credentials', 'Incorrect username or password.');
      }
      const session = await createSession(db, user.id, config.tokenTtlDays);
      res.json({
        token: session.token,
        tokenType: 'Bearer',
        expiresAt: session.expiresAt,
        user: publicUser(user),
      });
    }),
  );

  // POST /api/auth/otp/request { phone } — send a login code by SMS.
  // Answers identically for unknown numbers (no account enumeration).
  router.post(
    '/otp/request',
    otpRequestLimiter,
    asyncHandler(async (req, res) => {
      const result = await requestOtp(db, config, smsSender, req.body?.phone);
      res.json(result);
    }),
  );

  // POST /api/auth/otp/verify { phone, code } — exchange a valid code for a session.
  router.post(
    '/otp/verify',
    otpVerifyLimiter,
    asyncHandler(async (req, res) => {
      const { phone, code } = req.body ?? {};
      const session = await verifyOtp(db, config, phone, code);
      res.json(session);
    }),
  );

  // Everything below requires a valid bearer token.
  router.use(requireAuth(db));

  // GET /api/auth/me
  router.get(
    '/me',
    asyncHandler(async (req, res) => {
      const user = await findUserById(db, req.auth.userId);
      if (!user) throw new ApiError(401, 'unauthorized', 'User no longer exists.');
      const [rows] = await db.execute('SELECT expires_at FROM sessions WHERE id = ? LIMIT 1', [
        req.auth.sessionId,
      ]);
      const session = rows[0];
      res.json({
        user: publicUser(user),
        session: { expiresAt: session ? toIso(session.expires_at) : null },
      });
    }),
  );

  // PATCH /api/auth/me { username?, phone? } — edit the signed-in user's profile.
  router.patch(
    '/me',
    asyncHandler(async (req, res) => {
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const updated = await updateProfile(db, req.auth.userId, body);
      res.json({ user: publicUser(updated) });
    }),
  );

  // POST /api/auth/logout — revokes only the current token.
  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      await revokeSession(db, req.auth.tokenHash);
      res.status(204).end();
    }),
  );

  return router;
}
