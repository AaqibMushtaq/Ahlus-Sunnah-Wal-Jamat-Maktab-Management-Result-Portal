/**
 * Ihya-ul-Makatib Khrew — Standardized 300-Mark Maktab Model
 * Pure calculation & validation helpers matching `005_maktab_model_exams_syllabus_expenses.sql`.
 */

import {
  isActiveRosterStudent,
  isArchivedStudent,
  isSuspendedStudent,
  resolveGrade,
  round2,
} from '@/lib/calculations';
export { isActiveRosterStudent, isArchivedStudent, isSuspendedStudent };
import type {
  AcademicSession,
  ApplicationSettings,
  AttendanceRecord,
  ComputedStudentResult,
  FeePayment,
  FeeWaiver,
  MaktabClass,
  PeriodAttendanceBreakdown,
  SavedExamFieldTemplate,
  SavedExamResultRecord,
  Student,
  StudentClassHistory,
  Subject,
  SubjectMarkBreakdown,
  TransferType,
} from '@/types/database';
import { generateId } from '@/lib/utils';

export type CanonicalDbExamType = 'monthly' | 'six_month' | 'yearly';
export type ExamType = CanonicalDbExamType | 'semester' | 'annual';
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
      if (!Number.isFinite(row.workingDays)) {
        rowError = 'Enter a valid number for working days.';
      } else if (row.workingDays < 0) {
        rowError = 'Working days cannot be negative.';
      } else if (!Number.isFinite(row.presentDays)) {
        rowError = 'Enter a valid number for present days.';
      } else if (row.presentDays < 0) {
        rowError = 'Present days cannot be negative.';
      } else if (round2(row.presentDays) > round2(row.workingDays)) {
        rowError = `Present (${round2(row.presentDays)}) cannot exceed working (${round2(row.workingDays)}).`;
      }
    }

    if (rowError) errors.push(`${row.monthKey}: ${rowError}`);

    const safeWorking = Math.max(0, Number.isFinite(row.workingDays) ? round2(row.workingDays) : 0);
    const safePresent = Math.max(0, Number.isFinite(row.presentDays) ? round2(row.presentDays) : 0);
    const monthPercent =
      safeWorking > 0 ? Math.round(((safePresent / safeWorking) * 100 + Number.EPSILON) * 10) / 10 : 0;

    totalWorkingDays = round2(totalWorkingDays + safeWorking);
    totalPresentDays = round2(totalPresentDays + safePresent);
    totalSundays += bounds.sundaysCount;

    if (validKey) {
      const mIdx = Number(row.monthKey.split('-')[1]) - 1;
      sundayParts.push(`${MONTH_SHORT_NAMES[mIdx]}: ${bounds.sundaysCount}`);
    }

    return {
      ...row,
      workingDays: safeWorking,
      presentDays: safePresent,
      fromDate: bounds.fromDate,
      tillDate: bounds.tillDate,
      daysInMonth: bounds.daysInMonth,
      sundaysCount: bounds.sundaysCount,
      monthPercent,
      error: rowError,
    };
  });

  const attendanceMarks =
    totalWorkingDays > 0 ? round2((totalPresentDays / totalWorkingDays) * 100) : 0;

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

// -----------------------------------------------------------------------------
// MIGRATION 008: CUSTOMIZABLE EXAM FIELDS & DYNAMIC MARKSHEET ENGINE
// -----------------------------------------------------------------------------

export type ExamFieldGroup = 'quran' | 'deeniyaat' | 'attendance';

export interface ExamFieldDefinition {
  id: string;
  key: string;
  group: ExamFieldGroup;
  label: string;
  maxMarks: number;
  order: number;
}

export interface ExamFieldTemplate {
  id: string;
  maktabId: string;
  scopeKey: string; // 'default' or classId
  firstAssessmentLabel?: string;
  firstAssessmentTotalLabel?: string;
  secondAssessmentLabel?: string;
  quranFields: ExamFieldDefinition[];
  deeniyaatFields: ExamFieldDefinition[];
  attendanceLabel: string;
  attendanceMaxMarks: number;
  updatedAt: string;
}

export interface ResolvedExamFieldTemplate extends SavedExamFieldTemplate {
  firstAssessmentLabel: string;
  firstAssessmentTotalLabel: string;
  secondAssessmentLabel: string;
}

export const DEFAULT_FIRST_ASSESSMENT_LABEL = 'First Assessment';
export const DEFAULT_FIRST_ASSESSMENT_TOTAL_LABEL = 'First Assessment Total';
export const DEFAULT_SECOND_ASSESSMENT_LABEL = 'Second Assessment';
export const DEFAULT_ATTENDANCE_LABEL = 'Attendance';

export const DEFAULT_QURAN_FIELDS: ExamFieldDefinition[] = [
  { id: 'qf-adayegi', key: 'adayigi', group: 'quran', label: 'Adayigi', maxMarks: 50, order: 0 },
  { id: 'qf-rawanee', key: 'rawani', group: 'quran', label: 'Rawani', maxMarks: 30, order: 1 },
  { id: 'qf-lehja', key: 'tajweed_qawaid', group: 'quran', label: 'Tajweed & Qawaid', maxMarks: 20, order: 2 },
];

