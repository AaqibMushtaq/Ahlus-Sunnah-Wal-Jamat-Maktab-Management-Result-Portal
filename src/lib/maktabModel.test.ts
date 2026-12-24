import { describe, expect, it } from 'vitest';
import {
  calculateCombinedExamTotals,
  calculateMonthlyFinanceSummary,
  calculateStandardizedTotals,
  rankStandardizedExamResults,
  simulateMonthlyAutoDeduct,
  validateStandardizedMarks,
  type MaktabExpense,
  type StandardizedExamResult,
} from './maktabModel';

describe('Standardized 300-Mark Maktab Model (005)', () => {
  it('computes Quran total (50+30+20=100) and Grand Total (/300)', () => {
    const totals = calculateStandardizedTotals({
      quranAdayegi: 45,
      quranRawanee: 27,
      quranLehja: 18,
      deeniyaatMarks: 92,
      attendanceMarks: 94.5,
    });
    expect(totals.quranTotal).toBe(90);
    expect(totals.grandTotal).toBe(276.5);
    expect(totals.percentage).toBe(92.17);
  });

  it('rejects out-of-range marks for Adayegi, Rawanee, Lehja, Deeniyaat, and Attendance', () => {
    expect(
      validateStandardizedMarks({ quranAdayegi: 55, quranRawanee: 20, quranLehja: 15, deeniyaatMarks: 80, attendanceMarks: 90 }).ok
    ).toBe(false);
    expect(
      validateStandardizedMarks({ quranAdayegi: 40, quranRawanee: 35, quranLehja: 15, deeniyaatMarks: 80, attendanceMarks: 90 }).ok
    ).toBe(false);
    expect(
      validateStandardizedMarks({ quranAdayegi: 40, quranRawanee: 20, quranLehja: 21, deeniyaatMarks: 80, attendanceMarks: 90 }).ok
    ).toBe(false);
    expect(
      validateStandardizedMarks({ quranAdayegi: 40, quranRawanee: 20, quranLehja: 15, deeniyaatMarks: 101, attendanceMarks: 90 }).ok
    ).toBe(false);
    expect(
      validateStandardizedMarks({ quranAdayegi: -1, quranRawanee: 20, quranLehja: 15, deeniyaatMarks: 80, attendanceMarks: 90 }).ok
    ).toBe(false);
  });

  it('combines Monthly + 6-Month + Yearly exams accurately', () => {
    const exams: StandardizedExamResult[] = [
      { id: '1', maktabId: 'm1', examId: 'e1', sessionId: 's1', classId: 'c1', studentId: 'st1', examType: 'monthly', examMonth: '2026-12', quranAdayegi: 40, quranRawanee: 25, quranLehja: 15, deeniyaatMarks: 80, attendanceMarks: 90, quranSyllabusCovered: 'P1', deeniyaatSyllabusCovered: 'D1' }, // 250
      { id: '2', maktabId: 'm1', examId: 'e2', sessionId: 's1', classId: 'c1', studentId: 'st1', examType: 'six_month', examMonth: 'H1', quranAdayegi: 45, quranRawanee: 27, quranLehja: 18, deeniyaatMarks: 90, attendanceMarks: 95, quranSyllabusCovered: 'P1-3', deeniyaatSyllabusCovered: 'D1-3' }, // 275
    ];
    const combined = calculateCombinedExamTotals(exams);
    expect(combined.examCount).toBe(2);
    expect(combined.combinedObtained).toBe(525);
    expect(combined.combinedMax).toBe(600);
    expect(combined.combinedPercentage).toBe(87.5);
  });

  it('assigns NULL rank to ineligible students (never 1, 2, 3)', () => {
    const ranked = rankStandardizedExamResults([
      { studentId: 'umar', grandTotal: 290, isRankingEligible: false },
      { studentId: 'ahmad', grandTotal: 280, isRankingEligible: true },
      { studentId: 'bilal', grandTotal: 280, isRankingEligible: true },
      { studentId: 'zaid', grandTotal: 260, isRankingEligible: true },
    ]);
    expect(ranked.find((r) => r.studentId === 'umar')?.officialRank).toBeNull();
    expect(ranked.find((r) => r.studentId === 'ahmad')?.officialRank).toBe(1);
    expect(ranked.find((r) => r.studentId === 'bilal')?.officialRank).toBe(1);
    expect(ranked.find((r) => r.studentId === 'zaid')?.officialRank).toBe(3);
  });

  it('enforces idempotency and advance-balance checks in monthly auto-deduct', () => {
    const result = simulateMonthlyAutoDeduct(
      [
        { studentId: 's1', studentCode: 'A1', fullName: 'Ready', autoDeductFee: true, monthlyFeeAmount: 500, advanceFeeBalance: 1000, isActive: true },
        { studentId: 's2', studentCode: 'A2', fullName: 'Already Billed', autoDeductFee: true, monthlyFeeAmount: 500, advanceFeeBalance: 1000, isActive: true },
        { studentId: 's3', studentCode: 'A3', fullName: 'Low Balance', autoDeductFee: true, monthlyFeeAmount: 500, advanceFeeBalance: 200, isActive: true },
      ],
      '2026-12',
      new Set(['s2'])
    );
    expect(result.processed).toEqual(['s1']);
    expect(result.skippedAlreadyBilled).toEqual(['s2']);
    expect(result.insufficientAdvance).toEqual(['s3']);
    expect(result.totalDeducted).toBe(500);
  });

  it('excludes voided expenses from monthly net balance', () => {
    const expenses: MaktabExpense[] = [
      { id: 'e1', maktabId: 'm1', expenseDate: '2026-12-05', monthKey: '2026-12', category: 'salary', title: 'Imam Salary', amount: 8000, status: 'active' },
      { id: 'e2', maktabId: 'm1', expenseDate: '2026-12-06', monthKey: '2026-12', category: 'electricity', title: 'Duplicate Bill', amount: 1500, status: 'voided', voidReason: 'Entered twice' },
      { id: 'e3', maktabId: 'm1', expenseDate: '2026-12-10', monthKey: '2026-12', category: 'books_stationery', title: 'Qaida Books', amount: 2000, status: 'active' },
    ];
    const summary = calculateMonthlyFinanceSummary({
      manualFees: 12000,
      autoDeductFees: 3000,
      expenses,
      monthKey: '2026-12',
    });
    expect(summary.feeCollectedTotal).toBe(15000);
    expect(summary.expenseTotal).toBe(10000); // Voided 1500 excluded!
    expect(summary.netBalance).toBe(5000);
  });
});
