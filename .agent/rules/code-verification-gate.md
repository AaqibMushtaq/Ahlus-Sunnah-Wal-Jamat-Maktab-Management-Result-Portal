# Rule: Old-vs.-New Code Verification Gate

Read [AGENTS.md](../../AGENTS.md) and [.agent/FILE_MAP.md](../FILE_MAP.md) before modifying files.

## Hard Pre-Edit & Pre-Commit Checks
1. **Audit & Grep All Copies**: Inspect every caller and sibling file via `git grep` before editing (`StudentsPage.tsx`, `StudentProfilePage.tsx`, `supabaseService.ts`, `PortalContext.tsx`, shared modals).
2. **Entity-Aware Error Handling**: Database FK/conflict mappers (`formatPostgresConflictError`) must always receive explicit entity context (`student`, `class`, `session`, `exam`, `fee`, `generic`) — never surface `"Cannot delete class"` in student or session flows.
3. **Class ID & Tenant Integrity**: Student creation and editing must submit exact class UUIDs (`classItem.id`), never array-index `0` fallbacks when a filter or async load is active.
4. **Gate Commands**: Run in order after final edits and stop on any non-zero exit:
   - `npm test`
   - `npm run build`
   - `npm run verify:gate`
5. **Migration & Secret Hygiene**: Never modify `001`–`009`, never create `public/_redirects` or `dist/_redirects`, and never commit `.env`, `supabase/.temp/`, real keys, or personal emails.
