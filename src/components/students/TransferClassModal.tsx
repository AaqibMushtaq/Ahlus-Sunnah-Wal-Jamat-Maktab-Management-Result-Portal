import React, { useEffect, useMemo, useReducer, useRef } from 'react';
import { AlertCircle, ArrowRightLeft, CheckCircle2, Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { useLanguage } from '@/context/LanguageContext';
import {
  findActiveRollConflict,
  isClassArchived,
  resolveTransferRollSuggestion,
  sortClassesNaturally,
} from '@/lib/maktabModel';
import {
  buildTransferSubmitArgs,
  createInitialTransferDraft,
  transferModalReducer,
} from './transferModalState';
import { cn } from '@/lib/utils';
import type { AcademicSession, MaktabClass, Student, TransferType } from '@/types/database';

interface TransferClassModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  classes: readonly MaktabClass[];
  sessions: readonly AcademicSession[];
  students: readonly Student[];
  onConfirmTransfer: (
    studentId: string,
    targetClassId: string,
    newRollNumber: string,
    options: {
      targetSessionId: string | null;
      transferDate: string;
      reason: string;
      transferType: TransferType;
    }
  ) => { ok: boolean; error?: string };
}

export const TransferClassModal: React.FC<TransferClassModalProps> = ({
  open,
  onClose,
  student,
  classes,
  sessions,
  students,
  onConfirmTransfer,
}) => {
  const { isRtl, t } = useLanguage();

  const activeClasses = useMemo(
    () => sortClassesNaturally(classes.filter((c) => !isClassArchived(c))),
    [classes]
  );

  const destinationClasses = useMemo(
    () => (student ? activeClasses.filter((c) => c.id !== student.classId) : activeClasses),
    [activeClasses, student]
  );

  const scopedSessions = useMemo(() => {
    if (!student) return sessions;
    const sameMaktab = student.maktabId
      ? sessions.filter((s) => s.maktabId === student.maktabId)
      : [...sessions];
    return sameMaktab.length > 0 ? sameMaktab : sessions;
  }, [sessions, student]);

  const [draft, dispatch] = useReducer(
    transferModalReducer,
    { student: open ? student : null, activeClasses, scopedSessions, students },
    (initArgs) => createInitialTransferDraft(initArgs)
  );
  const initializedKeyRef = useRef<string | null>(open && student ? student.id : null);

  useEffect(() => {
    if (!open || !student) {
      initializedKeyRef.current = null;
      return;
    }
    // Reset only on modal open or when switching to a different student so radio overrides persist
    if (initializedKeyRef.current === student.id) return;
    initializedKeyRef.current = student.id;
    dispatch({
      type: 'RESET',
      draft: createInitialTransferDraft({ student, activeClasses, scopedSessions, students }),
    });
  }, [open, student, activeClasses, scopedSessions, students]);

  const rollResolution = useMemo(() => {
    if (!student || !draft.targetClassId) return null;
    return resolveTransferRollSuggestion({
      student,
      targetClassId: draft.targetClassId,
      targetSessionId: draft.targetSessionId || student.sessionId,
      students,
      activeClasses,
    });
  }, [student, draft.targetClassId, draft.targetSessionId, students, activeClasses]);

  const inlineRollConflict = useMemo(() => {
    if (!student || !draft.targetClassId || !draft.rollNumber.trim()) return undefined;
    return findActiveRollConflict({
      rollNumber: draft.rollNumber,
      targetClassId: draft.targetClassId,
      targetSessionId: draft.targetSessionId || student.sessionId,
      excludeStudentId: student.id,
      students,
      maktabId: student.maktabId,
    });
  }, [student, draft.targetClassId, draft.targetSessionId, draft.rollNumber, students]);

  if (!student) return null;

  const currentClass = classes.find((c) => c.id === student.classId);
  const currentSession = sessions.find((s) => s.id === student.sessionId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.targetClassId) {
      dispatch({ type: 'SET_ERROR', error: 'Please select a target class.' });
      return;
    }
    if (!draft.rollNumber.trim()) {
      dispatch({ type: 'SET_ERROR', error: 'New roll number is required.' });
      return;
    }
    if (inlineRollConflict) {
      dispatch({
        type: 'SET_ERROR',
        error: t('transfer.rollTakenError')
          .replace('{roll}', draft.rollNumber.trim())
          .replace('{name}', inlineRollConflict.fullName),
      });
      return;
    }
    const args = buildTransferSubmitArgs(draft, student);
    const res = onConfirmTransfer(args.studentId, args.targetClassId, args.newRollNumber, args.options);
    if (!res.ok) {
      dispatch({ type: 'SET_ERROR', error: res.error || 'Could not transfer student.' });
      return;
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('transfer.title')}
      subtitle={`${student.fullName} · ${student.studentCode}`}
      size="md"
    >
      <form dir={isRtl ? 'rtl' : 'ltr'} onSubmit={handleSubmit} className="space-y-3.5">
        {draft.error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
            {draft.error}
          </div>
        )}

        {/* Current Class & Session Summary */}
        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-cream-200 bg-[#FAF8F3] p-3 text-xs">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-navy-400">
              {t('transfer.currentClass')}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge variant="navy">{currentClass?.name || '—'}</Badge>
              <span className="font-mono font-bold text-navy-600 ltr-num">#{student.rollNumber}</span>
            </div>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-navy-400">
              {t('transfer.currentSession')}
            </p>
            <p className="mt-1.5 font-bold text-navy-800 truncate">
              {currentSession?.name || t('app.noSession')}
            </p>
          </div>
        </div>

        {destinationClasses.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
            Create at least one other active class in Classes before transferring this student.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">{t('transfer.targetClass')} *</label>
                <select
                  value={draft.targetClassId}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_TARGET_CLASS',
                      targetClassId: e.target.value,
                      student,
                      students,
                      activeClasses,
                    })
                  }
                  className="input"
                  required
                >
                  {destinationClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label">{t('transfer.targetSession')}</label>
                <select
                  value={draft.targetSessionId}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_TARGET_SESSION',
                      targetSessionId: e.target.value,
                      student,
                      students,
                      activeClasses,
                    })
                  }
                  className="input"
                >
                  {scopedSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.isCurrent ? ' (Active)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Compact Inline Promotion / Demotion Radio Buttons */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="me-1 text-[11px] font-bold uppercase tracking-wider text-navy-500">
                  {t('transfer.transferType')}:
                </span>
                <label
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer transition',
                    draft.transferType === 'promoted'
                      ? 'border-[#0F1E36] bg-[#0F1E36]/10 text-[#0F1E36]'
                      : 'border-cream-300 bg-white text-navy-600 hover:bg-cream-50'
                  )}
                >
                  <input
                    type="radio"
                    name="transferType"
                    value="promoted"
                    checked={draft.transferType === 'promoted'}
                    onChange={() =>
                      dispatch({ type: 'SET_TRANSFER_TYPE', transferType: 'promoted' })
                    }
                    className="h-3.5 w-3.5 accent-[#0F1E36]"
                  />
                  <span>{t('transfer.promotion')}</span>
                </label>
                <label
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer transition',
                    draft.transferType === 'demoted'
                      ? 'border-[#C59B27] bg-amber-50 text-amber-900'
                      : 'border-cream-300 bg-white text-navy-600 hover:bg-cream-50'
                  )}
                >
                  <input
                    type="radio"
                    name="transferType"
                    value="demoted"
                    checked={draft.transferType === 'demoted'}
                    onChange={() =>
                      dispatch({ type: 'SET_TRANSFER_TYPE', transferType: 'demoted' })
                    }
                    className="h-3.5 w-3.5 accent-[#C59B27]"
                  />
                  <span>{t('transfer.demotion')}</span>
                </label>
              </div>

              {draft.transferType === 'promoted' ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-1 text-[11px] font-medium text-emerald-800">
                  {t('transfer.promotionNote')}
                </p>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50/90 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                  {t('transfer.demotionNote')}
                </p>
              )}
            </div>

            {/* Roll Number + Transfer Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="label mb-0">{t('transfer.newRoll')} *</label>
                  {draft.rollNumber.trim() && !inlineRollConflict && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> {t('transfer.available')}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={draft.rollNumber}
                  onChange={(e) =>
                    dispatch({ type: 'SET_ROLL_NUMBER', rollNumber: e.target.value })
                  }
                  className={cn(
                    'input ltr-num',
                    inlineRollConflict && 'border-red-400 focus:border-red-500 focus:ring-red-200'
                  )}
                  required
                />
              </div>

              <div>
                <label className="label">{t('transfer.date')} *</label>
                <input
                  type="date"
                  value={draft.transferDate}
                  onChange={(e) =>
                    dispatch({ type: 'SET_TRANSFER_DATE', transferDate: e.target.value })
                  }
                  className="input ltr-num"
                  required
                />
              </div>

              {inlineRollConflict && rollResolution && (
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                    <span>
                      {t('transfer.rollTakenError')
                        .replace('{roll}', draft.rollNumber.trim())
                        .replace('{name}', inlineRollConflict.fullName)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({ type: 'SET_ROLL_NUMBER', rollNumber: rollResolution.nextFreeRoll })
                    }
                    className="rounded-lg bg-[#0F1E36] px-2.5 py-1 text-[11px] font-bold text-[#E5C158] hover:bg-navy-800 whitespace-nowrap"
                  >
                    {t('transfer.useNextFree').replace('{roll}', rollResolution.nextFreeRoll)}
                  </button>
                </div>
              )}

              {!inlineRollConflict && rollResolution?.occupiedByActiveStudentName && (
                <div className="sm:col-span-2 rounded-lg bg-amber-50/90 border border-amber-200 px-3 py-1.5 text-[11px] font-semibold text-amber-900">
                  {t('transfer.autoAssignedNote')
                    .replace('{oldRoll}', student.rollNumber.trim())
                    .replace('{name}', rollResolution.occupiedByActiveStudentName)
                    .replace('{newRoll}', rollResolution.nextFreeRoll)}
                </div>
              )}
            </div>

            <div>
              <label className="label">{t('transfer.reason')}</label>
              <input
                type="text"
                dir="auto"
                value={draft.reason}
                onChange={(e) => dispatch({ type: 'SET_REASON', reason: e.target.value })}
                placeholder={t('transfer.reasonPlaceholder')}
                className="input"
              />
            </div>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-xl border border-gold-200 bg-gold-50/70 px-3.5 py-2 text-xs text-navy-700">
          <Info className="h-4 w-4 text-gold-700 shrink-0 mt-0.5" />
          <span>{t('transfer.preserveNote')}</span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={destinationClasses.length === 0 || Boolean(inlineRollConflict)}
            className="btn-gold text-xs disabled:opacity-50"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" />
            {draft.transferType === 'demoted'
              ? t('transfer.confirmDemotion')
              : t('transfer.confirmPromotion')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
