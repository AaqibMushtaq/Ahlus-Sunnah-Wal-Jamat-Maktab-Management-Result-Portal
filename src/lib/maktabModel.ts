/**
 * Ihya-ul-Makatib Khrew — Standardized 300-Mark Maktab Model
 * Pure calculation & validation helpers matching `005_maktab_model_exams_syllabus_expenses.sql`.
 */

import { round2 } from '@/lib/calculations';

export type ExamType = 'monthly' | 'six_month' | 'yearly';
export type ExpenseCategory =
  | 'salary'
  | 'electricity'
  | 'maintenance'
  | 'books_stationery'
  | 'exam_printing'
  | 'utilities'
  | 'other';

export interface ClassSyllabus {
  id: string;
  maktabId: string;
  classId: string;
  sessionId: string;
  scopeType: 'monthly' | 'yearly';
  monthKey: string; // 'YEARLY' or 'YYYY-MM'
  quranQaidaSyllabus: string;
  deeniyaatSyllabus: string;
  notes?: string;
}

export interface StandardizedExamResult {
  id: string;
  maktabId: string;
  examId: string;
  sessionId: string;
  classId: string;
  studentId: string;
  examType: ExamType;
  examMonth: string;
  quranAdayegi: number; // 0..50
  quranRawanee: number; // 0..30
  quranLehja: number;   // 0..20
  deeniyaatMarks: number;  // 0..100
  attendanceMarks: number; // 0..100
  quranSyllabusCovered: string;
  deeniyaatSyllabusCovered: string;
  remarks?: string;
}

export interface MaktabExpense {
  id: string;
  maktabId: string;
  sessionId?: string | null;
  expenseDate: string;
  monthKey: string; // 'YYYY-MM'
  category: ExpenseCategory;
  title: string;
  amount: number;
  paidTo?: string;
  referenceNo?: string;
  notes?: string;
  status: 'active' | 'voided';
  voidReason?: string;
}

export interface AutoDeductCandidate {
  studentId: string;
  studentCode: string;
  fullName: string;
  autoDeductFee: boolean;
  monthlyFeeAmount: number;
  advanceFeeBalance: number;
  isActive: boolean;
}

export interface AutoDeductRunResult {
  monthKey: string;
  processed: string[];
  skippedAlreadyBilled: string[];
  insufficientAdvance: string[];
  totalDeducted: number;
}

export function validateStandardizedMarks(input: {
  quranAdayegi: number;
  quranRawanee: number;
  quranLehja: number;
  deeniyaatMarks: number;
  attendanceMarks: number;
}): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (input.quranAdayegi < 0 || input.quranAdayegi > 50) {
    errors.push('Adayegi must be between 0 and 50.');
  }
  if (input.quranRawanee < 0 || input.quranRawanee > 30) {
    errors.push('Rawanee must be between 0 and 30.');
  }
  if (input.quranLehja < 0 || input.quranLehja > 20) {
    errors.push('Lehja must be between 0 and 20.');
  }
  if (input.deeniyaatMarks < 0 || input.deeniyaatMarks > 100) {
    errors.push('Deeniyaat marks must be between 0 and 100.');
  }
  if (input.attendanceMarks < 0 || input.attendanceMarks > 100) {
    errors.push('Attendance marks must be between 0 and 100.');
  }
  return { ok: errors.length === 0, errors };
}

export function calculateStandardizedTotals(input: {
  quranAdayegi: number;
  quranRawanee: number;
  quranLehja: number;
  deeniyaatMarks: number;
  attendanceMarks: number;
}): { quranTotal: number; grandTotal: number; percentage: number } {
  const quranTotal = round2(input.quranAdayegi + input.quranRawanee + input.quranLehja);
  const grandTotal = round2(quranTotal + input.deeniyaatMarks + input.attendanceMarks);
  const percentage = round2((grandTotal / 300) * 100);
  return { quranTotal, grandTotal, percentage };
}

export function calculateCombinedExamTotals(results: StandardizedExamResult[]): {
  examCount: number;
  combinedObtained: number;
  combinedMax: number;
  combinedPercentage: number;
} {
  const examCount = results.length;
  const combinedObtained = round2(
    results.reduce((sum, r) => sum + calculateStandardizedTotals(r).grandTotal, 0)
  );
  const combinedMax = examCount * 300;
  const combinedPercentage = combinedMax > 0 ? round2((combinedObtained / combinedMax) * 100) : 0;
  return { examCount, combinedObtained, combinedMax, combinedPercentage };
}

/**
 * Assigns official competition rank strictly to fee-eligible students;
 * ineligible students ALWAYS receive `officialRank: null` (never 1, 2, 3).
 */
export function rankStandardizedExamResults<
  T extends { studentId: string; grandTotal: number; isRankingEligible: boolean }
>(rows: T[]): (T & { officialRank: number | null })[] {
  const withRank = rows.map((r) => ({ ...r, officialRank: null as number | null }));
  const eligible = withRank
    .filter((r) => r.isRankingEligible)
    .sort((a, b) => b.grandTotal - a.grandTotal);

  let prevScore: number | null = null;
  let prevRank = 0;
  eligible.forEach((row, idx) => {
    const score = round2(row.grandTotal);
    if (prevScore === null || Math.abs(score - prevScore) > 0.001) {
      prevRank = idx + 1;
    }
    row.officialRank = prevRank;
    prevScore = score;
  });

  return withRank;
}

/**
 * Idempotent monthly auto-deduct preview/runner logic matching `run_monthly_auto_deduct`.
 */
export function simulateMonthlyAutoDeduct(
  candidates: AutoDeductCandidate[],
  monthKey: string,
  alreadyBilledStudentIds: Set<string>
): AutoDeductRunResult {
  const processed: string[] = [];
  const skippedAlreadyBilled: string[] = [];
  const insufficientAdvance: string[] = [];
  let totalDeducted = 0;

  for (const st of candidates) {
    if (!st.isActive || !st.autoDeductFee || st.monthlyFeeAmount <= 0) continue;
    if (alreadyBilledStudentIds.has(st.studentId)) {
      skippedAlreadyBilled.push(st.studentId);
      continue;
    }
    if (st.advanceFeeBalance < st.monthlyFeeAmount) {
      insufficientAdvance.push(st.studentId);
      continue;
    }
    processed.push(st.studentId);
    totalDeducted = round2(totalDeducted + st.monthlyFeeAmount);
  }

  return { monthKey, processed, skippedAlreadyBilled, insufficientAdvance, totalDeducted };
}

/**
 * Calculates monthly income vs. expense net balance (excluding voided expenses).
 */
export function calculateMonthlyFinanceSummary(params: {
  manualFees: number;
  autoDeductFees: number;
  expenses: MaktabExpense[];
  monthKey: string;
}): {
  feeCollectedManual: number;
  feeCollectedAuto: number;
  feeCollectedTotal: number;
  expenseTotal: number;
  netBalance: number;
} {
  const feeCollectedManual = round2(params.manualFees);
  const feeCollectedAuto = round2(params.autoDeductFees);
  const feeCollectedTotal = round2(feeCollectedManual + feeCollectedAuto);
  const expenseTotal = round2(
    params.expenses
      .filter((e) => e.monthKey === params.monthKey && e.status === 'active')
      .reduce((sum, e) => sum + e.amount, 0)
  );
  const netBalance = round2(feeCollectedTotal - expenseTotal);
  return { feeCollectedManual, feeCollectedAuto, feeCollectedTotal, expenseTotal, netBalance };
}
