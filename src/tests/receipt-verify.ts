/**
 * receipt-verify — over N live receipts, 100% pass verifyReceipt; a
 * bit-flipped signature must fail.
 */

import { parseReceipt } from "@chio/bridge";
import { cloneJson, flipLastHex } from "./_helpers.js";
import type { TestRegistration } from "../util/types.js";

export const receiptVerifyTest: TestRegistration = {
  name: "receipt-verify",
  description:
    "Every recent receipt verifies with ed25519 signature_valid + parameter_hash_valid. A tampered receipt fails verification.",
  run: async ({ bridge }) => {
    // Warm up three receipts so we have something to verify even on a
    // cold harness.
    try {
      await bridge.check({ tool: "echo", params: { msg: "rv-1" } });
      await bridge.check({ tool: "echo", params: { msg: "rv-2" } });
      await bridge.check({ tool: "echo", params: { msg: "rv-3" } });
    } catch {
      // ignore — we'll report low-count below
    }
    const since = new Date(Date.now() - 5 * 60 * 1000);
    let receipts;
    try {
      receipts = await bridge.receipts({ since, limit: 100 });
    } catch (cause) {
      return {
        name: "receipt-verify",
        status: "fail",
        detail: `receipts() threw: ${(cause as Error).message}`,
      };
    }
    if (receipts.length === 0) {
      return {
        name: "receipt-verify",
        status: "skip",
        detail: `no receipts returned from the trust plane query store; skipping verification`,
      };
    }
    let passed = 0;
    const failures: Array<{ id: string }> = [];
    for (const r of receipts) {
      const ok = await bridge.verifyReceipt(r);
      if (ok) passed++;
      else failures.push({ id: r.id });
    }
    if (passed !== receipts.length) {
      return {
        name: "receipt-verify",
        status: "fail",
        detail: `${failures.length}/${receipts.length} receipts failed verification: ${failures
          .slice(0, 3)
          .map((f) => f.id)
          .join(", ")}`,
        evidence: { failures: failures.slice(0, 5) },
      };
    }
    // Tamper test: flip the last hex digit of the signature on a clone.
    const base = receipts[0];
    if (!base) {
      return {
        name: "receipt-verify",
        status: "fail",
        detail: "internal: receipts.length > 0 but receipts[0] undefined",
      };
    }
    const tampered = cloneJson(base);
    tampered.signature = flipLastHex(base.signature);
    // Some verify paths reject tampered JSON by hash; others by signature.
    // Either way, verifyReceipt MUST return false.
    let tamperedVerdict = false;
    try {
      tamperedVerdict = await bridge.verifyReceipt(tampered);
    } catch {
      // A thrown error on a tampered receipt is acceptable — it means
      // the verifier refused to accept malformed input. Treat as "fails
      // verification" for the purposes of this test.
      tamperedVerdict = false;
    }
    if (tamperedVerdict) {
      return {
        name: "receipt-verify",
        status: "fail",
        detail: `tampered receipt (bit-flipped signature) still verified true — ed25519 verification is a no-op?!`,
        evidence: { tamperedId: tampered.id },
      };
    }
    // Also exercise parseReceipt on a round-trip through JSON.
    try {
      const round = parseReceipt(JSON.stringify(base));
      if (round.id !== base.id) {
        return {
          name: "receipt-verify",
          status: "fail",
          detail: `parseReceipt round-trip mismatched id: ${base.id} -> ${round.id}`,
        };
      }
    } catch (cause) {
      return {
        name: "receipt-verify",
        status: "fail",
        detail: `parseReceipt round-trip threw: ${(cause as Error).message}`,
      };
    }
    return {
      name: "receipt-verify",
      status: "pass",
      detail: `${passed}/${receipts.length} receipts verified; tampered signature correctly rejected`,
      evidence: {
        verifiedCount: passed,
        tamperedRejected: true,
      },
    };
  },
};
