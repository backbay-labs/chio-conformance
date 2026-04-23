/**
 * runner.ts — orchestrates the 12 conformance tests against a
 * resolved harness. Caller-supplied policy + suite filter are honored
 * here; CLI parsing lives in index.ts.
 */

import { ChioBridge } from "@chio/bridge";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveHarness, type ResolveOptions, type ResolvedHarness } from "./util/harness-shim.js";
import type { TestContext, TestRegistration, TestResult } from "./util/types.js";

import { policyParseTest } from "./tests/policy-parse.js";
import { bondCycleTest } from "./tests/bond-cycle.js";
import { checkAllowTest } from "./tests/check-allow.js";
import { checkDenyPathTest } from "./tests/check-deny-path.js";
import { checkDenyEgressTest } from "./tests/check-deny-egress.js";
import { budgetCancelTest } from "./tests/budget-cancel.js";
import { humanInLoopTest } from "./tests/human-in-loop.js";
import { receiptVerifyTest } from "./tests/receipt-verify.js";
import { attenuateTest } from "./tests/attenuate.js";
import { evidenceExportTest } from "./tests/evidence-export.js";
import { revokeAllSubjectTest } from "./tests/revoke-all-subject.js";
import { extensionsChioTest } from "./tests/extensions-chio.js";

const HERE = dirname(fileURLToPath(import.meta.url));
// Fixtures live under src/util/fixtures at source; tsc copies them into
// dist/util/fixtures only if we configure a resource step. We rely on
// path resolution relative to __dirname so both `bun run src/index.ts`
// and `node dist/index.js` pick up the right directory.
function resolveFixturesDir(): string {
  // dist/util/fixtures when compiled, src/util/fixtures when running TS directly.
  const distCandidate = join(HERE, "util", "fixtures");
  const srcCandidate = join(HERE, "..", "src", "util", "fixtures");
  // Prefer the on-disk version adjacent to this module, falling back
  // to the source tree for TS-native runs.
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require("node:fs") as typeof import("node:fs");
    if (fs.existsSync(join(distCandidate, "canonical.yaml"))) return distCandidate;
    if (fs.existsSync(join(srcCandidate, "canonical.yaml"))) return srcCandidate;
  } catch {
    // fall through
  }
  return distCandidate;
}

export const ALL_TESTS: TestRegistration[] = [
  policyParseTest,
  bondCycleTest,
  checkAllowTest,
  checkDenyPathTest,
  checkDenyEgressTest,
  budgetCancelTest,
  humanInLoopTest,
  receiptVerifyTest,
  attenuateTest,
  evidenceExportTest,
  revokeAllSubjectTest,
  extensionsChioTest,
];

export interface RunnerOptions extends ResolveOptions {
  /** Path to the canonical policy to use. Falls back to shipped fixtures/canonical.yaml. */
  policyPath?: string;
  /** "all" (default) or a single test name from ALL_TESTS. */
  suite?: string;
}

export interface RunnerReport {
  suite: string;
  harness: {
    trustUrl: string;
    mcpEdgeUrl: string;
    harnessDir: string | undefined;
    owned: boolean;
  };
  policy: string;
  passed: number;
  failed: number;
  skipped: number;
  score: number;
  totalMs: number;
  tests: TestResult[];
}

export async function runConformance(opts: RunnerOptions = {}): Promise<RunnerReport> {
  const fixturesDir = resolveFixturesDir();
  const policyPath = opts.policyPath ?? join(fixturesDir, "canonical.yaml");
  const harness = await resolveHarness(opts);
  // Point createPassport/bond receipt-db at the harness shared DB so
  // cold-boot bonds have receipts to build against.
  const bridge = ChioBridge.fromDaemon({
    trustUrl: harness.trustUrl,
    mcpEdgeUrl: harness.mcpEdgeUrl,
    token: harness.token,
    ...(harness.receiptDbPath !== undefined ? { receiptDbPath: harness.receiptDbPath } : {}),
  });
  const ctx: TestContext = {
    bridge,
    harness,
    fixturesDir,
    policyPath,
  };

  const selected = selectTests(opts.suite ?? "all");
  const totalStart = Date.now();
  const tests: TestResult[] = [];
  for (const reg of selected) {
    const t0 = Date.now();
    let result: TestResult;
    try {
      const raw = await reg.run(ctx);
      result = {
        name: raw.name ?? reg.name,
        status: raw.status,
        detail: raw.detail,
        durationMs: Date.now() - t0,
        ...(raw.evidence ? { evidence: raw.evidence } : {}),
      };
    } catch (cause) {
      // Tests are supposed to catch their own errors and return fail,
      // but guard defensively so a single throw doesn't tank the run.
      result = {
        name: reg.name,
        status: "fail",
        detail: `uncaught exception: ${(cause as Error).message ?? String(cause)}`,
        durationMs: Date.now() - t0,
      };
    }
    tests.push(result);
  }
  const totalMs = Date.now() - totalStart;

  const passed = tests.filter((t) => t.status === "pass").length;
  const failed = tests.filter((t) => t.status === "fail").length;
  const skipped = tests.filter((t) => t.status === "skip").length;
  const score = passed + failed === 0 ? 0 : passed / (passed + failed);

  const harnessInfo: RunnerReport["harness"] = {
    trustUrl: harness.trustUrl,
    mcpEdgeUrl: harness.mcpEdgeUrl,
    harnessDir: harness.harnessDir,
    owned: harness.owned,
  };

  return {
    suite: opts.suite ?? "all",
    harness: harnessInfo,
    policy: policyPath,
    passed,
    failed,
    skipped,
    score,
    totalMs,
    tests,
  };
}

export function selectTests(suite: string): TestRegistration[] {
  if (suite === "all" || suite === "") return ALL_TESTS;
  const match = ALL_TESTS.find((t) => t.name === suite);
  if (!match) {
    throw new Error(
      `Unknown --suite "${suite}". Known suites: all, ${ALL_TESTS.map((t) => t.name).join(", ")}`,
    );
  }
  return [match];
}

export async function teardownHarness(harness: ResolvedHarness): Promise<void> {
  try {
    await harness.stop();
  } catch {
    // best-effort
  }
}
