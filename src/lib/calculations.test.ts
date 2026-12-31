import { describe, expect, it } from 'vitest';
import {
  calculateAttendanceSummary,
  calculateClassResults,
  calculateExamSummary,
  calculateFeeSummary,
  calculateMonthWorkingDays,
  getCalendarDaysInMonth,
  isActiveRosterStudent,
  isArchivedStudent,
  round2,
  validateAttendanceCounts,
  validateObtainedMarks,
  validatePresentDays,
} from './calculations';
import { formatNumber, handleDecimalFocus, normalizeDecimalInput } from './utils';
import type {
  AcademicSession,
  ApplicationSettings,
  AttendancePeriod,
  AttendanceRecord,
  FeeAccount,
  FeePayment,
  FeeWaiver,
  Holiday,
  MaktabClass,
  Student,
  StudentMark,
  Subject,
} from '@/types/database';

const now = '2026-12-01T00:00:00Z';

const baseSettings: ApplicationSettings = {
  id: 'set-1',
  organizationName: 'Ahlus Sunnah Wal Jamat',
  appName: 'Maktab Management & Result Portal',
  address: '',
  contactPhone: '',
  contactEmail: '',
  timezone: 'Asia/Kolkata',
  defaultExamMaxMarks: 200,
  defaultAttendanceMaxMarks: 100,
  defaultPassingPercentage: 33,
  defaultWeeklyOffDays: [0],
  rankingTieStrategy: 'competition',
  rankingBasis: 'grand_total',
  gradeBoundaries: [
    { grade: 'A+', minPercentage: 90, remarks: 'Outstanding' },
    { grade: 'A', minPercentage: 80, remarks: 'Excellent' },
    { grade: 'B+', minPercentage: 70, remarks: 'Very Good' },
    { grade: 'B', minPercentage: 60, remarks: 'Good' },
    { grade: 'C', minPercentage: 50, remarks: 'Satisfactory' },
    { grade: 'D', minPercentage: 33, remarks: 'Pass' },
    { grade: 'F', minPercentage: 0, remarks: 'Needs Improvement' },
  ],
  updatedAt: now,
};

const baseSession: AcademicSession = {
  id: 'sess-1',
  name: '2026-2027 Term 1',
  startDate: '2026-09-01',
  endDate: '2026-12-31',
  examMaxMarks: 200,
  attendanceMaxMarks: 100,
  passingPercentage: 33,
  defaultAnnualFee: 1500,
  status: 'active',
  isCurrent: true,
  resultsPublished: false,
  createdAt: now,
  updatedAt: now,
};

const classA: MaktabClass = {
  id: 'cls-a',
  name: 'Class 1 - Qaida',
  code: 'CLS-1',
  description: '',
  defaultFee: 1500,
  displayOrder: 1,
  isArchived: false,
  createdAt: now,
  updatedAt: now,
};

const classB: MaktabClass = {
  id: 'cls-b',
  name: 'Class 2 - Nazra',
  code: 'CLS-2',
  description: '',
  defaultFee: 1500,
  displayOrder: 2,
  isArchived: false,
  createdAt: now,
  updatedAt: now,
};

