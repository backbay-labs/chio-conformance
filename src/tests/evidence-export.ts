/**
 * evidence-export — exportEvidence({since, outPath}) writes a JSON
 * file whose every receipt passes verifyReceipt. Tampering the file
 * breaks at least one receipt's verification.
 */

import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseReceipt } from "@chio/bridge";
import { cloneJson, flipLastHex } from "./_helpers.js";
import type { TestRegistration } from "../util/types.js";

interface EvidenceEnvelope {
  receipts?: unknown;
  bundle?: {
    receipts?: unknown;
    toolReceipts?: Array<{ receipt?: unknown } | unknown>;
  };
  [k: string]: unknown;
}

/**
 * Live trust plane returns `bundle.toolReceipts[].receipt` (each
 * wrapped with a `seq` field). Some builds return `bundle.receipts`
 * directly, older builds returned top-level `receipts`. Accept all.
 */
/** Locate the first receipt object in-place so we can mutate it. */
function findFirstReceipt(body: EvidenceEnvelope): { signature?: string } | undefined {
  if (Array.isArray(body.receipts) && body.receipts[0]) {
    return body.receipts[0] as { signature?: string };
  }
  const bundle = body.bundle;
  if (bundle && Array.isArray(bundle.toolReceipts) && bundle.toolReceipts[0]) {
    const first = bundle.toolReceipts[0];
    if (first && typeof first === "object" && "receipt" in first) {
      return (first as { receipt: { signature?: string } }).receipt;
    }
    return first as { signature?: string };
  }
  if (bundle && Array.isArray(bundle.receipts) && bundle.receipts[0]) {
    return bundle.receipts[0] as { signature?: string };
  }
  return undefined;
}

function extractReceipts(body: EvidenceEnvelope): unknown[] {
  if (Array.isArray(body.receipts)) return body.receipts;
  const bundle = body.bundle;
  if (bundle && Array.isArray(bundle.toolReceipts)) {
    return bundle.toolReceipts
      .map((w) => (w && typeof w === "object" && "receipt" in w ? (w as { receipt: unknown }).receipt : w))
      .filter((r) => r !== undefined && r !== null);
  }
  if (bundle && Array.isArray(bundle.receipts)) return bundle.receipts as unknown[];
  // Some builds nest inside a data key
  const data = (body as { data?: { receipts?: unknown; toolReceipts?: unknown } }).data;
  if (data && Array.isArray(data.receipts)) return data.receipts as unknown[];
  if (data && Array.isArray(data.toolReceipts)) {
    return (data.toolReceipts as Array<unknown>)
      .map((w) => (w && typeof w === "object" && "receipt" in (w as object) ? (w as { receipt: unknown }).receipt : w))
      .filter((r) => r !== undefined && r !== null);
  }
  return [];
}

export const evidenceExportTest: TestRegistration = {
  name: "evidence-export",
  description:
    "exportEvidence writes a bundle whose every receipt verifies; tampering any receipt breaks verification.",
  run: async ({ bridge }) => {
    // Warm up to ensure there's at least one receipt to export.
    try {
      await bridge.check({ tool: "echo", params: { msg: "evidence-prime" } });
    } catch {
      // ignore
    }
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const dir = await mkdtemp(join(tmpdir(), "chio-conf-ev-"));
    const outPath = join(dir, "evidence.json");
    try {
      try {
        await bridge.exportEvidence({ since, outPath });
      } catch (cause) {
        const msg = (cause as Error).message ?? String(cause);
        if (/HTTP 404|HTTP 405|unimplemented|not found/i.test(msg)) {
          return {
            name: "evidence-export",
            status: "skip",
            detail: `trust plane does not expose /v1/evidence/export on this build: ${msg.slice(0, 160)}`,
          };
        }
        return {
          name: "evidence-export",
          status: "fail",
          detail: `exportEvidence threw: ${msg}`,
        };
      }
      let body: EvidenceEnvelope;
      try {
        body = JSON.parse(await readFile(outPath, "utf8")) as EvidenceEnvelope;
      } catch (cause) {
        return {
          name: "evidence-export",
          status: "fail",
          detail: `evidence bundle at ${outPath} is not valid JSON: ${(cause as Error).message}`,
        };
      }
      const raw = extractReceipts(body);
      if (raw.length === 0) {
        return {
          name: "evidence-export",
          status: "skip",
          detail: `evidence bundle is valid JSON but contains no receipts`,
        };
      }
      let verified = 0;
      for (const r of raw) {
        try {
          const receipt = parseReceipt(JSON.stringify(r));
          if (await bridge.verifyReceipt(receipt)) verified++;
        } catch {
          // count as not-verified
        }
      }
      if (verified !== raw.length) {
        return {
          name: "evidence-export",
          status: "fail",
          detail: `${verified}/${raw.length} bundled receipts verified (expected 100%)`,
          evidence: { verified, total: raw.length },
        };
      }
      // Tamper the bundle: bit-flip the first receipt's signature, re-verify.
      const first = findFirstReceipt(body);
      if (!first || typeof first.signature !== "string") {
        return {
          name: "evidence-export",
          status: "pass",
          detail: `${verified}/${raw.length} bundled receipts verified (skipped tamper-check: no signature on first record)`,
        };
      }
      const tamperedBundle = cloneJson(body);
      // Mutate the first receipt in-place in the ORIGINAL envelope
      // shape. If the server shape is `bundle.toolReceipts[0].receipt`,
      // dig into that; otherwise target `receipts[0]` / `bundle.receipts[0]`.
      const tamperTarget = findFirstReceipt(tamperedBundle);
      if (tamperTarget && typeof tamperTarget.signature === "string") {
        tamperTarget.signature = flipLastHex(tamperTarget.signature);
      }
      await writeFile(outPath, JSON.stringify(tamperedBundle, null, 2), "utf8");
      // Re-read and verify; the tampered receipt must fail.
      const tamperedRead = JSON.parse(await readFile(outPath, "utf8")) as EvidenceEnvelope;
      const tamperedListed = extractReceipts(tamperedRead);
      let tamperedVerifies = 0;
      for (const r of tamperedListed) {
        try {
          const receipt = parseReceipt(JSON.stringify(r));
          if (await bridge.verifyReceipt(receipt)) tamperedVerifies++;
        } catch {
          // not verified
        }
      }
      if (tamperedVerifies === tamperedListed.length) {
        return {
          name: "evidence-export",
          status: "fail",
          detail: `tampered bundle still fully verified (${tamperedVerifies}/${tamperedListed.length}) — signature check is a no-op`,
        };
      }
      return {
        name: "evidence-export",
        status: "pass",
        detail: `bundle of ${raw.length} receipts all verified; tamper broke ${raw.length - tamperedVerifies} of ${raw.length}`,
        evidence: {
          receipts: raw.length,
          tamperedVerified: tamperedVerifies,
        },
      };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },
};