export const DEFAULT_DEENIYAAT_FIELDS: ExamFieldDefinition[] = [
  { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat', label: 'Deeniyat', maxMarks: 100, order: 0 },
];

export function createDefaultExamFieldTemplate(): ResolvedExamFieldTemplate {
  return {
    firstAssessmentLabel: DEFAULT_FIRST_ASSESSMENT_LABEL,
    firstAssessmentTotalLabel: DEFAULT_FIRST_ASSESSMENT_TOTAL_LABEL,
    secondAssessmentLabel: DEFAULT_SECOND_ASSESSMENT_LABEL,
    quranFields: DEFAULT_QURAN_FIELDS.map((f) => ({ ...f })),
    deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS.map((f) => ({ ...f })),
    attendanceLabel: DEFAULT_ATTENDANCE_LABEL,
    attendanceMaxMarks: 100,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Resolves the active customizable exam template without ever mutating or dropping
 * custom fields/labels already saved for a Maktab.
 */
export function resolveEffectiveExamTemplate(
  tpl?: SavedExamFieldTemplate | null
): ResolvedExamFieldTemplate {
  const defaults = createDefaultExamFieldTemplate();
  const qFields =
    tpl?.quranFields && tpl.quranFields.length > 0
      ? tpl.quranFields.map((f, idx) => ({ ...f, order: idx }))
      : defaults.quranFields;
  const dFields =
    tpl?.deeniyaatFields && tpl.deeniyaatFields.length > 0
      ? tpl.deeniyaatFields.map((f, idx) => ({ ...f, order: idx }))
      : defaults.deeniyaatFields;

  const rawSubtotal = tpl?.firstAssessmentTotalLabel?.trim();
  const normalizedSubtotal =
    !rawSubtotal || rawSubtotal === '1st Assess. Total'
      ? DEFAULT_FIRST_ASSESSMENT_TOTAL_LABEL
      : rawSubtotal;

  return {
    firstAssessmentLabel:
      tpl?.firstAssessmentLabel?.trim() || DEFAULT_FIRST_ASSESSMENT_LABEL,
    firstAssessmentTotalLabel: normalizedSubtotal,
    secondAssessmentLabel:
      tpl?.secondAssessmentLabel?.trim() || DEFAULT_SECOND_ASSESSMENT_LABEL,
    quranFields: qFields,
    deeniyaatFields: dFields,
    attendanceLabel: tpl?.attendanceLabel?.trim() || DEFAULT_ATTENDANCE_LABEL,
    attendanceMaxMarks:
      Number.isFinite(tpl?.attendanceMaxMarks) && Number(tpl?.attendanceMaxMarks) > 0
        ? round2(Number(tpl?.attendanceMaxMarks))
        : 100,
    updatedAt: tpl?.updatedAt || defaults.updatedAt,
  };
}

/**
 * Maps both historical (Adayegi/Rawanee/Lehja) and current (Adayigi/Rawani/Tajweed & Qawaid)
 * field keys/labels cleanly onto the legacy Postgres 005 columns for backwards compatibility.
 */
export function matchLegacyBucketKind(
  field: Pick<ExamFieldDefinition, 'id' | 'key' | 'label'>
): 'adayegi' | 'rawanee' | 'lehja' | null {
  const sig = `${field.id} ${field.key} ${field.label}`.toLowerCase();
  if (sig.includes('adayeg') || sig.includes('adayig')) return 'adayegi';
  if (sig.includes('rawan')) return 'rawanee';
  if (sig.includes('lehja') || sig.includes('tajweed') || sig.includes('qawaid')) return 'lehja';
  return null;
}

/**
 * Resolves header & subtotal labels when displaying or exporting a saved exam result,
 * preserving historical snapshot labels (e.g. Adayegi/Rawanee/Makharij/Lehja) while
 * using the new Assessment labels for current & customized templates.
 */
export function resolveDisplayExamTemplate(
  savedExam?: Pick<SavedExamResultRecord, 'fieldSchemaSnapshot'> | null,
  activeTemplate?: SavedExamFieldTemplate | null
): ResolvedExamFieldTemplate {
  const snap = savedExam?.fieldSchemaSnapshot;
  const resolved = resolveEffectiveExamTemplate(snap ?? activeTemplate);
  const isLegacyRecordOrSnapshot =
    Boolean(savedExam && !snap) ||
    Boolean(
      snap &&
        !snap.firstAssessmentLabel &&
        !snap.firstAssessmentTotalLabel &&
        snap.quranFields?.some((f) => /rawanee|makharij|lehja/i.test(f.label))
    );

  if (isLegacyRecordOrSnapshot) {
    return {
      ...resolved,
      firstAssessmentLabel: snap?.firstAssessmentLabel?.trim() || 'Quran & Qaida',
      firstAssessmentTotalLabel: snap?.firstAssessmentTotalLabel?.trim() || 'Quran & Qaida Subtotal',
      secondAssessmentLabel: snap?.secondAssessmentLabel?.trim() || 'Deeniyaat',
    };
  }
  return resolved;
}

/**
 * Extracts a single template field's obtained & max marks for a ComputedStudentResult row,
 * supporting customScoresByFieldId snapshots, legacy buckets, and Subjects/Marks breakdowns.
 */
export function resolveTemplateFieldScore(
  result: ComputedStudentResult,
  field: ExamFieldDefinition,
  deeniyaatFieldCount = 1
): { obtained: number | null; maxMarks: number } {
  const saved = result.savedExam;
  const snapList =
    field.group === 'quran'
      ? saved?.fieldSchemaSnapshot?.quranFields
      : saved?.fieldSchemaSnapshot?.deeniyaatFields;
  const snapField = snapList?.find((sf) => sf.id === field.id);
  const effectiveMax = snapField?.maxMarks ?? field.maxMarks;

  if (saved?.customScoresByFieldId && Object.prototype.hasOwnProperty.call(saved.customScoresByFieldId, field.id)) {
    const val = saved.customScoresByFieldId[field.id];
    return {
      obtained: val !== null && val !== undefined ? round2(Number(val) || 0) : null,
      maxMarks: effectiveMax,
    };
  }

  if (saved && !saved.fieldSchemaSnapshot) {
    if (field.group === 'quran') {
      const bucket = matchLegacyBucketKind(field);
      if (bucket === 'adayegi') return { obtained: round2(saved.quranAdayegi ?? 0), maxMarks: 50 };
      if (bucket === 'rawanee') return { obtained: round2(saved.quranRawanee ?? 0), maxMarks: 30 };
      if (bucket === 'lehja') return { obtained: round2(saved.quranLehja ?? 0), maxMarks: 20 };
    } else if (field.group === 'deeniyaat' && deeniyaatFieldCount === 1) {
      return { obtained: round2(saved.deeniyaatObtained ?? 0), maxMarks: saved.deeniyaatMax || field.maxMarks };
    }
  }

  const byBreakdown = result.exam.breakdown.find(
    (b) =>
      b.subjectId === field.id ||
      b.subjectName.trim().toLowerCase() === field.label.trim().toLowerCase()
  );
  if (byBreakdown) {
    return {
      obtained: byBreakdown.obtainedMarks,
      maxMarks: byBreakdown.maxMarks || field.maxMarks,
    };
  }

  return { obtained: null, maxMarks: field.maxMarks };
}

/**
 * Builds dynamic headers and rows for Class-wise Results CSV/PDF exports using
 * the active customized assessment template.
 */
export function buildDynamicResultsTableExport(
  results: readonly ComputedStudentResult[],
  template?: SavedExamFieldTemplate | null,
  feeStatusLabelFn: (status: string) => string = (s) => s,
  ordinalFn: (n: number | null) => string = (n) => (n === null ? '' : String(n))
): { headers: string[]; rows: (string | number)[][] } {
  const tpl = resolveEffectiveExamTemplate(template);
  const qMax = round2(tpl.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0));
  const headers: string[] = [
    'Roll',
    'Student ID',
    'Name',
    'Father Name',
    'Class',
    ...tpl.quranFields.map((f) => `${tpl.firstAssessmentLabel} — ${f.label} (/${f.maxMarks})`),
    `${tpl.firstAssessmentTotalLabel} (/${qMax})`,
    ...tpl.deeniyaatFields.map((f) => `${tpl.secondAssessmentLabel} — ${f.label} (/${f.maxMarks})`),
    `${tpl.attendanceLabel} (/${tpl.attendanceMaxMarks})`,
    'Exam Total',
    'Exam Max',
    'Grand Total',
    'Grand Max',
    'Percentage',
    'Grade',
    'Fee Status',
    'Eligibility',
    'Official Rank',
    'Result',
  ];

  const rows = results.map((r) => {
    const qCells = tpl.quranFields.map((f) => {
      const cell = resolveTemplateFieldScore(r, f, tpl.deeniyaatFields.length);
      return cell.obtained !== null ? cell.obtained : '—';
    });
    const subtotalVal = r.savedExam
      ? r.savedExam.quranObtained
      : r.exam.breakdown.some((b) => b.groupId === 'quran')
        ? round2(r.exam.breakdown.filter((b) => b.groupId === 'quran').reduce((s, b) => s + (b.obtainedMarks ?? 0), 0))
        : '—';
    const dCells = tpl.deeniyaatFields.map((f) => {
      const cell = resolveTemplateFieldScore(r, f, tpl.deeniyaatFields.length);
      return cell.obtained !== null ? cell.obtained : '—';
    });

    return [
      r.student.rollNumber,
      r.student.studentCode,
      r.student.fullName,
      r.student.fatherName,
      r.className,
      ...qCells,
      subtotalVal,
      ...dCells,
      r.attendance.attendanceMarks,
      r.exam.examObtained,
      r.exam.examMaxMarks,
      r.grandTotal,
      r.grandMaxMarks,
      `${r.percentage}%`,
      r.grade,
      feeStatusLabelFn(r.fee.status),
      r.isRankingEligible ? 'Eligible' : 'Not Eligible',
      r.officialRank !== null ? ordinalFn(r.officialRank) : '',
      !r.isComplete ? 'Incomplete' : r.isPass ? 'Pass' : 'Fail',
    ];
  });

  return { headers, rows };
}

export interface ResultsTableLayoutPlan {
  showClassColumn: boolean;
  totalExamLeafColumns: number;
  totalLeafColumns: number;
  useDesktopFixedFit: boolean;
  colWidthsPct: {
    student: number;
    classCol: number;
    quranFields: number[];
    firstAssessmentTotal: number;
    deeniyaatFields: number[];
    attendance: number;
    grandTotal: number;
    percentage: number;
    grade: number;
    fee: number;
    rank: number;
    status: number;
    actions: number;
  };
}

/**
 * Computes responsive percentage column budgets for Class-wise Results so the
 * table fits cleanly inside 1280px/1440px desktop viewports with zero clipping.
 */
export function buildResultsTableLayout(
  selectedClassId: string,
  template: SavedExamFieldTemplate
): ResultsTableLayoutPlan {
  const showClassColumn = !selectedClassId || selectedClassId === 'all';
  const student = showClassColumn ? 13.2 : 17.0;
  const classCol = showClassColumn ? 8.0 : 0;
  const attendance = 6.2;
  const grandTotal = 6.6;
  const percentage = 4.5;
  const grade = 4.2;
  const fee = 5.5;
  const rank = 4.7;
  const status = 5.5;
  const actions = 8.4;

  const fixedSum =
    student + classCol + attendance + grandTotal + percentage + grade + fee + rank + status + actions;
  const examBudgetPct = Math.max(20, Number((100 - fixedSum).toFixed(4)));

  const qWeights = template.quranFields.map((f) => (f.label.trim().length > 10 ? 1.25 : 1.0));
  const subWeight = 1.48;
  // Give single-column Second Assessment extra width so "SECOND ASSESSMENT" never breaks mid-word
  const dWeights = template.deeniyaatFields.map((f) =>
    template.deeniyaatFields.length === 1 ? 1.78 : f.label.trim().length > 10 ? 1.25 : 1.15
  );
  const totalWeight =
    qWeights.reduce((acc, w) => acc + w, 0) + subWeight + dWeights.reduce((acc, w) => acc + w, 0) || 1;

  const scale = (w: number) => Number(((w / totalWeight) * examBudgetPct).toFixed(2));
  const quranFields = qWeights.map(scale);
  const deeniyaatFields = dWeights.map(scale);
  const allocatedExam =
    quranFields.reduce((acc, w) => acc + w, 0) + deeniyaatFields.reduce((acc, w) => acc + w, 0);
  const firstAssessmentTotal = Number(Math.max(4, examBudgetPct - allocatedExam).toFixed(2));

  const totalExamLeafColumns = template.quranFields.length + 1 + template.deeniyaatFields.length;
  const totalLeafColumns = 1 + (showClassColumn ? 1 : 0) + totalExamLeafColumns + 8;

  return {
    showClassColumn,
    totalExamLeafColumns,
    totalLeafColumns,
    useDesktopFixedFit: totalExamLeafColumns <= 8,
    colWidthsPct: {
      student,
      classCol,
      quranFields,
      firstAssessmentTotal,
      deeniyaatFields,
      attendance,
      grandTotal,
      percentage,
      grade,
      fee,
      rank,
      status,
      actions,
    },
  };
}

/**
 * Computes proportional screen-preview scale for the fixed-width desktop Result Card
 * so all sections fit within 100vh without shrinking inner columns or collapsing card width.
 */
export function computeResultPreviewScale(
  availableWidth: number,
  availableHeight: number,
  cardScrollHeight: number,
  desktopCardWidth = 820
): number {
  if (
    !Number.isFinite(availableWidth) ||
    !Number.isFinite(availableHeight) ||
    !Number.isFinite(cardScrollHeight) ||
    availableWidth <= 0 ||
    availableHeight <= 0 ||
    cardScrollHeight <= 0
  ) {
    return 1;
  }
  const raw = Math.min(1, availableHeight / cardScrollHeight, availableWidth / desktopCardWidth);
  return Math.max(0.45, Number(raw.toFixed(4)));
}

/**
 * Swaps adjacent items in an assessment group array and normalizes `order` indices.
 */
export function moveExamField(
  fields: readonly ExamFieldDefinition[],
  index: number,
  direction: 'up' | 'down'
): ExamFieldDefinition[] {
  const nextIndex = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || index >= fields.length || nextIndex < 0 || nextIndex >= fields.length) {
    return fields.map((f, idx) => ({ ...f, order: idx }));
  }
  const copy = fields.map((f) => ({ ...f }));
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, moved);
  return copy.map((f, idx) => ({ ...f, order: idx }));
}

export function validateExamFieldTemplate(
  quranFields: ExamFieldDefinition[],
  deeniyaatFields: ExamFieldDefinition[],
  attendanceMaxMarks: number,
  labels?: {
    firstAssessmentLabel?: string;
    firstAssessmentTotalLabel?: string;
    secondAssessmentLabel?: string;
    attendanceLabel?: string;
  }
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const firstName =
    labels?.firstAssessmentLabel !== undefined
      ? labels.firstAssessmentLabel.trim()
      : DEFAULT_FIRST_ASSESSMENT_LABEL;
  const subtotalName =
    labels?.firstAssessmentTotalLabel !== undefined
      ? labels.firstAssessmentTotalLabel.trim()
      : DEFAULT_FIRST_ASSESSMENT_TOTAL_LABEL;
  const secondName =
    labels?.secondAssessmentLabel !== undefined
      ? labels.secondAssessmentLabel.trim()
      : DEFAULT_SECOND_ASSESSMENT_LABEL;
  const attName =
    labels?.attendanceLabel !== undefined
      ? labels.attendanceLabel.trim()
      : DEFAULT_ATTENDANCE_LABEL;

  if (labels) {
    if (!firstName) errors.push('Group 1 assessment header label cannot be empty.');
    if (!subtotalName) errors.push('Group 1 subtotal label cannot be empty.');
    if (!secondName) errors.push('Group 2 assessment header label cannot be empty.');
    if (!attName) errors.push('Attendance section label cannot be empty.');
  }

  const g1 = firstName || DEFAULT_FIRST_ASSESSMENT_LABEL;
  const g2 = secondName || DEFAULT_SECOND_ASSESSMENT_LABEL;

  if (quranFields.length === 0) errors.push(`${g1} must have at least one field.`);
  if (deeniyaatFields.length === 0) errors.push(`${g2} must have at least one field.`);
  if (!Number.isFinite(attendanceMaxMarks) || attendanceMaxMarks <= 0) {
    errors.push(`${attName || DEFAULT_ATTENDANCE_LABEL} max marks must be greater than 0.`);
  }

  const checkGroup = (groupName: string, fields: ExamFieldDefinition[]) => {
    const seenLabels = new Set<string>();
    for (const f of fields) {
      const clean = f.label.trim().toLowerCase();
      if (!clean) errors.push(`${groupName}: field label cannot be empty.`);
      else if (seenLabels.has(clean)) errors.push(`${groupName}: duplicate field label "${f.label}".`);
      seenLabels.add(clean);
      if (!Number.isFinite(f.maxMarks) || f.maxMarks <= 0) {
        errors.push(`${groupName} ("${f.label || 'Unnamed'}"): max marks must be greater than 0.`);
      }
    }
  };

  checkGroup(g1, quranFields);
  checkGroup(g2, deeniyaatFields);
  return { ok: errors.length === 0, errors };
}