function makeStudent(id: string, roll: string, name: string, classId = 'cls-a'): Student {
  return {
    id,
    studentCode: `ASWJ-2026-${roll.padStart(4, '0')}`,
    rollNumber: roll,
    fullName: name,
    fatherName: 'Father',
    classId,
    sessionId: 'sess-1',
    admissionDate: '2026-09-01',
    quranProgress: 'Para 1',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
}

describe('Attendance Calculations', () => {
  it('handles 30-day, 31-day, non-leap Feb, and leap-year Feb', () => {
    expect(getCalendarDaysInMonth(2026, 9)).toBe(30);
    expect(getCalendarDaysInMonth(2026, 10)).toBe(31);
    expect(getCalendarDaysInMonth(2026, 2)).toBe(28);
    expect(getCalendarDaysInMonth(2028, 2)).toBe(29);
  });

  it('excludes weekly offs and holidays without double-counting holidays on weekly off', () => {
    const holidays: Holiday[] = [
      { id: 'h1', sessionId: 'sess-1', holidayDate: '2026-09-06', name: 'Sunday Holiday', createdAt: now }, // Sunday!
      { id: 'h2', sessionId: 'sess-1', holidayDate: '2026-09-15', name: 'Weekday Holiday', createdAt: now }, // Tuesday
    ];
    const calc = calculateMonthWorkingDays(2026, 9, [0], holidays, null);
    expect(calc.calendarDays).toBe(30);
    expect(calc.weeklyOffCount).toBe(4); // Sundays in Sep 2026: 6, 13, 20, 27
    expect(calc.holidayCount).toBe(1); // Only Tue 15th counted, Sun 6th not double-counted
    expect(calc.calculatedWorkingDays).toBe(25);
  });

  it('supports manual working day override', () => {
    const calc = calculateMonthWorkingDays(2026, 9, [0], [], 22);
    expect(calc.effectiveWorkingDays).toBe(22);
  });

  it('matches exact 4-month attendance example (98/104 = 94.23)', () => {
    const periods: AttendancePeriod[] = [
      { id: 'p1', sessionId: 'sess-1', label: 'M1', year: 2026, month: 9, calendarDays: 30, weeklyOffDays: [0], weeklyOffCount: 4, holidayCount: 0, calculatedWorkingDays: 26, manualWorkingDays: null, displayOrder: 1, createdAt: now, updatedAt: now },
      { id: 'p2', sessionId: 'sess-1', label: 'M2', year: 2026, month: 10, calendarDays: 31, weeklyOffDays: [0], weeklyOffCount: 4, holidayCount: 2, calculatedWorkingDays: 25, manualWorkingDays: null, displayOrder: 2, createdAt: now, updatedAt: now },
      { id: 'p3', sessionId: 'sess-1', label: 'M3', year: 2026, month: 11, calendarDays: 30, weeklyOffDays: [0], weeklyOffCount: 3, holidayCount: 0, calculatedWorkingDays: 27, manualWorkingDays: null, displayOrder: 3, createdAt: now, updatedAt: now },
      { id: 'p4', sessionId: 'sess-1', label: 'M4', year: 2026, month: 12, calendarDays: 31, weeklyOffDays: [0], weeklyOffCount: 4, holidayCount: 1, calculatedWorkingDays: 26, manualWorkingDays: null, displayOrder: 4, createdAt: now, updatedAt: now },
    ];
    const records: AttendanceRecord[] = [
      { id: 'r1', sessionId: 'sess-1', attendancePeriodId: 'p1', studentId: 's1', presentDays: 25, updatedAt: now },
      { id: 'r2', sessionId: 'sess-1', attendancePeriodId: 'p2', studentId: 's1', presentDays: 23, updatedAt: now },
      { id: 'r3', sessionId: 'sess-1', attendancePeriodId: 'p3', studentId: 's1', presentDays: 26, updatedAt: now },
      { id: 'r4', sessionId: 'sess-1', attendancePeriodId: 'p4', studentId: 's1', presentDays: 24, updatedAt: now },
    ];
    const summary = calculateAttendanceSummary('s1', periods, records, 100);
    expect(summary.totalWorkingDays).toBe(104);
    expect(summary.totalPresentDays).toBe(98);
    expect(summary.totalAbsentDays).toBe(6);
    expect(summary.attendanceMarks).toBe(94.23);
    expect(summary.hasMissingEntries).toBe(false);
  });

  it('prevents division by zero when working days are 0', () => {
    const periods: AttendancePeriod[] = [
      { id: 'p1', sessionId: 'sess-1', label: 'M1', year: 2026, month: 9, calendarDays: 30, weeklyOffDays: [0], weeklyOffCount: 4, holidayCount: 0, calculatedWorkingDays: 0, manualWorkingDays: 0, displayOrder: 1, createdAt: now, updatedAt: now },
    ];
    const summary = calculateAttendanceSummary('s1', periods, [], 100);
    expect(summary.attendanceMarks).toBe(0);
    expect(summary.attendancePercentage).toBe(0);
  });

  it('validates present days against working days and negative numbers', () => {
    expect(validatePresentDays(-1, 25)).toBeTruthy();
    expect(validatePresentDays(26, 25)).toBeTruthy();
    expect(validatePresentDays(25, 25)).toBeNull();
    expect(validatePresentDays(null, 25)).toBeNull();
  });
});

describe('Examination Calculations', () => {
  const subjects: Subject[] = [
    { id: 'sub1', sessionId: 'sess-1', name: 'Zabani', maxMarks: 50, displayOrder: 1, isActive: true, createdAt: now, updatedAt: now },
    { id: 'sub2', sessionId: 'sess-1', name: 'Rawani', maxMarks: 30, displayOrder: 2, isActive: true, createdAt: now, updatedAt: now },
    { id: 'sub3', sessionId: 'sess-1', name: 'Tajweed', maxMarks: 20, displayOrder: 3, isActive: true, createdAt: now, updatedAt: now },
    { id: 'sub4', sessionId: 'sess-1', name: 'Second Assessment', maxMarks: 100, displayOrder: 4, isActive: true, createdAt: now, updatedAt: now },
  ];

  it('detects missing marks and calculates exact exam totals', () => {
    const marks: StudentMark[] = [
      { id: 'm1', sessionId: 'sess-1', studentId: 's1', subjectId: 'sub1', obtainedMarks: 45, isAbsent: false, updatedAt: now },
      { id: 'm2', sessionId: 'sess-1', studentId: 's1', subjectId: 'sub2', obtainedMarks: 28, isAbsent: false, updatedAt: now },
      { id: 'm3', sessionId: 'sess-1', studentId: 's1', subjectId: 'sub3', obtainedMarks: 18, isAbsent: false, updatedAt: now },
      { id: 'm4', sessionId: 'sess-1', studentId: 's1', subjectId: 'sub4', obtainedMarks: 94, isAbsent: false, updatedAt: now },
    ];
    const summary = calculateExamSummary('s1', subjects, marks, 200);
    expect(summary.examMaxMarks).toBe(200);
    expect(summary.examObtained).toBe(185);
    expect(summary.examPercentage).toBe(92.5);
    expect(summary.hasMissingMarks).toBe(false);
    expect(summary.hasMaxMarksMismatch).toBe(false);
  });

  it('warns when subject max marks mismatch configured exam max', () => {
    const summary = calculateExamSummary('s1', subjects.slice(0, 2), [], 200);
    expect(summary.hasMaxMarksMismatch).toBe(true);
    expect(summary.hasMissingMarks).toBe(true);
  });

  it('validates marks bounds', () => {
    expect(validateObtainedMarks(-5, 50)).toBeTruthy();
    expect(validateObtainedMarks(51, 50)).toBeTruthy();
    expect(validateObtainedMarks(50, 50)).toBeNull();
  });
});

describe('Fee Management Calculations', () => {
  const account: FeeAccount = {
    id: 'fa-1',
    sessionId: 'sess-1',
    studentId: 's1',
    totalApplicableFee: 1500,
    createdAt: now,
    updatedAt: now,
  };

  it('calculates partial payments, instalments, waivers, and reversals', () => {
    const payments: FeePayment[] = [
      { id: 'p1', feeAccountId: 'fa-1', sessionId: 'sess-1', studentId: 's1', receiptNumber: 'R1', amount: 500, paymentDate: '2026-09-10', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
      { id: 'p2', feeAccountId: 'fa-1', sessionId: 'sess-1', studentId: 's1', receiptNumber: 'R2', amount: 500, paymentDate: '2026-10-10', paymentMethod: 'upi', entryType: 'payment', createdAt: now },
    ];
    const partial = calculateFeeSummary(account, payments, [], 1500);
    expect(partial.status).toBe('PARTIALLY_PAID');
    expect(partial.outstandingFee).toBe(500);

    const waivers: FeeWaiver[] = [
      { id: 'w1', feeAccountId: 'fa-1', sessionId: 'sess-1', studentId: 's1', amount: 500, reason: 'Scholarship', approvedDate: '2026-11-01', status: 'approved', createdAt: now },
    ];
    const waived = calculateFeeSummary(account, payments, waivers, 1500);
    expect(waived.status).toBe('WAIVED');
    expect(waived.outstandingFee).toBe(0);

    // Reversal brings balance back to due
    const withReversal: FeePayment[] = [
      ...payments,
      { id: 'p3', feeAccountId: 'fa-1', sessionId: 'sess-1', studentId: 's1', receiptNumber: 'REV-R2', amount: -500, paymentDate: '2026-11-05', paymentMethod: 'upi', entryType: 'reversal', correctsPaymentId: 'p2', createdAt: now },
    ];
    const reversed = calculateFeeSummary(account, withReversal, waivers, 1500);
    expect(reversed.status).toBe('PARTIALLY_PAID');
    expect(reversed.outstandingFee).toBe(500);
  });

  it('computes Moomin Majeed full-range applicable (34 mo × ₹200 = ₹6,800) even with stale feeAccount=200', () => {
    const staleAccount: FeeAccount = {
      id: 'fa-moomin',
      sessionId: 'sess-1',
      studentId: 'moomin',
      totalApplicableFee: 200, // stale!
      createdAt: now,
      updatedAt: now,
    };
    const moomin: Student = {
      ...makeStudent('moomin', '2', 'Moomin Majeed'),
      feePaymentMode: 'monthly',
      monthlyFeeAmount: 200,
      feePendingFromDate: '2024-03-01',
      feePendingTillDate: '2026-12-24',
    };

    const unpaid = calculateFeeSummary(staleAccount, [], [], 200, moomin);
    expect(unpaid.totalApplicableFee).toBe(6800);
    expect(unpaid.outstandingFee).toBe(6800);
    expect(unpaid.status).toBe('DUE');

    // Paying ₹1,000 drops outstanding to ₹5,800 (no double subtraction)
    const partial = calculateFeeSummary(
      staleAccount,
      [{ id: 'pay-1', feeAccountId: 'fa-moomin', sessionId: 'sess-1', studentId: 'moomin', receiptNumber: 'R-M1', amount: 1000, paymentDate: '2026-12-24', paymentMethod: 'cash', entryType: 'payment', createdAt: now }],
      [],
      200,
      moomin
    );
    expect(partial.totalApplicableFee).toBe(6800);
    expect(partial.totalPaid).toBe(1000);
    expect(partial.outstandingFee).toBe(5800);
    expect(partial.status).toBe('PARTIALLY_PAID');
  });

  it('returns ₹0 current-month outstanding and CLEARED status for auto-mode student without legacy arrears', () => {
    const autoStudent: Student = {
      ...makeStudent('ikhlas', '1', 'Ikhlas Riyaz'),
      feePaymentMode: 'auto',
      monthlyFeeAmount: 200,
      autoStartMonth: '2026-12',
      legacyArrearsAmount: 0,
    };
    const res = calculateFeeSummary(undefined, [], [], 200, autoStudent);
    expect(res.outstandingFee).toBe(0);
    expect(res.status).toBe('CLEARED');
  });

  it('syncs updated student monthlyFeeAmount (₹200 -> ₹500) to applicable & outstanding fees immediately', () => {
    const baseStudent: Student = {
      ...makeStudent('ikhlas-fee', '1', 'Ikhlas Riyaz'),
      feePaymentMode: 'monthly',
      monthlyFeeAmount: 500,
    };
    const staleFeeAccount: FeeAccount = {
      id: 'fa-stale',
      sessionId: 'sess-1',
      studentId: 'ikhlas-fee',
      totalApplicableFee: 200,
      createdAt: now,
      updatedAt: now,
    };

    const unpaid = calculateFeeSummary(staleFeeAccount, [], [], 200, baseStudent);
    expect(unpaid.totalApplicableFee).toBe(500);
    expect(unpaid.outstandingFee).toBe(500);
    expect(unpaid.status).toBe('DUE');

    const partialPayment: FeePayment = {
      id: 'fp-200',
      feeAccountId: 'fa-stale',
      sessionId: 'sess-1',
      studentId: 'ikhlas-fee',
      receiptNumber: 'RCPT-1',
      amount: 200,
      paymentDate: '2026-12-01',
      paymentMethod: 'cash',
      entryType: 'payment',
      createdAt: now,
    };
    const partial = calculateFeeSummary(staleFeeAccount, [partialPayment], [], 200, baseStudent);
    expect(partial.totalApplicableFee).toBe(500);
    expect(partial.totalPaid).toBe(200);
    expect(partial.outstandingFee).toBe(300);
    expect(partial.status).toBe('PARTIALLY_PAID');
  });
});

describe('Eligibility-Based Automatic Merit Ranking', () => {
  const periods: AttendancePeriod[] = [
    { id: 'p1', sessionId: 'sess-1', label: 'Term', year: 2026, month: 9, calendarDays: 30, weeklyOffDays: [0], weeklyOffCount: 4, holidayCount: 0, calculatedWorkingDays: 100, manualWorkingDays: 100, displayOrder: 1, createdAt: now, updatedAt: now },
  ];
  const subjects: Subject[] = [
    { id: 'sub-all', sessionId: 'sess-1', name: 'Exam', maxMarks: 200, displayOrder: 1, isActive: true, createdAt: now, updatedAt: now },
  ];

  const ahmad = makeStudent('ahmad', '1', 'Ahmad');
  const umar = makeStudent('umar', '2', 'Umar');
  const bilal = makeStudent('bilal', '3', 'Bilal');
  const zaid = makeStudent('zaid', '4', 'Zaid');
  const otherClassStudent = makeStudent('other', '1', 'Hassan', 'cls-b');

  const baseAttendance: AttendanceRecord[] = [
    { id: 'a1', sessionId: 'sess-1', attendancePeriodId: 'p1', studentId: 'ahmad', presentDays: 100, updatedAt: now },
    { id: 'a2', sessionId: 'sess-1', attendancePeriodId: 'p1', studentId: 'umar', presentDays: 100, updatedAt: now },
    { id: 'a3', sessionId: 'sess-1', attendancePeriodId: 'p1', studentId: 'bilal', presentDays: 100, updatedAt: now },
    { id: 'a4', sessionId: 'sess-1', attendancePeriodId: 'p1', studentId: 'zaid', presentDays: 100, updatedAt: now },
    { id: 'a5', sessionId: 'sess-1', attendancePeriodId: 'p1', studentId: 'other', presentDays: 100, updatedAt: now },
  ];

  const baseMarks: StudentMark[] = [
    { id: 'm1', sessionId: 'sess-1', studentId: 'ahmad', subjectId: 'sub-all', obtainedMarks: 185, isAbsent: false, updatedAt: now }, // 285/300
    { id: 'm2', sessionId: 'sess-1', studentId: 'umar', subjectId: 'sub-all', obtainedMarks: 190, isAbsent: false, updatedAt: now },  // 290/300
    { id: 'm3', sessionId: 'sess-1', studentId: 'bilal', subjectId: 'sub-all', obtainedMarks: 180, isAbsent: false, updatedAt: now }, // 280/300
    { id: 'm4', sessionId: 'sess-1', studentId: 'zaid', subjectId: 'sub-all', obtainedMarks: 175, isAbsent: false, updatedAt: now },  // 275/300
    { id: 'm5', sessionId: 'sess-1', studentId: 'other', subjectId: 'sub-all', obtainedMarks: 199, isAbsent: false, updatedAt: now }, // 299/300 in Class B
  ];

  const feeAccounts: FeeAccount[] = [
    { id: 'fa-ahmad', sessionId: 'sess-1', studentId: 'ahmad', totalApplicableFee: 1000, createdAt: now, updatedAt: now },
    { id: 'fa-umar', sessionId: 'sess-1', studentId: 'umar', totalApplicableFee: 1000, createdAt: now, updatedAt: now },
    { id: 'fa-bilal', sessionId: 'sess-1', studentId: 'bilal', totalApplicableFee: 1000, createdAt: now, updatedAt: now },
    { id: 'fa-zaid', sessionId: 'sess-1', studentId: 'zaid', totalApplicableFee: 1000, createdAt: now, updatedAt: now },
    { id: 'fa-other', sessionId: 'sess-1', studentId: 'other', totalApplicableFee: 1000, createdAt: now, updatedAt: now },
  ];

  const clearedPayments: FeePayment[] = [
    { id: 'fp1', feeAccountId: 'fa-ahmad', sessionId: 'sess-1', studentId: 'ahmad', receiptNumber: 'R1', amount: 1000, paymentDate: '2026-10-01', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
    { id: 'fp2', feeAccountId: 'fa-bilal', sessionId: 'sess-1', studentId: 'bilal', receiptNumber: 'R2', amount: 1000, paymentDate: '2026-10-01', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
    { id: 'fp3', feeAccountId: 'fa-zaid', sessionId: 'sess-1', studentId: 'zaid', receiptNumber: 'R3', amount: 1000, paymentDate: '2026-10-01', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
    { id: 'fp4', feeAccountId: 'fa-other', sessionId: 'sess-1', studentId: 'other', receiptNumber: 'R4', amount: 1000, paymentDate: '2026-10-01', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
  ];

  it('excludes highest scorer with dues while preserving actual marks, then promotes immediately when cleared', () => {
    const before = calculateClassResults({
      students: [ahmad, umar, bilal, zaid, otherClassStudent],
      maktabClass: classA,
      session: baseSession,
      settings: baseSettings,
      periods,
      attendanceRecords: baseAttendance,
      subjects,
      studentMarks: baseMarks,
      feeAccounts,
      feePayments: clearedPayments,
      feeWaivers: [],
    });

    // Separate class enforced (otherClassStudent not in Class A)
    expect(before.length).toBe(4);

    const rAhmad = before.find((r) => r.student.id === 'ahmad')!;
    const rUmar = before.find((r) => r.student.id === 'umar')!;
    const rBilal = before.find((r) => r.student.id === 'bilal')!;
    const rZaid = before.find((r) => r.student.id === 'zaid')!;

    expect(rUmar.grandTotal).toBe(290); // Marks preserved!
    expect(rUmar.isRankingEligible).toBe(false);
    expect(rUmar.officialRank).toBeNull();
    expect(rAhmad.officialRank).toBe(1);
    expect(rBilal.officialRank).toBe(2);
    expect(rZaid.officialRank).toBe(3);

    // Umar clears dues
    const afterPayments: FeePayment[] = [
      ...clearedPayments,
      { id: 'fp-umar', feeAccountId: 'fa-umar', sessionId: 'sess-1', studentId: 'umar', receiptNumber: 'R5', amount: 1000, paymentDate: '2026-12-20', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
    ];
    const after = calculateClassResults({
      students: [ahmad, umar, bilal, zaid, otherClassStudent],
      maktabClass: classA,
      session: baseSession,
      settings: baseSettings,
      periods,
      attendanceRecords: baseAttendance,
      subjects,
      studentMarks: baseMarks,
      feeAccounts,
      feePayments: afterPayments,
      feeWaivers: [],
    });

    expect(after.find((r) => r.student.id === 'umar')!.officialRank).toBe(1);
    expect(after.find((r) => r.student.id === 'ahmad')!.officialRank).toBe(2);
    expect(after.find((r) => r.student.id === 'bilal')!.officialRank).toBe(3);
    expect(after.find((r) => r.student.id === 'zaid')!.officialRank).toBe(4);
  });

  it('uses competition ranking (1, 2, 2, 4) for equal marks by default', () => {
    const tiedMarks: StudentMark[] = [
      { id: 'm1', sessionId: 'sess-1', studentId: 'ahmad', subjectId: 'sub-all', obtainedMarks: 190, isAbsent: false, updatedAt: now }, // 290
      { id: 'm2', sessionId: 'sess-1', studentId: 'umar', subjectId: 'sub-all', obtainedMarks: 180, isAbsent: false, updatedAt: now },  // 280
      { id: 'm3', sessionId: 'sess-1', studentId: 'bilal', subjectId: 'sub-all', obtainedMarks: 180, isAbsent: false, updatedAt: now }, // 280
      { id: 'm4', sessionId: 'sess-1', studentId: 'zaid', subjectId: 'sub-all', obtainedMarks: 170, isAbsent: false, updatedAt: now },  // 270
    ];
    const allPaid: FeePayment[] = [
      ...clearedPayments,
      { id: 'fp-u', feeAccountId: 'fa-umar', sessionId: 'sess-1', studentId: 'umar', receiptNumber: 'R5', amount: 1000, paymentDate: '2026-10-01', paymentMethod: 'cash', entryType: 'payment', createdAt: now },
    ];
    const results = calculateClassResults({
      students: [ahmad, umar, bilal, zaid],
      maktabClass: classA,
      session: baseSession,
      settings: baseSettings,
      periods,
      attendanceRecords: baseAttendance,
      subjects,
      studentMarks: tiedMarks,
      feeAccounts,
      feePayments: allPaid,
      feeWaivers: [],
    });

    expect(results.find((r) => r.student.id === 'ahmad')!.officialRank).toBe(1);
    expect(results.find((r) => r.student.id === 'umar')!.officialRank).toBe(2);
    expect(results.find((r) => r.student.id === 'bilal')!.officialRank).toBe(2);
    expect(results.find((r) => r.student.id === 'zaid')!.officialRank).toBe(4);
  });

  it('excludes students with incomplete marks from official ranking', () => {
    const incompleteMarks = baseMarks.filter((m) => m.studentId !== 'bilal');
    const results = calculateClassResults({
      students: [ahmad, bilal, zaid],
      maktabClass: classA,
      session: baseSession,
      settings: baseSettings,
      periods,
      attendanceRecords: baseAttendance,
      subjects,
      studentMarks: incompleteMarks,
      feeAccounts,
      feePayments: clearedPayments,
      feeWaivers: [],
    });
    expect(results.find((r) => r.student.id === 'bilal')!.isComplete).toBe(false);
    expect(results.find((r) => r.student.id === 'bilal')!.isRankingEligible).toBe(false);
    expect(results.find((r) => r.student.id === 'ahmad')!.officialRank).toBe(1);
    expect(results.find((r) => r.student.id === 'zaid')!.officialRank).toBe(2);
  });

  it('detects all archived/soft-deleted flags via isArchivedStudent & excludes from calculateClassResults', () => {
    expect(isArchivedStudent({ status: 'archived' })).toBe(true);
    expect(isArchivedStudent({ archived: true })).toBe(true);
    expect(isArchivedStudent({ isArchived: true })).toBe(true);
    expect(isArchivedStudent({ archivedAt: '2026-12-20T00:00:00Z' })).toBe(true);
    expect(isArchivedStudent({ deletedAt: '2026-12-20T00:00:00Z' })).toBe(true);
    expect(isArchivedStudent({ status: 'active' })).toBe(false);
    expect(isActiveRosterStudent({ status: 'active' })).toBe(true);
    expect(isActiveRosterStudent({ status: 'transferred' })).toBe(false);
    expect(isActiveRosterStudent({ status: 'inactive' })).toBe(false);
    expect(isActiveRosterStudent({ status: 'suspended' })).toBe(false);
    expect(isActiveRosterStudent({ status: 'archived' })).toBe(false);

    const archivedBilal: Student = {
      ...bilal,
      status: 'archived',
      archived: true,
      archivedAt: '2026-12-20T00:00:00Z',
    };
    const results = calculateClassResults({
      students: [ahmad, archivedBilal, zaid],
      maktabClass: classA,
      session: baseSession,
      settings: baseSettings,
      periods,
      attendanceRecords: baseAttendance,
      subjects,
      studentMarks: baseMarks,
      feeAccounts,
      feePayments: clearedPayments,
      feeWaivers: [],
    });

    expect(results).toHaveLength(2);
    expect(results.some((r) => r.student.id === 'bilal')).toBe(false);
    expect(results.find((r) => r.student.id === 'ahmad')!.officialRank).toBe(1);
    expect(results.find((r) => r.student.id === 'zaid')!.officialRank).toBe(2);
  });

  it('supports decimal attendance (e.g. 28.5 present + 1.5 absent = 30) with zero float drift and clean formatting', () => {
    const manualDec = calculateMonthWorkingDays(2026, 11, [0], [], 28.5);
    expect(manualDec.effectiveWorkingDays).toBe(28.5);

    const periodsDec: AttendancePeriod[] = [
      { id: 'pd-1', sessionId: 'sess-1', label: 'Nov', year: 2026, month: 11, calendarDays: 30, weeklyOffDays: [0], weeklyOffCount: 5, holidayCount: 0, calculatedWorkingDays: 25, manualWorkingDays: 30, displayOrder: 1, createdAt: now, updatedAt: now },
      { id: 'pd-2', sessionId: 'sess-1', label: 'Dec', year: 2026, month: 12, calendarDays: 31, weeklyOffDays: [0], weeklyOffCount: 4, holidayCount: 0, calculatedWorkingDays: 27, manualWorkingDays: 0.2, displayOrder: 2, createdAt: now, updatedAt: now },
    ];
    const recordsDec: AttendanceRecord[] = [
      { id: 'rd-1', sessionId: 'sess-1', attendancePeriodId: 'pd-1', studentId: 's-dec', presentDays: 28.5, updatedAt: now },
      { id: 'rd-2', sessionId: 'sess-1', attendancePeriodId: 'pd-2', studentId: 's-dec', presentDays: 0.1, updatedAt: now },
    ];
    const summaryDec = calculateAttendanceSummary('s-dec', periodsDec, recordsDec, 100);
    expect(summaryDec.totalWorkingDays).toBe(30.2);
    expect(summaryDec.totalPresentDays).toBe(28.6);
    expect(summaryDec.totalAbsentDays).toBe(1.6);

    const singlePeriodSummary = calculateAttendanceSummary(
      's-single',
      [{ ...periodsDec[0], id: 'p-one', manualWorkingDays: 30 }],
      [{ id: 'r-one', sessionId: 'sess-1', attendancePeriodId: 'p-one', studentId: 's-single', presentDays: 28.5, updatedAt: now }],
      100
    );
    expect(singlePeriodSummary.totalWorkingDays).toBe(30);
    expect(singlePeriodSummary.totalPresentDays).toBe(28.5);
    expect(singlePeriodSummary.totalAbsentDays).toBe(1.5);
    expect(singlePeriodSummary.attendanceMarks).toBe(95);
    expect(round2(0.1 + 0.2)).toBe(0.3);

    expect(formatNumber(28.5)).toBe('28.5');
    expect(formatNumber(28)).toBe('28');
    expect(formatNumber(122)).toBe('122');
    expect(formatNumber(85.25)).toBe('85.25');
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');

    // Validation rejects NaN, negative, Present > Total, Absent > Total, and Present + Absent > Total
    expect(validatePresentDays(Number.NaN, 30)).toBeTruthy();
    expect(validatePresentDays(-0.5, 30)).toBeTruthy();
    expect(validatePresentDays(28.5, 28)).toBeTruthy();
    expect(validatePresentDays(28.5, 30)).toBeNull();
    expect(validateAttendanceCounts({ totalDays: 30, presentDays: 28.5, absentDays: 1.5 })).toBeNull();
    expect(validateAttendanceCounts({ totalDays: 30, presentDays: 28.5, absentDays: 2 })).toBeTruthy();
    expect(validateAttendanceCounts({ totalDays: 30, presentDays: null, absentDays: 31 })).toBeTruthy();

    // Decimal entry 20.5 & 26.5 exact sums (58 / 60 * 100 = 96.67) + clear-on-focus input helpers
    const twoMonthSummary = calculateAttendanceSummary(
      's-two-dec',
      [
        { ...periodsDec[0], id: 'p-oct', manualWorkingDays: 30 },
        { ...periodsDec[1], id: 'p-nov', manualWorkingDays: 30 },
      ],
      [
        { id: 'r-oct', sessionId: 'sess-1', attendancePeriodId: 'p-oct', studentId: 's-two-dec', presentDays: 20.5, updatedAt: now },
        { id: 'r-nov', sessionId: 'sess-1', attendancePeriodId: 'p-nov', studentId: 's-two-dec', presentDays: 26.5, updatedAt: now },
      ],
      100
    );
    expect(twoMonthSummary.totalWorkingDays).toBe(60);
    expect(twoMonthSummary.totalPresentDays).toBe(47);
    expect(twoMonthSummary.totalAbsentDays).toBe(13);
    expect(twoMonthSummary.attendanceMarks).toBe(78.33);

    expect(normalizeDecimalInput('020.5')).toBe('20.5');
    expect(normalizeDecimalInput('0.5')).toBe('0.5');
    expect(normalizeDecimalInput('00')).toBe('0');
    expect(normalizeDecimalInput('')).toBe('');

    let clearedVal = 'kept';
    handleDecimalFocus({ currentTarget: { value: '0', select: () => {} } as unknown as HTMLInputElement }, (next) => {
      clearedVal = next;
    });
    expect(clearedVal).toBe('');

    let selectedVal = false;
    handleDecimalFocus({
      currentTarget: {
        value: '26.5',
        select: () => {
          selectedVal = true;
        },
      } as unknown as HTMLInputElement,
    });
    expect(selectedVal).toBe(true);
  });
});
