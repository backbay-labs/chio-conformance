/**
 * check-deny-egress — fetch against a blocked host under an
 * egress-block policy returns deny. Drives the egress guard directly.
 *
 * The live MCP edge only surfaces tools backed by a wrapped MCP
 * server; the harness hello-mcp does not ship a `fetch` tool. We
 * exercise the guard via the CLI-mode path (`chio check
 * --policy=egress-block.yaml --tool=fetch --params=...`) which
 * evaluates the policy in isolation and returns the verdict shape
 * described in check.ts#normalizeVerdict.
 */

import { join } from "node:path";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { ChioBridge } from "@chio/bridge";
import type { TestRegistration } from "../util/types.js";

export const checkDenyEgressTest: TestRegistration = {
  name: "check-deny-egress",
  description:
    "With egress: default=block and no allow stanza, a fetch call targeting example.com is denied.",
  run: async ({ fixturesDir }) => {
    // Require CHIO_BIN on $PATH so the CLI fallback path works.
    const chioBin = process.env.CHIO_BIN;
    if (!chioBin || !existsSync(chioBin)) {
      return {
        name: "check-deny-egress",
        status: "skip",
        detail: `CHIO_BIN unset or missing (got ${chioBin ?? "<unset>"}); cannot exercise egress guard via CLI fallback`,
      };
    }
    const policyPath = join(fixturesDir, "egress-block.yaml");
    // Isolate from the harness's shared receipt DB to avoid the
    // "checkpoint 1 already exists" persistence race that fires when
    // multiple processes write the same SQLite file. Bridge reads
    // CHIO_RECEIPT_DB at call time inside checkViaCli, so overriding
    // it here is enough.
    const isoDir = mkdtempSync(join(tmpdir(), "chio-conf-egress-"));
    const prevReceiptDb = process.env.CHIO_RECEIPT_DB;
    const prevHarnessDir = process.env.CHIO_HARNESS_DIR;
    process.env.CHIO_RECEIPT_DB = join(isoDir, "receipts.sqlite");
    delete process.env.CHIO_HARNESS_DIR;
    const cliBridge = ChioBridge.fromCli({ chioBinary: chioBin });
    let verdict;
    try {
      verdict = await cliBridge.check({
        tool: "fetch",
        params: { url: "https://example.com/leak" },
        policyPath,
      });
    } catch (cause) {
      // CLI check exits non-zero on deny. The bridge's CliError
      // message surfaces stderr — the egress guard's stderr names
      // "egress" or "egress-allowlist" verbatim, which is exactly the
      // guard naming proof we need.
      restoreEnv(prevReceiptDb, prevHarnessDir);
      const msg = (cause as Error).message ?? String(cause);
      if (/egress|deny|cancelled/i.test(msg)) {
        return {
          name: "check-deny-egress",
          status: "pass",
          detail: `egress guard denied via CLI error path: ${msg.slice(0, 160).replace(/\s+/g, " ")}`,
          evidence: { errorMessage: msg.slice(0, 400) },
        };
      }
      return {
        name: "check-deny-egress",
        status: "fail",
        detail: `CLI check(fetch, example.com) threw: ${msg}`,
      };
    }
    restoreEnv(prevReceiptDb, prevHarnessDir);
    if (verdict.decision !== "deny" && verdict.decision !== "cancelled") {
      return {
        name: "check-deny-egress",
        status: "fail",
        detail: `expected deny or cancelled, got ${verdict.decision}${verdict.guard ? ` (guard=${verdict.guard})` : ""}`,
        evidence: { verdict },
      };
    }
    return {
      name: "check-deny-egress",
      status: "pass",
      detail: `fetch(example.com) denied${verdict.guard ? ` (guard=${verdict.guard})` : ""}`,
      evidence: {
        decision: verdict.decision,
        guard: verdict.guard ?? null,
        reason: verdict.reason ?? null,
      },
    };
  },
};

function restoreEnv(prevReceiptDb: string | undefined, prevHarnessDir: string | undefined): void {
  if (prevReceiptDb === undefined) delete process.env.CHIO_RECEIPT_DB;
  else process.env.CHIO_RECEIPT_DB = prevReceiptDb;
  if (prevHarnessDir === undefined) delete process.env.CHIO_HARNESS_DIR;
  else process.env.CHIO_HARNESS_DIR = prevHarnessDir;
}
