import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { useLanguage } from '@/context/LanguageContext';
import {
  isClassArchived,
  sortClassesNaturally,
  suggestNextClassForTransfer,
  suggestNextRollNumber,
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
    const nextRoll = suggestedClass
      ? suggestNextRollNumber(suggestedClass, defaultSession, students)
      : student.rollNumber;

    setTargetClassId(suggestedClass);
    setTargetSessionId(defaultSession);
    setRollNumber(nextRoll);
    setTransferDate(new Date().toISOString().slice(0, 10));
    setReason('Annual Promotion');
    setError('');
  }, [open, student, activeClasses, scopedSessions, students]);

  if (!student) return null;

  const currentClass = classes.find((c) => c.id === student.classId);
  const currentSession = sessions.find((s) => s.id === student.sessionId);

  const handleTargetClassChange = (nextClassId: string) => {
    setTargetClassId(nextClassId);
    setRollNumber(suggestNextRollNumber(nextClassId, targetSessionId || student.sessionId, students));
    setError('');
  };

  const handleTargetSessionChange = (nextSessId: string) => {
    setTargetSessionId(nextSessId);
    if (targetClassId) {
      setRollNumber(suggestNextRollNumber(targetClassId, nextSessId, students));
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
              <label className="label">{t('transfer.targetClass')} *</label>
              <select
                value={targetClassId}
                onChange={(e) => handleTargetClassChange(e.target.value)}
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

            <div>
              <label className="label">{t('transfer.newRoll')} *</label>
              <input
                type="text"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                className="input ltr-num"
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
            disabled={destinationClasses.length === 0}
            className="btn-gold text-xs disabled:opacity-50"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" /> {t('transfer.confirm')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
