import { ApiError } from '../errors.js';
import { toIso } from '../utils/dates.js';

export const DEFAULT_SMS_API_URL = 'https://sms.serverclub.lk/api/http/sms/send';
export const DEFAULT_SMS_SENDER_ID = 'SC-Dev';

const LIMITS = Object.freeze({
  timeoutMs: { min: 500, max: 60_000 },
  otpTtlSeconds: { min: 60, max: 3600 },
  otpCooldownSeconds: { min: 0, max: 3600 },
  otpMaxAttempts: { min: 1, max: 10 },
});

function hasValue(value) {
  return value !== null && value !== undefined;
}

/** Environment/override values captured by createConfig() when the app started. */
function baseSettings(config) {
  const defaults = config.smsDefaults || {};
  return {
    enabled: defaults.enabled ?? config.smsEnabled ?? true,
    apiUrl: defaults.apiUrl ?? config.smsApiUrl ?? DEFAULT_SMS_API_URL,
    apiToken: defaults.apiToken ?? config.smsApiToken ?? '',
    senderId: defaults.senderId ?? config.smsSenderId ?? DEFAULT_SMS_SENDER_ID,
    timeoutMs: defaults.timeoutMs ?? config.smsTimeoutMs ?? 10_000,
    otpTtlSeconds: defaults.otpTtlSeconds ?? config.otpTtlSeconds ?? 600,
    otpCooldownSeconds: defaults.otpCooldownSeconds ?? config.otpCooldownSeconds ?? 60,
    otpMaxAttempts: defaults.otpMaxAttempts ?? config.otpMaxAttempts ?? 5,
  };
}

function rowOverrides(row) {
  if (!row) return null;
  return {
    enabled: hasValue(row.enabled) ? Boolean(Number(row.enabled)) : null,
    apiUrl: hasValue(row.api_url) ? String(row.api_url) : null,
    apiToken: hasValue(row.api_token) && String(row.api_token) !== '' ? String(row.api_token) : null,
    senderId: hasValue(row.sender_id) ? String(row.sender_id) : null,
    timeoutMs: hasValue(row.timeout_ms) ? Number(row.timeout_ms) : null,
    otpTtlSeconds: hasValue(row.otp_ttl_seconds) ? Number(row.otp_ttl_seconds) : null,
    otpCooldownSeconds: hasValue(row.otp_cooldown_seconds) ? Number(row.otp_cooldown_seconds) : null,
    otpMaxAttempts: hasValue(row.otp_max_attempts) ? Number(row.otp_max_attempts) : null,
  };
}

function mergeEffective(base, overrides, row) {
  const tokenFromAdmin = overrides?.apiToken ?? null;
  const apiToken = tokenFromAdmin !== null ? tokenFromAdmin : base.apiToken;
  return {
    enabled: overrides?.enabled ?? base.enabled,
    apiUrl: overrides?.apiUrl ?? base.apiUrl,
    apiToken,
    tokenSource: tokenFromAdmin !== null ? 'admin' : base.apiToken ? 'env' : 'none',
    senderId: overrides?.senderId ?? base.senderId,
    timeoutMs: overrides?.timeoutMs ?? base.timeoutMs,
    otpTtlSeconds: overrides?.otpTtlSeconds ?? base.otpTtlSeconds,
    otpCooldownSeconds: overrides?.otpCooldownSeconds ?? base.otpCooldownSeconds,
    otpMaxAttempts: overrides?.otpMaxAttempts ?? base.otpMaxAttempts,
    updatedAt: row?.updated_at ?? null,
    updatedBy: row?.updated_by_username ?? null,
  };
}

async function readSettingsRow(db) {
  const [rows] = await db.execute(
    `SELECT s.enabled, s.api_url, s.api_token, s.sender_id, s.timeout_ms,
            s.otp_ttl_seconds, s.otp_cooldown_seconds, s.otp_max_attempts,
            s.updated_at, s.updated_by, u.username AS updated_by_username
       FROM sms_settings s
       LEFT JOIN users u ON u.id = s.updated_by
      WHERE s.id = 1
      LIMIT 1`,
  );
  return rows[0] ?? null;
}

