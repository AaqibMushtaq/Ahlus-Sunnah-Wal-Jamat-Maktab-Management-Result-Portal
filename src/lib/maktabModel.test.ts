import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DEENIYAAT_FIELDS,
  DEFAULT_QURAN_FIELDS,
  applySavedExamResultsToClassResults,
  buildDynamicResultsTableExport,
  calculateCombinedExamTotals,
  calculateDynamicExamTotals,
  calculateMonthlyFinanceSummary,
  calculateMultiMonthAttendance,
  calculateStandardizedTotals,
  countSundaysInMonth,
  createDefaultExamFieldTemplate,
  formatExamBasisLabel,
  formatExamCardTitle,
  formatExamShortLabel,
  formatRollNoPlain,
  getClassDeleteGuard,
  getDaysInMonth,
  getNextMonthKey,
  getSessionDeleteImpact,
  getSessionDisplayLabel,
  getStudentDeleteGuard,
  isClassArchived,
  isStudentWithoutSession,
  matchLegacyBucketKind,
  moveExamField,
  normalizeExamBasis,
  rankStandardizedExamResults,
  resolveAddStudentInitialClass,
  resolveDisplayExamTemplate,
  resolveEffectiveExamTemplate,
  resolveNextActiveSessionAfterDelete,
  resolveStudentExamRow,
  simulateMonthlyAutoDeduct,
  sortClassesNaturally,
  suggestNextFreeRollForClass,
  validateEnrollClassSelection,
  validateExamFieldTemplate,
  validateStandardizedMarks,
  type MaktabExpense,
  type StandardizedExamResult,
} from './maktabModel';
import { buildBackupBundle, validateBackupJson } from './backup';
import type { ComputedStudentResult, SavedExamResultRecord, Student } from '@/types/database';
import { createInitialDatabase } from './seedData';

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

describe('Multi-Month Attendance Calculator Incl. Sundays (007)', () => {
  it('counts calendar days and Sundays accurately including leap year Feb', () => {
    expect(getDaysInMonth(2026, 10)).toBe(31);
    expect(countSundaysInMonth(2026, 10)).toBe(4);
    expect(getDaysInMonth(2026, 11)).toBe(30);
    expect(countSundaysInMonth(2026, 11)).toBe(5);
    expect(getDaysInMonth(2026, 12)).toBe(31);
    expect(countSundaysInMonth(2026, 12)).toBe(4);
    expect(getDaysInMonth(2024, 2)).toBe(29);
    expect(getDaysInMonth(2026, 2)).toBe(28);
    expect(getNextMonthKey('2026-12')).toBe('2027-01');
  });

  it('matches exact approved example: Oct 28/31 + Nov 27/30 + Dec 25/31 = 80/92 -> 86.96 -> 256.96/300 (85.65%)', () => {
    const att = calculateMultiMonthAttendance([
      { monthKey: '2026-10', workingDays: 31, presentDays: 28 },
      { monthKey: '2026-11', workingDays: 30, presentDays: 27 },
      { monthKey: '2026-12', workingDays: 31, presentDays: 25 },
    ]);
    expect(att.errors).toHaveLength(0);
    expect(att.totalPresentDays).toBe(80);
    expect(att.totalWorkingDays).toBe(92);
    expect(att.totalSundays).toBe(13);
    expect(att.perMonthSundaysLabel).toBe('Oct: 4, Nov: 5, Dec: 4');
    expect(att.rows[0].monthPercent).toBe(90.3);
    expect(att.rows[1].monthPercent).toBe(90.0);
    expect(att.rows[2].monthPercent).toBe(80.6);
    expect(att.attendanceMarks).toBe(86.96);

    const grand = calculateStandardizedTotals({
      quranAdayegi: 45,
      quranRawanee: 26,
      quranLehja: 17,
      deeniyaatMarks: 82,
      attendanceMarks: att.attendanceMarks,
    });
    expect(grand.quranTotal).toBe(88);
    expect(grand.grandTotal).toBe(256.96);
    expect(grand.percentage).toBe(85.65);
  });

  it('handles holiday edits, duplicate months, present > working, and zero working days cleanly', () => {
    const dup = calculateMultiMonthAttendance([
      { monthKey: '2026-10', workingDays: 31, presentDays: 28 },
      { monthKey: '2026-10', workingDays: 31, presentDays: 25 },
    ]);
    expect(dup.errors.some((e) => e.includes('Duplicate'))).toBe(true);

    const exceeded = calculateMultiMonthAttendance([
      { monthKey: '2026-10', workingDays: 26, presentDays: 28 },
    ]);
    expect(exceeded.errors.some((e) => e.includes('cannot exceed'))).toBe(true);

    const zero = calculateMultiMonthAttendance([
      { monthKey: '2026-10', workingDays: 0, presentDays: 0 },
    ]);
    expect(zero.attendanceMarks).toBe(0);
    expect(Number.isNaN(zero.attendanceMarks)).toBe(false);
    expect(zero.errors).toHaveLength(0);
  });
});

