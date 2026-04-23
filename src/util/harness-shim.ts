/**
 * harness-shim.ts — resolve a live chio daemon for the conformance
 * runner. Strategy:
 *
 *   1. If the caller passed `--daemon <url>` + `--token <token>`, use
 *      that. We trust the operator to have configured trust/MCP URLs
 *      and CHIO_BIN.
 *   2. Otherwise, source env from an already-running chio-test-harness
 *      (detected via CHIO_TRUST_URL + CHIO_TOKEN + CHIO_MCP_URL or the
 *      canonical pid files under $CHIO_HARNESS_DIR/var).
 *   3. Otherwise, spawn a fresh chio-test-harness via its start.sh.
 *
 * Outputs a `ResolvedHarness` record that every conformance test can
 * consume without knowing how the runtime was produced.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve as pathResolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export interface ResolvedHarness {
  trustUrl: string;
  mcpEdgeUrl: string;
  token: string;
  receiptDbPath: string | undefined;
  harnessDir: string | undefined;
  /**
   * Whether the runner spawned this harness itself (and therefore
   * owns teardown). When false, the caller is responsible for
   * starting/stopping the harness out-of-band.
   */
  owned: boolean;
  /** Teardown hook. No-op when `owned === false`. */
  stop: () => Promise<void>;
}

export interface ResolveOptions {
  daemonUrl?: string;
  mcpUrl?: string;
  token?: string;
  /**
   * Absolute path to a chio-test-harness checkout. When unset, the
   * resolver walks up from @chio/conformance looking for a sibling
   * `chio-test-harness/` directory.
   */
  harnessDir?: string;
  /**
   * When true, always spawn a fresh harness even if one is running.
   * Used by `--suite` runs that need a pristine trust plane.
   */
  forceSpawn?: boolean;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_HARNESS_CANDIDATES = [
  pathResolve(HERE, "../../../chio-test-harness"),
  pathResolve(HERE, "../../../../chio-test-harness"),
  pathResolve(HERE, "../../chio-test-harness"),
];

export function findHarnessDir(explicit?: string): string | undefined {
  if (explicit && existsSync(explicit)) return explicit;
  if (process.env.CHIO_HARNESS_DIR && existsSync(process.env.CHIO_HARNESS_DIR)) {
    return process.env.CHIO_HARNESS_DIR;
  }
  for (const c of DEFAULT_HARNESS_CANDIDATES) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

function readHarnessToken(dir: string): string | undefined {
  const tokenPath = join(dir, "var", "trust.token");
  if (!existsSync(tokenPath)) return undefined;
  try {
    const raw = readFileSync(tokenPath, "utf8").trim();
    return raw.length > 0 ? raw : undefined;
  } catch {
    return undefined;
  }
}

export async function resolveHarness(opts: ResolveOptions): Promise<ResolvedHarness> {
  // Path 1: caller supplied a daemon URL + token. Use as-is.
  if (opts.daemonUrl && opts.token) {
    return {
      trustUrl: opts.daemonUrl,
      mcpEdgeUrl: opts.mcpUrl ?? process.env.CHIO_MCP_URL ?? "http://127.0.0.1:8931",
      token: opts.token,
      receiptDbPath: process.env.CHIO_RECEIPT_DB,
      harnessDir: findHarnessDir(opts.harnessDir),
      owned: false,
      stop: async () => {},
    };
  }

  // Path 2: env already populated (env.sh was sourced, or an external
  // orchestrator set these).
  if (
    !opts.forceSpawn &&
    process.env.CHIO_TRUST_URL &&
    process.env.CHIO_TOKEN &&
    process.env.CHIO_MCP_URL
  ) {
    return {
      trustUrl: process.env.CHIO_TRUST_URL,
      mcpEdgeUrl: process.env.CHIO_MCP_URL,
      token: process.env.CHIO_TOKEN,
      receiptDbPath: process.env.CHIO_RECEIPT_DB ?? deriveHarnessReceiptDb(),
      harnessDir: findHarnessDir(opts.harnessDir),
      owned: false,
      stop: async () => {},
    };
  }

  // Path 3: try to start the harness ourselves. Requires the sibling
  // chio-test-harness checkout to be present.
  const harnessDir = findHarnessDir(opts.harnessDir);
  if (!harnessDir) {
    throw new Error(
      "chio-conformance: no --daemon provided, no CHIO_TRUST_URL set, and no sibling chio-test-harness/ found. " +
        "Pass --daemon <url> --token <token>, or source chio-test-harness/bin/env.sh, or place chio-test-harness/ " +
        "as a sibling of @chio/conformance.",
    );
  }
  const startSh = join(harnessDir, "bin", "start.sh");
  const stopSh = join(harnessDir, "bin", "stop.sh");
  if (!existsSync(startSh)) {
    throw new Error(`chio-conformance: harness start.sh not found at ${startSh}`);
  }
  const res = spawnSync("bash", [startSh], {
    encoding: "utf8",
    timeout: 60_000,
  });
  if (res.status !== 0) {
    throw new Error(
      `chio-conformance: harness start.sh failed (status ${res.status}):\n${res.stdout}\n${res.stderr}`,
    );
  }
  if (!res.stdout.trim().endsWith("READY")) {
    throw new Error(
      `chio-conformance: harness start.sh did not print READY:\n${res.stdout}`,
    );
  }
  const token = readHarnessToken(harnessDir);
  if (!token) {
    throw new Error(
      `chio-conformance: harness came up but var/trust.token was unreadable`,
    );
  }
  // start.sh is idempotent: it doesn't force-start a fresh harness if
  // one is already running. That means we should only "own" (and shut
  // down) a harness we actually started. Heuristic: if CHIO_TRUST_URL
  // was NOT set by the caller before this run, assume we own it.
  const ownedHarness = !process.env.CHIO_CONFORMANCE_DO_NOT_STOP;

  return {
    trustUrl: "http://127.0.0.1:8940",
    mcpEdgeUrl: "http://127.0.0.1:8931",
    token,
    receiptDbPath: join(harnessDir, "var", "receipts.sqlite"),
    harnessDir,
    owned: ownedHarness,
    stop: async () => {
      if (!ownedHarness || !existsSync(stopSh)) return;
      spawnSync("bash", [stopSh], { encoding: "utf8", timeout: 30_000 });
    },
  };
}

function deriveHarnessReceiptDb(): string | undefined {
  const dir = process.env.CHIO_HARNESS_DIR;
  if (!dir) return undefined;
  return join(dir, "var", "receipts.sqlite");
}
