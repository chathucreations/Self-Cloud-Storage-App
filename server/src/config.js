import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SERVER_ROOT = path.resolve(__dirname, '..');

function toPositiveInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return Math.floor(parsed);
}

function toNonNegativeInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be zero or a positive number`);
  }
  return Math.floor(parsed);
}

function toPort(value, fallback, name = 'PORT') {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(`${name} must be an integer between 0 and 65535`);
  }
  return parsed;
}

function toBool(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  throw new Error(`${name} must be true or false`);
}

/**
 * Build the runtime configuration. Explicit overrides make the app easy to
 * construct with throw-away directories/databases in tests.
 */
export function createConfig(overrides = {}) {
  const env = process.env;
  // Relative DATA_DIR values resolve from server/ (the package root), never
  // from the process working directory, so hosts that start Node from another
  // directory (Plesk/Passenger, systemd, process managers) behave the same.
  const dataDir = path.resolve(SERVER_ROOT, overrides.dataDir ?? env.DATA_DIR ?? 'data');
  const maxFileSizeMb = toPositiveInt(
    overrides.maxFileSizeMb ?? env.MAX_FILE_SIZE_MB,
    200,
    'MAX_FILE_SIZE_MB',
  );
  const tokenTtlDays = toPositiveInt(
    overrides.tokenTtlDays ?? env.TOKEN_TTL_DAYS,
    30,
    'TOKEN_TTL_DAYS',
  );

  // Optional TLS for the MySQL connection. DB_SSL=true encrypts the connection;
  // DB_SSL_CA points at a PEM CA certificate to verify the server against (for
  // example the MySQL server's ca.pem). Without a CA, set
  // DB_SSL_REJECT_UNAUTHORIZED=false for MySQL's auto-generated certificates.
  const dbSslEnabled = toBool(overrides.dbSsl ?? env.DB_SSL, false, 'DB_SSL');
  let dbSsl = false;
  if (dbSslEnabled) {
    const caPath = overrides.dbSslCa ?? env.DB_SSL_CA ?? '';
    dbSsl = {
      rejectUnauthorized: toBool(
        overrides.dbSslRejectUnauthorized ?? env.DB_SSL_REJECT_UNAUTHORIZED,
        true,
        'DB_SSL_REJECT_UNAUTHORIZED',
      ),
    };
    if (caPath) {
      try {
        dbSsl.ca = fs.readFileSync(path.resolve(caPath), 'utf8');
      } catch (err) {
        throw new Error(`Could not read DB_SSL_CA file "${caPath}": ${err.message}`);
      }
    }
  }

  // SMS OTP sign-in through the ServerClub HTTP gateway. The API token is a
  // secret: it comes from the environment (server/.env / deployment env) only.
  const smsApiUrl = String(
    overrides.smsApiUrl ?? env.SMS_API_URL ?? 'https://sms.serverclub.lk/api/http/sms/send',
  ).trim();
  let smsUrlValid = false;
  try {
    const parsed = new URL(smsApiUrl);
    smsUrlValid = parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    smsUrlValid = false;
  }
  if (!smsUrlValid) {
    throw new Error('SMS_API_URL must be a valid http(s) URL');
  }
  const smsEnabled = toBool(overrides.smsEnabled ?? env.SMS_ENABLED, true, 'SMS_ENABLED');
  const smsApiToken = String(overrides.smsApiToken ?? env.SMS_API_TOKEN ?? '').trim();
  const smsSenderId =
    String(overrides.smsSenderId ?? env.SMS_SENDER_ID ?? 'SC-Dev').trim() || 'SC-Dev';
  const smsTimeoutMs = toPositiveInt(
    overrides.smsTimeoutMs ?? env.SMS_TIMEOUT_MS,
    10_000,
    'SMS_TIMEOUT_MS',
  );
  const otpTtlSeconds = toPositiveInt(
    overrides.otpTtlSeconds ?? env.OTP_TTL_SECONDS,
    600,
    'OTP_TTL_SECONDS',
  );
  const otpCooldownSeconds = toNonNegativeInt(
    overrides.otpCooldownSeconds ?? env.OTP_COOLDOWN_SECONDS,
    60,
    'OTP_COOLDOWN_SECONDS',
  );
  const otpMaxAttempts = toPositiveInt(
    overrides.otpMaxAttempts ?? env.OTP_MAX_ATTEMPTS,
    5,
    'OTP_MAX_ATTEMPTS',
  );
  // Snapshot of the environment/override values. Admin-area changes are stored
  // in the sms_settings table as overrides on top of these defaults, so values
  // can be cleared to fall back to server/.env without a restart.
  const smsDefaults = Object.freeze({
    enabled: smsEnabled,
    apiUrl: smsApiUrl,
    apiToken: smsApiToken,
    senderId: smsSenderId,
    timeoutMs: smsTimeoutMs,
    otpTtlSeconds,
    otpCooldownSeconds,
    otpMaxAttempts,
  });

  // Optional public origin (e.g. https://files.example.com) used when building
  // shareable links for public files. When empty, the link uses the request's
  // own scheme and Host header (which works for the web UI and Android app).
  const publicBaseUrlRaw = String(overrides.publicBaseUrl ?? env.PUBLIC_BASE_URL ?? '').trim();
  let publicBaseUrl = '';
  if (publicBaseUrlRaw) {
    let parsedPublicUrl = null;
    try {
      parsedPublicUrl = new URL(publicBaseUrlRaw);
    } catch {
      parsedPublicUrl = null;
    }
    if (
      !parsedPublicUrl ||
      (parsedPublicUrl.protocol !== 'http:' && parsedPublicUrl.protocol !== 'https:')
    ) {
      throw new Error('PUBLIC_BASE_URL must be a valid http(s) URL');
    }
    publicBaseUrl = publicBaseUrlRaw.replace(/\/+$/, '');
  }

  const config = {
    host: overrides.host ?? env.HOST ?? '0.0.0.0',
    port: toPort(overrides.port ?? env.PORT, 3000, 'PORT'),
    trustProxy:
      overrides.trustProxy ??
      (String(env.TRUST_PROXY ?? 'false').toLowerCase() === 'true'),

    // MySQL. The defaults match the deployment credentials
    // (database "storage", user "root"); override them with DB_* env vars.
    dbHost: overrides.dbHost ?? env.DB_HOST ?? '127.0.0.1',
    dbPort: toPort(overrides.dbPort ?? env.DB_PORT, 3306, 'DB_PORT'),
    dbUser: overrides.dbUser ?? env.DB_USER ?? 'root',
    dbPassword: overrides.dbPassword ?? env.DB_PASSWORD ?? 'chathu',
    dbName: overrides.dbName ?? env.DB_NAME ?? 'storage',
    dbPoolSize: toPositiveInt(overrides.dbPoolSize ?? env.DB_POOL_SIZE, 10, 'DB_POOL_SIZE'),
    dbSsl,
    // MySQL 8.4 accounts default to caching_sha2_password. Over a non-TLS
    // connection the driver needs the server's RSA public key for the first
    // (uncached) login. Retrieving it is acceptable on a loopback or private
    // network (Compose / local MySQL), so it defaults to on whenever TLS is off;
    // set DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false to forbid it explicitly.
    dbAllowPublicKeyRetrieval:
      overrides.dbAllowPublicKeyRetrieval ??
      toBool(env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL, !dbSsl, 'DB_ALLOW_PUBLIC_KEY_RETRIEVAL'),

    // File contents and in-flight uploads live on disk; metadata lives in MySQL.
    dataDir,
    blobsDir: path.join(dataDir, 'blobs'),
    tmpDir: path.join(dataDir, 'tmp'),
    maxFileSizeBytes: maxFileSizeMb * 1024 * 1024,
    maxFileSizeMb,
    tokenTtlDays,
    adminUsername: overrides.adminUsername ?? env.ADMIN_USERNAME ?? '',
    adminPassword: overrides.adminPassword ?? env.ADMIN_PASSWORD ?? '',
    publicDir: path.join(SERVER_ROOT, 'public'),
    publicBaseUrl,
    corsOrigins: (overrides.corsOrigins ?? env.CORS_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    loginRateLimitEnabled:
      overrides.loginRateLimitEnabled ?? env.NODE_ENV !== 'test',
    logRequests: overrides.logRequests ?? env.NODE_ENV !== 'test',

    // SMS OTP login. `smsConfigured` is true only when SMS is enabled and a
    // token is present; otherwise OTP endpoints answer 503 sms_not_configured.
    // A super admin can override these at runtime from the admin area (stored
    // in sms_settings); `smsDefaults` is the environment fallback.
    smsEnabled,
    smsApiUrl,
    smsApiToken,
    smsSenderId,
    smsTimeoutMs,
    smsConfigured: Boolean(smsEnabled && smsApiToken),
    smsDefaults,
    otpTtlSeconds,
    otpCooldownSeconds,
    otpMaxAttempts,
  };

  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.blobsDir, { recursive: true });
  fs.mkdirSync(config.tmpDir, { recursive: true });

  return config;
}
