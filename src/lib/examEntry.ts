import { isActiveRosterStudent } from '@/lib/calculations';
import {
  normalizeExamBasis,
  resolveEffectiveExamTemplate,
  type ExamStatus,
  type ExamType,
} from '@/lib/maktabModel';
import { resolveEffectiveMaktabFilter, resolveStudentMaktab } from '@/lib/studentDirectory';
import { generateId } from '@/lib/utils';
import type {
  AcademicSession,
  Maktab,
  SavedExamFieldTemplate,
  SavedExamResultRecord,
  Student,
} from '@/types/database';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface MarkValidationResult {
  ok: boolean;
  value: number;
  error?: string;
}

/**
 * Validates a numeric exam or attendance mark in range `0 .. maxMarks`.
 */
export function validateMarkInRange(
  raw: string | number,
  fieldLabel: string,
  maxMarks = 100
): MarkValidationResult {
  const ceiling = Number.isFinite(maxMarks) && maxMarks > 0 ? round2(maxMarks) : 100;
  if (typeof raw === 'string' && raw.trim() === '') {
    return { ok: false, value: 0, error: `${fieldLabel} marks are required (0–${ceiling}).` };
  }
  const num = typeof raw === 'number' ? raw : Number(raw.trim());
  if (!Number.isFinite(num)) {
    return { ok: false, value: 0, error: `${fieldLabel} must be a valid number.` };
  }
  if (num < 0 || num > ceiling) {
    return { ok: false, value: 0, error: `${fieldLabel} must be between 0 and ${ceiling}.` };
  }
  return { ok: true, value: round2(num) };
}

/**
 * Validates a numeric exam or attendance mark on the 0–100 scale.
 */
export function validateHundredScaleMark(
  raw: string | number,
  fieldLabel: string
): MarkValidationResult {
  return validateMarkInRange(raw, fieldLabel, 100);
}

/**
 * Splits an aggregate 0..100 Quran mark into Postgres 005 CHECK-safe buckets
 * (quran_adayegi <= 50, quran_rawanee <= 30, quran_lehja <= 20) while keeping exact sum.
 */
export function splitQuranMarksIntoBuckets(quranObtained: number): {
  quranAdayegi: number;
  quranRawanee: number;
  quranLehja: number;
} {
  const clamped = Math.max(0, Math.min(100, round2(Number(quranObtained) || 0)));
  const adayegi = Math.min(50, round2(clamped * 0.5));
  const rawanee = Math.min(30, round2(clamped * 0.3));
  let lehja = round2(clamped - adayegi - rawanee);

  // Absorb floating remainder cleanly without breaking CHECK bounds
  let adjAdayegi = adayegi;
  let adjRawanee = rawanee;
  if (lehja > 20) {
    const excess = round2(lehja - 20);
    lehja = 20;
    const roomA = round2(50 - adjAdayegi);
    const addA = Math.min(excess, roomA);
    adjAdayegi = round2(adjAdayegi + addA);
    const left = round2(excess - addA);
    if (left > 0) {
      adjRawanee = Math.min(30, round2(adjRawanee + left));
    }
  } else if (lehja < 0) {
    lehja = 0;
  }

  return {
    quranAdayegi: adjAdayegi,
    quranRawanee: adjRawanee,
    quranLehja: round2(clamped - adjAdayegi - adjRawanee),
  };
}

/**
 * Distributes aggregate 0–100 marks proportionally into an active ExamFieldTemplate
 * so custom field editors stay in sync.
 */
