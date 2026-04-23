#!/usr/bin/env node
/**
 * chio-conformance — third-party conformance test suite for
 * @chio/bridge. Run with `chio-conformance run [flags]`.
 *
 * Flags (spec-matching):
 *   --daemon <url>    Explicit trust-plane URL. When set with --token,
 *                     no harness is spawned.
 *   --mcp <url>       Optional MCP edge URL. Defaults to
 *                     http://127.0.0.1:8931 or $CHIO_MCP_URL.
 *   --token <t>       Service token for the trust plane.
 *   --policy <yaml>   Override the canonical policy fixture.
 *   --suite <name>    Run one named test, or `all` (default).
 *   --json            Emit the full RunnerReport as JSON instead of a
 *                     human-readable table.
 *   --help, -h        Print usage and exit 0.
 */

import { runConformance, teardownHarness, ALL_TESTS, type RunnerReport } from "./runner.js";
import { resolveHarness } from "./util/harness-shim.js";

interface Flags {
  command: "run" | "list" | "help";
  daemon?: string;
  mcp?: string;
  token?: string;
  policy?: string;
  suite?: string;
  json: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Flags {
  const args = argv.slice(2);
  const flags: Flags = { command: "run", json: false, help: false };
  if (args.length > 0 && !args[0]!.startsWith("--") && !args[0]!.startsWith("-")) {
    const cmd = args[0]!;
    if (cmd === "run" || cmd === "list" || cmd === "help") {
      flags.command = cmd;
      args.shift();
    }
  }
  while (args.length > 0) {
    const a = args.shift()!;
    switch (a) {
      case "--help":
      case "-h":
        flags.help = true;
        break;
      case "--json":
        flags.json = true;
        break;
      case "--daemon":
        flags.daemon = args.shift();
        break;
      case "--mcp":
        flags.mcp = args.shift();
        break;
      case "--token":
        flags.token = args.shift();
        break;
      case "--policy":
        flags.policy = args.shift();
        break;
      case "--suite":
        flags.suite = args.shift();
        break;
      default:
        if (a.startsWith("--")) {
          console.error(`chio-conformance: unknown flag ${a}`);
          process.exit(2);
        }
        console.error(`chio-conformance: unexpected positional argument ${a}`);
        process.exit(2);
    }
  }
  return flags;
}

function printHelp(): void {
  process.stdout.write(
    `chio-conformance 0.1.0 — third-party conformance suite for @chio/bridge\n\n` +
      `Usage:\n` +
      `  chio-conformance run [--daemon <url>] [--mcp <url>] [--token <t>]\n` +
      `                       [--policy <yaml>] [--suite <name>] [--json]\n` +
      `  chio-conformance list\n` +
      `  chio-conformance help\n\n` +
      `Flags:\n` +
      `  --daemon <url>    Trust plane URL (e.g. http://127.0.0.1:8940).\n` +
      `                    If unset, the runner uses CHIO_TRUST_URL or spawns\n` +
      `                    a fresh chio-test-harness.\n` +
      `  --mcp <url>       MCP edge URL. Defaults to http://127.0.0.1:8931.\n` +
      `  --token <t>       Bearer token for the trust plane and MCP edge.\n` +
      `  --policy <yaml>   Path to a canonical policy. Falls back to the\n` +
      `                    shipped fixtures/canonical.yaml.\n` +
      `  --suite <name>    Run one test, or 'all' (default).\n` +
      `  --json            Emit the full JSON report and exit.\n\n` +
      `Exit code: non-zero when any test fails.\n`,
  );
}

function printList(): void {
  process.stdout.write(`chio-conformance 0.1.0 — available suites\n\n`);
  for (const t of ALL_TESTS) {
    process.stdout.write(`  ${t.name.padEnd(22)} ${t.description}\n`);
  }
}

const STATUS_COLOR: Record<string, string> = {
  pass: "\x1b[32m",
  fail: "\x1b[31m",
  skip: "\x1b[33m",
};
const RESET = "\x1b[0m";
const DIM = "\x1b[2m";

function useColor(): boolean {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR) return true;
  return Boolean(process.stdout.isTTY);
}

