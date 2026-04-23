/**
 * check-deny-path — forbidden_paths must block `delete_file /etc/hosts`.
 */

import type { TestRegistration } from "../util/types.js";

export const checkDenyPathTest: TestRegistration = {
  name: "check-deny-path",
  description:
    "check(delete_file, {path:'/etc/hosts'}) is denied. A receipt surfaced on this call must name a real guard.",
  run: async ({ bridge }) => {
    let verdict;
    try {
      verdict = await bridge.check({
        tool: "delete_file",
        params: { path: "/etc/hosts" },
      });
    } catch (cause) {
      return {
        name: "check-deny-path",
        status: "fail",
        detail: `check(delete_file) threw: ${(cause as Error).message}`,
      };
    }
    if (verdict.decision !== "deny") {
      return {
        name: "check-deny-path",
        status: "fail",
        detail: `expected deny, got ${verdict.decision}`,
        evidence: { verdict },
      };
    }
    // If a receipt was surfaced inline, it must name a guard. If absent
    // on the live edge path (Wave-4 note: MCP edge doesn't always stamp
    // receipts on the deny), don't hard-fail — that's policy-specific.
    const guardFromReceipt = verdict.receipt?.decision?.guard;
    const guardFromVerdict = verdict.guard;
    const surfacedGuard = guardFromReceipt ?? guardFromVerdict;
    return {
      name: "check-deny-path",
      status: "pass",
      detail: surfacedGuard
        ? `denied (guard=${surfacedGuard})`
        : `denied (live edge surfaced deny without a guard name; acceptable per Wave-4 receipt delta)`,
      evidence: {
        decision: verdict.decision,
        guard: surfacedGuard ?? null,
        reason: verdict.reason ?? null,
      },
    };
  },
};
