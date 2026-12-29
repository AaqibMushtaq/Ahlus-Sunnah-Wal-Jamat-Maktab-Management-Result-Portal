import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowRightLeft, Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { useLanguage } from '@/context/LanguageContext';
import {
  findActiveRollConflict,
  isClassArchived,
  resolveTransferRollSuggestion,
  sortClassesNaturally,
  suggestNextClassForTransfer,
} from '@/lib/maktabModel';
import { cn } from '@/lib/utils';
import type { AcademicSession, MaktabClass, Student } from '@/types/database';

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
      targetSessionId: string;
      transferDate: string;
      reason: string;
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

  const [targetClassId, setTargetClassId] = useState('');
  const [targetSessionId, setTargetSessionId] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('Annual Promotion');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !student) return;
    const suggestedClass = suggestNextClassForTransfer(student.classId, activeClasses);
    const defaultSession =
      scopedSessions.find((s) => s.id === student.sessionId)?.id ||
      scopedSessions.find((s) => s.isCurrent)?.id ||
      scopedSessions[0]?.id ||
      student.sessionId;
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

    setTargetClassId(suggestedClass);
    setTargetSessionId(defaultSession);
    setRollNumber(resolution.suggestedRoll);
    setTransferDate(new Date().toISOString().slice(0, 10));
    setReason(
      resolution.targetDirection === 'back' ? 'Class Reassignment' : 'Annual Promotion'
    );
    setError('');
  }, [open, student, activeClasses, scopedSessions, students]);

  const rollResolution = useMemo(() => {
    if (!student || !targetClassId) return null;
    return resolveTransferRollSuggestion({
      student,
      targetClassId,
      targetSessionId: targetSessionId || student.sessionId,
      students,
      activeClasses,
    });
  }, [student, targetClassId, targetSessionId, students, activeClasses]);

  const inlineRollConflict = useMemo(() => {
    if (!student || !targetClassId || !rollNumber.trim()) return undefined;
    return findActiveRollConflict({
      rollNumber,
      targetClassId,
      targetSessionId: targetSessionId || student.sessionId,
      excludeStudentId: student.id,
      students,
      maktabId: student.maktabId,
    });
  }, [student, targetClassId, targetSessionId, rollNumber, students]);

  if (!student) return null;

  const currentClass = classes.find((c) => c.id === student.classId);
  const currentSession = sessions.find((s) => s.id === student.sessionId);
  const currentIdx = activeClasses.findIndex((c) => c.id === student.classId);

  const handleTargetClassChange = (nextClassId: string) => {
    setTargetClassId(nextClassId);
    const resolution = resolveTransferRollSuggestion({
      student,
      targetClassId: nextClassId,
      targetSessionId: targetSessionId || student.sessionId,
      students,
      activeClasses,
    });
    setRollNumber(resolution.suggestedRoll);
    if (reason === 'Annual Promotion' || reason === 'Class Reassignment') {
      setReason(resolution.targetDirection === 'back' ? 'Class Reassignment' : 'Annual Promotion');
    }
    setError('');
  };

  const handleTargetSessionChange = (nextSessId: string) => {
    setTargetSessionId(nextSessId);
    if (targetClassId) {
      const resolution = resolveTransferRollSuggestion({
        student,
        targetClassId,
        targetSessionId: nextSessId,
        students,
        activeClasses,
      });
      setRollNumber(resolution.suggestedRoll);
    }
    setError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetClassId) {
      setError('Please select a target class.');
      return;
    }
    if (!rollNumber.trim()) {
      setError('New roll number is required.');
      return;
    }
    if (inlineRollConflict) {
      setError(
        t('transfer.rollTakenError')
          .replace('{roll}', rollNumber.trim())
          .replace('{name}', inlineRollConflict.fullName)
      );
      return;
    }
    const res = onConfirmTransfer(student.id, targetClassId, rollNumber.trim(), {
      targetSessionId: targetSessionId || student.sessionId,
      transferDate,
      reason: reason.trim() || 'Class Transfer',
    });
    if (!res.ok) {
      setError(res.error || 'Could not transfer student.');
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
      <form dir={isRtl ? 'rtl' : 'ltr'} onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {/* Current Class & Session Summary Badges */}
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
            <p className="mt-1.5 font-bold text-navy-800 truncate">{currentSession?.name || '—'}</p>
          </div>
        </div>

        {destinationClasses.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
            Create at least one other active class in Classes before transferring this student.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="label mb-0">{t('transfer.targetClass')} *</label>
                {rollResolution && rollResolution.targetDirection !== 'switch' && (
                  <Badge
                    variant={rollResolution.targetDirection === 'forward' ? 'green' : 'gold'}
                    className="text-[10px] px-1.5 py-0"
                  >
                    {rollResolution.targetDirection === 'forward'
                      ? t('transfer.directionForward')
                      : t('transfer.directionBack')}
                  </Badge>
                )}
              </div>
              <select
                value={targetClassId}
                onChange={(e) => handleTargetClassChange(e.target.value)}
                className="input"
                required
              >
                {destinationClasses.map((c) => {
                  const candidateIdx = activeClasses.findIndex((item) => item.id === c.id);
                  const dirHint =
                    currentIdx >= 0 && candidateIdx >= 0
                      ? candidateIdx > currentIdx
                        ? ` · ${t('transfer.directionForward')}`
                        : ` · ${t('transfer.directionBack')}`
                      : '';
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {dirHint}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="label">{t('transfer.targetSession')}</label>
              <select
                value={targetSessionId}
                onChange={(e) => handleTargetSessionChange(e.target.value)}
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

            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">{t('transfer.newRoll')} *</label>
                <input
                  type="text"
                  value={rollNumber}
                  onChange={(e) => {
                    setRollNumber(e.target.value);
                    setError('');
                  }}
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
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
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
                        .replace('{roll}', rollNumber.trim())
                        .replace('{name}', inlineRollConflict.fullName)}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRollNumber(rollResolution.nextFreeRoll);
                      setError('');
                    }}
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

            <div className="sm:col-span-2">
              <label className="label">{t('transfer.reason')}</label>
              <input
                type="text"
                dir="auto"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('transfer.reasonPlaceholder')}
                className="input"
              />
            </div>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-xl border border-gold-200 bg-gold-50/70 px-3.5 py-2.5 text-xs text-navy-700">
          <Info className="h-4 w-4 text-gold-700 shrink-0 mt-0.5" />
          <span>{t('transfer.preserveNote')}</span>
        </div>

        <div className={cn('flex items-center justify-end gap-2 pt-1')}>
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={destinationClasses.length === 0 || Boolean(inlineRollConflict)}
            className="btn-gold text-xs disabled:opacity-50"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" /> {t('transfer.confirm')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
