/**
 * bond-cycle — bond → status → revoke → status/verify(revoked).
 * Proves the plugin correctly drives the passport lifecycle.
 */

import { isChioDid } from "./_helpers.js";
import type { TestRegistration } from "../util/types.js";

export const bondCycleTest: TestRegistration = {
  name: "bond-cycle",
  description:
    "bond() returns a valid did:chio passport; status(passportId) shows bonded=true; revoke then verifyPassport→false.",
  run: async ({ bridge, policyPath }) => {
    // Prime a receipt so passport create can build against a real subject.
    try {
      await bridge.check({ tool: "echo", params: { msg: "bond-cycle-prime" } });
    } catch {
      // Non-fatal: bridge has a bootstrap path that'll seed internally.
    }
    let passport;
    try {
      passport = await bridge.bond({
        policyPath,
        ttl: "5m",
        budgetUsd: 10,
      });
    } catch (cause) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `bond() threw: ${(cause as Error).message}`,
      };
    }
    if (!isChioDid(passport.did)) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `bond() returned non-did:chio subject: ${passport.did}`,
      };
    }
    if (!passport.passportId) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `bond() returned no passportId — revoke/verify cannot resolve lifecycle`,
      };
    }
    // Lifecycle signal: `bridge.status(passportId)` now maps the trust
    // plane's `PassportLifecycleRecord.status === "active"` onto
    // `BondStatus.bonded === true` (fixed in @chio/bridge 0.2.1; the
    // pre-5.2 bridge read a fabricated `bonded` key off the wire and
    // always returned `false`). Fail hard if either signal disagrees.
    let preStatus;
    try {
      preStatus = await bridge.status(passport.passportId);
    } catch (cause) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `status(${passport.passportId}) threw: ${(cause as Error).message}`,
      };
    }
    if (preStatus.bonded !== true) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `status(passportId).bonded=${preStatus.bonded} but passport.status="${passport.status}"; bridge 0.2.1 must map wire status==="active" to bonded=true`,
        evidence: { passportStatus: passport.status, statusReturn: preStatus },
      };
    }
    if (passport.status !== "active") {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `bond() returned passport.status="${passport.status}" (expected "active")`,
        evidence: { passportStatus: passport.status },
      };
    }
    // revoke via passportId.
    try {
      await bridge.revoke(passport.passportId);
    } catch (cause) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `revoke(${passport.passportId}) threw: ${(cause as Error).message}`,
      };
    }
    // After revoke, verifyPassport on that passportId must be false.
    const stillValid = await bridge.verifyPassport({ passportId: passport.passportId });
    if (stillValid) {
      return {
        name: "bond-cycle",
        status: "fail",
        detail: `verifyPassport({passportId}) returned true after revoke`,
      };
    }
    return {
      name: "bond-cycle",
      status: "pass",
      detail: `bonded ${passport.did.slice(0, 24)}… (passportId=${passport.passportId.slice(0, 16)}…) then revoked cleanly`,
      evidence: {
        did: passport.did,
        passportId: passport.passportId,
        passportStatus: passport.status,
        bridgeStatusBonded: preStatus.bonded,
        ttlExpiresAt: preStatus.ttlExpiresAt,
      },
    };
  },
};