/** Apply effective settings to the live config object used by OTP + SMS sender. */
export function applySmsSettings(config, effective) {
  config.smsEnabled = effective.enabled;
  config.smsApiUrl = effective.apiUrl;
  config.smsApiToken = effective.apiToken;
  config.smsSenderId = effective.senderId;
  config.smsTimeoutMs = effective.timeoutMs;
  config.smsConfigured = Boolean(effective.enabled && effective.apiToken);
  config.otpTtlSeconds = effective.otpTtlSeconds;
  config.otpCooldownSeconds = effective.otpCooldownSeconds;
  config.otpMaxAttempts = effective.otpMaxAttempts;
}

/** Effective settings including the secret token; never return this to clients. */
export async function getEffectiveSmsSettings(db, config) {
  const row = await readSettingsRow(db);
  return mergeEffective(baseSettings(config), rowOverrides(row), row);
}

/** Load persisted admin overrides at boot (or lazily) into config. */
export async function loadSmsSettings(db, config) {
  const effective = await getEffectiveSmsSettings(db, config);
  applySmsSettings(config, effective);
  return effective;
}

function invalid(code, message) {
  throw new ApiError(400, code, message);
}

function parseBoolean(value, code, label) {
  if (typeof value !== 'boolean') invalid(code, `${label} must be true or false.`);
  return value;
}

function parseInteger(value, key, code, label) {
  const { min, max } = LIMITS[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalid(code, `${label} must be a whole number between ${min} and ${max}.`);
  }
  return value;
}

function validateUpdates(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    invalid('invalid_sms_settings', 'Send a JSON object with SMS settings.');
  }
  const updates = {};
  const present = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (present('enabled')) {
    updates.enabled = parseBoolean(body.enabled, 'invalid_sms_enabled', 'SMS enabled');
  }

  if (present('apiUrl')) {
    if (typeof body.apiUrl !== 'string') invalid('invalid_sms_api_url', 'API URL must be a string.');
    const apiUrl = body.apiUrl.trim();
    if (!apiUrl || apiUrl.length > 512) {
      invalid('invalid_sms_api_url', 'API URL must be between 1 and 512 characters.');
    }
    let parsed;
    try {
      parsed = new URL(apiUrl);
    } catch {
      parsed = null;
    }
    if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      invalid('invalid_sms_api_url', 'API URL must be a valid http(s) URL.');
    }
    updates.apiUrl = apiUrl;
  }

  if (present('senderId')) {
    if (typeof body.senderId !== 'string') invalid('invalid_sms_sender_id', 'Sender ID must be a string.');
    const senderId = body.senderId.trim();
    if (!senderId || senderId.length > 64 || /[\u0000-\u001f\u007f]/.test(senderId)) {
      invalid('invalid_sms_sender_id', 'Sender ID must be 1-64 printable characters.');
    }
    updates.senderId = senderId;
  }

  if (present('timeoutMs')) {
    updates.timeoutMs = parseInteger(body.timeoutMs, 'timeoutMs', 'invalid_sms_timeout', 'SMS timeout (ms)');
  }
  if (present('otpTtlSeconds')) {
    updates.otpTtlSeconds = parseInteger(
      body.otpTtlSeconds,
      'otpTtlSeconds',
      'invalid_otp_ttl',
      'Code lifetime (seconds)',
    );
  }
  if (present('otpCooldownSeconds')) {
    updates.otpCooldownSeconds = parseInteger(
      body.otpCooldownSeconds,
      'otpCooldownSeconds',
      'invalid_otp_cooldown',
      'Resend cooldown (seconds)',
    );
  }
  if (present('otpMaxAttempts')) {
    updates.otpMaxAttempts = parseInteger(
      body.otpMaxAttempts,
      'otpMaxAttempts',
      'invalid_otp_max_attempts',
      'Maximum verification attempts',
    );
  }

  let tokenUpdate;
  if (present('apiToken')) {
    if (typeof body.apiToken !== 'string') invalid('invalid_sms_token', 'API token must be a string.');
    const token = body.apiToken.trim();
    if (token.length > 512 || /[\u0000-\u001f\u007f]/.test(token)) {
      invalid('invalid_sms_token', 'API token must be at most 512 printable characters.');
    }
    // An empty token field means "keep the current token" (the UI never sends
    // a saved token back); use removeApiToken to clear an admin override.
    if (token) tokenUpdate = token;
  }
  let removeToken = false;
  if (present('removeApiToken')) {
    removeToken = parseBoolean(body.removeApiToken, 'invalid_sms_token', 'removeApiToken');
  }
  if (removeToken && tokenUpdate !== undefined) {
    invalid('invalid_sms_token', 'Provide apiToken or removeApiToken, not both.');
  }
  if (removeToken) tokenUpdate = null;

  if (Object.keys(updates).length === 0 && tokenUpdate === undefined) {
    invalid('nothing_to_update', 'Provide at least one SMS setting to update.');
  }
  return { updates, tokenUpdate };
}

