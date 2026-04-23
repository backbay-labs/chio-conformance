# COMMITS.md — chio-conformance

Third-party conformance test suite for `@<NPM_SCOPE>/bridge`. Plugin
authors point it at their own bond/check flow (or at a running
`chio-test-harness`) and get a yes/no answer plus actionable
diagnostics. Target first ship tag: `v0.1.0`.

---

## 1. chore: scaffold conformance package

**Body.** Initial scaffold — `package.json` (`@chio/conformance`,
`bin: chio-conformance`), `tsconfig.json`, `LICENSE`, `bun.lock`.
Node `>=22`, ESM-only, depends on `@chio/bridge` via workspace.
Wave 5.2.

**Files.**

- `package.json`
- `tsconfig.json`
- `LICENSE`
- `bun.lock`

---

## 2. feat: runner with twelve assertions against the live bridge

**Body.** Twelve named tests, each exercising a distinct bridge
surface: `policy-parse`, `bond-cycle`, `check-allow`,
`check-deny-path`, `check-deny-egress`, `budget-cancel`,
`human-in-loop`, `receipt-verify`, `attenuate`, `evidence-export`,
`revoke-all-subject`, `extensions-chio`. Runner skips tests whose
runtime dependency is missing (no `CHIO_BIN`, no
`/v1/evidence/export`) rather than hard-failing. Emits human
table or `RunnerReport` JSON for CI gating; exit 1 on any failure.
Wave 5.2.

**Files.**

- `src/index.ts` — CLI entry (`run`, `list`, `--json`, `--suite`).
- `src/runner.ts` — orchestrator.
- `src/tests/*.ts` — one file per assertion.
- `src/util/*.ts` — harness spawn, fixture loading, bridge
  construction.

---

## 3. ci: add SLSA L3 release workflow

**Body.** Tag-triggered release: build, `npm publish --provenance`,
SLSA L3 generic generator provenance. Template is
`chio-bridge/.github/workflows/release.yml`; `artifact-type: npm`
with `package-name: "@<NPM_SCOPE>/conformance"`. Wave 5.5.

**Files.**

- `.github/workflows/release.yml` — copy of chio-bridge's release
  workflow with the package name swapped.

**Note.** The current working tree does not yet contain this file.
Create it by copying `chio-bridge/.github/workflows/release.yml` and
swapping the package name, then run the pre-push rename recipe in
`SHIPPING_CHECKLIST.md`.

---

## 4. docs: README with runner usage and per-test surface table

**Body.** Documents the two run modes (against an existing
harness-sourced env vs an arbitrary daemon), the seven CLI flags,
human + JSON output shapes, per-test bridge surface, and the
determinism notes (bond-cycle / attenuate / revoke-all-subject
mutate trust-plane state; runs accumulate). Wave 5.2.

**Files.**

- `README.md`
