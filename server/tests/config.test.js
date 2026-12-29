import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfig, SERVER_ROOT } from '../src/config.js';

// These tests only exercise environment parsing; no database is contacted.
const ENV_KEYS = [
  'DB_SSL',
  'DB_SSL_CA',
  'DB_SSL_REJECT_UNAUTHORIZED',
  'DB_ALLOW_PUBLIC_KEY_RETRIEVAL',
  'SMS_ENABLED',
  'SMS_API_URL',
  'SMS_API_TOKEN',
  'SMS_SENDER_ID',
  'SMS_TIMEOUT_MS',
  'OTP_TTL_SECONDS',
  'OTP_COOLDOWN_SECONDS',
  'OTP_MAX_ATTEMPTS',
];
const tmpDirs = [];

function withEnv(values, work) {
  const saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  try {
    for (const key of ENV_KEYS) delete process.env[key];
    Object.assign(process.env, values);
    return work();
  } finally {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

function makeConfig() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'selfcloud-config-test-'));
  tmpDirs.push(dataDir);
  return createConfig({ dataDir });
}

after(() => {
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
});

test('config: non-TLS MySQL allows RSA key retrieval so fresh caching_sha2 users can log in', () => {
  withEnv({}, () => {
    const config = makeConfig();
    assert.equal(config.dbSsl, false);
    assert.equal(config.dbAllowPublicKeyRetrieval, true);
  });
  withEnv({ DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'false' }, () => {
    assert.equal(makeConfig().dbAllowPublicKeyRetrieval, false);
  });
});

test('config: DB_SSL enables TLS and turns key retrieval off by default', () => {
  withEnv({ DB_SSL: 'true' }, () => {
    const config = makeConfig();
    assert.deepEqual(config.dbSsl, { rejectUnauthorized: true });
    assert.equal(config.dbAllowPublicKeyRetrieval, false);
  });
  withEnv({ DB_SSL: 'true', DB_SSL_REJECT_UNAUTHORIZED: 'false' }, () => {
    assert.deepEqual(makeConfig().dbSsl, { rejectUnauthorized: false });
  });
});

test('config: DB_SSL_CA loads the PEM certificate and rejects unreadable paths', () => {
  const caPath = path.join(os.tmpdir(), `selfcloud-ca-${process.pid}.pem`);
  fs.writeFileSync(caPath, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
  try {
    withEnv({ DB_SSL: 'true', DB_SSL_CA: caPath }, () => {
      const config = makeConfig();
      assert.equal(config.dbSsl.rejectUnauthorized, true);
      assert.match(config.dbSsl.ca, /BEGIN CERTIFICATE/);
    });
    withEnv({ DB_SSL: 'true', DB_SSL_CA: path.join(os.tmpdir(), 'does-not-exist-selfcloud-ca.pem') }, () => {
      assert.throws(() => makeConfig(), /Could not read DB_SSL_CA file/);
    });
  } finally {
    fs.rmSync(caPath, { force: true });
  }
});

test('config: relative DATA_DIR resolves from server/ regardless of cwd', () => {
  const saved = process.env.DATA_DIR;
  const relative = './.tmp-data-dir-test';
  const expected = path.join(SERVER_ROOT, '.tmp-data-dir-test');
  process.env.DATA_DIR = relative;
  try {
    const config = createConfig();
    assert.equal(config.dataDir, expected);
    assert.equal(config.blobsDir, path.join(expected, 'blobs'));
    assert.equal(config.tmpDir, path.join(expected, 'tmp'));
    assert.ok(fs.existsSync(config.blobsDir));
  } finally {
    if (saved === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = saved;
    fs.rmSync(expected, { recursive: true, force: true });
  }
});

test('config: invalid boolean values fail fast with the variable name', () => {
  withEnv({ DB_SSL: 'maybe' }, () => {
    assert.throws(() => makeConfig(), /DB_SSL must be true or false/);
  });
  withEnv({ DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'nope' }, () => {
    assert.throws(() => makeConfig(), /DB_ALLOW_PUBLIC_KEY_RETRIEVAL must be true or false/);
  });
});

test('config: SMS OTP defaults target ServerClub and stay unconfigured without a token', () => {
  withEnv({}, () => {
    const config = makeConfig();
    assert.equal(config.smsEnabled, true);
    assert.equal(config.smsApiUrl, 'https://sms.serverclub.lk/api/http/sms/send');
    assert.equal(config.smsSenderId, 'SC-Dev');
    assert.equal(config.smsApiToken, '');
    assert.equal(config.smsConfigured, false);
    assert.equal(config.smsTimeoutMs, 10_000);
    assert.equal(config.otpTtlSeconds, 600);
    assert.equal(config.otpCooldownSeconds, 60);
    assert.equal(config.otpMaxAttempts, 5);
  });
});

test('config: SMS and OTP settings can be set from the environment', () => {
  withEnv(
    {
      SMS_ENABLED: 'true',
      SMS_API_URL: 'https://sms.example.test/send',
      SMS_API_TOKEN: 'placeholder-token-for-test',
      SMS_SENDER_ID: 'SC-Test',
      SMS_TIMEOUT_MS: '2500',
      OTP_TTL_SECONDS: '300',
      OTP_COOLDOWN_SECONDS: '0',
      OTP_MAX_ATTEMPTS: '4',
    },
    () => {
      const config = makeConfig();
      assert.equal(config.smsApiUrl, 'https://sms.example.test/send');
      assert.equal(config.smsApiToken, 'placeholder-token-for-test');
      assert.equal(config.smsSenderId, 'SC-Test');
      assert.equal(config.smsConfigured, true);
      assert.equal(config.smsTimeoutMs, 2500);
      assert.equal(config.otpTtlSeconds, 300);
      assert.equal(config.otpCooldownSeconds, 0);
      assert.equal(config.otpMaxAttempts, 4);
    },
  );
  withEnv({ SMS_API_TOKEN: 'placeholder-token-for-test', SMS_ENABLED: 'false' }, () => {
    const config = makeConfig();
    assert.equal(config.smsEnabled, false);
    assert.equal(config.smsConfigured, false);
  });
});

test('config: invalid SMS and OTP values fail fast with the variable name', () => {
  withEnv({ SMS_ENABLED: 'maybe' }, () => {
    assert.throws(() => makeConfig(), /SMS_ENABLED must be true or false/);
  });
  withEnv({ SMS_API_URL: 'not a url' }, () => {
    assert.throws(() => makeConfig(), /SMS_API_URL must be a valid http\(s\) URL/);
  });
  withEnv({ OTP_TTL_SECONDS: '0' }, () => {
    assert.throws(() => makeConfig(), /OTP_TTL_SECONDS must be a positive number/);
  });
  withEnv({ OTP_COOLDOWN_SECONDS: '-1' }, () => {
    assert.throws(() => makeConfig(), /OTP_COOLDOWN_SECONDS must be zero or a positive number/);
  });
  withEnv({ OTP_MAX_ATTEMPTS: 'many' }, () => {
    assert.throws(() => makeConfig(), /OTP_MAX_ATTEMPTS must be a positive number/);
  });
});
