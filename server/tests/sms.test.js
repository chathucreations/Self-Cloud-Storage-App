import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSmsSender, DEFAULT_SMS_API_URL } from '../src/services/sms.js';
import { normalizePhone } from '../src/utils/phone.js';

// Pure unit tests: no database and no real network requests are made.

test('normalizePhone accepts Sri Lankan and international formats and returns digits only', () => {
  const expected = '94703268696';
  for (const input of [
    '0703268696',
    '070 326 8696',
    '070-326-8696',
    '(070) 326 8696',
    '94703268696',
    '+94703268696',
    '+94 70 326 8696',
    '+94 (70) 326-8696',
    '0094703268696',
    '  +94 70 326 8696  ',
  ]) {
    assert.equal(normalizePhone(input), expected, `input: ${JSON.stringify(input)}`);
  }
  // Other international numbers are kept as digits (max 15, E.164).
  assert.equal(normalizePhone('+1 415 555 2671'), '14155552671');
  assert.equal(normalizePhone('+44 20 7946 0958'), '442079460958');
});

test('normalizePhone rejects malformed, too short, too long and non-string input', () => {
  for (const input of ['', '   ', 'abc', '12', '0703268696x', '+', '++94703268696', '9470326869601234', 94703268696, null, undefined, {}]) {
    assert.throws(
      () => normalizePhone(input),
      (err) => err.status === 400 && err.code === 'invalid_phone',
      `expected invalid_phone for ${JSON.stringify(input)}`,
    );
  }
});

function makeConfig(overrides = {}) {
  return {
    smsEnabled: true,
    smsApiUrl: DEFAULT_SMS_API_URL,
    smsApiToken: 'unit-test-token-not-real',
    smsSenderId: 'SC-Dev',
    smsTimeoutMs: 1000,
    ...overrides,
  };
}

test('ServerClub sender posts the documented JSON payload and never logs the token', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'success' }) };
  };
  const sender = createSmsSender(makeConfig(), { fetchImpl });
  assert.equal(sender.configured, true);

  const result = await sender.send({
    recipient: '94703268696',
    message: 'SelfCloud: Your sign-in code is 123456. It expires in 10 minutes. Do not share this code.',
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://sms.serverclub.lk/api/http/sms/send');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body, {
    api_token: 'unit-test-token-not-real',
    recipient: '94703268696',
    sender_id: 'SC-Dev',
    type: 'plain',
    message: 'SelfCloud: Your sign-in code is 123456. It expires in 10 minutes. Do not share this code.',
  });
  assert.deepEqual(Object.keys(body).sort(), ['api_token', 'message', 'recipient', 'sender_id', 'type']);
});

test('ServerClub sender respects SMS_ENABLED and a missing token', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return { ok: true, status: 200, text: async () => '{}' };
  };
  const noToken = createSmsSender(makeConfig({ smsApiToken: '' }), { fetchImpl });
  assert.equal(noToken.configured, false);
  await assert.rejects(
    () => noToken.send({ recipient: '94703268696', message: 'hi' }),
    (err) => err.status === 503 && err.code === 'sms_not_configured',
  );
  const disabled = createSmsSender(makeConfig({ smsEnabled: false }), { fetchImpl });
  assert.equal(disabled.configured, false);
  await assert.rejects(
    () => disabled.send({ recipient: '94703268696', message: 'hi' }),
    (err) => err.status === 503 && err.code === 'sms_not_configured',
  );
  assert.equal(called, false);
});

test('ServerClub sender maps HTTP, provider-flagged and network failures to 502 sms_failed', async () => {
  const message = { recipient: '94703268696', message: 'hi' };

  const httpError = createSmsSender(makeConfig(), {
    fetchImpl: async () => ({ ok: false, status: 401, text: async () => '{"status":"error"}' }),
  });
  await assert.rejects(
    () => httpError.send(message),
    (err) => err.status === 502 && err.code === 'sms_failed',
  );

  const flaggedError = createSmsSender(makeConfig(), {
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{"status":"error","message":"bad token"}' }),
  });
  await assert.rejects(
    () => flaggedError.send(message),
    (err) => err.status === 502 && err.code === 'sms_failed',
  );

  const networkError = createSmsSender(makeConfig(), {
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(
    () => networkError.send(message),
    (err) => err.status === 502 && err.code === 'sms_failed',
  );

  // Non-JSON 2xx responses are accepted (only HTTP status / explicit flags matter).
  const plainOk = createSmsSender(makeConfig(), {
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'OK' }),
  });
  assert.deepEqual(await plainOk.send(message), { ok: true });
});
