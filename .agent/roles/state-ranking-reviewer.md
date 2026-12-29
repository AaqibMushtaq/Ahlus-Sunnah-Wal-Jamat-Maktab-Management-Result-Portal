# State & Ranking Reviewer (Backend / Domain Logic Engineer)

Use this zero-cost checklist when reviewing React context state, pure calculation engines, academic/fee rules, backup/restore integrity, or Supabase synchronization.

## Primary Scope
- `src/context/PortalContext.tsx`
- `src/lib/calculations.ts`, `src/lib/maktabModel.ts`, `src/lib/feeMode.ts`
- `src/lib/supabaseService.ts`, `src/lib/liveSync.ts`, `src/lib/backup.ts`
- `src/types/database.ts`, `src/lib/*.test.ts`

## Review Checklist

1. **No Silent `localStorage` Drift in Live Mode**
   - When `isSupabaseConfigured === true`, reads and mutations route strictly through `supabaseService.ts` / `liveSync.ts`; `localStorage` writes are disabled and never used as a fallback on error.
   - `runLiveSync` rolls back optimistic React state (`setDb(previousDb)`) and surfaces real database errors if any Supabase call fails.
   - In Local Demo Mode (`isSupabaseConfigured === false`), each Maktab remains isolated and functional for offline verification.

2. **Synchronous Maktab Scoping**
   - `PortalContext.tsx` derives `activeMaktabId` synchronously via `resolveEffectiveActiveMaktabId` (`src/lib/routeGuards.ts`) so `maktab_admin` always loads and writes strictly inside `assignedMaktabId` on first render (ignoring stale `sessionStorage`).
   - Non-UUID slugs never enter `.eq('maktab_id', ...)` queries (`isValidUuid` guard).

3. **Standardized 300-Mark Exam & Attendance Math**
   - `calculations.ts` and `maktabModel.ts` preserve student marks even when fees are unpaid, while official merit rank (`officialRank`, `isRankingEligible`) requires complete marks/attendance and cleared/waived fees.
   - In Live Mode, merit rankings refresh from `v_class_merit_rankings` (`fetchServerMeritRankings`) after fee payments, reversals, waivers, or mark updates rather than trusting client-computed ranks.
   - Custom `SavedExamFieldTemplate` totals sync cleanly across `StudentProfilePage.tsx`, `ResultsPage.tsx`, `StudentResultPage.tsx`, and `ReportsPage.tsx`.

4. **Fee Modes, Dates & Ledger Accuracy**
   - `feeMode.ts` parses `YYYY-MM-DD` strings via `split('-')` (zero timezone-shifted `new Date(str)` bugs), calculates inclusive calendar month counts, and stops `auto` incoming-month postings at the current `Asia/Kolkata` month without creating future-month charges or duplicate `fee_month` rows.
   - Manual payments, partial instalments, waivers, and reversals remain append-only on `fee_payments` and recalculate balances/rankings cleanly.

5. **Backup & Restore Integrity**
   - `backup.ts` validates schema, deduplicates photo payloads, preserves `maktabId` isolation, and updates `lastBackupAt` cleanly.

## Sign-Off Output Format
- **Status**: `PASS` | `CHANGES REQUIRED`
- **Checked Paths**: list exact reviewed files
- **Findings**: severity, edge case, affected calculations/state flow, and minimal fix
