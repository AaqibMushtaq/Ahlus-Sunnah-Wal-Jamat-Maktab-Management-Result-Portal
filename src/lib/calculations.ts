import type {
  AcademicSession,
  ApplicationSettings,
  AttendancePeriod,
  AttendanceRecord,
  AttendanceSummary,
  ComputedStudentResult,
  ExamSummary,
  FeeAccount,
  FeePayment,
  FeeStatus,
  FeeSummary,
  FeeWaiver,
  GradeBoundary,
  Holiday,
  MaktabClass,
  RankingBasis,
  Student,
  StudentMark,
  Subject,
  TieStrategy,
} from '@/types/database';

import { formatCompactMark, round2 } from '@/lib/utils';
export { round2 } from '@/lib/utils';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface StudentArchiveCheckInput {
  status?: string | null;
  archived?: boolean;
  isArchived?: boolean;
  archivedAt?: string | null;
  deletedAt?: string | null;
}

/**
 * Single source of truth for whether a student record is archived/soft-deleted.
 * Preserves historical audit/ledger entries while excluding from active rosters.
 */
export function isArchivedStudent(student?: StudentArchiveCheckInput | null): boolean {
  if (!student) return false;
  if (student.status === 'archived') return true;
  if (student.archived === true || student.isArchived === true) return true;
  if (Boolean(student.archivedAt) || Boolean(student.deletedAt)) return true;
  return false;
}

/**
 * Single source of truth for whether a student is currently suspended.
 */
export function isSuspendedStudent(student?: StudentArchiveCheckInput | null): boolean {
  return Boolean(student && student.status === 'suspended');
}

/**
 * Single source of truth for active roster/calculation/ranking membership.
 * Excludes archived, soft-deleted, transferred, and suspended students cleanly.
 */
export function isActiveRosterStudent(student?: StudentArchiveCheckInput | null): boolean {
  if (!student) return false;
  if (isArchivedStudent(student)) return false;
  return (
    student.status !== 'transferred' &&
    student.status !== 'suspended' &&
    student.status !== 'inactive'
  );
}

/**
 * Returns the exact number of calendar days in a given (year, month) where month is 1..12.
 * Correctly handles 30-day months, 31-day months, and leap-year Februaries.
 */
export function getCalendarDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Computes exact working day breakdown for a month given weekly off days (0=Sun..6=Sat)
 * and a list of holiday dates (YYYY-MM-DD). Holidays falling on a weekly off day are NOT double-counted.
 */
export function calculateMonthWorkingDays(
  year: number,
  month: number,
  weeklyOffDays: number[],
  holidays: Holiday[],
  manualWorkingDays: number | null = null
): {
  calendarDays: number;
  weeklyOffCount: number;
  holidayCount: number;
  calculatedWorkingDays: number;
  effectiveWorkingDays: number;
} {
  const calendarDays = getCalendarDaysInMonth(year, month);
  const offSet = new Set(weeklyOffDays);

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;
  const holidayDatesInMonth = new Set(
    holidays
      .filter((h) => h.holidayDate.startsWith(monthPrefix))
      .map((h) => h.holidayDate)
  );

  let weeklyOffCount = 0;
  let effectiveHolidayCount = 0;

  for (let day = 1; day <= calendarDays; day++) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const dateStr = `${monthPrefix}${String(day).padStart(2, '0')}`;
    if (offSet.has(weekday)) {
      weeklyOffCount++;
    } else if (holidayDatesInMonth.has(dateStr)) {
      effectiveHolidayCount++;
    }
  }

  const calculatedWorkingDays = Math.max(0, calendarDays - weeklyOffCount - effectiveHolidayCount);
  const effectiveWorkingDays =
    manualWorkingDays !== null && Number.isFinite(manualWorkingDays)
      ? Math.max(0, Math.min(calendarDays, round2(manualWorkingDays)))
      : calculatedWorkingDays;

  return {
    calendarDays,
    weeklyOffCount,
    holidayCount: effectiveHolidayCount,
    calculatedWorkingDays,
    effectiveWorkingDays,
  };
}

