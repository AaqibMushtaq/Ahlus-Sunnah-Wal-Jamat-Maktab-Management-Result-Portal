import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Archive, CheckCircle2, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { useLanguage } from '@/context/LanguageContext';
import { usePortal } from '@/context/PortalContext';
import { getStudentDeleteGuard, isActiveRosterStudent, resolveRestoreRollNumber } from '@/lib/maktabModel';
import { getStudentStatusBadgeMeta } from '@/lib/studentDirectory';
import { cn } from '@/lib/utils';
import type { Student } from '@/types/database';

interface DeleteStudentModalProps {
  open: boolean;
  onClose: () => void;
  student: Student | null;
  showStatusControls?: boolean;
  onDeleted?: () => void;
}

export const DeleteStudentModal: React.FC<DeleteStudentModalProps> = ({
  open,
  onClose,
  student,
  showStatusControls = false,
  onDeleted,
}) => {
  const { db, updateStudent, archiveStudent, deleteStudent } = usePortal();
  const { isRtl, t } = useLanguage();

  const [manageStatus, setManageStatus] = useState<'active' | 'suspended' | 'archived'>('active');
  const [manageReason, setManageReason] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [showPermanentGate, setShowPermanentGate] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !student) return;
    const statusMeta = getStudentStatusBadgeMeta(student);
    setManageStatus(statusMeta.statusKey);
    setManageReason(student.suspensionReason || '');
    setConfirmText('');
    setShowPermanentGate(false);
    setError('');
  }, [open, student]);

  const deleteGuard = useMemo(() => {
    if (!student) {
      return {
        canHardDelete: false,
        hasLinkedRecords: false,
        feePaymentCount: 0,
        examResultCount: 0,
        legacyMarkCount: 0,
        attendanceCount: 0,
        classHistoryCount: 0,
        totalLinked: 0,
        reason: null,
      };
    }
    return getStudentDeleteGuard({
      studentId: student.id,
      feePayments: db.feePayments,
      feeWaivers: db.feeWaivers,
      examResults: db.examResults ?? [],
      studentMarks: db.studentMarks,
      attendanceRecords: db.attendanceRecords,
      classHistory: db.classHistory ?? [],
    });
  }, [student, db.feePayments, db.feeWaivers, db.examResults, db.studentMarks, db.attendanceRecords, db.classHistory]);

  const isCurrentlyArchived = student
    ? getStudentStatusBadgeMeta(student).statusKey === 'archived'
    : false;
  const isRestoringToActive = Boolean(
    student && !isActiveRosterStudent(student) && manageStatus === 'active'
  );
  const restoreResolution = useMemo(
    () =>
      student && isRestoringToActive
        ? resolveRestoreRollNumber({ student, students: db.students })
        : null,
    [isRestoringToActive, student, db.students]
  );

  if (!student) return null;

  const permanentUnlocked =
    deleteGuard.canHardDelete || confirmText.trim().toUpperCase() === 'DELETE';

  const handleSaveStatus = () => {
    const patch: Partial<Student> = {
      status: manageStatus,
      suspensionReason: manageStatus === 'suspended' ? manageReason.trim() || null : null,
    };
    if (isRestoringToActive && restoreResolution && !restoreResolution.canKeepOriginalRoll) {
      patch.rollNumber = restoreResolution.resolvedRollNumber;
    }
    const res = updateStudent(student.id, patch);
    if (!res.ok) {
      setError(res.error || 'Could not update student status.');
      return;
    }
    onClose();
  };

  const handleQuickArchive = () => {
    if (!isCurrentlyArchived) {
      archiveStudent(student.id);
    }
    onClose();
  };

  const handlePermanentDelete = () => {
    if (!permanentUnlocked) {
      setError('Type DELETE to confirm permanent deletion.');
      return;
    }
    const res = deleteStudent(student.id, { force: deleteGuard.hasLinkedRecords });
    if (!res.ok) {
      setError(
        res.error && /Cannot permanently delete this student|linked records still reference/i.test(res.error)
          ? t('delete.fkBlockedError')
          : res.error || 'Could not delete student.'
      );
      return;
    }
    onClose();
    onDeleted?.();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={showStatusControls ? t('profile.suspendArchive') : t('delete.title')}
      subtitle={`${student.fullName} · #${student.rollNumber} · ${student.studentCode}`}
      size="md"
    >
      <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-4">
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
            {error}
          </div>
        )}

        {showStatusControls && (
          <div className="rounded-xl border border-cream-200 bg-[#FAF8F3] p-3.5 space-y-3">
            <label className="label mb-0">{t('dir.colStatus')}</label>
            <div className="grid grid-cols-3 gap-2">
              {(['active', 'suspended', 'archived'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setManageStatus(st)}
                  className={cn(
                    'rounded-xl border px-3 py-2 text-xs font-bold transition',
                    manageStatus === st
                      ? st === 'suspended'
                        ? 'border-amber-600 bg-amber-500 text-white shadow-sm'
                        : st === 'archived'
                          ? 'border-slate-700 bg-slate-600 text-white shadow-sm'
                          : 'border-emerald-700 bg-emerald-600 text-white shadow-sm'
                      : 'border-cream-300 bg-white text-navy-700 hover:bg-cream-50'
                  )}
                >
                  {t(`status.${st}` as 'status.active' | 'status.suspended' | 'status.archived')}
                </button>
              ))}
            </div>
            <div>
              <label className="label">{t('profile.reasonLabel')}</label>
              <input
                type="text"
                dir="auto"
                value={manageReason}
                onChange={(e) => setManageReason(e.target.value)}
                placeholder={t('profile.reasonPlaceholder')}
                className="input"
              />
            </div>
            {isRestoringToActive && restoreResolution && !restoreResolution.canKeepOriginalRoll && restoreResolution.conflictHolderName && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                {t('restore.conflictNotice')
                  .replace('{roll}', student.rollNumber)
                  .replace('{name}', restoreResolution.conflictHolderName)
                  .replace('{nextFree}', restoreResolution.resolvedRollNumber)
                  .replace('{code}', student.studentCode)}
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={handleSaveStatus} className="btn-gold text-xs py-1.5">
                {isRestoringToActive && restoreResolution && !restoreResolution.canKeepOriginalRoll
                  ? t('restore.restoreAsRollBtn').replace('{roll}', restoreResolution.resolvedRollNumber)
                  : t('profile.updateStatus')}
              </button>
            </div>
          </div>
        )}

        {deleteGuard.hasLinkedRecords ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">{t('delete.linkedWarningTitle')}</p>
                  <p className="text-amber-900/90 leading-relaxed">
                    <strong>{deleteGuard.examResultCount}</strong> exam result(s) ·{' '}
                    <strong>{deleteGuard.feePaymentCount}</strong> fee payment(s) ·{' '}
                    <strong>{deleteGuard.legacyMarkCount}</strong> mark(s) ·{' '}
                    <strong>{deleteGuard.attendanceCount}</strong> attendance ·{' '}
                    <strong>{deleteGuard.classHistoryCount}</strong> class transfer(s).
                  </p>
                  <p className="font-semibold text-emerald-800">{t('delete.recommendArchive')}</p>
                </div>
              </div>
              {!isCurrentlyArchived && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleQuickArchive}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E36] px-3 py-1.5 text-xs font-bold text-[#E5C158] hover:bg-navy-800"
                  >
                    <Archive className="h-3.5 w-3.5" /> {t('delete.archiveBtn')}
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowPermanentGate((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-bold text-red-700"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Trash2 className="h-3.5 w-3.5" /> {t('delete.permanentSection')}
                </span>
                <span className="text-[11px] underline">
                  {showPermanentGate ? t('common.cancel') : t('delete.confirmPermanentBtn')}
                </span>
              </button>

              {showPermanentGate && (
                <div className="space-y-2 pt-1 border-t border-red-200/80">
                  <p className="text-xs text-red-800">{t('delete.typeDeletePrompt')}</p>
                  <input
                    type="text"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    placeholder="DELETE"
                    className="input border-red-300 text-xs font-mono ltr-num"
                    autoComplete="off"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!permanentUnlocked}
                      onClick={handlePermanentDelete}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> {t('delete.confirmPermanentBtn')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            <p>{t('delete.zeroLinkedSafe')}</p>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary text-xs">
            {t('common.cancel')}
          </button>
          {deleteGuard.canHardDelete && (
            <button
              type="button"
              onClick={handlePermanentDelete}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700"
            >
              <Trash2 className="h-3.5 w-3.5" /> {t('delete.confirmPermanentBtn')}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
