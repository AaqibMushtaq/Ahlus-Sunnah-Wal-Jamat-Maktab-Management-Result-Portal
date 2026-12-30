# Repository Engineering & Code Verification Gate (`AGENTS.md`)

Applies to all automated agents and contributors working in **Ihya-ul-Makatib Khrew — Maktab Management & Result Portal**.

## Mandatory Old-vs.-New Verification Gate Workflow

Every change to application code, SQL migrations, or tests **must** follow these four rules before replacing or deleting existing code:

### Rule A — Read & Snapshot Old Code First
- Before modifying or deleting any function, React component, Postgres error mapper, modal, or SQL definition, search all references across the entire repository (`git grep -n`) to find duplicate copies or shared callers.
- Never patch one UI copy or handler while leaving another copy stale.

### Rule B — Prove Old vs. New Behavior Side-by-Side
- If the existing code is correct and working, **do NOT delete or rewrite it**.
- Before removing or replacing any behavior, add or update a targeted Vitest regression test reproducing the failure (or proving the updated behavior) and verify that every prior institutional rule remains intact:
  - Fail-closed `AuthGate` in production (never fall back to demo mode)
  - Strict multi-Maktab (`maktab_id`) tenant isolation
  - Avatar-free student directory, profiles, forms, and print cards
  - Standardized 300-mark exam totals, Auto-Collect & monthly fee sync
  - Compact `Promotion` / `Demotion` radio buttons, demotion-only `Transferred` tag, active-only roll-number conflict resolution, and `Restore as Roll #<nextFree>`
  - Academic Session CRUD + `"No Session"` detach flow & safe active fallback
  - Full English + Urdu (`RTL`) translation parity
  - Unconditional React hooks (`useState`, `useMemo`, `useEffect`, `useCallback`, `useRef`) placed strictly above every early `return null;`
  - Immutability of already-executed migrations `001`–`009` and append-only financial ledgers (`fee_payments`, `audit_logs`)

### Rule C — Block Deletion / Promotion on Failure
Never delete fallback code, drop working logic, or commit changes unless **all four** gates pass after the final edit:
1. `npm test` (`vitest run`)
2. `npm run build` (`tsc -b && vite build`)
3. `npm run verify:gate` (`node scripts/verify-code-gate.mjs`)
4. Explicit `git diff` review confirming zero unintended deletions of business logic, UI controls, translations, or hooks ordering.

If **any** check fails: keep the old working code intact, roll back the broken change, report the exact failure, and stop.

### Rule D — Report Old vs. New Decision Table
Every final summary for code changes must include a concise decision table:
`File | Old Code Status | Change Made | Why New Code Is Correct | Test Proving It`

## Domain Reviewer Checklists
Always consult [.agent/FILE_MAP.md](.agent/FILE_MAP.md), [.agent/rules/code-verification-gate.md](.agent/rules/code-verification-gate.md), and the matching reviewer rubric under `.agent/roles/`.
