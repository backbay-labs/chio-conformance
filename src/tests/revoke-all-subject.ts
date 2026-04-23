/**
 * revoke-all-subject — bond twice as the same subject DID, then
 * revokeAllForSubject(did) kills both. verifyPassport(did) reports
 * false after.
 */

import type { TestRegistration } from "../util/types.js";

export const revokeAllSubjectTest: TestRegistration = {
  name: "revoke-all-subject",
  description:
    "Two bond() calls share a subject DID. revokeAllForSubject(did) tombstones both; verifyPassport(did)=false afterward.",
  run: async ({ bridge, policyPath }) => {
    try {
      await bridge.check({ tool: "echo", params: { msg: "ras-prime-1" } });
    } catch {
      // ignore
    }
    let a;
    try {
      a = await bridge.bond({ policyPath, ttl: "10m", budgetUsd: 5 });
    } catch (cause) {
      return {
        name: "revoke-all-subject",
        status: "fail",
        detail: `first bond() threw: ${(cause as Error).message}`,
      };
    }
    try {
      await bridge.check({ tool: "echo", params: { msg: "ras-prime-2" } });
    } catch {
      // ignore
    }
    let b;
    try {
      b = await bridge.bond({ policyPath, ttl: "10m", budgetUsd: 5 });
    } catch (cause) {
      return {
        name: "revoke-all-subject",
        status: "fail",
        detail: `second bond() threw: ${(cause as Error).message}`,
      };
    }
    if (a.did !== b.did) {
      return {
        name: "revoke-all-subject",
        status: "skip",
        detail: `the two bonds produced different DIDs (${a.did.slice(0, 20)}… vs ${b.did.slice(0, 20)}…) — the kernel minted separate subjects; can't exercise same-subject revokeAll on this build`,
      };
    }
    if (a.passportId === b.passportId) {
      return {
        name: "revoke-all-subject",
        status: "fail",
        detail: `both bonds produced the same passportId; cannot assert revokeAll kills multiple passports`,
      };
    }
    let result;
    try {
      result = await bridge.revokeAllForSubject(a.did);
    } catch (cause) {
      return {
        name: "revoke-all-subject",
        status: "fail",
        detail: `revokeAllForSubject(${a.did}) threw: ${(cause as Error).message}`,
      };
    }
    const firstRevoked = a.passportId ? result.revokedPassportIds.includes(a.passportId) : false;
    const secondRevoked = b.passportId ? result.revokedPassportIds.includes(b.passportId) : false;
    if (!firstRevoked || !secondRevoked) {
      return {
        name: "revoke-all-subject",
        status: "fail",
        detail: `revokeAllForSubject missed passports (first=${firstRevoked}, second=${secondRevoked}); revokedPassportIds=${JSON.stringify(result.revokedPassportIds)}; failed=${JSON.stringify(result.failed)}`,
        evidence: result,
      };
    }
    const stillValid = await bridge.verifyPassport(a.did);
    if (stillValid) {
      return {
        name: "revoke-all-subject",
        status: "fail",
        detail: `verifyPassport(${a.did}) still returned true after revokeAllForSubject`,
      };
    }
    return {
      name: "revoke-all-subject",
      status: "pass",
      detail: `revoked ${result.revokedPassportIds.length} passports for ${a.did.slice(0, 24)}…; verifyPassport(did)=false`,
      evidence: {
        did: a.did,
        revokedCount: result.revokedPassportIds.length,
        failedCount: result.failed.length,
      },
    };
  },
};