export function mapSimpleMarksToCustomScores(
  quranObtained: number,
  deeniyaatObtained: number,
  template?: SavedExamFieldTemplate
): Record<string, number> {
  const effective = resolveEffectiveExamTemplate(template);
  const qFields = effective.quranFields;
  const dFields = effective.deeniyaatFields;
  const scores: Record<string, number> = {};

  const qMax = qFields.reduce((s, f) => s + (f.maxMarks || 0), 0) || 100;
  let qRemaining = Math.max(0, Math.min(qMax, round2(quranObtained)));
  qFields.forEach((f, idx) => {
    if (idx === qFields.length - 1) {
      scores[f.id] = Math.max(0, Math.min(f.maxMarks, round2(qRemaining)));
      return;
    }
    const share = Math.min(f.maxMarks, round2((quranObtained / qMax) * f.maxMarks));
    const bounded = Math.min(share, qRemaining);
    scores[f.id] = bounded;
    qRemaining = round2(qRemaining - bounded);
  });

  const dMax = dFields.reduce((s, f) => s + (f.maxMarks || 0), 0) || 100;
  let dRemaining = Math.max(0, Math.min(dMax, round2(deeniyaatObtained)));
  dFields.forEach((f, idx) => {
    if (idx === dFields.length - 1) {
      scores[f.id] = Math.max(0, Math.min(f.maxMarks, round2(dRemaining)));
      return;
    }
    const share = Math.min(f.maxMarks, round2((deeniyaatObtained / dMax) * f.maxMarks));
    const bounded = Math.min(share, dRemaining);
    scores[f.id] = bounded;
    dRemaining = round2(dRemaining - bounded);
  });

  return scores;
}

export interface QuickExamComputation {
  ok: boolean;
  errors: string[];
  quranObtained: number;
  quranMax: number;
  deeniyaatObtained: number;
  deeniyaatMax: number;
  attendanceObtained: number;
  attendanceMax: number;
  grandObtained: number;
  grandMax: number;
  percentage: number;
}

/**
 * Validates First Assessment (`0..quranMax`), Second Assessment (`0..deeniyaatMax`),
 * and Attendance (`0..attendanceMax`) using the active template (defaults to 100/100/100 = 300).
 */
export function computeQuickExamTotals(
  input: {
    quran: string | number;
    deeniyaat: string | number;
    attendance: string | number;
  },
  template?: SavedExamFieldTemplate
): QuickExamComputation {
  const effective = resolveEffectiveExamTemplate(template);
  const qMax = template
    ? round2(effective.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)) || 100
    : 100;
  const dMax = template
    ? round2(effective.deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)) || 100
    : 100;
  const aMax = template ? round2(effective.attendanceMaxMarks) || 100 : 100;

  const qCheck = validateMarkInRange(
    input.quran,
    template ? effective.firstAssessmentLabel : 'Quran',
    qMax
  );
  const dCheck = validateMarkInRange(
    input.deeniyaat,
    template ? effective.secondAssessmentLabel : 'Deeniyaat',
    dMax
  );
  const aCheck = validateMarkInRange(
    input.attendance,
    template ? effective.attendanceLabel : 'Attendance',
    aMax
  );

  const errors = [qCheck.error, dCheck.error, aCheck.error].filter((e): e is string => Boolean(e));
  const q = qCheck.ok ? qCheck.value : 0;
  const d = dCheck.ok ? dCheck.value : 0;
  const a = aCheck.ok ? aCheck.value : 0;
  const grandObtained = round2(q + d + a);
  const grandMax = round2(qMax + dMax + aMax);
  const percentage = grandMax > 0 ? round2((grandObtained / grandMax) * 100) : 0;

  return {
    ok: errors.length === 0,
    errors,
    quranObtained: q,
    quranMax: qMax,
    deeniyaatObtained: d,
    deeniyaatMax: dMax,
    attendanceObtained: a,
    attendanceMax: aMax,
    grandObtained,
    grandMax,
    percentage,
  };
}

/**
 * Builds a complete SavedExamResultRecord from single-student or batch exam entry.
 */
