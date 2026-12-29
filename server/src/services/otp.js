import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../errors.js';
import { normalizePhone } from '../utils/phone.js';
import { createSession } from '../auth/sessions.js';
import { findUserByPhone, publicUser } from './users.js';

export const OTP_CODE_LENGTH = 6;

const SMS_FAILED_MESSAGE = 'Could not send the verification code. Please try again later.';

/** Only the hash of a code (bound to the user id) is stored in MySQL. */
export function hashOtpCode(userId, code) {
  return createHash('sha256').update(`${Number(userId)}:${String(code)}`).digest('hex');
}

function safeEqualHex(left, right) {
  const a = Buffer.from(String(left ?? ''), 'utf8');
  const b = Buffer.from(String(right ?? ''), 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function buildOtpMessage(code, ttlSeconds) {
  const minutes = Math.max(1, Math.round(ttlSeconds / 60));
  return (
    `SelfCloud: Your sign-in code is ${code}. ` +
    `It expires in ${minutes} minute${minutes === 1 ? '' : 's'}. Do not share this code.`
  );
}

/**
 * Request a login code by SMS.
 *
 * The response is identical whether or not the number belongs to an account, so
 * the endpoint cannot be used to discover registered phone numbers. Unknown
 * numbers simply do not receive a message.
 */
export async function requestOtp(db, config, smsSender, phoneInput, { now = new Date() } = {}) {
  const phone = normalizePhone(phoneInput);
  if (!smsSender || !smsSender.configured) {
    throw new ApiError(503, 'sms_not_configured', 'SMS sign-in is not configured on this server.');
  }

  const genericResponse = {
    ok: true,
    expiresInSeconds: config.otpTtlSeconds,
    resendAfterSeconds: config.otpCooldownSeconds,
  };

  const user = await findUserByPhone(db, phone);
  if (!user) return genericResponse;

  // Per-account cooldown: one SMS per OTP_COOLDOWN_SECONDS (default 60s).
  const [recentRows] = await db.execute(
    'SELECT created_at FROM otp_codes WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    [user.id],
  );
  const last = recentRows[0];
  if (last && config.otpCooldownSeconds > 0) {
    const elapsed = Math.floor((now.getTime() - new Date(last.created_at).getTime()) / 1000);
    if (elapsed < config.otpCooldownSeconds) {
      const retryAfterSeconds = Math.max(1, config.otpCooldownSeconds - Math.max(0, elapsed));
      throw new ApiError(
        429,
        'otp_cooldown',
        `Please wait ${retryAfterSeconds} seconds before requesting another code.`,
        { retryAfterSeconds },
      );
    }
  }

  const code = String(randomInt(0, 10 ** OTP_CODE_LENGTH)).padStart(OTP_CODE_LENGTH, '0');
  const expiresAt = new Date(now.getTime() + config.otpTtlSeconds * 1000);

  // Only the newest code may be used: invalidate any earlier unconsumed codes.
  await db.execute(
    'UPDATE otp_codes SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL',
    [now, user.id],
  );
  const [result] = await db.execute(
    `INSERT INTO otp_codes (user_id, phone, code_hash, attempts, created_at, expires_at, consumed_at)
     VALUES (?, ?, ?, 0, ?, ?, NULL)`,
    [user.id, phone, hashOtpCode(user.id, code), now, expiresAt],
  );

  try {
    await smsSender.send({
      recipient: phone,
      message: buildOtpMessage(code, config.otpTtlSeconds),
    });
  } catch (err) {
    // A failed send must not lock the user in the cooldown window.
    await db.execute('DELETE FROM otp_codes WHERE id = ?', [result.insertId]).catch(() => {});
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, 'sms_failed', SMS_FAILED_MESSAGE);
  }

  // Opportunistic cleanup of expired codes.
  await db.execute('DELETE FROM otp_codes WHERE expires_at <= ?', [now]).catch(() => {});
  return genericResponse;
}

/**
 * Verify a phone + code pair and issue a normal bearer session on success.
 * Codes expire after OTP_TTL_SECONDS, are single-use and allow at most
 * OTP_MAX_ATTEMPTS wrong guesses before being invalidated.
 */
export async function verifyOtp(db, config, phoneInput, codeInput, { now = new Date() } = {}) {
  const phone = normalizePhone(phoneInput);
  const code =
    typeof codeInput === 'string'
      ? codeInput.trim()
      : typeof codeInput === 'number' && Number.isInteger(codeInput)
        ? String(codeInput).padStart(OTP_CODE_LENGTH, '0')
        : '';
  if (!new RegExp(`^\\d{${OTP_CODE_LENGTH}}$`).test(code)) {
    throw new ApiError(
      400,
      'invalid_otp',
      `Enter the ${OTP_CODE_LENGTH}-digit code from the SMS.`,
    );
  }

  const user = await findUserByPhone(db, phone);
  if (!user) {
    throw new ApiError(401, 'invalid_otp', 'Incorrect or expired verification code.');
  }

  const [rows] = await db.execute(
    `SELECT id, phone, code_hash, attempts, expires_at
       FROM otp_codes
      WHERE user_id = ? AND phone = ? AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1`,
    [user.id, phone],
  );
  const otp = rows[0];
  if (!otp) {
    throw new ApiError(401, 'otp_expired', 'That verification code has expired. Request a new code.');
  }
  if (new Date(otp.expires_at).getTime() <= now.getTime()) {
    await db.execute('UPDATE otp_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL', [
      now,
      otp.id,
    ]);
    throw new ApiError(401, 'otp_expired', 'That verification code has expired. Request a new code.');
  }

  if (!safeEqualHex(hashOtpCode(user.id, code), otp.code_hash)) {
    const attempts = Number(otp.attempts ?? 0) + 1;
    const exhausted = attempts >= config.otpMaxAttempts;
    await db.execute('UPDATE otp_codes SET attempts = ?, consumed_at = ? WHERE id = ?', [
      attempts,
      exhausted ? now : null,
      otp.id,
    ]);
    if (exhausted) {
      throw new ApiError(
        429,
        'otp_attempts_exceeded',
        'Too many incorrect attempts. Request a new code.',
      );
    }
    throw new ApiError(401, 'invalid_otp', 'Incorrect verification code.', {
      attemptsRemaining: Math.max(0, config.otpMaxAttempts - attempts),
    });
  }

  // Claim the code atomically so concurrent verifies cannot both succeed.
  const [consumed] = await db.execute(
    'UPDATE otp_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL',
    [now, otp.id],
  );
  if (Number(consumed.affectedRows ?? 0) !== 1) {
    throw new ApiError(401, 'otp_expired', 'That verification code has expired. Request a new code.');
  }
  await db.execute('DELETE FROM otp_codes WHERE user_id = ? AND consumed_at IS NOT NULL', [user.id]).catch(
    () => {},
  );

  const session = await createSession(db, user.id, config.tokenTtlDays);
  return {
    token: session.token,
    tokenType: 'Bearer',
    expiresAt: session.expiresAt,
    user: publicUser(user),
  };
}