export function calculateDynamicExamTotals(params: {
  quranFields: ExamFieldDefinition[];
  deeniyaatFields: ExamFieldDefinition[];
  attendanceMaxMarks: number;
  scoresByFieldId: Record<string, number>;
  attendanceObtained: number;
}): {
  quranObtained: number;
  quranMax: number;
  deeniyaatObtained: number;
  deeniyaatMax: number;
  attendanceObtained: number;
  attendanceMax: number;
  grandObtained: number;
  grandMax: number;
  percentage: number;
  errors: string[];
} {
  const errors: string[] = [];
  const sumGroup = (fields: ExamFieldDefinition[]) => {
    let obtained = 0;
    let max = 0;
    for (const f of fields) {
      const raw = params.scoresByFieldId[f.id] ?? 0;
      if (!Number.isFinite(raw) || raw < 0) {
        errors.push(`${f.label}: score cannot be negative.`);
      } else if (raw > f.maxMarks) {
        errors.push(`${f.label}: score (${raw}) cannot exceed max marks (${f.maxMarks}).`);
      }
      obtained += Number.isFinite(raw) ? raw : 0;
      max += f.maxMarks;
    }
    return { obtained: round2(obtained), max: round2(max) };
  };

  const q = sumGroup(params.quranFields);
  const d = sumGroup(params.deeniyaatFields);
  const attMax = round2(params.attendanceMaxMarks);
  const attObt = round2(params.attendanceObtained);
  if (attObt < 0 || attObt > attMax) {
    errors.push(`Attendance (${attObt}) must be between 0 and ${attMax}.`);
  }

  const grandObtained = round2(q.obtained + d.obtained + attObt);
  const grandMax = round2(q.max + d.max + attMax);
  const percentage = grandMax > 0 ? round2((grandObtained / grandMax) * 100) : 0;

  return {
    quranObtained: q.obtained,
    quranMax: q.max,
    deeniyaatObtained: d.obtained,
    deeniyaatMax: d.max,
    attendanceObtained: attObt,
    attendanceMax: attMax,
    grandObtained,
    grandMax,
    percentage,
    errors,
  };
}

/**
 * Single-source-of-truth exam row resolver used by ResultsPage, StudentProfilePage,
 * ClassDetailPage, MeritListPage, StudentResultPage, and ReportsPage.
 * Prioritizes saved 300-mark `examResults` (even Draft/Pending — never showing 0/0!).
 */
export function resolveStudentExamRow(params: {
  studentId: string;
  sessionId: string;
  classId?: string;
  examResults: {
    id: string;
    sessionId: string;
    classId?: string;
    studentId: string;
    examDate: string;
    examStatus: ExamStatus;
    quranObtained: number;
    quranMax: number;
    deeniyaatObtained: number;
    deeniyaatMax: number;
    attendanceObtained: number;
    attendanceMax: number;
    attendancePresentDays?: number | null;
    attendanceWorkingDays?: number | null;
    attendanceSundaysCount?: number | null;
    grandObtained: number;
    grandMax: number;
    percentage: number;
  }[];
  feeStatus: string;
}): {
  hasSavedExam: boolean;
  examResultId?: string;
  examDate?: string;
  examStatus: ExamStatus | 'missing';
  examObtained: number;
  examMax: number;
  quranObtained: number;
  quranMax: number;
  deeniyaatObtained: number;
  deeniyaatMax: number;
  attendanceObtained: number;
  attendanceMax: number;
  attendanceDaysLabel: string | null;
  grandObtained: number;
  grandMax: number;
  percentage: number;
  isRankingEligible: boolean;
} {
  const matches = params.examResults
    .filter(
      (r) =>
        r.studentId === params.studentId &&
        r.sessionId === params.sessionId &&
        (!params.classId || !r.classId || r.classId === params.classId)
    )
    .sort((a, b) => b.examDate.localeCompare(a.examDate));

  const latest = matches[0];
  if (!latest) {
    return {
      hasSavedExam: false,
      examStatus: 'missing',
      examObtained: 0,
      examMax: 0,
      quranObtained: 0,
      quranMax: 100,
      deeniyaatObtained: 0,
      deeniyaatMax: 100,
      attendanceObtained: 0,
      attendanceMax: 100,
      attendanceDaysLabel: null,
      grandObtained: 0,
      grandMax: 300,
      percentage: 0,
      isRankingEligible: false,
    };
  }

  const feeOk = params.feeStatus === 'CLEARED' || params.feeStatus === 'WAIVED';
  const daysLabel =
    latest.attendancePresentDays !== null &&
    latest.attendancePresentDays !== undefined &&
    latest.attendanceWorkingDays !== null &&
    latest.attendanceWorkingDays !== undefined
      ? `${latest.attendancePresentDays}/${latest.attendanceWorkingDays} incl. ${latest.attendanceSundaysCount ?? 0} Sun`
      : null;

  return {
    hasSavedExam: true,
    examResultId: latest.id,
    examDate: latest.examDate,
    examStatus: latest.examStatus,
    examObtained: round2(latest.quranObtained + latest.deeniyaatObtained),
    examMax: round2(latest.quranMax + latest.deeniyaatMax),
    quranObtained: round2(latest.quranObtained),
    quranMax: round2(latest.quranMax),
    deeniyaatObtained: round2(latest.deeniyaatObtained),
    deeniyaatMax: round2(latest.deeniyaatMax),
    attendanceObtained: round2(latest.attendanceObtained),
    attendanceMax: round2(latest.attendanceMax),
    attendanceDaysLabel: daysLabel,
    grandObtained: round2(latest.grandObtained),
    grandMax: round2(latest.grandMax),
    percentage: round2(latest.percentage),
    isRankingEligible: latest.examStatus === 'published' && feeOk,
  };
}

export function normalizeExamBasis(examType?: string | null): CanonicalDbExamType {
  const clean = (examType || '').trim().toLowerCase();
  if (
    clean === 'yearly' ||
    clean === 'annual' ||
    clean === 'annual exam' ||
    clean === 'annual marks card' ||
    clean === 'annual / yearly exam' ||
    clean === 'yearly exam'
  ) {
    return 'yearly';
  }
  if (
    clean === 'six_month' ||
    clean === 'semester' ||
    clean === '6-month' ||
    clean === '6-month exam' ||
    clean === 'six-month' ||
    clean === 'six-month exam' ||
    clean === 'half-yearly' ||
    clean === 'half_yearly' ||
    clean === 'semester marks card' ||
    clean === 'semester / 6-month exam' ||
    clean === 'semester / six-month exam'
  ) {
    return 'six_month';
  }
  return 'monthly';
}

export function formatExamBasisLabel(examType: ExamType | string): string {
  const basis = normalizeExamBasis(examType);
  if (basis === 'six_month') return 'Semester / Six-Month Exam';
  if (basis === 'yearly') return 'Annual / Yearly Exam';
  return 'Monthly Exam';
}

export function formatExamCardTitle(examType?: ExamType | string | null): string {
  const basis = normalizeExamBasis(examType);
  if (basis === 'six_month') return 'Semester Marks Card';
  if (basis === 'yearly') return 'Annual Marks Card';
  return 'Monthly Marks Card';
}

export function formatExamShortLabel(examType: ExamType | string): string {
  const basis = normalizeExamBasis(examType);
  if (basis === 'six_month') return 'Semester';
  if (basis === 'yearly') return 'Annual';
  return 'Monthly';
}

export function formatRollNoPlain(rollNumber?: string | null): string {
  const stripped = (rollNumber ?? '').trim().replace(/^#+\s*/, '');
  return stripped || '—';
}

export function formatMonthShortLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return monthKey;
  return `${MONTH_SHORT_NAMES[m - 1]} ${y}`;
}

/**
 * Single source of truth overlay applied inside PortalContext.getClassResults()
 * so ResultsPage, StudentResultPage, MeritListPage, ReportsPage, ClassDetailPage,
 * DashboardPage, and PDF export all render identical saved 300-mark exam totals,
 * attendance rows, exam breakdown rows, grade, status, and official rank.
 */
