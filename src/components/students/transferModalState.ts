import {
  inferTransferTypeForTargetClass,
  resolveTransferRollSuggestion,
  suggestNextClassForTransfer,
} from '@/lib/maktabModel';
import type { AcademicSession, MaktabClass, Student, TransferType } from '@/types/database';

export interface TransferModalDraft {
  targetClassId: string;
  targetSessionId: string;
  transferType: TransferType;
  rollNumber: string;
  transferDate: string;
  reason: string;
  error: string;
}

export type TransferModalAction =
  | { type: 'RESET'; draft: TransferModalDraft }
  | {
      type: 'SET_TARGET_CLASS';
      targetClassId: string;
      student: Student;
      students: readonly Student[];
      activeClasses: readonly MaktabClass[];
    }
  | {
      type: 'SET_TARGET_SESSION';
      targetSessionId: string;
      student: Student;
      students: readonly Student[];
      activeClasses: readonly MaktabClass[];
    }
  | { type: 'SET_TRANSFER_TYPE'; transferType: TransferType }
  | { type: 'SET_ROLL_NUMBER'; rollNumber: string }
  | { type: 'SET_TRANSFER_DATE'; transferDate: string }
  | { type: 'SET_REASON'; reason: string }
  | { type: 'SET_ERROR'; error: string };

const AUTO_REASON_VALUES = new Set(['Annual Promotion', 'Class Demotion', 'Class Reassignment']);

export function createInitialTransferDraft(params: {
  student: Student | null;
  activeClasses: readonly MaktabClass[];
  scopedSessions: readonly AcademicSession[];
  students: readonly Student[];
  todayIso?: string;
}): TransferModalDraft {
  const { student, activeClasses, scopedSessions, students } = params;
  const transferDate = params.todayIso ?? new Date().toISOString().slice(0, 10);

  if (!student) {
    return {
      targetClassId: '',
      targetSessionId: '',
      transferType: 'promoted',
      rollNumber: '',
      transferDate,
      reason: 'Annual Promotion',
      error: '',
    };
  }

  const suggestedClass = suggestNextClassForTransfer(student.classId, activeClasses);
  const defaultSession =
    scopedSessions.find((s) => s.id === student.sessionId)?.id ||
    scopedSessions.find((s) => s.isCurrent)?.id ||
    scopedSessions[0]?.id ||
    student.sessionId;
  const inferredType: TransferType = suggestedClass
    ? inferTransferTypeForTargetClass(student.classId, suggestedClass, activeClasses)
    : 'promoted';

  const resolution = suggestedClass
    ? resolveTransferRollSuggestion({
        student,
        targetClassId: suggestedClass,
        targetSessionId: defaultSession,
        students,
        activeClasses,
      })
    : {
        suggestedRoll: student.rollNumber,
        keptCurrentRoll: true,
        occupiedByActiveStudentName: null,
        nextFreeRoll: student.rollNumber,
        targetDirection: 'switch' as const,
      };

  return {
    targetClassId: suggestedClass,
    targetSessionId: defaultSession,
    transferType: inferredType,
    rollNumber: resolution.suggestedRoll,
    transferDate,
    reason: inferredType === 'demoted' ? 'Class Demotion' : 'Annual Promotion',
    error: '',
  };
}

export function transferModalReducer(
  state: TransferModalDraft,
  action: TransferModalAction
): TransferModalDraft {
  switch (action.type) {
    case 'RESET':
      return action.draft;
    case 'SET_TARGET_CLASS': {
      const inferred = inferTransferTypeForTargetClass(
        action.student.classId,
        action.targetClassId,
        action.activeClasses
      );
      const resolution = resolveTransferRollSuggestion({
        student: action.student,
        targetClassId: action.targetClassId,
        targetSessionId: state.targetSessionId || action.student.sessionId,
        students: action.students,
        activeClasses: action.activeClasses,
      });
      return {
        ...state,
        targetClassId: action.targetClassId,
        transferType: inferred,
        rollNumber: resolution.suggestedRoll,
        reason: AUTO_REASON_VALUES.has(state.reason)
          ? inferred === 'demoted'
            ? 'Class Demotion'
            : 'Annual Promotion'
          : state.reason,
        error: '',
      };
    }
    case 'SET_TARGET_SESSION': {
      const nextRoll = state.targetClassId
        ? resolveTransferRollSuggestion({
            student: action.student,
            targetClassId: state.targetClassId,
            targetSessionId: action.targetSessionId,
            students: action.students,
            activeClasses: action.activeClasses,
          }).suggestedRoll
        : state.rollNumber;
      return {
        ...state,
        targetSessionId: action.targetSessionId,
        rollNumber: nextRoll,
        error: '',
      };
    }
    case 'SET_TRANSFER_TYPE':
      return {
        ...state,
        transferType: action.transferType,
        reason: AUTO_REASON_VALUES.has(state.reason)
          ? action.transferType === 'demoted'
            ? 'Class Demotion'
            : 'Annual Promotion'
          : state.reason,
      };
    case 'SET_ROLL_NUMBER':
      return { ...state, rollNumber: action.rollNumber, error: '' };
    case 'SET_TRANSFER_DATE':
      return { ...state, transferDate: action.transferDate };
    case 'SET_REASON':
      return { ...state, reason: action.reason };
    case 'SET_ERROR':
      return { ...state, error: action.error };
  }
}

export function buildTransferSubmitArgs(draft: TransferModalDraft, student: Student) {
  return {
    studentId: student.id,
    targetClassId: draft.targetClassId,
    newRollNumber: draft.rollNumber.trim(),
    options: {
      targetSessionId: draft.targetSessionId || student.sessionId,
      transferDate: draft.transferDate,
      transferType: draft.transferType,
      reason:
        draft.reason.trim() ||
        (draft.transferType === 'demoted' ? 'Class Demotion' : 'Annual Promotion'),
    },
  };
}
