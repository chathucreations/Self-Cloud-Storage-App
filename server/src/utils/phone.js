import { ApiError } from '../errors.js';

const INVALID_PHONE_MESSAGE =
  'Enter a valid phone number, for example +94703268696 or 0703268696.';

/**
 * Normalize a phone number to digits-only international format (E.164 without
 * the leading "+"), which is also the format the SMS gateway expects for
 * `recipient` (e.g. "94703268696").
 *
 * Accepted inputs:
 *  - Sri Lankan local numbers: "0703268696" (leading 0 -> 94)
 *  - International numbers: "+94 70 326 8696", "0094...", "94703268696"
 *  - Common separators: spaces, dashes, dots and parentheses
 */
export function normalizePhone(input) {
  if (typeof input !== 'string') {
    throw new ApiError(400, 'invalid_phone', INVALID_PHONE_MESSAGE);
  }
  let digits = input.trim().replace(/[\s().-]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  if (!/^\d+$/.test(digits)) {
    throw new ApiError(400, 'invalid_phone', INVALID_PHONE_MESSAGE);
  }
  // Sri Lankan local format: 0XXXXXXXXX (10 digits) -> 94XXXXXXXXX.
  if (/^0\d{9}$/.test(digits)) digits = `94${digits.slice(1)}`;
  // E.164 allows at most 15 digits; require at least 8 so short codes are rejected.
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    throw new ApiError(400, 'invalid_phone', INVALID_PHONE_MESSAGE);
  }
  return digits;
}

/** Normalize an optional profile phone value; null or "" clears the number. */
export function normalizeOptionalPhone(input) {
  if (input === null || input === '') return null;
  return normalizePhone(input);
}