describe('Customizable Exam Fields Engine (008 & Default Assessment Structure)', () => {
  it('defaults First Assessment to Adayigi(50) + Rawani(30) + Tajweed & Qawaid(20) = 100 and Second Assessment to Deeniyat(100)', () => {
    const def = createDefaultExamFieldTemplate();
    expect(def.firstAssessmentLabel).toBe('First Assessment');
    expect(def.firstAssessmentTotalLabel).toBe('First Assessment Total');
    expect(def.secondAssessmentLabel).toBe('Second Assessment');
    expect(def.attendanceLabel).toBe('Attendance');
    expect(def.attendanceMaxMarks).toBe(100);
    expect(DEFAULT_QURAN_FIELDS.map((f) => [f.label, f.maxMarks])).toEqual([
      ['Adayigi', 50],
      ['Rawani', 30],
      ['Tajweed & Qawaid', 20],
    ]);
    expect(DEFAULT_DEENIYAAT_FIELDS.map((f) => [f.label, f.maxMarks])).toEqual([
      ['Deeniyat', 100],
    ]);
    const check = validateExamFieldTemplate(DEFAULT_QURAN_FIELDS, DEFAULT_DEENIYAAT_FIELDS, 100, {
      firstAssessmentLabel: def.firstAssessmentLabel,
      firstAssessmentTotalLabel: def.firstAssessmentTotalLabel,
      secondAssessmentLabel: def.secondAssessmentLabel,
      attendanceLabel: def.attendanceLabel,
    });
    expect(check.ok).toBe(true);
    expect(DEFAULT_QURAN_FIELDS.reduce((s, f) => s + f.maxMarks, 0)).toBe(100);
  });

  it('computes dynamic totals with decimal max marks, renamed group headers, extra fields in both groups, and field reordering', () => {
    const reorderedQuran = moveExamField(
      [
        ...DEFAULT_QURAN_FIELDS,
        { id: 'qf-hifz', key: 'hifz', group: 'quran', label: 'Hifz Bonus', maxMarks: 12.5, order: 3 },
      ],
      3,
      'up'
    );
    expect(reorderedQuran[2].label).toBe('Hifz Bonus');
    expect(reorderedQuran[3].label).toBe('Tajweed & Qawaid');

    const customTotals = calculateDynamicExamTotals({
      quranFields: reorderedQuran,
      deeniyaatFields: [
        { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat', label: 'Deeniyat', maxMarks: 80, order: 0 },
        { id: 'df-fiqh', key: 'fiqh', group: 'deeniyaat', label: 'Fiqh Practical', maxMarks: 27.5, order: 1 },
      ],
      attendanceMaxMarks: 50,
      scoresByFieldId: {
        'qf-adayegi': 45,
        'qf-rawanee': 28,
        'qf-hifz': 11.5,
        'qf-lehja': 18,
        'df-deeniyaat': 74,
        'df-fiqh': 25.5,
      },
      attendanceObtained: 44,
    });
    expect(customTotals.errors).toHaveLength(0);
    expect(customTotals.quranObtained).toBe(102.5);
    expect(customTotals.quranMax).toBe(112.5);
    expect(customTotals.deeniyaatObtained).toBe(99.5);
    expect(customTotals.deeniyaatMax).toBe(107.5);
    expect(customTotals.grandObtained).toBe(246);
    expect(customTotals.grandMax).toBe(270);
    expect(customTotals.percentage).toBe(91.11);

    const invalid = calculateDynamicExamTotals({
      quranFields: DEFAULT_QURAN_FIELDS,
      deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
      attendanceMaxMarks: 100,
      scoresByFieldId: { 'qf-adayegi': 55 }, // max 50!
      attendanceObtained: 80,
    });
    expect(invalid.errors.some((e) => e.includes('Adayigi'))).toBe(true);

    // Validation blocks empty groups, empty headers, <= 0 marks, and duplicate labels
    expect(
      validateExamFieldTemplate([], DEFAULT_DEENIYAAT_FIELDS, 100, {
        firstAssessmentLabel: 'Oral Check',
        firstAssessmentTotalLabel: 'Oral Total',
        secondAssessmentLabel: 'Written',
        attendanceLabel: 'Attendance',
      }).errors[0]
    ).toContain('Oral Check must have at least one field');
    expect(
      validateExamFieldTemplate(DEFAULT_QURAN_FIELDS, [], 100, {
        firstAssessmentLabel: 'Oral Check',
        firstAssessmentTotalLabel: 'Oral Total',
        secondAssessmentLabel: 'Written Test',
        attendanceLabel: 'Attendance',
      }).errors[0]
    ).toContain('Written Test must have at least one field');
    expect(
      validateExamFieldTemplate(DEFAULT_QURAN_FIELDS, DEFAULT_DEENIYAAT_FIELDS, 100, {
        firstAssessmentLabel: '   ',
        firstAssessmentTotalLabel: 'Total',
        secondAssessmentLabel: 'Written',
        attendanceLabel: 'Att',
      }).ok
    ).toBe(false);
  });

  it('preserves historical 4-field (Adayegi 30, Rawanee 25, Makharij 25, Lehja 20) snapshots and exports dynamic CSV headers', () => {
    const db = createInitialDatabase();
    const session = db.sessions[0];
    const student: Student = {
      id: 'st-hist-snap',
      maktabId: 'mkt-1',
      studentCode: 'ASWJ-2026-0099',
      rollNumber: '9',
      fullName: 'Historian Student',
      fatherName: 'Father Name',
      classId: db.classes[0].id,
      sessionId: session.id,
      admissionDate: '2026-09-01',
      quranProgress: '',
      status: 'active',
      createdAt: '',
      updatedAt: '',
    };
    const historicalSnapshot = {
      quranFields: [
        { id: 'qf-adayegi', key: 'adayegi', group: 'quran' as const, label: 'Adayegi', maxMarks: 30, order: 1 },
        { id: 'qf-rawanee', key: 'rawanee', group: 'quran' as const, label: 'Rawanee', maxMarks: 25, order: 2 },
        { id: 'qf-makharij', key: 'makharij', group: 'quran' as const, label: 'Makharij', maxMarks: 25, order: 3 },
        { id: 'qf-lehja', key: 'lehja', group: 'quran' as const, label: 'Lehja', maxMarks: 20, order: 4 },
      ],
      deeniyaatFields: [
        { id: 'df-deeniyaat', key: 'deeniyaat', group: 'deeniyaat' as const, label: 'Deeniyaat', maxMarks: 100, order: 1 },
      ],
      attendanceLabel: 'Attendance',
      attendanceMaxMarks: 100,
      updatedAt: '2026-11-01T00:00:00Z',
    };
    const savedOldExam = {
      id: 'er-hist-1',
      sessionId: session.id,
      classId: db.classes[0].id,
      studentId: student.id,
      examType: 'monthly' as const,
      examDate: '2026-11-15',
      examStatus: 'published' as const,
      quranAdayegi: 28,
      quranRawanee: 22,
      quranLehja: 18,
      quranObtained: 91,
      quranMax: 100,
      deeniyaatObtained: 88,
      deeniyaatMax: 100,
      attendanceObtained: 90,
      attendanceMax: 100,
      grandObtained: 269,
      grandMax: 300,
      percentage: 89.67,
      customScoresByFieldId: {
        'qf-adayegi': 28,
        'qf-rawanee': 22,
        'qf-makharij': 23,
        'qf-lehja': 18,
        'df-deeniyaat': 88,
      },
      fieldSchemaSnapshot: historicalSnapshot,
      updatedAt: '2026-11-15T00:00:00Z',
    };

    const disp = resolveDisplayExamTemplate(savedOldExam, createDefaultExamFieldTemplate());
    expect(disp.firstAssessmentLabel).toBe('Quran & Qaida');
    expect(disp.firstAssessmentTotalLabel).toBe('Quran & Qaida Subtotal');
    expect(disp.quranFields.map((f) => [f.label, f.maxMarks])).toEqual([
      ['Adayegi', 30],
      ['Rawanee', 25],
      ['Makharij', 25],
      ['Lehja', 20],
    ]);

    const [hydratedResult] = applySavedExamResultsToClassResults({
      baseResults: [
        {
          student,
          className: db.classes[0].name,
          attendance: {
            totalWorkingDays: 30,
            totalPresentDays: 27,
            totalAbsentDays: 3,
            attendancePercentage: 90,
            attendanceMarks: 90,
            attendanceMaxMarks: 100,
            enteredPeriodsCount: 1,
            totalPeriodsCount: 1,
            hasMissingEntries: false,
            breakdown: [],
          },
          exam: {
            examObtained: 0,
            examMaxMarks: 200,
            configuredExamMaxMarks: 200,
            examPercentage: 0,
            hasMaxMarksMismatch: false,
            enteredSubjectsCount: 0,
            totalSubjectsCount: 0,
            hasMissingMarks: true,
            breakdown: [],
          },
          fee: {
            totalApplicableFee: 0,
            totalPaid: 0,
            totalWaived: 0,
            outstandingFee: 0,
            status: 'CLEARED',
            paymentCount: 0,
          },
          grandTotal: 90,
          grandMaxMarks: 300,
          percentage: 30,
          grade: 'F',
          gradeRemarks: '',
          isComplete: false,
          isPass: false,
          isRankingEligible: false,
          ineligibilityReason: null,
          officialRank: null,
        },
      ],
      examResults: [savedOldExam],
      session,
      settings: db.settings,
    });

    expect(hydratedResult.exam.breakdown.map((b) => [b.subjectName, b.obtainedMarks, b.maxMarks])).toEqual([
      ['Adayegi', 28, 30],
      ['Rawanee', 22, 25],
      ['Makharij', 23, 25],
      ['Lehja', 18, 20],
      ['Deeniyaat', 88, 100],
    ]);

    // Dynamic CSV export uses active customized template labels & extra columns cleanly
    const customTpl = resolveEffectiveExamTemplate({
      firstAssessmentLabel: 'Oral Check',
      firstAssessmentTotalLabel: 'Oral Subtotal',
      secondAssessmentLabel: 'Written Exam',
      quranFields: DEFAULT_QURAN_FIELDS,
      deeniyaatFields: [
        { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat', label: 'Deeniyat', maxMarks: 70, order: 0 },
        { id: 'df-aqeedah', key: 'aqeedah', group: 'deeniyaat', label: 'Aqeedah', maxMarks: 30, order: 1 },
      ],
      attendanceLabel: 'Hazri',
      attendanceMaxMarks: 100,
      updatedAt: '2026-12-30T00:00:00Z',
    });
    const csv = buildDynamicResultsTableExport([hydratedResult], customTpl);
    expect(csv.headers).toContain('Oral Check — Adayigi (/50)');
    expect(csv.headers).toContain('Oral Check — Tajweed & Qawaid (/20)');
    expect(csv.headers).toContain('Oral Subtotal (/100)');
    expect(csv.headers).toContain('Written Exam — Deeniyat (/70)');
    expect(csv.headers).toContain('Written Exam — Aqeedah (/30)');
    expect(csv.headers).toContain('Hazri (/100)');

    // Legacy bucket mapper handles both old and new field naming
    expect(matchLegacyBucketKind(DEFAULT_QURAN_FIELDS[0])).toBe('adayegi');
    expect(matchLegacyBucketKind(DEFAULT_QURAN_FIELDS[1])).toBe('rawanee');
    expect(matchLegacyBucketKind(DEFAULT_QURAN_FIELDS[2])).toBe('lehja');
  });
});

describe('Ikhlas Riyaz Saved Exam Sync Regression (StudentProfile -> ResultsPage)', () => {
  it('renders Draft exam real marks (182.39/300, 60.80%) instead of 0/0, unranked while Draft, ranked when Published', () => {
    const draftRecord = {
      id: 'er-ikhlas-1',
      sessionId: 'sess-1',
      studentId: 'st-ikhlas',
      examDate: '2026-12-24',
      examStatus: 'draft' as const,
      quranObtained: 79,
      quranMax: 100,
      deeniyaatObtained: 55,
      deeniyaatMax: 100,
      attendanceObtained: 48.39,
      attendanceMax: 100,
      attendancePresentDays: 15,
      attendanceWorkingDays: 31,
      attendanceSundaysCount: 4,
      grandObtained: 182.39,
      grandMax: 300,
      percentage: 60.8,
    };

    const draftRow = resolveStudentExamRow({
      studentId: 'st-ikhlas',
      sessionId: 'sess-1',
      examResults: [draftRecord],
      feeStatus: 'CLEARED',
    });

    expect(draftRow.hasSavedExam).toBe(true);
    expect(draftRow.examObtained).toBe(134); // 79 + 55
    expect(draftRow.examMax).toBe(200);
    expect(draftRow.attendanceObtained).toBe(48.39);
    expect(draftRow.grandObtained).toBe(182.39);
    expect(draftRow.percentage).toBe(60.8);
    expect(draftRow.examStatus).toBe('draft');
    expect(draftRow.isRankingEligible).toBe(false); // Draft cannot be officially ranked!
    expect(draftRow.attendanceDaysLabel).toBe('15/31 incl. 4 Sun');

    const publishedRow = resolveStudentExamRow({
      studentId: 'st-ikhlas',
      sessionId: 'sess-1',
      examResults: [{ ...draftRecord, examStatus: 'published' }],
      feeStatus: 'CLEARED',
    });
    expect(publishedRow.examStatus).toBe('published');
    expect(publishedRow.isRankingEligible).toBe(true);
  });

  it('syncs StudentResultPage, ResultsPage, MeritListPage & ReportsPage on 209.00/300 (69.67%, B, 1st, Pass) and Draft Withheld', () => {
    const db = createInitialDatabase();
    const session = db.sessions[0];
    const settings = db.settings;

    const legacyEmptyResult: ComputedStudentResult = {
      student: {
        id: '4c9180d7-53ca-4895-b6cf-d059c0f25401',
        studentCode: 'ASWJ-2026-0001',
        rollNumber: '1',
        fullName: 'Ikhlas Riyaz',
        fatherName: 'Riyaz Ahmad Bhat',
        classId: db.classes[0].id,
        sessionId: session.id,
        admissionDate: '2026-01-01',
        quranProgress: '',
        status: 'active',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      className: 'Class 2 - Nazra',
      attendance: {
        totalWorkingDays: 105,
        totalPresentDays: 0,
        totalAbsentDays: 0,
        attendancePercentage: 0,
        attendanceMarks: 0,
        attendanceMaxMarks: 100,
        enteredPeriodsCount: 0,
        totalPeriodsCount: 4,
        hasMissingEntries: true,
        breakdown: [],
      },
      exam: {
        examObtained: 0,
        examMaxMarks: 0,
        configuredExamMaxMarks: 0,
        examPercentage: 0,
        hasMaxMarksMismatch: false,
        enteredSubjectsCount: 0,
        totalSubjectsCount: 0,
        hasMissingMarks: true,
        breakdown: [],
      },
      fee: {
        totalApplicableFee: 200,
        totalPaid: 200,
        totalWaived: 0,
        outstandingFee: 0,
        status: 'CLEARED',
        paymentCount: 1,
      },
      grandTotal: 0,
      grandMaxMarks: 300,
      percentage: 0,
      grade: 'F',
      gradeRemarks: 'Fail',
      isComplete: false,
      isPass: false,
      isRankingEligible: false,
      ineligibilityReason: 'Incomplete examination marks or attendance entries.',
      officialRank: null,
    };

    const savedExam: SavedExamResultRecord = {
      id: 'exam-ikhlas-209',
      sessionId: session.id,
      classId: db.classes[0].id,
      studentId: legacyEmptyResult.student.id,
      examType: 'monthly',
      examDate: '2026-12-24',
      examStatus: 'published',
      periodFromDate: '2026-10-01',
      periodTillDate: '2026-12-31',
      quranAdayegi: 44,
      quranRawanee: 23,
      quranLehja: 12,
      quranObtained: 79,
      quranMax: 100,
      deeniyaatObtained: 55,
      deeniyaatMax: 100,
      attendanceObtained: 75,
      attendanceMax: 100,
      attendancePresentDays: 69,
      attendanceWorkingDays: 92,
      attendanceSundaysCount: 13,
      attendanceMonths: [
        { monthKey: '2026-10', workingDays: 31, presentDays: 23 },
        { monthKey: '2026-11', workingDays: 30, presentDays: 23 },
        { monthKey: '2026-12', workingDays: 31, presentDays: 23 },
      ],
      grandObtained: 209,
      grandMax: 300,
      percentage: 69.67,
      quranSyllabusCovered: 'Para 2 Ruku 1-5',
      deeniyaatSyllabusCovered: 'Wudu & Kalmas',
      updatedAt: '2026-12-24T12:00:00Z',
    };

    const [published] = applySavedExamResultsToClassResults({
      baseResults: [legacyEmptyResult],
      examResults: [savedExam],
      session,
      settings,
    });

    expect(published.exam.examObtained).toBe(134);
    expect(published.exam.examMaxMarks).toBe(200);
    expect(published.exam.breakdown.length).toBe(4);
    expect(published.attendance.attendanceMarks).toBe(75);
    expect(published.attendance.attendanceMaxMarks).toBe(100);
    expect(published.attendance.hasMissingEntries).toBe(false);
    expect(published.attendance.breakdown).toHaveLength(3);
    expect(published.attendance.totalWorkingDays).toBe(92);
    expect(published.attendance.totalPresentDays).toBe(69);
    expect(published.grandTotal).toBe(209);
    expect(published.grandMaxMarks).toBe(300);
    expect(published.percentage).toBe(69.67);
    expect(published.grade).toBe('B');
    expect(published.isComplete).toBe(true);
    expect(published.isPass).toBe(true);
    expect(published.isRankingEligible).toBe(true);
    expect(published.officialRank).toBe(1);
    expect(published.ineligibilityReason).toBeNull();
    expect(published.savedExam?.quranSyllabusCovered).toBe('Para 2 Ruku 1-5');

    // Draft case: real marks visible, rank withheld, amber draft message (NOT 0/300 or F)
    const [draft] = applySavedExamResultsToClassResults({
      baseResults: [legacyEmptyResult],
      examResults: [{ ...savedExam, examStatus: 'draft' }],
      session,
      settings,
    });

    expect(draft.grandTotal).toBe(209);
    expect(draft.percentage).toBe(69.67);
    expect(draft.grade).toBe('B');
    expect(draft.isComplete).toBe(true);
    expect(draft.isRankingEligible).toBe(false);
    expect(draft.officialRank).toBeNull();
    expect(draft.ineligibilityReason).toContain('Draft exam');
  });
});

describe('Natural Class Sorting & Archived Status Helpers', () => {
  it('sorts classes numerically (1 -> 2 -> 3 -> 4 -> 10 -> Hifz) without mutating input', () => {
    const input = [
      { id: 'c4', name: 'Class 4', code: 'CLS-4' },
      { id: 'ch', name: 'Hifz', code: 'HIFZ' },
      { id: 'c10', name: 'Class 10', code: 'CLS-10' },
      { id: 'c3', name: 'class 3rd', code: 'CLS-3' },
      { id: 'c1', name: 'Class 1 - Qaida', code: 'CLS-1' },
      { id: 'c2', name: 'Class 2 - Nazra', code: 'CLS-2' },
    ];
    const snapshot = [...input];

    const sorted = sortClassesNaturally(input, 'natural');
    expect(sorted.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c10', 'ch']);
    // Original array untouched
    expect(input).toEqual(snapshot);

    // Code mode
    const byCode = sortClassesNaturally(input, 'code_asc');
    expect(byCode[0].code).toBe('CLS-1');
    expect(byCode[1].code).toBe('CLS-2');

    // Students desc mode
    const byStudents = sortClassesNaturally(input, 'students_desc', {
      c2: 12,
      c4: 5,
    });
    expect(byStudents[0].id).toBe('c2');
    expect(byStudents[1].id).toBe('c4');
  });

  it('detects archived status across isArchived, status, and isActive flags', () => {
    expect(isClassArchived({ isArchived: true })).toBe(true);
    expect(isClassArchived({ status: 'archived' })).toBe(true);
    expect(isClassArchived({ isActive: false })).toBe(true);
    expect(isClassArchived({ isArchived: false, status: 'active', isActive: true })).toBe(false);
    expect(isClassArchived(undefined)).toBe(false);
  });

  it('guards linked students (active + archived), exams, subjects, and transfer history before class delete & persists archive/removal across re-hydration', () => {
    const db = createInitialDatabase();
    const clsId = db.classes[0].id;

    // 1. Guard detects archived student + historical exam even when active student count is 0
    const blocked = getClassDeleteGuard({
      classId: clsId,
      students: [
        { id: 's-arch', classId: clsId, status: 'archived', archived: true },
      ],
      examResults: [{ classId: clsId }],
      subjects: [],
      examinationGroups: [],
      classHistory: [{ fromClassId: clsId, toClassId: db.classes[1].id }],
    });
    expect(blocked.canHardDelete).toBe(false);
    expect(blocked.activeStudentCount).toBe(0);
    expect(blocked.archivedStudentCount).toBe(1);
    expect(blocked.totalStudentCount).toBe(1);
    expect(blocked.examResultCount).toBe(1);
    expect(blocked.classHistoryCount).toBe(1);
    expect(blocked.reason).toContain('archived/inactive student');

    // 2. Empty class unlocks hard delete & stays gone after JSON re-hydration
    const emptyAllowed = getClassDeleteGuard({
      classId: 'cls-empty',
      students: [],
      examResults: [],
      subjects: [],
      examinationGroups: [],
      classHistory: [],
    });
    expect(emptyAllowed.canHardDelete).toBe(true);

    // Simulate permanent class removal + archiving another class and verifying re-hydration
    const updatedDb = {
      ...db,
      classes: db.classes
        .filter((c) => c.id !== db.classes[2].id)
        .map((c) => (c.id === clsId ? { ...c, isArchived: true } : c)),
    };
    const bundle = buildBackupBundle(updatedDb);
    const rehydrated = validateBackupJson(JSON.stringify(bundle));
    expect(rehydrated.ok).toBe(true);
    const loadedClasses = rehydrated.bundle!.data.classes;
    expect(loadedClasses.some((c) => c.id === db.classes[2].id)).toBe(false);
    expect(loadedClasses.filter((c) => !isClassArchived(c)).some((c) => c.id === clsId)).toBe(false);
  });
});

describe('Easy Session Deletion, Detach ("No Session") & Active Fallback (017)', () => {
  it('computes full delete impact (active, archived, exams, payments, waivers) scoped to the same Maktab', () => {
    const db = createInitialDatabase();
    const s1 = {
      ...db.sessions[0],
      id: 'sess-lone-1',
      maktabId: 'm1',
      name: '2026-2027 Term 1',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      isCurrent: true,
      status: 'active' as const,
    };
    const s2 = {
      ...s1,
      id: 'sess-lone-2',
      name: '2027-2028 Term 1',
      startDate: '2027-04-01',
      endDate: '2028-03-31',
      isCurrent: false,
      status: 'upcoming' as const,
    };
    const sArchived = {
      ...s1,
      id: 'sess-lone-arch',
      name: '2025 Archived',
      startDate: '2025-04-01',
      isCurrent: false,
      status: 'archived' as const,
    };
    const sOtherMaktab = {
      ...s1,
      id: 'sess-bilal-1',
      maktabId: 'm2',
      name: 'Bilal Session',
      isCurrent: true,
    };
    const makeStu = (id: string, status: 'active' | 'archived'): Student => ({
      id,
      maktabId: 'm1',
      studentCode: `CODE-${id}`,
      rollNumber: id === 'st-1' ? '1' : '2',
      fullName: id,
      fatherName: 'Father',
      classId: db.classes[0].id,
      sessionId: 'sess-lone-1',
      admissionDate: '2026-09-01',
      quranProgress: '',
      status,
      archived: status === 'archived',
      createdAt: '',
      updatedAt: '',
    });
    const stActive = makeStu('st-1', 'active');
    const stArch = makeStu('st-2', 'archived');

    const impact = getSessionDeleteImpact({
      session: s1,
      sessions: [s1, s2, sArchived, sOtherMaktab],
      students: [stActive, stArch],
      attendancePeriods: [{ sessionId: 'sess-lone-1' }],
      attendanceRecords: [],
      subjects: [],
      examResults: [{ id: 'er-1', studentId: 'st-1', classId: db.classes[0].id, sessionId: 'sess-lone-1', examType: 'monthly', examDate: '2026-12-20', examStatus: 'draft', quranAdayegi: 40, quranRawanee: 20, quranLehja: 15, quranObtained: 75, quranMax: 100, deeniyaatObtained: 80, deeniyaatMax: 100, attendanceObtained: 85, attendanceMax: 100, grandObtained: 240, grandMax: 300, percentage: 80, quranSyllabusCovered: '', deeniyaatSyllabusCovered: '', updatedAt: '' }],
      feePayments: [{ id: 'fp-1', feeAccountId: 'fa-1', sessionId: 'sess-lone-1', studentId: 'st-1', receiptNumber: 'R1', amount: 200, paymentDate: '2026-12-01', paymentMethod: 'cash', entryType: 'payment', createdAt: '' }],
      feeWaivers: [],
    });

    expect(impact.activeStudentCount).toBe(1);
    expect(impact.archivedStudentCount).toBe(1);
    expect(impact.totalStudentCount).toBe(2);
    expect(impact.examResultCount).toBe(1);
    expect(impact.paymentCount).toBe(1);
    expect(impact.periodCount).toBe(1);
    expect(impact.replacementSessions.map((s) => s.id)).toEqual(['sess-lone-2']);
    expect(impact.nextFallbackActiveSession?.id).toBe('sess-lone-2');

    // Detached student has isStudentWithoutSession=true and clean label
    const detached = { ...stActive, sessionId: null };
    expect(isStudentWithoutSession(detached, [s2])).toBe(true);
    expect(isStudentWithoutSession(stActive, [s2])).toBe(true);
    expect(isStudentWithoutSession({ ...stActive, sessionId: 'sess-lone-2' }, [s2])).toBe(false);
    expect(getSessionDisplayLabel(null, [s2])).toBe('No Session');
    expect(getSessionDisplayLabel('missing-id', [s2], 'کوئی سیشن نہیں')).toBe('کوئی سیشن نہیں');
    expect(getSessionDisplayLabel('sess-lone-2', [s2])).toBe('2027-2028 Term 1');
  });

  it('promotes same-Maktab fallback session when deleting active, or settles to null (No Active Session) when 0 remain', () => {
    const db = createInitialDatabase();
    const base = db.sessions[0];
    const activeLone = { ...base, id: 'lone-a', maktabId: 'm1', startDate: '2026-04-01', isCurrent: true, status: 'active' as const };
    const fallbackOld = { ...base, id: 'lone-b', maktabId: 'm1', startDate: '2025-04-01', isCurrent: false, status: 'upcoming' as const };
    const fallbackNew = { ...base, id: 'lone-c', maktabId: 'm1', startDate: '2027-04-01', isCurrent: false, status: 'upcoming' as const };
    const otherMaktab = { ...base, id: 'bilal-a', maktabId: 'm2', startDate: '2028-04-01', isCurrent: true, status: 'active' as const };

    // Preferred target session wins
    expect(
      resolveNextActiveSessionAfterDelete({
        deletedSession: activeLone,
        sessions: [activeLone, fallbackOld, fallbackNew, otherMaktab],
        preferredTargetSessionId: 'lone-b',
      })?.id
    ).toBe('lone-b');

    // Otherwise newest non-archived in same Maktab wins
    expect(
      resolveNextActiveSessionAfterDelete({
        deletedSession: activeLone,
        sessions: [activeLone, fallbackOld, fallbackNew, otherMaktab],
      })?.id
    ).toBe('lone-c');

    // Zero remaining sessions in m1 returns null (never leaks m2's session!)
    expect(
      resolveNextActiveSessionAfterDelete({
        deletedSession: activeLone,
        sessions: [activeLone, otherMaktab],
      })
    ).toBeNull();
  });
});

describe('Add Student Class Selection Fidelity & Guardrails', () => {
  it('never silently defaults to classes[0] (1st & 2nd class), preserves selected 3rd class UUID, computes next free roll, and rejects invalid classId', () => {
    const firstClass = {
      id: 'cls-1st-2nd-uuid',
      maktabId: 'mkt-1',
      name: '1st and 2nd class-Deeniyat 1st and 2nd',
      code: 'CLS-1',
      description: '',
      defaultFee: 200,
      displayOrder: 1,
      isArchived: false,
      createdAt: '',
      updatedAt: '',
    };
    const thirdClass = {
      ...firstClass,
      id: 'cls-3rd-uuid',
      name: '3rd class-Deeniyaat 3rd',
      code: 'CLS-3',
      defaultFee: 250,
      displayOrder: 2,
    };
    const archivedClass = {
      ...firstClass,
      id: 'cls-arch-uuid',
      name: 'Archived Class',
      code: 'CLS-9',
      isArchived: true,
    };
    const otherMaktabClass = {
      ...thirdClass,
      id: 'cls-other-mkt-uuid',
      maktabId: 'mkt-2',
    };

    const sorted = sortClassesNaturally([thirdClass, firstClass]);
    expect(sorted[0].id).toBe(firstClass.id);
    expect(sorted[1].id).toBe(thirdClass.id);

    // 1. When classFilter is 'all', initial selection is '' (never silently classes[0])
    expect(resolveAddStudentInitialClass({ classFilter: 'all', scopedClasses: sorted })).toBe('');
    // When filtered to 3rd class UUID, preserves exact 3rd class UUID
    expect(resolveAddStudentInitialClass({ classFilter: thirdClass.id, scopedClasses: sorted })).toBe(
      thirdClass.id
    );

    // 2. Suggests next free active roll #2 in 3rd class (ignores archived roll #2!)
    const activeRoll1InThird: Student = {
      id: 'stu-3-1',
      maktabId: 'mkt-1',
      studentCode: 'ASWJ-1',
      rollNumber: '1',
      fullName: 'Existing 3rd Class Student',
      fatherName: 'Father',
      classId: thirdClass.id,
      sessionId: 'sess-1',
      admissionDate: '2026-09-01',
      quranProgress: '',
      status: 'active',
      createdAt: '',
      updatedAt: '',
    };
    const archivedRoll2InThird: Student = {
      ...activeRoll1InThird,
      id: 'stu-3-arch',
      studentCode: 'ASWJ-2',
      rollNumber: '2',
      status: 'archived',
      archived: true,
    };
    expect(
      suggestNextFreeRollForClass({
        classId: thirdClass.id,
        sessionId: 'sess-1',
        maktabId: 'mkt-1',
        students: [activeRoll1InThird, archivedRoll2InThird],
      })
    ).toBe('2');

    // 3. Validate chosen class UUID strictly — blocks '', archived, unknown, non-UUID, and cross-Maktab
    const validThird = validateEnrollClassSelection({
      classId: thirdClass.id,
      targetMaktabId: 'mkt-1',
      classes: [firstClass, thirdClass, archivedClass, otherMaktabClass],
    });
    expect(validThird.ok).toBe(true);
    if (validThird.ok) expect(validThird.targetClass.id).toBe(thirdClass.id);

    expect(
      validateEnrollClassSelection({
        classId: '',
        targetMaktabId: 'mkt-1',
        classes: sorted,
      }).ok
    ).toBe(false);
    expect(
      validateEnrollClassSelection({
        classId: archivedClass.id,
        targetMaktabId: 'mkt-1',
        classes: [firstClass, thirdClass, archivedClass],
      }).ok
    ).toBe(false);
    expect(
      validateEnrollClassSelection({
        classId: otherMaktabClass.id,
        targetMaktabId: 'mkt-1',
        classes: [firstClass, thirdClass, otherMaktabClass],
      }).ok
    ).toBe(false);

    // 4. getStudentDeleteGuard also counts feeWaivers cleanly
    const waiverGuard = getStudentDeleteGuard({
      studentId: 'stu-w',
      feePayments: [],
      feeWaivers: [{ studentId: 'stu-w' }],
      examResults: [],
      studentMarks: [],
      attendanceRecords: [],
    });
    expect(waiverGuard.canHardDelete).toBe(false);
    expect(waiverGuard.feeWaiverCount).toBe(1);
  });

  it('standardizes canonical exam basis aliases (monthly / semester / annual) and plain Roll No formatting', () => {
    expect(normalizeExamBasis('monthly')).toBe('monthly');
    expect(normalizeExamBasis('semester')).toBe('six_month');
    expect(normalizeExamBasis('six_month')).toBe('six_month');
    expect(normalizeExamBasis('Half-Yearly')).toBe('six_month');
    expect(normalizeExamBasis('annual')).toBe('yearly');
    expect(normalizeExamBasis('yearly')).toBe('yearly');

    expect(formatExamCardTitle('monthly')).toBe('Monthly Marks Card');
    expect(formatExamCardTitle('semester')).toBe('Semester Marks Card');
    expect(formatExamCardTitle('six_month')).toBe('Semester Marks Card');
    expect(formatExamCardTitle('annual')).toBe('Annual Marks Card');
    expect(formatExamCardTitle('yearly')).toBe('Annual Marks Card');

    expect(formatExamBasisLabel('six_month')).toBe('Semester / Six-Month Exam');
    expect(formatExamBasisLabel('yearly')).toBe('Annual / Yearly Exam');
    expect(formatExamShortLabel('six_month')).toBe('Semester');
    expect(formatExamShortLabel('yearly')).toBe('Annual');

    // Legacy '1st Assess. Total' label normalizes cleanly to 'First Assessment Total' without altering custom names
    expect(
      resolveEffectiveExamTemplate({
        firstAssessmentTotalLabel: '1st Assess. Total',
        quranFields: DEFAULT_QURAN_FIELDS,
        deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
        attendanceLabel: 'Attendance',
        attendanceMaxMarks: 100,
        updatedAt: '2026-12-30T00:00:00Z',
      }).firstAssessmentTotalLabel
    ).toBe('First Assessment Total');
    expect(
      resolveEffectiveExamTemplate({
        firstAssessmentTotalLabel: 'Custom Subtotal',
        quranFields: DEFAULT_QURAN_FIELDS,
        deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
        attendanceLabel: 'Attendance',
        attendanceMaxMarks: 100,
        updatedAt: '2026-12-30T00:00:00Z',
      }).firstAssessmentTotalLabel
    ).toBe('Custom Subtotal');

    expect(formatRollNoPlain('#1')).toBe('1');
    expect(formatRollNoPlain('  # 12 ')).toBe('12');
    expect(formatRollNoPlain('')).toBe('—');
  });

  it('calculates decimal multi-month attendance (28.5/30) and exam totals cleanly with zero floating-point drift', () => {
    const decAtt = calculateMultiMonthAttendance([
      { monthKey: '2026-10', workingDays: 0.1, presentDays: 0.1 },
      { monthKey: '2026-11', workingDays: 30, presentDays: 28.5 },
      { monthKey: '2026-12', workingDays: 0.2, presentDays: 0.2 },
    ]);
    expect(decAtt.errors).toHaveLength(0);
    expect(decAtt.totalWorkingDays).toBe(30.3);
    expect(decAtt.totalPresentDays).toBe(28.8);

    const exactAtt = calculateMultiMonthAttendance([
      { monthKey: '2026-11', workingDays: 30, presentDays: 28.5 },
    ]);
    expect(exactAtt.errors).toHaveLength(0);
    expect(exactAtt.totalWorkingDays).toBe(30);
    expect(exactAtt.totalPresentDays).toBe(28.5);
    expect(exactAtt.attendanceMarks).toBe(95);

    const nanRejected = calculateMultiMonthAttendance([
      { monthKey: '2026-11', workingDays: 30, presentDays: Number.NaN },
    ]);
    expect(nanRejected.errors.length).toBeGreaterThan(0);

    const db = createInitialDatabase();
    const session = db.sessions[0];
    const baseEmpty: ComputedStudentResult = {
      student: {
        id: 'st-dec-1',
        studentCode: 'ASWJ-2026-0099',
        rollNumber: '9',
        fullName: 'Decimal Attendance Student',
        fatherName: 'Test Parent',
        classId: db.classes[0].id,
        sessionId: session.id,
        admissionDate: '2026-01-01',
        quranProgress: '',
        status: 'active',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      className: 'Class 2 - Nazra',
      attendance: {
        totalWorkingDays: 0,
        totalPresentDays: 0,
        totalAbsentDays: 0,
        attendancePercentage: 0,
        attendanceMarks: 0,
        attendanceMaxMarks: 100,
        enteredPeriodsCount: 0,
        totalPeriodsCount: 1,
        hasMissingEntries: true,
        breakdown: [],
      },
      exam: {
        examObtained: 0,
        examMaxMarks: 200,
        configuredExamMaxMarks: 200,
        examPercentage: 0,
        hasMaxMarksMismatch: false,
        enteredSubjectsCount: 0,
        totalSubjectsCount: 0,
        hasMissingMarks: true,
        breakdown: [],
      },
      fee: {
        totalApplicableFee: 200,
        totalPaid: 200,
        totalWaived: 0,
        outstandingFee: 0,
        status: 'CLEARED',
        paymentCount: 1,
      },
      grandTotal: 0,
      grandMaxMarks: 300,
      percentage: 0,
      grade: 'F',
      gradeRemarks: 'Fail',
      isComplete: false,
      isPass: false,
      isRankingEligible: false,
      ineligibilityReason: null,
      officialRank: null,
    };

    const [overlaid] = applySavedExamResultsToClassResults({
      baseResults: [baseEmpty],
      examResults: [
        {
          id: 'er-dec-1',
          sessionId: session.id,
          classId: db.classes[0].id,
          studentId: 'st-dec-1',
          examType: 'monthly',
          examDate: '2026-12-30',
          examStatus: 'published',
          quranAdayegi: 45,
          quranRawanee: 27,
          quranLehja: 18,
          quranObtained: 90,
          quranMax: 100,
          deeniyaatObtained: 85,
          deeniyaatMax: 100,
          attendanceObtained: exactAtt.attendanceMarks,
          attendanceMax: 100,
          attendancePresentDays: exactAtt.totalPresentDays,
          attendanceWorkingDays: exactAtt.totalWorkingDays,
          attendanceSundaysCount: exactAtt.totalSundays,
          attendanceMonths: [{ monthKey: '2026-11', workingDays: 30, presentDays: 28.5 }],
          grandObtained: 270,
          grandMax: 300,
          percentage: 90,
          updatedAt: '2026-12-30T10:00:00Z',
        },
      ],
      session,
      settings: db.settings,
    });

    expect(overlaid.attendance.totalWorkingDays).toBe(30);
    expect(overlaid.attendance.totalPresentDays).toBe(28.5);
    expect(overlaid.attendance.totalAbsentDays).toBe(1.5);
    expect(overlaid.attendance.attendanceMarks).toBe(95);
    expect(overlaid.grandTotal).toBe(270);
    expect(overlaid.percentage).toBe(90);
  });
});
