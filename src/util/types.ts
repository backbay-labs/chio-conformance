/**
 * Shared test-contract types for the conformance runner.
 */

import type { ChioBridge } from "@chio/bridge";
import type { ResolvedHarness } from "./harness-shim.js";

export type TestStatus = "pass" | "fail" | "skip";

export interface TestResult {
  name: string;
  status: TestStatus;
  detail: string;
  durationMs: number;
  evidence?: Record<string, unknown>;
}

export interface TestContext {
  bridge: ChioBridge;
  harness: ResolvedHarness;
  /** Absolute path to the conformance fixtures directory (canonical, tiny-budget, ...). */
  fixturesDir: string;
  /** Path selected for the `--policy <yaml>` override, or the canonical default. */
  policyPath: string;
}

/**
 * Minimum contract every conformance test must satisfy: self-contained,
 * async, returns a structured result. No test is allowed to throw —
 * unexpected exceptions MUST surface as `status: "fail"` with detail.
 */
export type ConformanceTest = (ctx: TestContext) => Promise<
  Omit<TestResult, "durationMs"> & { durationMs?: number }
>;

export interface TestRegistration {
  name: string;
  description: string;
  /** Tests the surface the spec groups in the "minimum 12" list. */
  run: ConformanceTest;
}