function statusMark(status: string): string {
  const glyph = status === "pass" ? "\u2713" : status === "fail" ? "\u2717" : "\u2026";
  if (!useColor()) return glyph;
  return `${STATUS_COLOR[status] ?? ""}${glyph}${RESET}`;
}

function dim(s: string): string {
  return useColor() ? `${DIM}${s}${RESET}` : s;
}

function printHuman(report: RunnerReport): void {
  process.stdout.write(`chio-conformance 0.1.0\n`);
  process.stdout.write(`daemon:  ${report.harness.trustUrl}\n`);
  process.stdout.write(`mcp:     ${report.harness.mcpEdgeUrl}\n`);
  process.stdout.write(`policy:  ${report.policy}\n`);
  if (report.harness.harnessDir) {
    process.stdout.write(`harness: ${report.harness.harnessDir}${report.harness.owned ? " (spawned)" : " (pre-existing)"}\n`);
  }
  process.stdout.write(`\n`);
  for (const t of report.tests) {
    const dur = `(${(t.durationMs / 1000).toFixed(2)}s)`;
    const mark = statusMark(t.status);
    const nameCol = t.name.padEnd(22);
    const detail = t.status === "pass" ? "" : `  \u2014 ${t.detail}`;
    process.stdout.write(`  ${mark} ${nameCol}  ${dim(dur)}${detail}\n`);
  }
  process.stdout.write(`\n`);
  const total = report.tests.length;
  process.stdout.write(
    `${total} tests \u00b7 ${report.passed} passed \u00b7 ${report.failed} failed \u00b7 ${report.skipped} skipped\n`,
  );
  const pct = (report.score * 100).toFixed(0);
  process.stdout.write(
    `score: ${report.passed}/${report.passed + report.failed} (${pct}%)  [total ${(report.totalMs / 1000).toFixed(2)}s]\n`,
  );
}

async function main(): Promise<void> {
  const flags = parseArgs(process.argv);
  if (flags.help || flags.command === "help") {
    printHelp();
    process.exit(0);
  }
  if (flags.command === "list") {
    printList();
    process.exit(0);
  }
  // Validate --suite upfront so mistyped names fail fast.
  const suite = flags.suite ?? "all";
  if (suite !== "all" && !ALL_TESTS.some((t) => t.name === suite)) {
    console.error(
      `chio-conformance: unknown --suite "${suite}". Use \`chio-conformance list\` for the set of known suites.`,
    );
    process.exit(2);
  }

  let report: RunnerReport;
  let harness;
  try {
    const runnerOpts: Parameters<typeof runConformance>[0] = { suite };
    if (flags.daemon !== undefined) runnerOpts.daemonUrl = flags.daemon;
    if (flags.mcp !== undefined) runnerOpts.mcpUrl = flags.mcp;
    if (flags.token !== undefined) runnerOpts.token = flags.token;
    if (flags.policy !== undefined) runnerOpts.policyPath = flags.policy;
    report = await runConformance(runnerOpts);
  } catch (cause) {
    const msg = (cause as Error).message ?? String(cause);
    if (flags.json) {
      process.stdout.write(
        JSON.stringify({
          suite,
          error: msg,
          passed: 0,
          failed: 0,
          skipped: 0,
          score: 0,
          tests: [],
        }) + "\n",
      );
    } else {
      console.error(`chio-conformance: bootstrap failed: ${msg}`);
    }
    process.exit(3);
  }

  // Optional: if we're meant to tear down the harness we spawned,
  // check the env-flag. Default is to LEAVE it running so operators
  // can run follow-up queries. Set CHIO_CONFORMANCE_TEARDOWN=1 to stop.
  if (process.env.CHIO_CONFORMANCE_TEARDOWN === "1") {
    try {
      harness = await resolveHarness({});
      await teardownHarness(harness);
    } catch {
      // best-effort
    }
  }

  if (flags.json) {
    process.stdout.write(JSON.stringify(report) + "\n");
  } else {
    printHuman(report);
  }
  process.exit(report.failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(`chio-conformance: fatal: ${err.message ?? err}`);
  process.exit(4);
});
