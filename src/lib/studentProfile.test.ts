import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEENIYAAT_FIELDS,
  DEFAULT_QURAN_FIELDS,
  calculateCombinedExamsSummary,
  calculateDynamicExamTotals,
  getStudentDeleteGuard,
} from './maktabModel';

describe('360° Student Profile — Combined Exams Summary', () => {
  it('computes Monthly (210.00/300) + 6-Month (210.22/300) -> 2 of 3, 420.22/600 (70.04%), Avg 210.11/300', () => {
    const summary = calculateCombinedExamsSummary([
      { examType: 'monthly', grandObtained: 210, grandMax: 300 },
      { examType: 'six_month', grandObtained: 210.22, grandMax: 300 },
    ]);

    expect(summary.hasExams).toBe(true);
    expect(summary.recordedCount).toBe(2);
    expect(summary.totalSlots).toBe(3);
    expect(summary.recordedTypes).toEqual(['monthly', 'six_month']);
    expect(summary.missingTypes).toEqual(['yearly']);
    expect(summary.combinedObtained).toBe(420.22);
    expect(summary.combinedMax).toBe(600);
    expect(summary.combinedPercentage).toBe(70.04);
    expect(summary.avgObtained).toBe(210.11);
    expect(summary.avgMax).toBe(300);
  });

  it('handles 0 saved exams cleanly without NaN or Infinity', () => {
    const summary = calculateCombinedExamsSummary([]);

    expect(summary.hasExams).toBe(false);
    expect(summary.recordedCount).toBe(0);
    expect(summary.missingTypes).toEqual(['monthly', 'six_month', 'yearly']);
    expect(summary.combinedObtained).toBe(0);
    expect(summary.combinedMax).toBe(0);
    expect(summary.combinedPercentage).toBe(0);
    expect(Number.isNaN(summary.combinedPercentage)).toBe(false);
    expect(Number.isFinite(summary.avgObtained)).toBe(true);
  });
});

describe('360° Student Profile — Safe Archive / Delete Guard', () => {
  it('blocks hard delete when fee payments or exam results exist', () => {
    const blocked = getStudentDeleteGuard({
      studentId: 'st-1',
      feePayments: [{ studentId: 'st-1' }],
      examResults: [{ studentId: 'st-1' }, { studentId: 'st-1' }],
      studentMarks: [],
      attendanceRecords: [],
    });

    expect(blocked.canHardDelete).toBe(false);
    expect(blocked.examResultCount).toBe(2);
    expect(blocked.feePaymentCount).toBe(1);
    expect(blocked.totalLinked).toBe(3);
    expect(blocked.reason).toContain('2 exam results');
    expect(blocked.reason).toContain('1 fee payment');
  });

  it('allows hard delete only when student has zero linked records', () => {
    const allowed = getStudentDeleteGuard({
      studentId: 'st-empty',
      feePayments: [{ studentId: 'st-other' }],
      examResults: [],
      studentMarks: [],
      attendanceRecords: [],
    });

    expect(allowed.canHardDelete).toBe(true);
    expect(allowed.totalLinked).toBe(0);
    expect(allowed.reason).toBeNull();
  });
});

describe('360° Student Profile — Dynamic ExamFieldTemplate (incl. Makharij)', () => {
  it('computes totals accurately using active custom Quran fields', () => {
    const res = calculateDynamicExamTotals({
      quranFields: DEFAULT_QURAN_FIELDS,
      deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
      attendanceMaxMarks: 100,
      scoresByFieldId: {
        'qf-adayegi': 27,
        'qf-rawanee': 22,
        'qf-makharij': 23,
        'qf-lehja': 18,
        'df-deeniyaat': 84,
      },
      attendanceObtained: 80,
    });

    expect(res.errors).toHaveLength(0);
    expect(res.quranObtained).toBe(90);
    expect(res.quranMax).toBe(100);
    expect(res.deeniyaatObtained).toBe(84);
    expect(res.grandObtained).toBe(254);
    expect(res.grandMax).toBe(300);
    expect(res.percentage).toBe(84.67);
  });
});
