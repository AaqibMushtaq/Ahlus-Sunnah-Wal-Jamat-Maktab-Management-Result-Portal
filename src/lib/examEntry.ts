import { isActiveRosterStudent } from '@/lib/calculations';
import { DEFAULT_DEENIYAAT_FIELDS, DEFAULT_QURAN_FIELDS, type ExamStatus, type ExamType } from '@/lib/maktabModel';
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
 * Validates a numeric exam or attendance mark on the 0–100 scale.
 */
export function validateHundredScaleMark(
  raw: string | number,
  fieldLabel: string
): MarkValidationResult {
  if (typeof raw === 'string' && raw.trim() === '') {
    return { ok: false, value: 0, error: `${fieldLabel} marks are required (0–100).` };
  }
  const num = typeof raw === 'number' ? raw : Number(raw.trim());
  if (!Number.isFinite(num)) {
    return { ok: false, value: 0, error: `${fieldLabel} must be a valid number.` };
  }
  if (num < 0 || num > 100) {
    return { ok: false, value: 0, error: `${fieldLabel} must be between 0 and 100.` };
  }
  return { ok: true, value: round2(num) };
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
  const qFields = template?.quranFields?.length ? template.quranFields : DEFAULT_QURAN_FIELDS;
  const dFields = template?.deeniyaatFields?.length ? template.deeniyaatFields : DEFAULT_DEENIYAAT_FIELDS;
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
  deeniyaatObtained: number;
  attendanceObtained: number;
  grandObtained: number;
  grandMax: number;
  percentage: number;
}

/**
 * Validates Quran (0–100), Deeniyaat (0–100), and Attendance (0–100)
 * and computes Total / 300.
 */
export function computeQuickExamTotals(input: {
  quran: string | number;
  deeniyaat: string | number;
  attendance: string | number;
}): QuickExamComputation {
  const qCheck = validateHundredScaleMark(input.quran, 'Quran');
  const dCheck = validateHundredScaleMark(input.deeniyaat, 'Deeniyaat');
  const aCheck = validateHundredScaleMark(input.attendance, 'Attendance');

  const errors = [qCheck.error, dCheck.error, aCheck.error].filter((e): e is string => Boolean(e));
  const q = qCheck.ok ? qCheck.value : 0;
  const d = dCheck.ok ? dCheck.value : 0;
  const a = aCheck.ok ? aCheck.value : 0;
  const grandObtained = round2(q + d + a);
  const grandMax = 300;
  const percentage = round2((grandObtained / grandMax) * 100);

  return {
    ok: errors.length === 0,
    errors,
    quranObtained: q,
    deeniyaatObtained: d,
    attendanceObtained: a,
    grandObtained,
    grandMax,
    percentage,
  };
}

/**
 * Builds a complete SavedExamResultRecord from single-student or batch 300-mark entry.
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

  const q = round2(Math.max(0, Math.min(100, quranObtained)));
  const d = round2(Math.max(0, Math.min(100, deeniyaatObtained)));
  const a = round2(Math.max(0, Math.min(100, attendanceObtained)));
  const grandObtained = round2(q + d + a);
  const grandMax = 300;
  const percentage = round2((grandObtained / grandMax) * 100);
  const buckets = splitQuranMarksIntoBuckets(q);
  const customScores = mapSimpleMarksToCustomScores(q, d, template);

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
    quranMax: 100,
    deeniyaatObtained: d,
    deeniyaatMax: 100,
    attendanceObtained: a,
    attendanceMax: 100,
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
    fieldSchemaSnapshot: template ?? existingRecord?.fieldSchemaSnapshot,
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

    const computed = computeQuickExamTotals({
      quran: draft.quran,
      deeniyaat: draft.deeniyaat,
      attendance: draft.attendance,
    });

    if (!computed.ok) {
      const msg = `${student.fullName} (Roll #${student.rollNumber}): ${computed.errors.join(' ')}`;
      rowErrors[student.id] = computed.errors[0] || 'Invalid marks (0–100)';
      errors.push(msg);
      continue;
    }

    const existing = existingExams.find(
      (ex) =>
        ex.studentId === student.id &&
        ex.sessionId === student.sessionId &&
        ex.examType === examType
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
          r.examType === record.examType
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
