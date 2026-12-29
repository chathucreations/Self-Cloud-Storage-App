import { ApiError } from '../errors.js';

export const DEFAULT_SMS_API_URL = 'https://sms.serverclub.lk/api/http/sms/send';

const SMS_FAILED_MESSAGE = 'Could not send the verification code. Please try again later.';
const SMS_NOT_CONFIGURED_MESSAGE = 'SMS sign-in is not configured on this server.';

/**
 * Create the ServerClub HTTP SMS sender.
 *
 * The provider expects a JSON POST to SMS_API_URL:
 *   { api_token, recipient, sender_id, type: "plain", message }
 * `recipient` is digits-only international format (e.g. "94703268696").
 *
 * The API token is read from config (SMS_API_TOKEN in server/.env or the
 * deployment environment) and is never logged or returned to clients.
 * `fetchImpl` is injectable so tests can verify the payload without network I/O.
 */
export function createSmsSender(config, { fetchImpl = globalThis.fetch } = {}) {
  // Read from the live config object on every call: a super admin can change
  // the SMS settings in the admin area and they take effect immediately.
  const sender = {
    get configured() {
      return Boolean(config.smsEnabled && config.smsApiToken);
    },
    provider: 'serverclub',
    async send({ recipient, message }) {
      if (!sender.configured) {
        throw new ApiError(503, 'sms_not_configured', SMS_NOT_CONFIGURED_MESSAGE);
      }
      if (typeof fetchImpl !== 'function') {
        throw new ApiError(502, 'sms_failed', SMS_FAILED_MESSAGE);
      }

      const endpoint = config.smsApiUrl || DEFAULT_SMS_API_URL;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.smsTimeoutMs ?? 10_000);
      if (typeof timer.unref === 'function') timer.unref();

      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            api_token: config.smsApiToken,
            recipient,
            sender_id: config.smsSenderId,
            type: 'plain',
            message,
          }),
          signal: controller.signal,
        });
      } catch {
        // Network error, timeout or abort: surface one stable API error.
        throw new ApiError(502, 'sms_failed', SMS_FAILED_MESSAGE);
      } finally {
        clearTimeout(timer);
      }

      let data = null;
      try {
        const text = await response.text();
        data = text ? JSON.parse(text) : null;
      } catch {
        // The gateway may answer with non-JSON (or an empty body); rely on HTTP status below.
      }

      // Some gateways report failure in a 200 JSON body. Treat only explicit
      // failure markers as errors so different success shapes stay accepted.
      const status = data && typeof data === 'object' ? String(data.status ?? '').toLowerCase() : '';
      const flaggedFailure =
        data &&
        typeof data === 'object' &&
        (data.success === false || ['error', 'failed', 'fail'].includes(status));
      if (!response.ok || flaggedFailure) {
        throw new ApiError(502, 'sms_failed', SMS_FAILED_MESSAGE);
      }
      return { ok: true };
    },
  };
  return sender;
}
