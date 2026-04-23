/**
 * policy-parse — the canonical policy must parse + lint clean; a
 * deliberately-malformed policy must surface a specific error on the
 * offending path. Proves the plugin's policy loader doesn't silently
 * drop unknown keys.
 */

import { join } from "node:path";
import type { TestRegistration } from "../util/types.js";

export const policyParseTest: TestRegistration = {
  name: "policy-parse",
  description:
    "Canonical policy lints zero errors. Policy with unknown rules.* key produces a specific error.",
  run: async ({ bridge, fixturesDir, policyPath }) => {
    // Step 1: canonical policy must lint clean.
    try {
      const spec = await bridge.loadPolicy(policyPath);
      if (spec.hushspec !== "0.1.0") {
        return {
          name: "policy-parse",
          status: "fail",
          detail: `canonical policy at ${policyPath} declared hushspec=${spec.hushspec} (expected 0.1.0)`,
        };
      }
      const canonicalReport = await bridge.lintPolicy(spec);
      if (canonicalReport.errors.length > 0) {
        return {
          name: "policy-parse",
          status: "fail",
          detail: `canonical policy has ${canonicalReport.errors.length} lint error(s): ${canonicalReport.errors
            .map((e) => `${e.path}: ${e.message}`)
            .join("; ")}`,
          evidence: { canonicalLint: canonicalReport },
        };
      }
    } catch (cause) {
      return {
        name: "policy-parse",
        status: "fail",
        detail: `canonical policy failed to load/lint: ${(cause as Error).message}`,
      };
    }

    // Step 2: broken policy must flag the unknown rule key by path.
    const brokenPath = join(fixturesDir, "broken-rule.yaml");
    let report;
    try {
      report = await bridge.lintPolicy(brokenPath);
    } catch (cause) {
      return {
        name: "policy-parse",
        status: "fail",
        detail: `broken-rule.yaml unexpectedly threw: ${(cause as Error).message}`,
      };
    }
    const match = report.errors.find(
      (e) => e.path === "rules.ninja_mode" && /unknown rule key/i.test(e.message),
    );
    if (!match) {
      return {
        name: "policy-parse",
        status: "fail",
        detail: `expected a lint error on rules.ninja_mode but got ${report.errors.length} errors: ${report.errors
          .map((e) => `${e.path}: ${e.message}`)
          .join("; ")}`,
        evidence: { brokenLint: report },
      };
    }
    return {
      name: "policy-parse",
      status: "pass",
      detail: `canonical lint clean; broken-rule.yaml flagged as: ${match.message}`,
      evidence: {
        canonicalErrors: 0,
        brokenPath: match.path,
      },
    };
  },
};