export function buildSavedExamResultFromQuickEntry(params: {
  existingRecord?: SavedExamResultRecord | null;
  student: Pick<Student, 'id' | 'classId' | 'sessionId' | 'quranProgress'>;
  examType: ExamType;
  examDate?: string;
  examStatus?: ExamStatus;
  quranObtained: number;
  deeniyaatObtained: number;
  attendanceObtained: number;
  remarks?: string;
  subjectRemarks?: Record<string, string>;
  template?: SavedExamFieldTemplate;
}): SavedExamResultRecord {
  const {
    existingRecord,
    student,
    examType,
    examDate = existingRecord?.examDate || new Date().toISOString().slice(0, 10),
    examStatus = 'published',
    quranObtained,
    deeniyaatObtained,
    attendanceObtained,
    remarks,
    subjectRemarks,
    template,
  } = params;

  const effective = resolveEffectiveExamTemplate(template ?? existingRecord?.fieldSchemaSnapshot);
  const qMax = template || existingRecord?.fieldSchemaSnapshot
    ? round2(effective.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)) || 100
    : 100;
  const dMax = template || existingRecord?.fieldSchemaSnapshot
    ? round2(effective.deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)) || 100
    : 100;
  const aMax = template || existingRecord?.fieldSchemaSnapshot
    ? round2(effective.attendanceMaxMarks) || 100
    : 100;

  const q = round2(Math.max(0, Math.min(qMax, quranObtained)));
  const d = round2(Math.max(0, Math.min(dMax, deeniyaatObtained)));
  const a = round2(Math.max(0, Math.min(aMax, attendanceObtained)));
  const grandObtained = round2(q + d + a);
  const grandMax = round2(qMax + dMax + aMax);
  const percentage = grandMax > 0 ? round2((grandObtained / grandMax) * 100) : 0;
  const buckets = splitQuranMarksIntoBuckets(Math.min(100, q));
  const customScores = mapSimpleMarksToCustomScores(q, d, effective);

  return {
    id: existingRecord?.id || generateId(),
    sessionId: student.sessionId,
    classId: student.classId,
    studentId: student.id,
    examType,
    examDate,
    examStatus,
    periodFromDate: existingRecord?.periodFromDate ?? null,
    periodTillDate: existingRecord?.periodTillDate ?? null,
    quranAdayegi: buckets.quranAdayegi,
    quranRawanee: buckets.quranRawanee,
    quranLehja: buckets.quranLehja,
    quranObtained: q,
    quranMax: qMax,
    deeniyaatObtained: d,
    deeniyaatMax: dMax,
    attendanceObtained: a,
    attendanceMax: aMax,
    attendancePresentDays: null,
    attendanceWorkingDays: null,
    attendanceSundaysCount: null,
    attendanceMonths: [],
    grandObtained,
    grandMax,
    percentage,
    quranSyllabusCovered: existingRecord?.quranSyllabusCovered || student.quranProgress || '',
    deeniyaatSyllabusCovered: existingRecord?.deeniyaatSyllabusCovered || '',
    remarks: remarks ?? existingRecord?.remarks ?? '',
    subjectRemarks: subjectRemarks ?? existingRecord?.subjectRemarks ?? {},
    customScoresByFieldId: customScores,
    fieldSchemaSnapshot: effective,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Resolves active (non-archived) students eligible for batch exam entry,
 * locked to assigned Maktab for maktab_admin.
 */
export function getBatchExamEligibleStudents(params: {
  students: Student[];
  maktabs: Maktab[];
  sessions: AcademicSession[];
  currentSessionId?: string | null;
  isSuperAdmin: boolean;
  activeMaktabId: string | null;
  assignedMaktabId: string | null;
  selectedMaktabFilter: string;
  selectedClassId: string;
}): Student[] {
  const {
    students,
    maktabs,
    sessions,
    currentSessionId,
    isSuperAdmin,
    activeMaktabId,
    assignedMaktabId,
    selectedMaktabFilter,
    selectedClassId,
  } = params;

  const effectiveMaktabFilter = resolveEffectiveMaktabFilter({
    isSuperAdmin,
    requestedFilter: selectedMaktabFilter,
    assignedMaktabId,
    activeMaktabId,
    maktabs,
  });

  const activeSessionIds = new Set<string>();
  if (currentSessionId) activeSessionIds.add(currentSessionId);
  sessions.filter((s) => s.isCurrent).forEach((s) => activeSessionIds.add(s.id));

  const activeMaktabObj = maktabs.find((m) => m.id === activeMaktabId) ?? null;

  return students
    .filter((s) => isActiveRosterStudent(s))
    .filter((s) => (selectedClassId ? s.classId === selectedClassId : true))
    .filter((s) => {
      if (isSuperAdmin && !activeMaktabId) {
        return activeSessionIds.size === 0 ? true : Boolean(s.sessionId && activeSessionIds.has(s.sessionId));
      }
      return currentSessionId ? s.sessionId === currentSessionId : true;
    })
    .filter((s) => {
      if (effectiveMaktabFilter === 'all') return true;
      const resolved = resolveStudentMaktab(s, maktabs, activeMaktabObj, assignedMaktabId);
      if (resolved) return resolved.id === effectiveMaktabFilter;
      return s.maktabId === effectiveMaktabFilter;
    })
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
}

export interface BatchExamDraftInput {
  studentId: string;
  quran: string;
  deeniyaat: string;
  attendance: string;
}

export interface BatchValidationResult {
  ok: boolean;
  rowErrors: Record<string, string>;
  errors: string[];
  records: SavedExamResultRecord[];
}

/**
 * Validates every touched row in the batch exam table (0 <= marks <= 100)
 * and builds SavedExamResultRecord entries ready to persist.
 */
export function validateAndBuildBatchExamRecords(params: {
  drafts: Record<string, BatchExamDraftInput>;
  students: Student[];
  existingExams: SavedExamResultRecord[];
  examType: ExamType;
  examDate?: string;
  examStatus?: ExamStatus;
  template?: SavedExamFieldTemplate;
}): BatchValidationResult {
  const {
    drafts,
    students,
    existingExams,
    examType,
    examDate = new Date().toISOString().slice(0, 10),
    examStatus = 'published',
    template,
  } = params;

  const rowErrors: Record<string, string> = {};
  const errors: string[] = [];
  const records: SavedExamResultRecord[] = [];

  for (const student of students) {
    const draft = drafts[student.id];
    if (!draft) continue;

    const qTrim = draft.quran.trim();
    const dTrim = draft.deeniyaat.trim();
    const aTrim = draft.attendance.trim();

    // Completely blank rows are treated as untouched/skipped
    if (qTrim === '' && dTrim === '' && aTrim === '') {
      continue;
    }

    const computed = computeQuickExamTotals(
      {
        quran: draft.quran,
        deeniyaat: draft.deeniyaat,
        attendance: draft.attendance,
      },
      template
    );

    if (!computed.ok) {
      const msg = `${student.fullName} (Roll #${student.rollNumber}): ${computed.errors.join(' ')}`;
      rowErrors[student.id] = computed.errors[0] || 'Invalid marks';
      errors.push(msg);
      continue;
    }

    const existing = existingExams.find(
      (ex) =>
        ex.studentId === student.id &&
        ex.sessionId === student.sessionId &&
        normalizeExamBasis(ex.examType) === normalizeExamBasis(examType)
    );

    records.push(
      buildSavedExamResultFromQuickEntry({
        existingRecord: existing,
        student,
        examType,
        examDate,
        examStatus,
        quranObtained: computed.quranObtained,
        deeniyaatObtained: computed.deeniyaatObtained,
        attendanceObtained: computed.attendanceObtained,
        template,
      })
    );
  }

  if (errors.length === 0 && records.length === 0) {
    errors.push('Enter marks (0–100) for at least one student before saving.');
  }

  return {
    ok: errors.length === 0 && records.length > 0,
    rowErrors,
    errors,
    records,
  };
}

/**
 * Merges incoming SavedExamResultRecord items into state by ID or (studentId, sessionId, examType) slot.
 */
export function mergeExamResultRecords(
  existingList: readonly SavedExamResultRecord[],
  incomingRecords: readonly SavedExamResultRecord[],
  replaceSameSlot = true
): SavedExamResultRecord[] {
  let nextList = [...existingList];

  for (const record of incomingRecords) {
    const idxById = nextList.findIndex((r) => r.id === record.id);
    if (idxById >= 0) {
      nextList[idxById] = record;
      continue;
    }

    if (replaceSameSlot) {
      const idxBySlot = nextList.findIndex(
        (r) =>
          r.studentId === record.studentId &&
          r.sessionId === record.sessionId &&
          normalizeExamBasis(r.examType) === normalizeExamBasis(record.examType)
      );
      if (idxBySlot >= 0) {
        nextList[idxBySlot] = record;
        continue;
      }
    }

    nextList = [record, ...nextList];
  }

  return nextList;
}
