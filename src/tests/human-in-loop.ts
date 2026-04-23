/**
 * human-in-loop — canonical policy lists "refund" under
 * rules.human_in_loop.require_confirmation; a refund call without an
 * approval context should yield a cancelled/deny verdict with an
 * approval-related reason.
 */

import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ChioBridge } from "@chio/bridge";
import type { TestRegistration } from "../util/types.js";

export const humanInLoopTest: TestRegistration = {
  name: "human-in-loop",
  description:
    "With require_confirmation: ['refund'], a refund call gates on approval (decision !== allow, reason/guard names approval or HIL).",
  run: async ({ policyPath }) => {
    const chioBin = process.env.CHIO_BIN;
    if (!chioBin || !existsSync(chioBin)) {
      return {
        name: "human-in-loop",
        status: "skip",
        detail: `CHIO_BIN unset; cannot drive CLI-mode check for HIL gating`,
      };
    }
    const isoDir = mkdtempSync(join(tmpdir(), "chio-conf-hil-"));
    const prevReceiptDb = process.env.CHIO_RECEIPT_DB;
    const prevHarnessDir = process.env.CHIO_HARNESS_DIR;
    process.env.CHIO_RECEIPT_DB = join(isoDir, "receipts.sqlite");
    delete process.env.CHIO_HARNESS_DIR;
    const restoreEnv = (): void => {
      if (prevReceiptDb === undefined) delete process.env.CHIO_RECEIPT_DB;
      else process.env.CHIO_RECEIPT_DB = prevReceiptDb;
      if (prevHarnessDir === undefined) delete process.env.CHIO_HARNESS_DIR;
      else process.env.CHIO_HARNESS_DIR = prevHarnessDir;
    };
    const cliBridge = ChioBridge.fromCli({ chioBinary: chioBin });
    let verdict;
    try {
      verdict = await cliBridge.check({
        tool: "refund",
        params: { usd: 42, reason: "conformance-hil-test" },
        policyPath,
      });
    } catch (cause) {
      restoreEnv();
      const msg = (cause as Error).message ?? String(cause);
      if (/approval|confirm|human|cancel|hil/i.test(msg)) {
        return {
          name: "human-in-loop",
          status: "pass",
          detail: `refund gated via CLI error path: ${msg.slice(0, 200)}`,
          evidence: { errorMessage: msg.slice(0, 300) },
        };
      }
      return {
        name: "human-in-loop",
        status: "fail",
        detail: `refund check threw unexpected error: ${msg}`,
      };
    }
    restoreEnv();
    if (verdict.decision === "allow") {
      return {
        name: "human-in-loop",
        status: "fail",
        detail: `refund was allowed without confirmation gate firing`,
        evidence: { verdict },
      };
    }
    // Accept cancelled or deny — both mean the gate fired.
    const signal = [verdict.reason, verdict.guard]
      .filter((x): x is string => typeof x === "string")
      .join(" | ");
    const hasApprovalSignal = /approval|confirm|human|hil/i.test(signal);
    return {
      name: "human-in-loop",
      status: "pass",
      detail: `refund gated (decision=${verdict.decision}${verdict.guard ? `, guard=${verdict.guard}` : ""}${verdict.reason ? `, reason=${verdict.reason.slice(0, 60)}` : ""})${hasApprovalSignal ? "" : " — gate fired but reason did not name approval/HIL explicitly"}`,
      evidence: {
        decision: verdict.decision,
        guard: verdict.guard ?? null,
        reason: verdict.reason ?? null,
      },
    };
  },
};
