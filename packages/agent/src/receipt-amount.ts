/** Comparing decimal money strings without floating point. */

const DECIMAL = /^(?<whole>\d+)(?:\.(?<fraction>\d+))?$/u;
const LEADING_ZEROS = /^0+(?=\d)/u;
const TRAILING_ZEROS = /0+$/u;

/** `{whole, fraction}` digits with leading and trailing zeros trimmed. */
function parts(text: string): { fraction: string; whole: string } | null {
  const match = DECIMAL.exec(text.trim());
  if (!match) {
    return null;
  }
  const whole = (match.groups?.whole ?? "").replace(LEADING_ZEROS, "");
  const fraction = (match.groups?.fraction ?? "").replace(TRAILING_ZEROS, "");
  return { fraction, whole };
}

/**
 * True when `amount` is at most `limit`. Anything that is not a plain
 * non-negative decimal is never within.
 */
export function amountWithin(amount: string, limit: string): boolean {
  const a = parts(String(amount));
  const b = parts(limit);
  if (!(a && b)) {
    return false;
  }
  if (a.whole.length !== b.whole.length) {
    return a.whole.length < b.whole.length;
  }
  if (a.whole !== b.whole) {
    return a.whole < b.whole;
  }
  const width = Math.max(a.fraction.length, b.fraction.length);
  return a.fraction.padEnd(width, "0") <= b.fraction.padEnd(width, "0");
}
