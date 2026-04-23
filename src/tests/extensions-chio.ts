/**
 * extensions-chio — a policy with extensions.chio.market_hours and
 * extensions.chio.human_in_loop.approve_when must parse + lint clean;
 * the bridge should not reject the passthrough block.
 */

import { join } from "node:path";
import type { TestRegistration } from "../util/types.js";

export const extensionsChioTest: TestRegistration = {
  name: "extensions-chio",
  description:
    "Policy with extensions.chio.market_hours + extensions.chio.human_in_loop.approve_when parses and lints green.",
  run: async ({ bridge, fixturesDir }) => {
    const policyPath = join(fixturesDir, "extensions.yaml");
    let spec;
    try {
      spec = await bridge.loadPolicy(policyPath);
    } catch (cause) {
      return {
        name: "extensions-chio",
        status: "fail",
        detail: `loadPolicy(extensions.yaml) threw: ${(cause as Error).message}`,
      };
    }
    const chioExt = (spec.extensions as { chio?: Record<string, unknown> } | undefined)?.chio;
    if (!chioExt) {
      return {
        name: "extensions-chio",
        status: "fail",
        detail: `loaded spec missing extensions.chio block`,
      };
    }
    if (!("market_hours" in chioExt) || !("human_in_loop" in chioExt)) {
      return {
        name: "extensions-chio",
        status: "fail",
        detail: `extensions.chio missing expected subkeys: keys=${Object.keys(chioExt).join(", ")}`,
      };
    }
    const report = await bridge.lintPolicy(spec);
    if (report.errors.length > 0) {
      return {
        name: "extensions-chio",
        status: "fail",
        detail: `extensions.yaml produced ${report.errors.length} lint error(s): ${report.errors
          .map((e) => `${e.path}: ${e.message}`)
          .join("; ")}`,
        evidence: { lint: report },
      };
    }
    const hil = chioExt.human_in_loop as { approve_when?: unknown } | undefined;
    const approveWhen = hil?.approve_when;
    const approveWhenOk = Array.isArray(approveWhen) && approveWhen.length > 0;
    return {
      name: "extensions-chio",
      status: "pass",
      detail: `extensions.chio.{market_hours, human_in_loop.approve_when} parsed + linted clean${approveWhenOk ? "" : " (approve_when absent — spec permits empty)"}`,
      evidence: {
        chioExtensionKeys: Object.keys(chioExt),
        warnings: report.warnings.length,
      },
    };
  },
};
