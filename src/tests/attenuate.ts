/**
 * attenuate — attenuate(capId, {scope: ...narrower}) returns a new
 * capability with strictly-narrower scope + revokes the old one per
 * Wave 4's issue-narrower-then-revoke semantics.
 */

import type { TestRegistration } from "../util/types.js";

export const attenuateTest: TestRegistration = {
  name: "attenuate",
  description:
    "attenuate() returns a fresh capability with narrower scope and a different id from the parent.",
  run: async ({ bridge }) => {
    // Prime so the daemon is warm.
    try {
      await bridge.check({ tool: "echo", params: { msg: "attenuate-prime" } });
    } catch {
      // ignore
    }
    let parent;
    try {
      parent = await bridge.issueCapability({
        scope: {
          grants: [
            { server_id: "hello-mcp", tool_name: "echo", operations: ["invoke"] },
            { server_id: "hello-mcp", tool_name: "paid_action", operations: ["invoke"] },
          ],
        },
        ttl: "10m",
      });
    } catch (cause) {
      return {
        name: "attenuate",
        status: "fail",
        detail: `issueCapability(parent) threw: ${(cause as Error).message}`,
      };
    }
    if (!parent.id) {
      return {
        name: "attenuate",
        status: "fail",
        detail: `parent capability has no id`,
      };
    }
    let narrower;
    try {
      const delta: {
        scope: { grants: Array<{ server_id: string; tool_name: string; operations: string[] }> };
        subjectPublicKey?: string;
        ttlSeconds: number;
      } = {
        scope: {
          grants: [
            { server_id: "hello-mcp", tool_name: "echo", operations: ["invoke"] },
          ],
        },
        ttlSeconds: 300,
      };
      if (parent.subjectPublicKey) delta.subjectPublicKey = parent.subjectPublicKey;
      narrower = await bridge.attenuate(parent.id, delta);
    } catch (cause) {
      return {
        name: "attenuate",
        status: "fail",
        detail: `attenuate(${parent.id}) threw: ${(cause as Error).message}`,
      };
    }
    if (!narrower.id) {
      return {
        name: "attenuate",
        status: "fail",
        detail: `narrower capability has no id`,
      };
    }
    if (narrower.id === parent.id) {
      return {
        name: "attenuate",
        status: "fail",
        detail: `narrower id matches parent id (${parent.id}) — issue-then-revoke did not mint a fresh cap`,
      };
    }
    // Narrower must have <= grants than parent. `scope` is typed as
    // `unknown` on CapabilityToken; read `grants` defensively.
    const readGrantCount = (cap: unknown): number => {
      const scope = (cap as { scope?: unknown })?.scope as
        | { grants?: unknown[] }
        | undefined;
      return Array.isArray(scope?.grants) ? scope!.grants!.length : 0;
    };
    const parentGrantCount = readGrantCount(parent);
    const narrowerGrantCount = readGrantCount(narrower);
    if (narrowerGrantCount >= parentGrantCount && parentGrantCount > 0) {
      return {
        name: "attenuate",
        status: "fail",
        detail: `narrower has ${narrowerGrantCount} grants vs parent ${parentGrantCount} — not strictly narrower`,
      };
    }
    return {
      name: "attenuate",
      status: "pass",
      detail: `parent ${parent.id.slice(0, 12)}… → narrower ${narrower.id.slice(0, 12)}… (grants ${parentGrantCount}→${narrowerGrantCount})`,
      evidence: {
        parentId: parent.id,
        narrowerId: narrower.id,
        parentGrants: parentGrantCount,
        narrowerGrants: narrowerGrantCount,
      },
    };
  },
};