export function getEffectiveWorkingDays(period: AttendancePeriod): number {
  if (period.manualWorkingDays !== null && Number.isFinite(period.manualWorkingDays)) {
    return round2(Math.max(0, period.manualWorkingDays));
  }
  return round2(Math.max(0, period.calculatedWorkingDays));
}

/**
 * Validates monthly attendance counts (supports decimals such as 28.5).
 */
export function validateAttendanceCounts(input: {
  totalDays: number;
  presentDays: number | null;
  absentDays?: number | null;
}): string | null {
  const { totalDays, presentDays, absentDays } = input;
  if (!Number.isFinite(totalDays) || totalDays < 0) {
    return 'Working days cannot be negative.';
  }
  const safeTotal = round2(totalDays);
  if (presentDays !== null) {
    if (!Number.isFinite(presentDays)) return 'Enter a valid number.';
    if (presentDays < 0) return 'Present days cannot be negative.';
    const safePresent = round2(presentDays);
    if (safePresent > safeTotal) {
      return `Present days (${formatCompactMark(safePresent)}) cannot exceed total days (${formatCompactMark(safeTotal)}).`;
    }
    if (absentDays !== undefined && absentDays !== null) {
      if (!Number.isFinite(absentDays)) return 'Enter a valid number.';
      if (absentDays < 0) return 'Absent days cannot be negative.';
      const safeAbsent = round2(absentDays);
      if (safeAbsent > safeTotal) {
        return `Absent days (${formatCompactMark(safeAbsent)}) cannot exceed total days (${formatCompactMark(safeTotal)}).`;
      }
      if (round2(safePresent + safeAbsent) > safeTotal) {
        return `Present + Absent (${formatCompactMark(round2(safePresent + safeAbsent))}) cannot exceed total days (${formatCompactMark(safeTotal)}).`;
      }
    }
  } else if (absentDays !== undefined && absentDays !== null) {
    if (!Number.isFinite(absentDays)) return 'Enter a valid number.';
    if (absentDays < 0) return 'Absent days cannot be negative.';
    const safeAbsent = round2(absentDays);
    if (safeAbsent > safeTotal) {
      return `Absent days (${formatCompactMark(safeAbsent)}) cannot exceed total days (${formatCompactMark(safeTotal)}).`;
    }
  }
  return null;
}

/**
 * Validates a monthly present-days entry against working days.
 */
export function validatePresentDays(
  presentDays: number | null,
  workingDays: number
): string | null {
  if (presentDays === null) return null; // Missing is allowed and tracked
  if (!Number.isFinite(presentDays)) return 'Enter a valid number.';
  if (presentDays < 0) return 'Present days cannot be negative.';
  const safePresent = round2(presentDays);
  const safeWorking = round2(workingDays);
  if (safePresent > safeWorking) {
    return `Present days (${formatCompactMark(safePresent)}) cannot exceed working days (${formatCompactMark(safeWorking)}).`;
  }
  return null;
}

/**
 * Computes full attendance summary for a student across all session attendance periods.
 */
