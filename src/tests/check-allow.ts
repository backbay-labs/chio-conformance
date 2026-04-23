/**
 * check-allow — an explicitly permitted tool yields allow + a signed,
 * verifiable receipt.
 */

import type { TestRegistration } from "../util/types.js";

export const checkAllowTest: TestRegistration = {
  name: "check-allow",
  description:
    "check(echo, {msg:'hi'}) returns decision=allow; receipt (if present) passes verifyReceipt with a real ed25519 signature.",
  run: async ({ bridge }) => {
    let verdict;
    try {
      verdict = await bridge.check({
        tool: "echo",
        params: { msg: "hi" },
      });
    } catch (cause) {
      return {
        name: "check-allow",
        status: "fail",
        detail: `check(echo) threw: ${(cause as Error).message}`,
      };
    }
    if (verdict.decision !== "allow") {
      return {
        name: "check-allow",
        status: "fail",
        detail: `expected allow, got ${verdict.decision}${verdict.guard ? ` (guard=${verdict.guard})` : ""}${verdict.reason ? ` reason=${verdict.reason}` : ""}`,
        evidence: { verdict },
      };
    }
    // Receipts on the MCP edge happy path are optional in daemon mode
    // (the edge only surfaces _meta.receipt in some response modes).
    // Query the receipt store for a recent receipt instead.
    const since = new Date(Date.now() - 60 * 1000);
    let receipts;
    try {
      receipts = await bridge.receipts({ since, limit: 25 });
    } catch (cause) {
      return {
        name: "check-allow",
        status: "fail",
        detail: `could not list receipts after check: ${(cause as Error).message}`,
      };
    }
    const matching = receipts.find(
      (r) => r.tool_name === "echo" && r.decision?.verdict === "allow",
    );
    if (!matching) {
      return {
        name: "check-allow",
        status: "fail",
        detail: `allow returned but no echo/allow receipt appeared in the store within 60s (got ${receipts.length} receipts)`,
        evidence: { recentReceipts: receipts.slice(0, 3).map((r) => ({ id: r.id, tool: r.tool_name, verdict: r.decision?.verdict })) },
      };
    }
    const ok = await bridge.verifyReceipt(matching);
    if (!ok) {
      return {
        name: "check-allow",
        status: "fail",
        detail: `matched receipt ${matching.id} failed verifyReceipt (signature or parameter_hash invalid)`,
        evidence: { receiptId: matching.id },
      };
    }
    if (typeof matching.signature !== "string" || matching.signature.length === 0) {
      return {
        name: "check-allow",
        status: "fail",
        detail: `receipt ${matching.id} has no ed25519 signature field`,
      };
    }
    return {
      name: "check-allow",
      status: "pass",
      detail: `echo allowed; receipt ${matching.id.slice(0, 16)}… verifies with ${matching.signature.length}-char ed25519 signature`,
      evidence: {
        receiptId: matching.id,
        toolServer: matching.tool_server,
        verdict: matching.decision?.verdict,
      },
    };
  },
};
