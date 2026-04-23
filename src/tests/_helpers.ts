/**
 * Tiny helpers shared across conformance tests. Pure functions only —
 * anything with side effects belongs in util/harness-shim.ts.
 */

export function isChioDid(s: string | undefined): boolean {
  if (!s) return false;
  return s.startsWith("did:chio:") || s.startsWith("did:arc:");
}

/** Sum a list of durations in ms and format as seconds to two dp. */
export function fmtSec(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}

/** Deep-ish clone for receipt tampering without mutating the original. */
export function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Flip the last hex digit of a hex string; used to produce a bit-flipped signature. */
export function flipLastHex(hex: string): string {
  if (hex.length === 0) return hex;
  const last = hex[hex.length - 1];
  if (last === undefined) return hex;
  const flipped = last === "0" ? "1" : "0";
  return hex.slice(0, -1) + flipped;
}