export function calculateAttendanceSummary(
  studentId: string,
  periods: AttendancePeriod[],
  records: AttendanceRecord[],
  attendanceMaxMarks: number = 100
): AttendanceSummary {
  const sortedPeriods = [...periods].sort((a, b) => a.displayOrder - b.displayOrder);
  const recordMap = new Map(
    records
      .filter((r) => r.studentId === studentId)
      .map((r) => [r.attendancePeriodId, r])
  );

  let totalWorkingDays = 0;
  let totalPresentDays = 0;
  let enteredPeriodsCount = 0;

  const breakdown = sortedPeriods.map((period) => {
    const workingDays = getEffectiveWorkingDays(period);
    const rec = recordMap.get(period.id);
    const presentDays =
      rec && rec.presentDays !== null && Number.isFinite(rec.presentDays)
        ? round2(rec.presentDays)
        : null;

    totalWorkingDays = round2(totalWorkingDays + workingDays);
    if (presentDays !== null) {
      totalPresentDays = round2(totalPresentDays + presentDays);
      enteredPeriodsCount++;
    }

    return {
      periodId: period.id,
      label: period.label,
      year: period.year,
      month: period.month,
      workingDays,
      presentDays,
      absentDays: presentDays !== null ? round2(Math.max(0, workingDays - presentDays)) : null,
    };
  });

  const totalAbsentDays = round2(Math.max(0, totalWorkingDays - totalPresentDays));
  const attendancePercentage =
    totalWorkingDays > 0 ? round2((totalPresentDays / totalWorkingDays) * 100) : 0;
  const attendanceMarks =
    totalWorkingDays > 0
      ? round2((totalPresentDays / totalWorkingDays) * attendanceMaxMarks)
      : 0;

  const hasMissingEntries =
    sortedPeriods.length > 0 && enteredPeriodsCount < sortedPeriods.length;

  return {
    totalWorkingDays: round2(totalWorkingDays),
    totalPresentDays: round2(totalPresentDays),
    totalAbsentDays,
    attendancePercentage,
    attendanceMarks,
    attendanceMaxMarks: round2(attendanceMaxMarks),
    enteredPeriodsCount,
    totalPeriodsCount: sortedPeriods.length,
    hasMissingEntries,
    breakdown,
  };
}

/**
 * Validates obtained marks against subject max marks.
 */
export function validateObtainedMarks(
  obtainedMarks: number | null,
  maxMarks: number
): string | null {
  if (obtainedMarks === null) return null;
  if (!Number.isFinite(obtainedMarks)) return 'Enter a valid number.';
  if (obtainedMarks < 0) return 'Marks cannot be negative.';
  if (obtainedMarks > maxMarks) {
    return `Marks (${obtainedMarks}) cannot exceed maximum marks (${maxMarks}).`;
  }
  return null;
}

/**
 * Returns active subjects applicable to a given class & session.
 */
export function getApplicableSubjects(
  subjects: Subject[],
  sessionId: string,
  classId: string
): Subject[] {
  return subjects
    .filter(
      (s) =>
        s.isActive &&
        s.sessionId === sessionId &&
        (!s.classId || s.classId === classId)
    )
    .sort((a, b) => a.displayOrder - b.displayOrder);
}

/**
 * Computes examination summary for a student across applicable subjects.
 */
export function calculateExamSummary(
  studentId: string,
  applicableSubjects: Subject[],
  marks: StudentMark[],
  configuredExamMaxMarks: number = 200
): ExamSummary {
  const markMap = new Map(
    marks.filter((m) => m.studentId === studentId).map((m) => [m.subjectId, m])
  );

  let examMaxMarks = 0;
  let examObtained = 0;
  let enteredSubjectsCount = 0;

  const breakdown = applicableSubjects.map((subject) => {
    const mark = markMap.get(subject.id);
    const isAbsent = Boolean(mark?.isAbsent);
    const obtainedMarks =
      isAbsent
        ? 0
        : mark && mark.obtainedMarks !== null && Number.isFinite(mark.obtainedMarks)
          ? mark.obtainedMarks
          : null;

    examMaxMarks += subject.maxMarks;
    if (obtainedMarks !== null) {
      examObtained += obtainedMarks;
      enteredSubjectsCount++;
    }

    return {
      subjectId: subject.id,
      subjectName: subject.name,
      groupId: subject.groupId,
      maxMarks: subject.maxMarks,
      obtainedMarks,
      isAbsent,
      remarks: mark?.remarks || undefined,
      passMarks: subject.passMarks ?? null,
    };
  });

  const roundedMax = round2(examMaxMarks);
  const roundedObtained = round2(examObtained);
  const examPercentage = roundedMax > 0 ? round2((roundedObtained / roundedMax) * 100) : 0;
  const hasMaxMarksMismatch =
    applicableSubjects.length > 0 && Math.abs(roundedMax - configuredExamMaxMarks) > 0.01;
  const hasMissingMarks =
    applicableSubjects.length === 0 || enteredSubjectsCount < applicableSubjects.length;

  return {
    examObtained: roundedObtained,
    examMaxMarks: roundedMax,
    configuredExamMaxMarks: round2(configuredExamMaxMarks),
    examPercentage,
    hasMaxMarksMismatch,
    enteredSubjectsCount,
    totalSubjectsCount: applicableSubjects.length,
    hasMissingMarks,
    breakdown,
  };
}

