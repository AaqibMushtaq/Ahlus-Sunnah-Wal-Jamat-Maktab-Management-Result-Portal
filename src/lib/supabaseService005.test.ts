import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  fetchMonthlyFinanceSummarySupabase,
  insertExpenseSupabase,
  runMonthlyAutoDeductSupabase,
  upsertClassSyllabusSupabase,
  upsertExamResultSupabase,
  upsertExamSupabase,
  voidExpenseSupabase,
} from './supabaseService';

function makeMock(error: { message: string } | null = null, rpcData: unknown = null, selectData: unknown[] = []) {
  const from = vi.fn(() => ({
    upsert: vi.fn(async () => ({ error })),
    insert: vi.fn(async () => ({ error })),
    update: vi.fn(() => ({ eq: vi.fn(async () => ({ error })) })),
    select: vi.fn(() => ({
      eq: vi.fn(async () => ({ data: selectData, error })),
      then: (resolve: (v: unknown) => void) => Promise.resolve({ data: selectData, error }).then(resolve),
    })),
  }));
  const rpc = vi.fn(async () => ({ data: rpcData, error }));
  return { client: { from, rpc } as unknown as SupabaseClient, from, rpc };
}

describe('Migration 005 Supabase Service Helpers (Mocked)', () => {
  it('upserts class syllabus, exam definition, and 300-mark exam result scoped to maktabId', async () => {
    const m = makeMock(null);
    const syl = await upsertClassSyllabusSupabase(
      {
        maktabId: 'm-1',
        classId: 'c-1',
        sessionId: 's-1',
        scopeType: 'monthly',
        monthKey: '2026-12',
        quranQaidaSyllabus: 'Para 1',
        deeniyaatSyllabus: 'Kalmas',
      },
      m.client
    );
    expect(syl.ok).toBe(true);
    expect(m.from).toHaveBeenCalledWith('class_syllabi');

    const ex = await upsertExamSupabase(
      {
        maktabId: 'm-1',
        sessionId: 's-1',
        classId: 'c-1',
        examType: 'monthly',
        title: 'Dec 2026 Monthly',
        examMonth: '2026-12',
      },
      m.client
    );
    expect(ex.ok).toBe(true);
    expect(m.from).toHaveBeenCalledWith('exams');

    const er = await upsertExamResultSupabase(
      {
        maktabId: 'm-1',
        examId: 'e-1',
        sessionId: 's-1',
        classId: 'c-1',
        studentId: 'st-1',
        quranAdayegi: 45,
        quranRawanee: 27,
        quranLehja: 18,
        deeniyaatMarks: 90,
        attendanceMarks: 95,
      },
      m.client
    );
    expect(er.ok).toBe(true);
    expect(m.from).toHaveBeenCalledWith('exam_results');
  });

  it('calls run_monthly_auto_deduct RPC and surfaces counts cleanly', async () => {
    const m = makeMock(null, { month_key: '2026-12', processed: 5, skipped: 2, insufficient_advance: 1 });
    const res = await runMonthlyAutoDeductSupabase('m-1', '2026-12', m.client);
    expect(res.ok).toBe(true);
    expect(res.result?.processed).toBe(5);
    expect(res.result?.skipped).toBe(2);
    expect(res.result?.insufficient_advance).toBe(1);
    expect(m.rpc).toHaveBeenCalledWith('run_monthly_auto_deduct', {
      p_maktab_id: 'm-1',
      p_month_key: '2026-12',
    });
  });

  it('inserts and voids expenses (requiring a void reason) without deleting', async () => {
    const m = makeMock(null);
    const ins = await insertExpenseSupabase(
      {
        maktabId: 'm-1',
        expenseDate: '2026-12-05',
        monthKey: '2026-12',
        category: 'salary',
        title: 'Teacher Salary',
        amount: 8000,
      },
      m.client
    );
    expect(ins.ok).toBe(true);

    const badVoid = await voidExpenseSupabase('exp-1', '   ', m.client);
    expect(badVoid.ok).toBe(false);
    expect(badVoid.error).toContain('void reason is required');

    const goodVoid = await voidExpenseSupabase('exp-1', 'Duplicate entry', m.client);
    expect(goodVoid.ok).toBe(true);
  });

  it('fetches monthly finance rollup from v_monthly_finance_summary for Super Admin', async () => {
    const m = makeMock(null, null, [
      { maktab_id: 'm-1', month_key: '2026-12', fee_collected_manual: 10000, fee_collected_auto: 2000, fee_collected_total: 12000, expense_total: 8000, net_balance: 4000 },
    ]);
    const res = await fetchMonthlyFinanceSummarySupabase(undefined, m.client);
    expect(res.ok).toBe(true);
    expect(res.rows[0].net_balance).toBe(4000);
    expect(m.from).toHaveBeenCalledWith('v_monthly_finance_summary');
  });

  it('surfaces DB CHECK / RLS errors cleanly', async () => {
    const m = makeMock({ message: 'new row violates check constraint' });
    const res = await upsertExamResultSupabase(
      {
        maktabId: 'm-1',
        examId: 'e-1',
        sessionId: 's-1',
        classId: 'c-1',
        studentId: 'st-1',
        quranAdayegi: 55,
        quranRawanee: 20,
        quranLehja: 15,
        deeniyaatMarks: 80,
        attendanceMarks: 90,
      },
      m.client
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('check constraint');
  });
});
