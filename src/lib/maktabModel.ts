/**
 * Ihya-ul-Makatib Khrew — Standardized 300-Mark Maktab Model
 * Pure calculation & validation helpers matching `005_maktab_model_exams_syllabus_expenses.sql`.
 */

import { round2 } from '@/lib/calculations';

export type ExamType = 'monthly' | 'six_month' | 'yearly';
export type ExamStatus = 'draft' | 'published' | 'pending';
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

// -----------------------------------------------------------------------------
// MIGRATION 007: MULTI-MONTH ATTENDANCE CALCULATOR (INCL. SUNDAYS, UTC-SAFE)
// -----------------------------------------------------------------------------

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface ExamAttendanceMonth {
  monthKey: string; // 'YYYY-MM'
  workingDays: number; // default = full calendar days incl. Sundays; editable for holidays
  presentDays: number;
}

export interface ComputedAttendanceMonth extends ExamAttendanceMonth {
  fromDate: string;
  tillDate: string;
  daysInMonth: number;
  sundaysCount: number;
  monthPercent: number;
  error?: string;
}

export interface AttendanceCalculationResult {
  rows: ComputedAttendanceMonth[];
  totalPresentDays: number;
  totalWorkingDays: number;
  totalSundays: number;
  perMonthSundaysLabel: string;
  attendanceMarks: number; // 0..100 rounded to 2 decimals
  errors: string[];
}

export function getDaysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function countSundaysInMonth(year: number, month1To12: number): number {
  const days = getDaysInMonth(year, month1To12);
  let count = 0;
  for (let d = 1; d <= days; d++) {
    if (new Date(Date.UTC(year, month1To12 - 1, d)).getUTCDay() === 0) {
      count++;
    }
  }
  return count;
}

export function getMonthDateBounds(monthKey: string): {
  fromDate: string;
  tillDate: string;
  daysInMonth: number;
  sundaysCount: number;
} {
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = getDaysInMonth(y, m);
  const sundaysCount = countSundaysInMonth(y, m);
  const mm = String(m).padStart(2, '0');
  return {
    fromDate: `${y}-${mm}-01`,
    tillDate: `${y}-${mm}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
    sundaysCount,
  };
}

export function getNextMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (m >= 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function enumerateExamMonths(fromDate: string, tillDate: string): string[] {
  if (!fromDate || !tillDate || tillDate < fromDate) return [];
  const start = fromDate.slice(0, 7);
  const end = tillDate.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(end)) return [];
  const out: string[] = [];
  let curr = start;
  while (curr <= end && out.length < 48) {
    out.push(curr);
    curr = getNextMonthKey(curr);
  }
  return out;
}

export function calculateMultiMonthAttendance(rows: ExamAttendanceMonth[]): AttendanceCalculationResult {
  const seen = new Set<string>();
  const errors: string[] = [];
  let totalPresentDays = 0;
  let totalWorkingDays = 0;
  let totalSundays = 0;
  const sundayParts: string[] = [];

  const computedRows: ComputedAttendanceMonth[] = rows.map((row) => {
    const validKey = /^\d{4}-(0[1-9]|1[0-2])$/.test(row.monthKey);
    let rowError: string | undefined;

    if (!validKey) {
      rowError = `Invalid month "${row.monthKey}".`;
    } else if (seen.has(row.monthKey)) {
      rowError = `Duplicate month "${row.monthKey}".`;
    } else {
      seen.add(row.monthKey);
    }

    const bounds = validKey
      ? getMonthDateBounds(row.monthKey)
      : { fromDate: '', tillDate: '', daysInMonth: 0, sundaysCount: 0 };

    if (!rowError) {
      if (!Number.isFinite(row.workingDays) || row.workingDays < 0) {
        rowError = 'Working days cannot be negative.';
      } else if (!Number.isFinite(row.presentDays) || row.presentDays < 0) {
        rowError = 'Present days cannot be negative.';
      } else if (row.presentDays > row.workingDays) {
        rowError = `Present (${row.presentDays}) cannot exceed working (${row.workingDays}).`;
      }
    }

    if (rowError) errors.push(`${row.monthKey}: ${rowError}`);

    const safeWorking = Math.max(0, Number.isFinite(row.workingDays) ? row.workingDays : 0);
    const safePresent = Math.max(0, Number.isFinite(row.presentDays) ? row.presentDays : 0);
    const monthPercent = safeWorking > 0 ? Math.round((safePresent / safeWorking) * 1000) / 10 : 0;

    totalWorkingDays += safeWorking;
    totalPresentDays += safePresent;
    totalSundays += bounds.sundaysCount;

    if (validKey) {
      const mIdx = Number(row.monthKey.split('-')[1]) - 1;
      sundayParts.push(`${MONTH_SHORT_NAMES[mIdx]}: ${bounds.sundaysCount}`);
    }

    return {
      ...row,
      fromDate: bounds.fromDate,
      tillDate: bounds.tillDate,
      daysInMonth: bounds.daysInMonth,
      sundaysCount: bounds.sundaysCount,
      monthPercent,
      error: rowError,
    };
  });

  const attendanceMarks =
    totalWorkingDays > 0 ? Math.round((totalPresentDays / totalWorkingDays) * 10000) / 100 : 0;

  return {
    rows: computedRows,
    totalPresentDays,
    totalWorkingDays,
    totalSundays,
    perMonthSundaysLabel: sundayParts.join(', '),
    attendanceMarks,
    errors,
  };
}