/**
 * Computes inclusive calendar month count between two `YYYY-MM-DD` strings
 * via direct string splitting (zero UTC timezone shift).
 */
function countInclusiveMonths(fromDate?: string | null, tillDate?: string | null): number {
  if (!fromDate || !tillDate || tillDate < fromDate) return 0;
  const [fy, fm] = fromDate.slice(0, 7).split('-').map(Number);
  const [ty, tm] = tillDate.slice(0, 7).split('-').map(Number);
  if (!Number.isFinite(fy) || !Number.isFinite(fm) || !Number.isFinite(ty) || !Number.isFinite(tm)) return 0;
  return Math.max(0, (ty - fy) * 12 + (tm - fm) + 1);
}

/**
 * Computes fee summary for a student's fee account in a session.
 * Single source of truth used by EVERY page (StudentProfile, Fees, Dashboard, Merit, Reports, SuperAdmin).
 * - Monthly Base with From → Till dates: `totalApplicableFee = months * effectiveMonthlyFee`
 * - Auto-Collect: `outstandingFee = max(0, legacyArrearsAmount)` (0 current-month due)
 * - Formula: Outstanding Fee = Total Applicable Fee - Total Paid - Approved Waiver.
 */
export function calculateFeeSummary(
  feeAccount: FeeAccount | undefined,
  payments: FeePayment[],
  waivers: FeeWaiver[],
  defaultApplicableFee: number = 0,
  student?: Student
): FeeSummary {
  const baseApplicable = round2(feeAccount?.totalApplicableFee ?? defaultApplicableFee);
  let totalApplicableFee = baseApplicable;

  if (
    student?.feePaymentMode === 'monthly' &&
    student.feePendingFromDate &&
    student.feePendingTillDate &&
    student.feePendingTillDate >= student.feePendingFromDate
  ) {
    const months = countInclusiveMonths(student.feePendingFromDate, student.feePendingTillDate);
    const monthlyRate =
      student.monthlyFeeAmount !== null && student.monthlyFeeAmount !== undefined && student.monthlyFeeAmount >= 0
        ? student.monthlyFeeAmount
        : baseApplicable;
    if (months > 0) {
      totalApplicableFee = round2(months * monthlyRate);
    }
  } else if (
    student?.monthlyFeeAmount !== null &&
    student?.monthlyFeeAmount !== undefined &&
    Number.isFinite(student.monthlyFeeAmount) &&
    student.monthlyFeeAmount >= 0
  ) {
    // Explicit saved monthly fee on student takes precedence over stale enrollment default
    totalApplicableFee = round2(student.monthlyFeeAmount);
  }

  const accountPayments = feeAccount
    ? payments.filter(
        (p) =>
          p.feeAccountId === feeAccount.id ||
          (p.studentId === feeAccount.studentId && p.sessionId === feeAccount.sessionId)
      )
    : student
      ? payments.filter((p) => p.studentId === student.id && p.sessionId === student.sessionId)
      : [];
  const accountWaivers = feeAccount
    ? waivers.filter(
        (w) =>
          w.status === 'approved' &&
          (w.feeAccountId === feeAccount.id ||
            (w.studentId === feeAccount.studentId && w.sessionId === feeAccount.sessionId))
      )
    : student
      ? waivers.filter(
          (w) => w.studentId === student.id && w.sessionId === student.sessionId && w.status === 'approved'
        )
      : [];

  const totalPaid = round2(accountPayments.reduce((sum, p) => sum + p.amount, 0));
  const totalWaived = round2(accountWaivers.reduce((sum, w) => sum + w.amount, 0));

  let outstandingFee: number;
  if (student?.feePaymentMode === 'auto') {
    outstandingFee = round2(Math.max(0, student.legacyArrearsAmount ?? 0));
  } else {
    outstandingFee = Math.max(0, round2(totalApplicableFee - totalPaid - totalWaived));
  }

  let status: FeeStatus;
  if (student?.feePaymentMode === 'auto' && outstandingFee <= 0) {
    status = 'CLEARED';
  } else if (student?.feePaymentMode === 'auto' && outstandingFee > 0) {
    status = 'PARTIALLY_PAID';
  } else if (outstandingFee <= 0 && totalWaived > 0 && totalPaid < totalApplicableFee) {
    status = 'WAIVED';
  } else if (outstandingFee <= 0) {
    status = 'CLEARED';
  } else if (totalPaid > 0 || totalWaived > 0) {
    status = 'PARTIALLY_PAID';
  } else {
    status = 'DUE';
  }

  return {
    feeAccountId: feeAccount?.id,
    totalApplicableFee,
    totalPaid,
    totalWaived,
    outstandingFee,
    status,
    paymentCount: accountPayments.length,
  };
}

