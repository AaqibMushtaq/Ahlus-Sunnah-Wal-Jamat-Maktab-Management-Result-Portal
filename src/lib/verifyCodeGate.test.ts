import { describe, expect, it } from 'vitest';
// @ts-expect-error ESM CLI script outside tsconfig src include root
import { evaluateSourceChecks as rawEvaluateSourceChecks, runRepoGate as rawRunRepoGate } from '../../scripts/verify-code-gate.mjs';

interface GateCheckResult {
  ok: boolean;
  errors: string[];
}

const evaluateSourceChecks = rawEvaluateSourceChecks as (input: Record<string, unknown>) => GateCheckResult;
const runRepoGate = rawRunRepoGate as (rootDir?: string) => GateCheckResult;

describe('Old-vs.-New Verification Gate Script', () => {
  it('passes cleanly on the current verified repository state', () => {
    const res = runRepoGate();
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
  });

  it('blocks regressions when forbidden class error text, activeClasses[0] fallback, _redirects, or bad migrations appear', () => {
    const badDeleteError = evaluateSourceChecks({
      supabaseService: `
        export function formatPostgresConflictError(error, context?: { entity?: string }) {
          return context?.entity === 'student' ? 'student' : 'other';
        }
        export async function deleteStudentSupabase(id: string) {
          return { ok: false, error: 'Cannot delete class because linked students still reference it.' };
        }
      `,
      studentsPage: `
        const defaultClass = activeClasses[0];
        <DeleteStudentModal />
      `,
      studentProfilePage: `<DeleteStudentModal />`,
      existingRedirectsPaths: ['public/_redirects'],
      modifiedBaseMigrations: ['M supabase/migrations/001_initial_schema.sql'],
      translationsSource: `
        'a.b': { en: 'Hello {name}', ur: 'السلام {wrongVar}' },
      `,
    });

    expect(badDeleteError.ok).toBe(false);
    expect(badDeleteError.errors.some((e) => e.includes('deleteStudentSupabase'))).toBe(true);
    expect(badDeleteError.errors.some((e) => e.includes('activeClasses[0]'))).toBe(true);
    expect(badDeleteError.errors.some((e) => e.includes('_redirects'))).toBe(true);
    expect(badDeleteError.errors.some((e) => e.includes('001-009'))).toBe(true);
    expect(badDeleteError.errors.some((e) => e.includes('placeholder mismatch'))).toBe(true);
  });
});