/**
 * Save super-admin overrides. Only fields supplied are changed; the stored
 * token is write-only and never returned. Returns the effective settings
 * (including the token) after applying them to config.
 */
export async function saveSmsSettings(db, config, body, userId) {
  const { updates, tokenUpdate } = validateUpdates(body);
  const row = await readSettingsRow(db);
  const existing = rowOverrides(row) || {
    enabled: null,
    apiUrl: null,
    apiToken: null,
    senderId: null,
    timeoutMs: null,
    otpTtlSeconds: null,
    otpCooldownSeconds: null,
    otpMaxAttempts: null,
  };
  const next = { ...existing, ...updates };
  if (tokenUpdate !== undefined) next.apiToken = tokenUpdate;

  const now = new Date();
  const values = [
    next.enabled === null ? null : next.enabled ? 1 : 0,
    next.apiUrl,
    next.apiToken,
    next.senderId,
    next.timeoutMs,
    next.otpTtlSeconds,
    next.otpCooldownSeconds,
    next.otpMaxAttempts,
    now,
    userId ?? null,
  ];
  await db.execute(
    `INSERT INTO sms_settings
       (id, enabled, api_url, api_token, sender_id, timeout_ms,
        otp_ttl_seconds, otp_cooldown_seconds, otp_max_attempts, updated_at, updated_by)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = ?, api_url = ?, api_token = ?, sender_id = ?, timeout_ms = ?,
       otp_ttl_seconds = ?, otp_cooldown_seconds = ?, otp_max_attempts = ?,
       updated_at = ?, updated_by = ?`,
    [...values, ...values],
  );

  const effective = await getEffectiveSmsSettings(db, config);
  applySmsSettings(config, effective);
  return effective;
}

/** Public, token-free representation for the admin UI/API. */
export function publicSmsSettings(effective, config) {
  const base = baseSettings(config);
  return {
    configured: Boolean(effective.enabled && effective.apiToken),
    enabled: effective.enabled,
    apiUrl: effective.apiUrl,
    senderId: effective.senderId,
    apiTokenConfigured: Boolean(effective.apiToken),
    apiTokenSource: effective.tokenSource,
    timeoutMs: effective.timeoutMs,
    otpTtlSeconds: effective.otpTtlSeconds,
    otpCooldownSeconds: effective.otpCooldownSeconds,
    otpMaxAttempts: effective.otpMaxAttempts,
    updatedAt: effective.updatedAt ? toIso(effective.updatedAt) : null,
    updatedBy: effective.updatedBy ?? null,
    env: {
      enabled: base.enabled,
      apiUrl: base.apiUrl,
      senderId: base.senderId,
      apiTokenConfigured: Boolean(base.apiToken),
    },
  };
}