export function applySavedExamResultsToClassResults(params: {
  baseResults: ComputedStudentResult[];
  examResults: SavedExamResultRecord[];
  session: AcademicSession;
  settings: ApplicationSettings;
  preferredExamIdByStudent?: Record<string, string>;
}): ComputedStudentResult[] {
  const { baseResults, examResults, session, settings, preferredExamIdByStudent } = params;
  if (!examResults || examResults.length === 0) return baseResults;

  let anyOverlaid = false;
  const overlaid: ComputedStudentResult[] = baseResults.map((base) => {
    const preferredId = preferredExamIdByStudent?.[base.student.id];
    const explicitPreferred = preferredId
      ? examResults.find(
          (er) => er.id === preferredId && er.studentId === base.student.id && er.sessionId === session.id
        )
      : undefined;
    const studentMatches = examResults
      .filter(
        (er) =>
          er.studentId === base.student.id &&
          er.sessionId === session.id &&
          (!er.classId || er.classId === base.student.classId)
      )
      .sort((a, b) => {
        const byDate = b.examDate.localeCompare(a.examDate);
        if (byDate !== 0) return byDate;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });

    const saved = explicitPreferred ?? studentMatches[0];
    if (!saved) return base;

    anyOverlaid = true;

    const quranObtained = round2(saved.quranObtained);
    const quranMax = round2(saved.quranMax || 100);
    const deeniyaatObtained = round2(saved.deeniyaatObtained);
    const deeniyaatMax = round2(saved.deeniyaatMax || 100);
    const examObtained = round2(quranObtained + deeniyaatObtained);
    const examMaxMarks = round2(quranMax + deeniyaatMax);
    const examPercentage = examMaxMarks > 0 ? round2((examObtained / examMaxMarks) * 100) : 0;

    const attObtained = round2(saved.attendanceObtained);
    const attMaxMarks = round2(saved.attendanceMax || 100);

    // Attendance breakdown: prefer saved monthly rows (incl. Sundays)
    let attBreakdown: PeriodAttendanceBreakdown[];
    let totalWorkingDays = 0;
    let totalPresentDays = 0;
    let totalAbsentDays = 0;
    let attPercentage = attMaxMarks > 0 ? round2((attObtained / attMaxMarks) * 100) : 0;

    if (saved.attendanceMonths && saved.attendanceMonths.length > 0) {
      attBreakdown = saved.attendanceMonths.map((row) => {
        const [y, m] = row.monthKey.split('-').map(Number);
        const working = round2(Math.max(0, Number(row.workingDays) || 0));
        const present = round2(Math.max(0, Number(row.presentDays) || 0));
        const absent = round2(Math.max(0, working - present));
        totalWorkingDays = round2(totalWorkingDays + working);
        totalPresentDays = round2(totalPresentDays + present);
        return {
          periodId: `saved-${row.monthKey}`,
          label: formatMonthShortLabel(row.monthKey),
          year: Number.isFinite(y) ? y : 0,
          month: Number.isFinite(m) ? m : 0,
          workingDays: working,
          presentDays: present,
          absentDays: absent,
        };
      });
      totalAbsentDays = round2(Math.max(0, totalWorkingDays - totalPresentDays));
      if (totalWorkingDays > 0) {
        attPercentage = round2((totalPresentDays / totalWorkingDays) * 100);
      }
    } else if (
      saved.attendanceWorkingDays !== null &&
      saved.attendanceWorkingDays !== undefined &&
      saved.attendanceWorkingDays > 0
    ) {
      totalWorkingDays = round2(Math.max(0, saved.attendanceWorkingDays));
      totalPresentDays = round2(Math.max(0, saved.attendancePresentDays ?? 0));
      totalAbsentDays = round2(Math.max(0, totalWorkingDays - totalPresentDays));
      attPercentage = totalWorkingDays > 0 ? round2((totalPresentDays / totalWorkingDays) * 100) : 0;
      attBreakdown = [
        {
          periodId: `saved-summary-${saved.id}`,
          label: 'Recorded Attendance Summary',
          year: 0,
          month: 0,
          workingDays: totalWorkingDays,
          presentDays: totalPresentDays,
          absentDays: totalAbsentDays,
        },
      ];
    } else {
      attBreakdown = [
        {
          periodId: `saved-direct-${saved.id}`,
          label: `Recorded Attendance Marks (${attObtained.toFixed(2)} / ${attMaxMarks})`,
          year: 0,
          month: 0,
          workingDays: attMaxMarks,
          presentDays: attObtained,
          absentDays: Math.max(0, round2(attMaxMarks - attObtained)),
        },
      ];
    }

    // Examination marks breakdown: use saved dynamic template schema when recorded,
    // otherwise preserve legacy 50/30/20 Quran + Deeniyaat components with per-field remarks.
    const lookupRemark = (...keys: (string | undefined)[]): string | undefined => {
      const sr = saved.subjectRemarks;
      if (!sr) return undefined;
      for (const k of keys) {
        if (!k) continue;
        const val = sr[k] ?? sr[k.toLowerCase()];
        if (val && val.trim()) return val.trim();
      }
      return undefined;
    };

    const tplSnapshot = saved.fieldSchemaSnapshot;
    const customScores = saved.customScoresByFieldId;
    const hasDynamicFields =
      Boolean(tplSnapshot && tplSnapshot.quranFields.length > 0 && customScores && Object.keys(customScores).length > 0);

    let examBreakdown: SubjectMarkBreakdown[];
    if (hasDynamicFields && tplSnapshot && customScores) {
      examBreakdown = [
        ...tplSnapshot.quranFields.map((f) => {
          const val = customScores[f.id];
          return {
            subjectId: f.id,
            subjectName: f.label,
            groupId: 'quran' as const,
            maxMarks: f.maxMarks,
            obtainedMarks: val !== undefined && val !== null ? round2(Number(val) || 0) : null,
            isAbsent: false,
            remarks: lookupRemark(f.id, f.key, f.label),
          };
        }),
        ...tplSnapshot.deeniyaatFields.map((f) => {
          const val = customScores[f.id];
          return {
            subjectId: f.id,
            subjectName: f.label,
            groupId: 'deeniyaat' as const,
            maxMarks: f.maxMarks,
            obtainedMarks:
              val !== undefined && val !== null
                ? round2(Number(val) || 0)
                : tplSnapshot.deeniyaatFields.length === 1
                  ? deeniyaatObtained
                  : null,
            isAbsent: false,
            remarks: lookupRemark(f.id, f.key, 'deeniyaat', f.label),
          };
        }),
      ];
    } else {
      const hasLegacyQuranSplit =
        (saved.quranAdayegi ?? 0) + (saved.quranRawanee ?? 0) + (saved.quranLehja ?? 0) > 0 ||
        quranMax === 100;

      examBreakdown = hasLegacyQuranSplit
        ? [
            {
              subjectId: `saved-adayegi-${saved.id}`,
              subjectName: 'Quran & Qaida — Adayegi',
              groupId: 'quran',
              maxMarks: 50,
              obtainedMarks: round2(saved.quranAdayegi),
              isAbsent: false,
              remarks: lookupRemark('qf-adayegi', 'adayegi'),
            },
            {
              subjectId: `saved-rawanee-${saved.id}`,
              subjectName: 'Quran & Qaida — Rawanee',
              groupId: 'quran',
              maxMarks: 30,
              obtainedMarks: round2(saved.quranRawanee),
              isAbsent: false,
              remarks: lookupRemark('qf-rawanee', 'rawanee'),
            },
            {
              subjectId: `saved-lehja-${saved.id}`,
              subjectName: 'Quran & Qaida — Lehja',
              groupId: 'quran',
              maxMarks: 20,
              obtainedMarks: round2(saved.quranLehja),
              isAbsent: false,
              remarks: lookupRemark('qf-lehja', 'lehja'),
            },
            {
              subjectId: `saved-deeniyaat-${saved.id}`,
              subjectName: 'Deeniyaat',
              groupId: 'deeniyaat',
              maxMarks: deeniyaatMax,
              obtainedMarks: deeniyaatObtained,
              isAbsent: false,
              remarks: lookupRemark('df-deeniyaat', 'deeniyaat'),
            },
          ]
        : [
            {
              subjectId: `saved-quran-${saved.id}`,
              subjectName: 'Quran & Qaida',
              groupId: 'quran',
              maxMarks: quranMax,
              obtainedMarks: quranObtained,
              isAbsent: false,
              remarks: lookupRemark('quran_subtotal', 'quran'),
            },
            {
              subjectId: `saved-deeniyaat-${saved.id}`,
              subjectName: 'Deeniyaat',
              groupId: 'deeniyaat',
              maxMarks: deeniyaatMax,
              obtainedMarks: deeniyaatObtained,
              isAbsent: false,
              remarks: lookupRemark('df-deeniyaat', 'deeniyaat'),
            },
          ];
    }

    const grandTotal = round2(saved.grandObtained ?? examObtained + attObtained);
    const grandMaxMarks = round2(saved.grandMax || examMaxMarks + attMaxMarks);
    const percentage = grandMaxMarks > 0 ? round2((grandTotal / grandMaxMarks) * 100) : 0;
    const { grade, remarks } = resolveGrade(percentage, settings.gradeBoundaries);
    const feeOk = base.fee.status === 'CLEARED' || base.fee.status === 'WAIVED';
    const isRankingEligible = saved.examStatus === 'published' && feeOk;

    let ineligibilityReason: string | null = null;
    if (saved.examStatus === 'draft') {
      ineligibilityReason = 'Draft exam — marks shown below; publish to assign official rank.';
    } else if (saved.examStatus === 'pending') {
      ineligibilityReason = 'Pending exam — marks shown below; publish to assign official rank.';
    } else if (!feeOk) {
      ineligibilityReason = 'Not eligible for official class ranking due to outstanding fees.';
    }

    return {
      ...base,
      attendance: {
        totalWorkingDays,
        totalPresentDays,
        totalAbsentDays,
        attendancePercentage: attPercentage,
        attendanceMarks: attObtained,
        attendanceMaxMarks: attMaxMarks,
        enteredPeriodsCount: attBreakdown.length,
        totalPeriodsCount: attBreakdown.length,
        hasMissingEntries: false,
        breakdown: attBreakdown,
      },
      exam: {
        examObtained,
        examMaxMarks,
        configuredExamMaxMarks: examMaxMarks,
        examPercentage,
        hasMaxMarksMismatch: false,
        enteredSubjectsCount: examBreakdown.length,
        totalSubjectsCount: examBreakdown.length,
        hasMissingMarks: false,
        breakdown: examBreakdown,
      },
      grandTotal,
      grandMaxMarks,
      percentage,
      grade,
      gradeRemarks: remarks,
      isComplete: true,
      isPass: percentage >= (session.passingPercentage ?? 33),
      isRankingEligible,
      ineligibilityReason,
      officialRank: null,
      savedExam: saved,
    };
  });

  if (!anyOverlaid) return baseResults;

  // Re-rank strictly eligible students within the class (matching strategy setting)
  const eligible = overlaid
    .filter((r) => r.isRankingEligible)
    .sort((a, b) => b.grandTotal - a.grandTotal);

  let prevScore: number | null = null;
  let prevRank = 0;
  eligible.forEach((row, idx) => {
    if (prevScore === null || Math.abs(row.grandTotal - prevScore) > 0.001) {
      prevRank = settings.rankingTieStrategy === 'dense' ? prevRank + 1 : idx + 1;
    }
    row.officialRank = prevRank;
    prevScore = row.grandTotal;
  });

  return overlaid;
}

// -----------------------------------------------------------------------------
// SHARED NATURAL CLASS SORTING & ARCHIVED STATUS HELPERS
// -----------------------------------------------------------------------------

export type ClassSortMode = 'natural' | 'name_asc' | 'code_asc' | 'students_desc';