export function isFeeClearedOrWaived(status: FeeStatus): boolean {
  return status === 'CLEARED' || status === 'WAIVED';
}

export function resolveGrade(
  percentage: number,
  boundaries: GradeBoundary[]
): { grade: string; remarks: string } {
  const sorted = [...boundaries].sort((a, b) => b.minPercentage - a.minPercentage);
  for (const b of sorted) {
    if (percentage >= b.minPercentage) {
      return { grade: b.grade, remarks: b.remarks };
    }
  }
  return { grade: 'F', remarks: 'Needs Improvement' };
}

function getRankingMetric(result: ComputedStudentResult, basis: RankingBasis): number {
  switch (basis) {
    case 'exam_total':
      return result.exam.examObtained;
    case 'percentage':
      return result.percentage;
    case 'grand_total':
    default:
      return result.grandTotal;
  }
}

/**
 * Central eligibility-based ranking engine for a single class and session.
 * Academic marks are ALWAYS preserved regardless of fee status.
 * Only students who are fee-cleared/waived AND have complete results receive an official rank.
 * Supports competition (1, 2, 2, 4), dense (1, 2, 2, 3), and ordinal (1, 2, 3, 4) tie handling.
 */
export function calculateClassResults(params: {
  students: Student[];
  maktabClass: MaktabClass;
  session: AcademicSession;
  settings: ApplicationSettings;
  periods: AttendancePeriod[];
  attendanceRecords: AttendanceRecord[];
  subjects: Subject[];
  studentMarks: StudentMark[];
  feeAccounts: FeeAccount[];
  feePayments: FeePayment[];
  feeWaivers: FeeWaiver[];
  tieStrategy?: TieStrategy;
  rankingBasis?: RankingBasis;
}): ComputedStudentResult[] {
  const {
    students,
    maktabClass,
    session,
    settings,
    periods,
    attendanceRecords,
    subjects,
    studentMarks,
    feeAccounts,
    feePayments,
    feeWaivers,
  } = params;

  const tieStrategy = params.tieStrategy ?? settings.rankingTieStrategy ?? 'competition';
  const rankingBasis = params.rankingBasis ?? settings.rankingBasis ?? 'grand_total';

  const classStudents = students.filter(
    (s) =>
      s.sessionId === session.id &&
      s.classId === maktabClass.id &&
      isActiveRosterStudent(s)
  );

  const sessionPeriods = periods.filter((p) => p.sessionId === session.id);
  const applicableSubjects = getApplicableSubjects(subjects, session.id, maktabClass.id);
  const sessionAttendance = attendanceRecords.filter((r) => r.sessionId === session.id);
  const sessionMarks = studentMarks.filter((m) => m.sessionId === session.id);
  const sessionFeeAccounts = feeAccounts.filter((f) => f.sessionId === session.id);
  const sessionFeePayments = feePayments.filter((p) => p.sessionId === session.id);
  const sessionFeeWaivers = feeWaivers.filter((w) => w.sessionId === session.id);

  const computed: ComputedStudentResult[] = classStudents.map((student) => {
    const attendance = calculateAttendanceSummary(
      student.id,
      sessionPeriods,
      sessionAttendance,
      session.attendanceMaxMarks
    );
    const exam = calculateExamSummary(
      student.id,
      applicableSubjects,
      sessionMarks,
      session.examMaxMarks
    );
    const feeAccount = sessionFeeAccounts.find((f) => f.studentId === student.id);
    const fee = calculateFeeSummary(
      feeAccount,
      sessionFeePayments,
      sessionFeeWaivers,
      maktabClass.defaultFee || session.defaultAnnualFee,
      student
    );

    const grandTotal = round2(exam.examObtained + attendance.attendanceMarks);
    const effectiveExamMax = exam.examMaxMarks > 0 ? exam.examMaxMarks : session.examMaxMarks;
    const grandMaxMarks = round2(effectiveExamMax + session.attendanceMaxMarks);
    const percentage = grandMaxMarks > 0 ? round2((grandTotal / grandMaxMarks) * 100) : 0;

    const { grade, remarks: gradeRemarks } = resolveGrade(percentage, settings.gradeBoundaries);
    const isComplete = !exam.hasMissingMarks && !attendance.hasMissingEntries;
    const isPass = isComplete && percentage >= session.passingPercentage;

    const feeEligible = isFeeClearedOrWaived(fee.status);
    let isRankingEligible = true;
    let ineligibilityReason: string | null = null;

    if (!feeEligible && !isComplete) {
      isRankingEligible = false;
      ineligibilityReason = 'Outstanding fee & incomplete marks/attendance';
    } else if (!feeEligible) {
      isRankingEligible = false;
      ineligibilityReason = 'Not eligible for official class ranking due to outstanding fees.';
    } else if (!isComplete) {
      isRankingEligible = false;
      ineligibilityReason = 'Incomplete examination marks or attendance entries.';
    }

    return {
      student,
      className: maktabClass.name,
      attendance,
      exam,
      fee,
      grandTotal,
      grandMaxMarks,
      percentage,
      grade,
      gradeRemarks,
      isComplete,
      isPass,
      isRankingEligible,
      ineligibilityReason,
      officialRank: null,
    };
  });

  // Sort eligible students strictly by ranking basis descending
  const eligible = computed
    .filter((r) => r.isRankingEligible)
    .sort((a, b) => {
      const diff = getRankingMetric(b, rankingBasis) - getRankingMetric(a, rankingBasis);
      if (Math.abs(diff) > 0.001) return diff;
      // Stable tie-breaker display order (doesn't change tied rank in competition/dense)
      return a.student.rollNumber.localeCompare(b.student.rollNumber, undefined, { numeric: true });
    });

  let prevScore: number | null = null;
  let prevRank = 0;

  eligible.forEach((entry, index) => {
    const score = round2(getRankingMetric(entry, rankingBasis));
    if (tieStrategy === 'ordinal') {
      entry.officialRank = index + 1;
    } else if (tieStrategy === 'dense') {
      if (prevScore === null || Math.abs(score - prevScore) > 0.001) {
        prevRank = prevRank + 1;
      }
      entry.officialRank = prevRank;
    } else {
      // Default competition ranking: 1, 2, 2, 4
      if (prevScore === null || Math.abs(score - prevScore) > 0.001) {
        prevRank = index + 1;
      }
      entry.officialRank = prevRank;
    }
    prevScore = score;
  });

  // Return sorted by roll number for general table clarity (UI can sort by rank, score, etc.)
  return computed.sort((a, b) =>
    a.student.rollNumber.localeCompare(b.student.rollNumber, undefined, { numeric: true })
  );
}