export function isClassArchived(
  cls?: { isArchived?: boolean; status?: string; isActive?: boolean } | null
): boolean {
  if (!cls) return false;
  if (cls.isArchived === true) return true;
  if (cls.status === 'archived') return true;
  if (cls.isActive === false) return true;
  return false;
}

export function extractFirstNumber(text?: string | null): number | null {
  if (!text) return null;
  const match = text.match(/\d+/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? n : null;
}

export function sortClassesNaturally<
  T extends { id?: string; name: string; code?: string; displayOrder?: number; sortOrder?: number },
>(
  classes: readonly T[],
  mode: ClassSortMode = 'natural',
  studentCountsByClassId?: Record<string, number>
): T[] {
  const copy = [...classes];

  const compareNatural = (a: T, b: T): number => {
    const aNum = extractFirstNumber(a.name) ?? extractFirstNumber(a.code);
    const bNum = extractFirstNumber(b.name) ?? extractFirstNumber(b.code);

    if (aNum !== null && bNum !== null) {
      if (aNum !== bNum) return aNum - bNum;
    } else if (aNum !== null) {
      return -1;
    } else if (bNum !== null) {
      return 1;
    }

    const byName = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    if (byName !== 0) return byName;
    return (a.code ?? '').localeCompare(b.code ?? '', undefined, { numeric: true, sensitivity: 'base' });
  };

  return copy.sort((a, b) => {
    if (mode === 'name_asc') {
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    }
    if (mode === 'code_asc') {
      const byCode = (a.code ?? '').localeCompare(b.code ?? '', undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return byCode !== 0 ? byCode : compareNatural(a, b);
    }
    if (mode === 'students_desc') {
      const aCount = a.id ? (studentCountsByClassId?.[a.id] ?? 0) : 0;
      const bCount = b.id ? (studentCountsByClassId?.[b.id] ?? 0) : 0;
      if (bCount !== aCount) return bCount - aCount;
      return compareNatural(a, b);
    }
    return compareNatural(a, b);
  });
}

// -----------------------------------------------------------------------------
// 360° STUDENT PROFILE: COMBINED EXAMS SUMMARY & SAFE DELETE GUARD
// -----------------------------------------------------------------------------

export interface CombinedExamsSummary {
  recordedCount: number; // distinct exam types recorded (0..3)
  totalSlots: 3;
  recordedTypes: ExamType[];
  missingTypes: ExamType[];
  combinedObtained: number;
  combinedMax: number;
  combinedPercentage: number;
  avgObtained: number;
  avgMax: number;
  examCount: number;
  hasExams: boolean;
}

const STANDARD_EXAM_TYPES: CanonicalDbExamType[] = ['monthly', 'six_month', 'yearly'];

export function calculateCombinedExamsSummary(
  examResults: readonly Pick<SavedExamResultRecord, 'examType' | 'grandObtained' | 'grandMax'>[]
): CombinedExamsSummary {
  if (!examResults || examResults.length === 0) {
    return {
      recordedCount: 0,
      totalSlots: 3,
      recordedTypes: [],
      missingTypes: [...STANDARD_EXAM_TYPES],
      combinedObtained: 0,
      combinedMax: 0,
      combinedPercentage: 0,
      avgObtained: 0,
      avgMax: 0,
      examCount: 0,
      hasExams: false,
    };
  }

  const typeSet = new Set<CanonicalDbExamType>();
  let sumObtained = 0;
  let sumMax = 0;

  for (const ex of examResults) {
    typeSet.add(normalizeExamBasis(ex.examType));
    sumObtained += Number.isFinite(ex.grandObtained) ? ex.grandObtained : 0;
    sumMax += Number.isFinite(ex.grandMax) ? ex.grandMax : 0;
  }

  const recordedTypes = STANDARD_EXAM_TYPES.filter((t) => typeSet.has(t));
  const missingTypes = STANDARD_EXAM_TYPES.filter((t) => !typeSet.has(t));
  const combinedObtained = round2(sumObtained);
  const combinedMax = round2(sumMax);
  const combinedPercentage = combinedMax > 0 ? round2((combinedObtained / combinedMax) * 100) : 0;
  const examCount = examResults.length;
  const avgObtained = round2(combinedObtained / examCount);
  const avgMax = round2(combinedMax / examCount);

  return {
    recordedCount: recordedTypes.length,
    totalSlots: 3,
    recordedTypes,
    missingTypes,
    combinedObtained,
    combinedMax,
    combinedPercentage,
    avgObtained,
    avgMax,
    examCount,
    hasExams: true,
  };
}

export interface StudentDeleteGuardResult {
  canHardDelete: boolean;
  hasLinkedRecords: boolean;
  feePaymentCount: number;
  feeWaiverCount: number;
  examResultCount: number;
  legacyMarkCount: number;
  attendanceCount: number;
  classHistoryCount: number;
  totalLinked: number;
  reason: string | null;
}

export function getStudentDeleteGuard(params: {
  studentId: string;
  feePayments: readonly { studentId: string }[];
  feeWaivers?: readonly { studentId: string }[];
  examResults: readonly { studentId: string }[];
  studentMarks: readonly { studentId: string }[];
  attendanceRecords: readonly { studentId: string }[];
  classHistory?: readonly { studentId: string }[];
}): StudentDeleteGuardResult {
  const feePaymentCount = params.feePayments.filter((p) => p.studentId === params.studentId).length;
  const feeWaiverCount = (params.feeWaivers ?? []).filter((w) => w.studentId === params.studentId).length;
  const examResultCount = params.examResults.filter((e) => e.studentId === params.studentId).length;
  const legacyMarkCount = params.studentMarks.filter((m) => m.studentId === params.studentId).length;
  const attendanceCount = params.attendanceRecords.filter((a) => a.studentId === params.studentId).length;
  const classHistoryCount = (params.classHistory ?? []).filter((h) => h.studentId === params.studentId).length;
  const totalLinked =
    feePaymentCount + feeWaiverCount + examResultCount + legacyMarkCount + attendanceCount + classHistoryCount;

  if (totalLinked === 0) {
    return {
      canHardDelete: true,
      hasLinkedRecords: false,
      feePaymentCount,
      feeWaiverCount,
      examResultCount,
      legacyMarkCount,
      attendanceCount,
      classHistoryCount,
      totalLinked,
      reason: null,
    };
  }

  const parts: string[] = [];
  if (examResultCount > 0) parts.push(`${examResultCount} exam result${examResultCount === 1 ? '' : 's'}`);
  if (feePaymentCount > 0) parts.push(`${feePaymentCount} fee payment${feePaymentCount === 1 ? '' : 's'}`);
  if (feeWaiverCount > 0) parts.push(`${feeWaiverCount} fee waiver${feeWaiverCount === 1 ? '' : 's'}`);
  if (legacyMarkCount > 0) parts.push(`${legacyMarkCount} subject mark${legacyMarkCount === 1 ? '' : 's'}`);
  if (attendanceCount > 0) parts.push(`${attendanceCount} attendance record${attendanceCount === 1 ? '' : 's'}`);
  if (classHistoryCount > 0) parts.push(`${classHistoryCount} class transfer${classHistoryCount === 1 ? '' : 's'}`);

  return {
    canHardDelete: false,
    hasLinkedRecords: true,
    feePaymentCount,
    feeWaiverCount,
    examResultCount,
    legacyMarkCount,
    attendanceCount,
    classHistoryCount,
    totalLinked,
    reason: `Hard delete blocked to preserve history (${parts.join(' • ')}). Archive the student instead.`,
  };
}

/**
 * Computes the lowest positive integer roll number not currently occupied by an active student
 * inside the target (classId, sessionId, maktabId) roster.
 */
export function suggestNextFreeRollForClass(params: {
  classId: string;
  sessionId?: string | null;
  maktabId?: string | null;
  students: readonly Student[];
}): string {
  if (!params.classId) return '1';
  const activeInClass = params.students.filter(
    (s) =>
      s.classId === params.classId &&
      (!params.sessionId || s.sessionId === params.sessionId) &&
      (!params.maktabId || !s.maktabId || s.maktabId === params.maktabId) &&
      isActiveRosterStudent(s)
  );
  const takenLower = new Set(activeInClass.map((s) => s.rollNumber.trim().toLowerCase()));
  const usedNumeric = new Set<number>();
  for (const s of activeInClass) {
    const trimmed = s.rollNumber.trim();
    if (/^\d+$/.test(trimmed)) usedNumeric.add(Number.parseInt(trimmed, 10));
  }
  let nextNum = 1;
  while (usedNumeric.has(nextNum) || takenLower.has(String(nextNum))) {
    nextNum += 1;
  }
  return String(nextNum);
}

/**
 * Resolves the initial class UUID for the Add Student dialog:
 * - Honors an active filtered class UUID if valid & non-archived in scope.
 * - Otherwise returns '' so admins pick intentionally instead of silently falling back to classes[0].
 */
export function resolveAddStudentInitialClass(params: {
  classFilter?: string | null;
  scopedClasses: readonly MaktabClass[];
}): string {
  const cleanFilter = params.classFilter?.trim() || '';
  if (!cleanFilter || cleanFilter === 'all') return '';
  const match = params.scopedClasses.find((c) => c.id === cleanFilter && !isClassArchived(c));
  return match?.id ?? '';
}

/**
 * Validates that a chosen classId corresponds to an active, non-archived class belonging
 * to the target Maktab before creating a student record. Never falls back to classes[0].
 */
export function validateEnrollClassSelection(params: {
  classId?: string | null;
  targetMaktabId?: string | null;
  classes: readonly MaktabClass[];
  requireUuid?: boolean;
}): { ok: true; targetClass: MaktabClass } | { ok: false; error: string } {
  const cleanId = params.classId?.trim() || '';
  if (!cleanId) {
    return { ok: false, error: 'Please select a valid active class before enrolling.' };
  }
  if (
    params.requireUuid &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cleanId)
  ) {
    return { ok: false, error: 'Selected class ID is invalid. Refresh classes and try again.' };
  }
  const match = params.classes.find((c) => c.id === cleanId);
  if (!match || isClassArchived(match)) {
    return {
      ok: false,
      error: 'Selected class does not exist or is archived. Choose an active class.',
    };
  }
  if (match.maktabId && params.targetMaktabId && match.maktabId !== params.targetMaktabId) {
    return {
      ok: false,
      error: 'Selected class belongs to a different Maktab. Switch Maktab or pick a valid class.',
    };
  }
  return { ok: true, targetClass: match };
}

export interface ClassDeleteGuardResult {
  canHardDelete: boolean;
  hasLinkedRecords: boolean;
  activeStudentCount: number;
  archivedStudentCount: number;
  totalStudentCount: number;
  examResultCount: number;
  subjectCount: number;
  examGroupCount: number;
  classHistoryCount: number;
  totalLinked: number;
  reason: string | null;
}

export function getClassDeleteGuard(params: {
  classId: string;
  students: readonly Pick<Student, 'id' | 'classId' | 'status' | 'archived' | 'isArchived' | 'archivedAt' | 'deletedAt'>[];
  examResults: readonly { classId?: string | null }[];
  subjects?: readonly { classId?: string | null }[];
  examinationGroups?: readonly { classId?: string | null }[];
  classHistory?: readonly { fromClassId: string; toClassId: string }[];
}): ClassDeleteGuardResult {
  const matchedStudents = params.students.filter((s) => s.classId === params.classId);
  const activeStudentCount = matchedStudents.filter((s) => isActiveRosterStudent(s)).length;
  const archivedStudentCount = matchedStudents.length - activeStudentCount;
  const totalStudentCount = matchedStudents.length;
  const examResultCount = params.examResults.filter((e) => e.classId === params.classId).length;
  const subjectCount = (params.subjects ?? []).filter((sub) => sub.classId === params.classId).length;
  const examGroupCount = (params.examinationGroups ?? []).filter((g) => g.classId === params.classId).length;
  const classHistoryCount = (params.classHistory ?? []).filter(
    (h) => h.fromClassId === params.classId || h.toClassId === params.classId
  ).length;
  const totalLinked =
    totalStudentCount + examResultCount + subjectCount + examGroupCount + classHistoryCount;

  if (totalLinked === 0) {
    return {
      canHardDelete: true,
      hasLinkedRecords: false,
      activeStudentCount,
      archivedStudentCount,
      totalStudentCount,
      examResultCount,
      subjectCount,
      examGroupCount,
      classHistoryCount,
      totalLinked,
      reason: null,
    };
  }

  const parts: string[] = [];
  if (activeStudentCount > 0) parts.push(`${activeStudentCount} active student${activeStudentCount === 1 ? '' : 's'}`);
  if (archivedStudentCount > 0) parts.push(`${archivedStudentCount} archived/inactive student${archivedStudentCount === 1 ? '' : 's'}`);
  if (examResultCount > 0) parts.push(`${examResultCount} exam result${examResultCount === 1 ? '' : 's'}`);
  if (subjectCount > 0) parts.push(`${subjectCount} subject${subjectCount === 1 ? '' : 's'}`);
  if (examGroupCount > 0) parts.push(`${examGroupCount} exam group${examGroupCount === 1 ? '' : 's'}`);
  if (classHistoryCount > 0) parts.push(`${classHistoryCount} class transfer record${classHistoryCount === 1 ? '' : 's'}`);

  return {
    canHardDelete: false,
    hasLinkedRecords: true,
    activeStudentCount,
    archivedStudentCount,
    totalStudentCount,
    examResultCount,
    subjectCount,
    examGroupCount,
    classHistoryCount,
    totalLinked,
    reason: `Class has linked records (${parts.join(' • ')}). Archive this class or reassign students first.`,
  };
}

/**
 * Pre-suggests the next logical class when opening the Transfer modal using natural class order.
 * Prefers moving forward (next class), and falls back cleanly to the immediate previous class when at the top.
 */
export function suggestNextClassForTransfer(
  currentClassId: string,
  activeClasses: readonly MaktabClass[]
): string {
  const ordered = sortClassesNaturally(activeClasses.filter((c) => !c.isArchived));
  if (ordered.length === 0) return '';
  const idx = ordered.findIndex((c) => c.id === currentClassId);
  if (idx >= 0 && idx + 1 < ordered.length) {
    return ordered[idx + 1].id;
  }
  if (idx > 0) {
    return ordered[idx - 1].id;
  }
  const fallback = ordered.find((c) => c.id !== currentClassId);
  return fallback?.id ?? '';
}

/**
 * Suggests the next available roll number in the destination class & session.
 */
export function suggestNextRollNumber(
  targetClassId: string,
  targetSessionId: string,
  students: readonly Student[]
): string {
  const roster = students.filter(
    (s) => s.classId === targetClassId && s.sessionId === targetSessionId && isActiveRosterStudent(s)
  );
  let maxNumeric = 0;
  for (const st of roster) {
    const num = Number.parseInt(String(st.rollNumber).replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(num) && num > maxNumeric) maxNumeric = num;
  }
  return String(Math.max(roster.length, maxNumeric) + 1);
}

export interface TransferRollResolution {
  suggestedRoll: string;
  keptCurrentRoll: boolean;
  occupiedByActiveStudentName: string | null;
  nextFreeRoll: string;
  targetDirection: 'forward' | 'back' | 'switch';
}

/**
 * Checks whether a roll number collides with another ACTIVE student in the target class & session.
 * Archived, inactive, transferred, and suspended students never cause collisions.
 */
export function findActiveRollConflict(params: {
  rollNumber: string;
  targetClassId: string;
  targetSessionId: string | null | undefined;
  excludeStudentId: string;
  students: readonly Student[];
  maktabId?: string | null;
}): Student | undefined {
  const normalized = params.rollNumber.trim().toLowerCase();
  if (!normalized || !params.targetSessionId) return undefined;
  return params.students.find(
    (s) =>
      s.id !== params.excludeStudentId &&
      s.sessionId === params.targetSessionId &&
      s.classId === params.targetClassId &&
      (!params.maktabId || !s.maktabId || s.maktabId === params.maktabId) &&
      isActiveRosterStudent(s) &&
      s.rollNumber.trim().toLowerCase() === normalized
  );
}

/**
 * Smart roll resolution for bidirectional class transfers:
 * - Keeps the student's current roll number if no active student holds it in the target class.
 * - Otherwise auto-suggests the lowest available numeric roll number and names the active holder.
 */
export function resolveTransferRollSuggestion(params: {
  student: Pick<Student, 'id' | 'rollNumber' | 'classId' | 'maktabId'>;
  targetClassId: string;
  targetSessionId: string | null | undefined;
  students: readonly Student[];
  activeClasses?: readonly MaktabClass[];
}): TransferRollResolution {
  const { student, targetClassId, targetSessionId, students, activeClasses = [] } = params;
  const activeInTarget = targetSessionId
    ? students.filter(
        (s) =>
          s.id !== student.id &&
          s.sessionId === targetSessionId &&
          s.classId === targetClassId &&
          (!student.maktabId || !s.maktabId || s.maktabId === student.maktabId) &&
          isActiveRosterStudent(s)
      )
    : [];

  const takenLower = new Set(activeInTarget.map((s) => s.rollNumber.trim().toLowerCase()));
  const usedNumeric = new Set<number>();
  for (const s of activeInTarget) {
    const trimmed = s.rollNumber.trim();
    if (/^\d+$/.test(trimmed)) {
      usedNumeric.add(Number.parseInt(trimmed, 10));
    }
  }
  let nextNum = 1;
  while (usedNumeric.has(nextNum) || takenLower.has(String(nextNum))) {
    nextNum += 1;
  }
  const nextFreeRoll = String(nextNum);

  const currentTrimmed = student.rollNumber.trim();
  const holderOfCurrent = currentTrimmed
    ? activeInTarget.find((s) => s.rollNumber.trim().toLowerCase() === currentTrimmed.toLowerCase())
    : undefined;

  const keptCurrentRoll = Boolean(currentTrimmed && !holderOfCurrent);
  const suggestedRoll = keptCurrentRoll ? currentTrimmed : nextFreeRoll;

  let targetDirection: 'forward' | 'back' | 'switch' = 'switch';
  if (activeClasses.length > 0) {
    const ordered = sortClassesNaturally(activeClasses.filter((c) => !isClassArchived(c)));
    const curIdx = ordered.findIndex((c) => c.id === student.classId);
    const nextIdx = ordered.findIndex((c) => c.id === targetClassId);
    if (curIdx >= 0 && nextIdx >= 0) {
      targetDirection = nextIdx > curIdx ? 'forward' : nextIdx < curIdx ? 'back' : 'switch';
    }
  }

  return {
    suggestedRoll,
    keptCurrentRoll,
    occupiedByActiveStudentName: holderOfCurrent?.fullName ?? null,
    nextFreeRoll,
    targetDirection,
  };
}

/**
 * Infers Promotion vs Demotion based on natural class ordering:
 * - targetIndex < sourceIndex -> 'demoted'
 * - targetIndex > sourceIndex, equal, or unknown -> 'promoted'
 */
export function inferTransferTypeForTargetClass(
  currentClassId: string,
  targetClassId: string,
  activeClasses: readonly MaktabClass[]
): TransferType {
  if (!currentClassId || !targetClassId || currentClassId === targetClassId) return 'promoted';
  const ordered = sortClassesNaturally(activeClasses.filter((c) => !isClassArchived(c)));
  const sourceIdx = ordered.findIndex((c) => c.id === currentClassId);
  const targetIdx = ordered.findIndex((c) => c.id === targetClassId);
  if (sourceIdx >= 0 && targetIdx >= 0 && targetIdx < sourceIdx) {
    return 'demoted';
  }
  return 'promoted';
}

/**
 * Returns the student's most recent class transfer entry cleanly without mutating input.
 */
export function getLatestStudentTransferEntry(
  studentId: string,
  classHistory?: readonly StudentClassHistory[]
): StudentClassHistory | null {
  if (!classHistory || classHistory.length === 0) return null;
  const matches = classHistory.filter((h) => h.studentId === studentId);
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const byDate = (b.transferDate || '').localeCompare(a.transferDate || '');
    if (byDate !== 0) return byDate;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  return matches[0] ?? null;
}

/**
 * Demotion-only "Transferred" tag rule:
 * Returns true ONLY if the latest transfer was explicitly a demotion ('demoted').
 * Any subsequent promotion clears the tag automatically.
 */
export function isStudentTaggedTransferred(
  studentId: string,
  classHistory?: readonly StudentClassHistory[]
): boolean {
  const latest = getLatestStudentTransferEntry(studentId, classHistory);
  return Boolean(latest && latest.transferType === 'demoted');
}

export interface RestoreRollResolution {
  canKeepOriginalRoll: boolean;
  resolvedRollNumber: string;
  conflictHolderName: string | null;
}

/**
 * Checks whether an archived/inactive student can keep their original roll number on restore.
 * If another active student in the same (maktabId, sessionId, classId) now holds it,
 * keeps the active student's roll untouched and resolves the next free positive roll number.
 */
export function resolveRestoreRollNumber(params: {
  student: Pick<Student, 'id' | 'rollNumber' | 'classId' | 'sessionId' | 'maktabId'>;
  students: readonly Student[];
  targetClassId?: string;
  targetRollNumber?: string;
}): RestoreRollResolution {
  const classId = params.targetClassId || params.student.classId;
  const desiredRoll = (params.targetRollNumber ?? params.student.rollNumber).trim();
  const conflict = desiredRoll
    ? findActiveRollConflict({
        rollNumber: desiredRoll,
        targetClassId: classId,
        targetSessionId: params.student.sessionId,
        excludeStudentId: params.student.id,
        students: params.students,
        maktabId: params.student.maktabId,
      })
    : undefined;

  if (!conflict && desiredRoll) {
    return {
      canKeepOriginalRoll: true,
      resolvedRollNumber: desiredRoll,
      conflictHolderName: null,
    };
  }

  const activeInClass = params.students.filter(
    (s) =>
      s.id !== params.student.id &&
      s.sessionId === params.student.sessionId &&
      s.classId === classId &&
      (!params.student.maktabId || !s.maktabId || s.maktabId === params.student.maktabId) &&
      isActiveRosterStudent(s)
  );
  const takenLower = new Set(activeInClass.map((s) => s.rollNumber.trim().toLowerCase()));
  const usedNumeric = new Set<number>();
  for (const s of activeInClass) {
    const trimmed = s.rollNumber.trim();
    if (/^\d+$/.test(trimmed)) usedNumeric.add(Number.parseInt(trimmed, 10));
  }
  let nextNum = 1;
  while (usedNumeric.has(nextNum) || takenLower.has(String(nextNum))) {
    nextNum += 1;
  }

  return {
    canKeepOriginalRoll: false,
    resolvedRollNumber: String(nextNum),
    conflictHolderName: conflict?.fullName ?? null,
  };
}

/**
 * Builds an immutable class transfer history snapshot capturing the student's outgoing class,
 * session, transfer type ('promoted' | 'demoted'), previous roll number, and summary of marks earned.
 */
export function buildTransferClassHistoryEntry(params: {
  id?: string;
  maktabId?: string | null;
  student: Student;
  fromClassName: string;
  toClassId: string;
  toClassName: string;
  sessionName: string;
  toSessionId?: string | null;
  toSessionName?: string | null;
  newRollNumber: string;
  transferDate: string;
  transferType?: TransferType;
  reason?: string;
  examResults: readonly SavedExamResultRecord[];
  createdAt?: string;
}): StudentClassHistory {
  const { student, examResults } = params;
  const outgoingExams = examResults.filter(
    (er) =>
      er.studentId === student.id &&
      er.sessionId === student.sessionId &&
      (!er.classId || er.classId === student.classId)
  );
  const summary = calculateCombinedExamsSummary(outgoingExams);

  return {
    id: params.id ?? generateId(),
    maktabId: params.maktabId ?? student.maktabId ?? null,
    studentId: student.id,
    fromClassId: student.classId,
    fromClassName: params.fromClassName,
    toClassId: params.toClassId,
    toClassName: params.toClassName,
    sessionId: student.sessionId,
    sessionName: params.sessionName,
    toSessionId: params.toSessionId ?? student.sessionId,
    toSessionName: params.toSessionName ?? params.sessionName,
    previousRollNumber: student.rollNumber,
    newRollNumber: params.newRollNumber.trim(),
    transferDate: params.transferDate || new Date().toISOString().slice(0, 10),
    transferType: params.transferType ?? 'promoted',
    reason: params.reason?.trim() || null,
    marksSummary: {
      examCount: summary.examCount,
      combinedObtained: summary.combinedObtained,
      combinedMax: summary.combinedMax,
      combinedPercentage: summary.combinedPercentage,
    },
    createdAt: params.createdAt ?? new Date().toISOString(),
  };
}

/**
 * Returns saved exam records belonging strictly to a past Class History entry.
 */
export function getHistoryEntryExams(
  entry: Pick<StudentClassHistory, 'studentId' | 'fromClassId' | 'sessionId'>,
  examResults: readonly SavedExamResultRecord[]
): SavedExamResultRecord[] {
  return examResults
    .filter(
      (er) =>
        er.studentId === entry.studentId &&
        er.sessionId === entry.sessionId &&
        er.classId === entry.fromClassId
    )
    .sort((a, b) => {
      const byDate = b.examDate.localeCompare(a.examDate);
      if (byDate !== 0) return byDate;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
}

// -----------------------------------------------------------------------------
// MULTI-MAKTAB SCOPING & SUPER ADMIN ROLLUP HELPERS (Ihya-ul-Makatib Khrew)
// -----------------------------------------------------------------------------

export function canSwitchActiveMaktab(
  role: string | null | undefined,
  targetMaktabId: string | null,
  assignedMaktabId: string | null | undefined
): boolean {
  if (role === 'super_admin') return true;
  if (!assignedMaktabId) return false;
  return targetMaktabId === assignedMaktabId;
}

export interface PerMaktabRollupRow {
  maktabId: string;
  studentCount: number;
  classCount: number;
  feeCollected: number;
  manualCollected: number;
  autoCollected: number;
  pendingDues: number;
}

export interface SuperAdminRollup {
  totalMaktabs: number;
  activeMaktabs: number;
  pendingMaktabs: number;
  pendingUsers: number;
  totalStudents: number;
  totalClasses: number;
  totalCollected: number;
  manualCollected: number;
  autoCollected: number;
  totalDues: number;
  byMaktabId: Record<string, PerMaktabRollupRow>;
}

export function computeSuperAdminRollup(params: {
  maktabs: readonly { id: string; status: string }[];
  pendingRequests?: readonly { status: string }[];
  overviewStats?: readonly Record<string, unknown>[];
  fallbackStudentsCount?: number;
  fallbackClassesCount?: number;
  fallbackManualCollected?: number;
  fallbackAutoCollected?: number;
  fallbackPendingDues?: number;
}): SuperAdminRollup {
  const { maktabs, pendingRequests = [], overviewStats = [] } = params;
  const byMaktabId: Record<string, PerMaktabRollupRow> = {};

  for (const m of maktabs) {
    byMaktabId[m.id] = {
      maktabId: m.id,
      studentCount: 0,
      classCount: 0,
      feeCollected: 0,
      manualCollected: 0,
      autoCollected: 0,
      pendingDues: 0,
    };
  }

  let totalStudents = 0;
  let totalClasses = 0;
  let totalCollected = 0;
  let manualCollected = 0;
  let autoCollected = 0;
  let totalDues = 0;

  if (overviewStats.length > 0) {
    for (const row of overviewStats) {
      const mId = String(row.maktab_id ?? row.id ?? '');
      if (!mId) continue;
      const studentCount = Number(row.student_count ?? row.total_students ?? 0) || 0;
      const classCount = Number(row.class_count ?? row.total_classes ?? 0) || 0;
      const feeCollected = Number(row.fee_collected ?? row.total_collected ?? 0) || 0;
      const rowManual = Number(row.fee_collected_manual ?? feeCollected) || 0;
      const rowAuto = Number(row.fee_collected_auto ?? 0) || 0;
      const pendingDues = Number(row.pending_dues ?? row.total_outstanding ?? 0) || 0;

      byMaktabId[mId] = {
        maktabId: mId,
        studentCount,
        classCount,
        feeCollected: round2(feeCollected),
        manualCollected: round2(rowManual),
        autoCollected: round2(rowAuto),
        pendingDues: round2(pendingDues),
      };

      totalStudents += studentCount;
      totalClasses += classCount;
      totalCollected += feeCollected;
      manualCollected += rowManual;
      autoCollected += rowAuto;
      totalDues += pendingDues;
    }
  } else {
    totalStudents = params.fallbackStudentsCount ?? 0;
    totalClasses = params.fallbackClassesCount ?? 0;
    manualCollected = params.fallbackManualCollected ?? 0;
    autoCollected = params.fallbackAutoCollected ?? 0;
    totalCollected = manualCollected + autoCollected;
    totalDues = params.fallbackPendingDues ?? 0;
  }

  return {
    totalMaktabs: maktabs.length,
    activeMaktabs: maktabs.filter((m) => m.status === 'active').length,
    pendingMaktabs: maktabs.filter((m) => m.status === 'pending').length,
    pendingUsers: pendingRequests.filter((p) => p.status === 'pending').length,
    totalStudents,
    totalClasses,
    totalCollected: round2(totalCollected),
    manualCollected: round2(manualCollected),
    autoCollected: round2(autoCollected),
    totalDues: round2(totalDues),
    byMaktabId,
  };
}

export type ResultRowKind =
  | 'quran_component'
  | 'quran_subtotal'
  | 'deeniyaat'
  | 'attendance'
  | 'grand_total'
  | 'other_subject';

export interface ScopedResultStatusBadge {
  showBadge: boolean;
  tone?: 'green' | 'red' | 'amber' | 'navy';
  statusKey?: 'passed' | 'failed' | 'pending' | 'grade';
}

/**
 * Enforces Result Card badge scoping:
 * - Passed/Failed badges render ONLY on 'quran_subtotal' and 'deeniyaat'
 * - Never shows Passed on sub-components (Adayegi, Rawanee, Lehja) or Attendance
 * - Grand Total renders the Grade badge
 */
export function resolveScopedResultRowBadge(params: {
  rowKind: ResultRowKind;
  obtainedMarks?: number | null;
  maxMarks?: number;
  passingPercentage?: number;
  grade?: string;
}): ScopedResultStatusBadge {
  const { rowKind, obtainedMarks, maxMarks = 100, passingPercentage = 33, grade } = params;

  if (rowKind === 'grand_total') {
    return {
      showBadge: Boolean(grade),
      tone: 'navy',
      statusKey: 'grade',
    };
  }

  if (rowKind !== 'quran_subtotal' && rowKind !== 'deeniyaat') {
    return { showBadge: false };
  }

  if (obtainedMarks === null || obtainedMarks === undefined || maxMarks <= 0) {
    return { showBadge: true, tone: 'amber', statusKey: 'pending' };
  }

  const pct = (obtainedMarks / maxMarks) * 100;
  return pct >= passingPercentage
    ? { showBadge: true, tone: 'green', statusKey: 'passed' }
    : { showBadge: true, tone: 'red', statusKey: 'failed' };
}

/**
 * Resolves the canonical applicable fee total for a student in a session:
 * 1) Monthly mode with valid From->Till date range -> months * monthlyFee
 * 2) Explicit monthlyFeeAmount saved on the student
 * 3) Fee account applicable total or class/session fallback
 */
export function resolveEffectiveStudentApplicableFee(params: {
  feePaymentMode?: 'monthly' | 'auto';
  monthlyFeeAmount?: number | null;
  feePendingFromDate?: string | null;
  feePendingTillDate?: string | null;
  existingApplicableFee?: number | null;
  classDefaultFee?: number | null;
  sessionDefaultFee?: number | null;
}): number {
  const monthlyRate =
    params.monthlyFeeAmount !== null &&
    params.monthlyFeeAmount !== undefined &&
    Number.isFinite(params.monthlyFeeAmount) &&
    params.monthlyFeeAmount >= 0
      ? params.monthlyFeeAmount
      : params.existingApplicableFee ?? params.classDefaultFee ?? params.sessionDefaultFee ?? 0;

  if (
    params.feePaymentMode !== 'auto' &&
    params.feePendingFromDate &&
    params.feePendingTillDate &&
    params.feePendingTillDate >= params.feePendingFromDate
  ) {
    const [fy, fm] = params.feePendingFromDate.slice(0, 7).split('-').map(Number);
    const [ty, tm] = params.feePendingTillDate.slice(0, 7).split('-').map(Number);
    if (Number.isFinite(fy) && Number.isFinite(fm) && Number.isFinite(ty) && Number.isFinite(tm)) {
      const months = Math.max(0, (ty - fy) * 12 + (tm - fm) + 1);
      if (months > 0) {
        return Math.round(months * monthlyRate * 100) / 100;
      }
    }
  }

  return Math.max(0, Math.round(monthlyRate * 100) / 100);
}

export interface SessionValidationResult {
  ok: boolean;
  cleanName: string;
  error?: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates Academic Session create/update inputs scoped strictly per Maktab:
 * - Blocks empty name or invalid dates (`endDate < startDate`)
 * - Blocks missing/non-UUID maktabId in Supabase Live Mode
 * - Blocks duplicate session names within the SAME Maktab (case-insensitive),
 *   while allowing the same session name across separate Maktabs.
 */
export function validateAcademicSessionInput(params: {
  id?: string;
  maktabId: string | null | undefined;
  name: string;
  startDate: string;
  endDate: string;
  existingSessions: readonly AcademicSession[];
  isSupabaseConfigured: boolean;
}): SessionValidationResult {
  const cleanName = params.name.trim();
  const cleanMaktabId = params.maktabId?.trim() || null;

  if (!cleanMaktabId) {
    return {
      ok: false,
      cleanName,
      error: 'Please select a Maktab for this academic session.',
    };
  }
  if (params.isSupabaseConfigured && !UUID_PATTERN.test(cleanMaktabId)) {
    return {
      ok: false,
      cleanName,
      error: 'A valid Maktab UUID is required before saving an academic session.',
    };
  }
  if (!cleanName) {
    return { ok: false, cleanName, error: 'Session name is required.' };
  }
  if (!params.startDate || !params.endDate) {
    return { ok: false, cleanName, error: 'Start date and end date are required.' };
  }
  if (params.endDate < params.startDate) {
    return { ok: false, cleanName, error: 'End date must be on or after start date.' };
  }

  const lower = cleanName.toLowerCase();
  const dup = params.existingSessions.find(
    (s) =>
      s.id !== params.id &&
      (s.maktabId ?? null) === cleanMaktabId &&
      s.name.trim().toLowerCase() === lower
  );
  if (dup) {
    return {
      ok: false,
      cleanName,
      error: `Session "${cleanName}" already exists in this Maktab.`,
    };
  }

  return { ok: true, cleanName };
}

export interface SessionDeleteGuardResult {
  canDelete: boolean;
  totalLinked: number;
  studentCount: number;
  examResultCount: number;
  paymentCount: number;
  attendanceCount: number;
  periodCount: number;
  subjectCount: number;
  waiverCount: number;
  reason: string | null;
}

/**
 * Guards against deleting an active session or any session with linked student/exam/fee records.
 */
export function getSessionDeleteGuard(params: {
  session: AcademicSession;
  students: readonly Student[];
  attendancePeriods: readonly { sessionId: string }[];
  attendanceRecords: readonly AttendanceRecord[];
  subjects: readonly Subject[];
  examResults: readonly SavedExamResultRecord[];
  feePayments: readonly FeePayment[];
  feeWaivers: readonly FeeWaiver[];
}): SessionDeleteGuardResult {
  const sid = params.session.id;
  const studentCount = params.students.filter((s) => s.sessionId === sid).length;
  const periodCount = params.attendancePeriods.filter((p) => p.sessionId === sid).length;
  const attendanceCount = params.attendanceRecords.filter((r) => r.sessionId === sid).length;
  const subjectCount = params.subjects.filter((s) => s.sessionId === sid).length;
  const examResultCount = params.examResults.filter((er) => er.sessionId === sid).length;
  const paymentCount = params.feePayments.filter((p) => p.sessionId === sid).length;
  const waiverCount = params.feeWaivers.filter((w) => w.sessionId === sid).length;

  const totalLinked =
    studentCount +
    periodCount +
    attendanceCount +
    subjectCount +
    examResultCount +
    paymentCount +
    waiverCount;

  if (params.session.isCurrent) {
    return {
      canDelete: false,
      totalLinked,
      studentCount,
      examResultCount,
      paymentCount,
      attendanceCount,
      periodCount,
      subjectCount,
      waiverCount,
      reason: 'Active session cannot be deleted. Set another session as active first.',
    };
  }

  if (totalLinked > 0) {
    const parts: string[] = [];
    if (studentCount > 0) parts.push(`${studentCount} student${studentCount === 1 ? '' : 's'}`);
    if (examResultCount > 0) parts.push(`${examResultCount} exam result${examResultCount === 1 ? '' : 's'}`);
    if (paymentCount > 0) parts.push(`${paymentCount} fee payment${paymentCount === 1 ? '' : 's'}`);
    if (periodCount + attendanceCount > 0) parts.push(`${periodCount + attendanceCount} attendance record(s)`);
    if (subjectCount > 0) parts.push(`${subjectCount} subject${subjectCount === 1 ? '' : 's'}`);
    if (waiverCount > 0) parts.push(`${waiverCount} fee waiver${waiverCount === 1 ? '' : 's'}`);

    return {
      canDelete: false,
      totalLinked,
      studentCount,
      examResultCount,
      paymentCount,
      attendanceCount,
      periodCount,
      subjectCount,
      waiverCount,
      reason: `Cannot delete session with linked records (${parts.join(' • ')}). Archive this session instead.`,
    };
  }

  return {
    canDelete: true,
    totalLinked: 0,
    studentCount: 0,
    examResultCount: 0,
    paymentCount: 0,
    attendanceCount: 0,
    periodCount: 0,
    subjectCount: 0,
    waiverCount: 0,
    reason: null,
  };
}

/**
 * Returns true if the student currently belongs to "No Session" (null/empty or deleted session).
 */
export function isStudentWithoutSession(
  student: Pick<Student, 'sessionId'>,
  sessions: readonly AcademicSession[]
): boolean {
  if (!student.sessionId) return true;
  return !sessions.some((s) => s.id === student.sessionId);
}

/**
 * Unified session display label across Profile, Directory, Edit modals & History:
 * returns matching session name or `noSessionLabel` ("No Session").
 */
export function getSessionDisplayLabel(
  sessionId: string | null | undefined,
  sessions: readonly AcademicSession[],
  noSessionLabel = 'No Session'
): string {
  if (!sessionId) return noSessionLabel;
  return sessions.find((s) => s.id === sessionId)?.name || noSessionLabel;
}

export interface SessionDeleteImpact {
  session: AcademicSession;
  activeStudentCount: number;
  archivedStudentCount: number;
  totalStudentCount: number;
  examResultCount: number;
  paymentCount: number;
  attendanceCount: number;
  periodCount: number;
  subjectCount: number;
  waiverCount: number;
  replacementSessions: AcademicSession[];
  nextFallbackActiveSession: AcademicSession | null;
}

/**
 * Resolves which non-archived session in the same Maktab becomes active if `deletedSessionId`
 * was the currently active session, or `null` if zero sessions remain ("No Active Session").
 */
export function resolveNextActiveSessionAfterDelete(params: {
  deletedSession: AcademicSession;
  sessions: readonly AcademicSession[];
  preferredTargetSessionId?: string | null;
}): AcademicSession | null {
  const { deletedSession, sessions, preferredTargetSessionId } = params;
  if (!deletedSession.isCurrent) return null;

  const targetMaktab = deletedSession.maktabId ?? null;
  const candidates = sessions.filter(
    (s) =>
      s.id !== deletedSession.id &&
      (s.maktabId ?? null) === targetMaktab &&
      s.status !== 'archived'
  );
  if (candidates.length === 0) return null;

  if (preferredTargetSessionId) {
    const preferred = candidates.find((s) => s.id === preferredTargetSessionId);
    if (preferred) return preferred;
  }

  return [...candidates].sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ?? null;
}

/**
 * Computes full impact details for the Easy Session Delete confirmation dialog.
 */
export function getSessionDeleteImpact(params: {
  session: AcademicSession;
  sessions: readonly AcademicSession[];
  students: readonly Student[];
  attendancePeriods: readonly { sessionId: string }[];
  attendanceRecords: readonly AttendanceRecord[];
  subjects: readonly Subject[];
  examResults: readonly SavedExamResultRecord[];
  feePayments: readonly FeePayment[];
  feeWaivers: readonly FeeWaiver[];
}): SessionDeleteImpact {
  const sid = params.session.id;
  const linkedStudents = params.students.filter((s) => s.sessionId === sid);
  const activeStudentCount = linkedStudents.filter((s) => isActiveRosterStudent(s)).length;
  const archivedStudentCount = linkedStudents.length - activeStudentCount;
  const replacementSessions = params.sessions.filter(
    (s) =>
      s.id !== sid &&
      (s.maktabId ?? null) === (params.session.maktabId ?? null) &&
      s.status !== 'archived'
  );
  const nextFallbackActiveSession = resolveNextActiveSessionAfterDelete({
    deletedSession: params.session,
    sessions: params.sessions,
  });

  return {
    session: params.session,
    activeStudentCount,
    archivedStudentCount,
    totalStudentCount: linkedStudents.length,
    examResultCount: params.examResults.filter((er) => er.sessionId === sid).length,
    paymentCount: params.feePayments.filter((p) => p.sessionId === sid).length,
    attendanceCount: params.attendanceRecords.filter((r) => r.sessionId === sid).length,
    periodCount: params.attendancePeriods.filter((p) => p.sessionId === sid).length,
    subjectCount: params.subjects.filter((s) => s.sessionId === sid).length,
    waiverCount: params.feeWaivers.filter((w) => w.sessionId === sid).length,
    replacementSessions,
    nextFallbackActiveSession,
  };
}
