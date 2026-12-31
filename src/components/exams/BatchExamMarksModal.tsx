import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, CheckCircle2, Lock, Save, Users } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import {
  computeQuickExamTotals,
  getBatchExamEligibleStudents,
  validateAndBuildBatchExamRecords,
  type BatchExamDraftInput,
} from '@/lib/examEntry';
import {
  isClassArchived,
  normalizeExamBasis,
  resolveEffectiveExamTemplate,
  sortClassesNaturally,
  type CanonicalDbExamType,
  type ExamType,
} from '@/lib/maktabModel';
import {
  getMaktabBadgeMeta,
  resolveEffectiveMaktabFilter,
  resolveStudentMaktab,
} from '@/lib/studentDirectory';
import { cn, formatCompactMark, formatNumber, handleDecimalFocus, normalizeDecimalInput } from '@/lib/utils';

interface BatchExamMarksModalProps {
  open: boolean;
  onClose: () => void;
  initialClassId?: string;
  initialExamType?: ExamType;
}

export const BatchExamMarksModal: React.FC<BatchExamMarksModalProps> = ({
  open,
  onClose,
  initialClassId,
  initialExamType = 'monthly',
}) => {
  const {
    db,
    currentSession,
    isSuperAdmin,
    assignedMaktabId,
    activeMaktabId,
    activeMaktab,
    batchUpsertExamResults,
  } = usePortal();
  const { t, tTerm } = useLanguage();

  const activeTemplate = useMemo(
    () => resolveEffectiveExamTemplate(db.examFieldTemplate),
    [db.examFieldTemplate]
  );
  const qMax = useMemo(
    () =>
      Math.round(
        activeTemplate.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0) * 100
      ) / 100 || 100,
    [activeTemplate]
  );
  const dMax = useMemo(
    () =>
      Math.round(
        activeTemplate.deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0) * 100
      ) / 100 || 100,
    [activeTemplate]
  );
  const aMax = useMemo(
    () => Math.round((Number(activeTemplate.attendanceMaxMarks) || 100) * 100) / 100,
    [activeTemplate]
  );
  const grandMax = useMemo(() => Math.round((qMax + dMax + aMax) * 100) / 100, [qMax, dMax, aMax]);

  const maktabs = useMemo(() => db.maktabs ?? [], [db.maktabs]);
  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );

  const [selectedMaktab, setSelectedMaktab] = useState<string>('all');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [examType, setExamType] = useState<CanonicalDbExamType>(() => normalizeExamBasis(initialExamType));
  const [drafts, setDrafts] = useState<Record<string, BatchExamDraftInput>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Sync defaults cleanly on open
  useEffect(() => {
    if (!open) return;
    setExamType(normalizeExamBasis(initialExamType));
    const defaultMaktab = resolveEffectiveMaktabFilter({
      isSuperAdmin,
      requestedFilter: activeMaktabId || 'all',
      assignedMaktabId,
      activeMaktabId,
      maktabs,
    });
    setSelectedMaktab(defaultMaktab);

    const validInitialClass =
      initialClassId && initialClassId !== 'all' && activeClasses.some((c) => c.id === initialClassId)
        ? initialClassId
        : activeClasses[0]?.id || '';
    setSelectedClassId(validInitialClass);
    setRowErrors({});
    setSubmitErrors([]);
  }, [open, initialClassId, initialExamType, isSuperAdmin, assignedMaktabId, activeMaktabId, maktabs, activeClasses]);

  const effectiveMaktabFilter = useMemo(
    () =>
      resolveEffectiveMaktabFilter({
        isSuperAdmin,
        requestedFilter: selectedMaktab,
        assignedMaktabId,
        activeMaktabId,
        maktabs,
      }),
    [isSuperAdmin, selectedMaktab, assignedMaktabId, activeMaktabId, maktabs]
  );

  const lockedMaktab = useMemo(
    () =>
      resolveStudentMaktab(
        { maktabId: assignedMaktabId || activeMaktabId || null },
        maktabs,
        activeMaktab,
        assignedMaktabId
      ),
    [assignedMaktabId, activeMaktabId, maktabs, activeMaktab]
  );

  const eligibleStudents = useMemo(
    () =>
      getBatchExamEligibleStudents({
        students: db.students,
        maktabs,
        sessions: db.sessions,
        currentSessionId: currentSession?.id,
        isSuperAdmin,
        activeMaktabId,
        assignedMaktabId,
        selectedMaktabFilter: effectiveMaktabFilter,
        selectedClassId,
      }),
    [
      db.students,
      maktabs,
      db.sessions,
      currentSession?.id,
      isSuperAdmin,
      activeMaktabId,
      assignedMaktabId,
      effectiveMaktabFilter,
      selectedClassId,
    ]
  );

  // Pre-fill existing exam marks whenever scope changes
  useEffect(() => {
    if (!open) return;
    const next: Record<string, BatchExamDraftInput> = {};
    const existingList = db.examResults ?? [];
    for (const student of eligibleStudents) {
      const match = existingList.find(
        (ex) =>
          ex.studentId === student.id &&
          ex.sessionId === student.sessionId &&
          (!ex.classId || ex.classId === student.classId) &&
          normalizeExamBasis(ex.examType) === normalizeExamBasis(examType)
      );
      next[student.id] = match
        ? {
            studentId: student.id,
            quran: String(match.quranObtained),
            deeniyaat: String(match.deeniyaatObtained),
            attendance: String(match.attendanceObtained),
          }
        : {
            studentId: student.id,
            quran: '',
            deeniyaat: '',
            attendance: '',
          };
    }
    setDrafts(next);
    setRowErrors({});
    setSubmitErrors([]);
  }, [open, eligibleStudents, examType, db.examResults]);

  const updateCell = (
    studentId: string,
    field: 'quran' | 'deeniyaat' | 'attendance',
    value: string
  ) => {
    const cleanValue = normalizeDecimalInput(value);
    setDrafts((prev) => {
      const curr = prev[studentId] ?? {
        studentId,
        quran: '',
        deeniyaat: '',
        attendance: '',
      };
      return {
        ...prev,
        [studentId]: { ...curr, [field]: cleanValue },
      };
    });
    setRowErrors((prev) => {
      if (!prev[studentId]) return prev;
      const next = { ...prev };
      delete next[studentId];
      return next;
    });
    if (submitErrors.length > 0) setSubmitErrors([]);
  };

  const filledRowsCount = useMemo(() => {
    return eligibleStudents.filter((s) => {
      const d = drafts[s.id];
      return d && (d.quran.trim() !== '' || d.deeniyaat.trim() !== '' || d.attendance.trim() !== '');
    }).length;
  }, [eligibleStudents, drafts]);

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateAndBuildBatchExamRecords({
      drafts,
      students: eligibleStudents,
      existingExams: db.examResults ?? [],
      examType,
      examStatus: 'published',
      template: activeTemplate,
    });

    if (!validation.ok) {
      setRowErrors(validation.rowErrors);
      setSubmitErrors(validation.errors);
      return;
    }

    setSaving(true);
    try {
      const res = await batchUpsertExamResults(validation.records);
      if (!res.ok) {
        setSubmitErrors([res.error || 'Could not save batch exam marks.']);
        return;
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Exam Marks for All Students"
      subtitle={`Enter section marks (${tTerm(activeTemplate.firstAssessmentLabel)} 0–${formatCompactMark(qMax)}, ${tTerm(activeTemplate.secondAssessmentLabel)} 0–${formatCompactMark(dMax)}, ${tTerm(activeTemplate.attendanceLabel)} 0–${formatCompactMark(aMax)}). Total /${formatCompactMark(grandMax)} recalculates live and syncs across Results & Merit List.`}
      size="xl"
    >
      <form onSubmit={handleSaveAll} noValidate className="space-y-4">
        {/* Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-cream-200 bg-[#FAF8F3] p-3.5">
          <div>
            <label className="label" htmlFor="batch-maktab-select">
              {t('dir.colMaktab')}
            </label>
            {isSuperAdmin ? (
              <select
                id="batch-maktab-select"
                value={effectiveMaktabFilter}
                onChange={(e) => setSelectedMaktab(e.target.value)}
                className="input py-2"
              >
                <option value="all">{t('app.allMaktabs')}</option>
                {maktabs.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="input py-2 flex items-center justify-between gap-2 bg-cream-100 text-navy-700 cursor-not-allowed">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-navy-500" />
                  <span className="truncate font-semibold text-xs sm:text-sm">
                    {lockedMaktab?.name || activeMaktab?.name || 'Assigned Maktab'}
                  </span>
                </span>
                <Lock className="h-3.5 w-3.5 shrink-0 text-navy-400" />
              </div>
            )}
          </div>

          <div>
            <label className="label" htmlFor="batch-class-select">
              {t('dir.colClass')}
            </label>
            <select
              id="batch-class-select"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="input py-2"
            >
              <option value="">{t('dir.allClasses')}</option>
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label" htmlFor="batch-exam-select">
              {t('exam.basis')}
            </label>
            <select
              id="batch-exam-select"
              value={examType}
              onChange={(e) => setExamType(normalizeExamBasis(e.target.value))}
              className="input py-2"
            >
              <option value="monthly">{t('exam.monthly')}</option>
              <option value="six_month">{t('exam.sixMonth')}</option>
              <option value="yearly">{t('exam.yearly')}</option>
            </select>
          </div>
        </div>

        {submitErrors.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <div className="space-y-0.5">
              {submitErrors.slice(0, 4).map((err) => (
                <p key={err}>{err}</p>
              ))}
              {submitErrors.length > 4 && (
                <p>+{submitErrors.length - 4} more validation error(s).</p>
              )}
            </div>
          </div>
        )}

        {/* Active Students Table / Mobile Stack */}
        {eligibleStudents.length === 0 ? (
          <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-6 text-center">
            <Users className="h-7 w-7 mx-auto text-navy-400" />
            <p className="mt-2 text-sm font-bold text-[#0F1E36]">No active students in this selection</p>
            <p className="text-xs text-navy-500 mt-1">
              Archived students are automatically excluded. Switch class or Maktab to enter marks.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Compact Card Rows */}
            <div className="md:hidden space-y-2.5">
              {eligibleStudents.map((s) => {
                const draft = drafts[s.id] ?? { studentId: s.id, quran: '', deeniyaat: '', attendance: '' };
                const rowErr = rowErrors[s.id];
                const touched =
                  draft.quran.trim() !== '' ||
                  draft.deeniyaat.trim() !== '' ||
                  draft.attendance.trim() !== '';
                const calc = touched
                  ? computeQuickExamTotals(
                      {
                        quran: draft.quran,
                        deeniyaat: draft.deeniyaat,
                        attendance: draft.attendance,
                      },
                      activeTemplate
                    )
                  : null;
                const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
                const maktabMeta = getMaktabBadgeMeta(studentMaktab, 'Current');

                return (
                  <div
                    key={s.id}
                    className={cn(
                      'rounded-xl border bg-white p-3 space-y-2.5',
                      rowErr ? 'border-red-300 bg-red-50/40' : 'border-cream-300'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F1E36] truncate">
                          #{s.rollNumber} · {s.fullName}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Badge variant={maktabMeta.variant} className="px-2 py-0 text-[10px]">
                            {maktabMeta.shortLabel}
                          </Badge>
                        </div>
                      </div>
                      <Badge variant={calc?.ok ? 'green' : rowErr ? 'red' : 'slate'} className="ltr-num">
                        {calc?.ok
                          ? `${formatNumber(calc.grandObtained)} / ${formatCompactMark(grandMax)}`
                          : `— / ${formatCompactMark(grandMax)}`}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-navy-500 mb-1 truncate">
                          {tTerm(activeTemplate.firstAssessmentLabel)} /{formatCompactMark(qMax)}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={qMax}
                          step="0.5"
                          inputMode="decimal"
                          dir="ltr"
                          value={draft.quran}
                          onFocus={(e) => handleDecimalFocus(e, (v) => updateCell(s.id, 'quran', v))}
                          onChange={(e) => updateCell(s.id, 'quran', e.target.value)}
                          placeholder="0"
                          className="input px-2 py-1.5 text-center text-xs font-bold ltr-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-navy-500 mb-1 truncate">
                          {tTerm(activeTemplate.secondAssessmentLabel)} /{formatCompactMark(dMax)}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={dMax}
                          step="0.5"
                          inputMode="decimal"
                          dir="ltr"
                          value={draft.deeniyaat}
                          onFocus={(e) => handleDecimalFocus(e, (v) => updateCell(s.id, 'deeniyaat', v))}
                          onChange={(e) => updateCell(s.id, 'deeniyaat', e.target.value)}
                          placeholder="0"
                          className="input px-2 py-1.5 text-center text-xs font-bold ltr-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-navy-500 mb-1 truncate">
                          {tTerm(activeTemplate.attendanceLabel)} /{formatCompactMark(aMax)}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={aMax}
                          step="0.5"
                          inputMode="decimal"
                          dir="ltr"
                          value={draft.attendance}
                          onFocus={(e) => handleDecimalFocus(e, (v) => updateCell(s.id, 'attendance', v))}
                          onChange={(e) => updateCell(s.id, 'attendance', e.target.value)}
                          placeholder="0.5"
                          className="input px-2 py-1.5 text-center text-xs font-bold ltr-num"
                        />
                      </div>
                    </div>
                    {rowErr && <p className="text-[11px] font-semibold text-red-700">{rowErr}</p>}
                  </div>
                );
              })}
            </div>

            {/* Desktop Compact Table */}
            <div className="hidden md:block rounded-xl border border-cream-300 overflow-hidden">
              <div className="overflow-x-auto max-h-[50vh]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10 bg-[#0F1E36] text-cream-100 uppercase">
                    <tr>
                      <th className="px-3 py-2.5 text-start">Student</th>
                      <th className="px-3 py-2.5 text-center w-36">
                        {tTerm(activeTemplate.firstAssessmentLabel)} /{formatCompactMark(qMax)}
                      </th>
                      <th className="px-3 py-2.5 text-center w-36">
                        {tTerm(activeTemplate.secondAssessmentLabel)} /{formatCompactMark(dMax)}
                      </th>
                      <th className="px-3 py-2.5 text-center w-32">
                        {tTerm(activeTemplate.attendanceLabel)} /{formatCompactMark(aMax)}
                      </th>
                      <th className="px-3 py-2.5 text-center w-32">
                        Total /{formatCompactMark(grandMax)}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200 bg-white">
                    {eligibleStudents.map((s) => {
                      const draft = drafts[s.id] ?? { studentId: s.id, quran: '', deeniyaat: '', attendance: '' };
                      const rowErr = rowErrors[s.id];
                      const touched =
                        draft.quran.trim() !== '' ||
                        draft.deeniyaat.trim() !== '' ||
                        draft.attendance.trim() !== '';
                      const calc = touched
                        ? computeQuickExamTotals(
                            {
                              quran: draft.quran,
                              deeniyaat: draft.deeniyaat,
                              attendance: draft.attendance,
                            },
                            activeTemplate
                          )
                        : null;
                      const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
                      const maktabMeta = getMaktabBadgeMeta(studentMaktab, 'Current');

                      return (
                        <tr
                          key={s.id}
                          className={rowErr ? 'bg-red-50/50' : 'hover:bg-cream-50/70'}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-bold text-navy-600 shrink-0">#{s.rollNumber}</span>
                              <div className="min-w-0">
                                <p className="font-bold text-[#0F1E36] truncate">{s.fullName}</p>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="text-[11px] text-navy-500">S/O {s.fatherName}</span>
                                  {effectiveMaktabFilter === 'all' && (
                                    <Badge variant={maktabMeta.variant} className="px-1.5 py-0 text-[10px]">
                                      {maktabMeta.shortLabel}
                                    </Badge>
                                  )}
                                </div>
                                {rowErr && <p className="text-[11px] font-semibold text-red-700 mt-0.5">{rowErr}</p>}
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={qMax}
                              step="0.5"
                              inputMode="decimal"
                              dir="ltr"
                              aria-label={`${s.fullName} ${activeTemplate.firstAssessmentLabel} marks`}
                              value={draft.quran}
                              onFocus={(e) => handleDecimalFocus(e, (v) => updateCell(s.id, 'quran', v))}
                              onChange={(e) => updateCell(s.id, 'quran', e.target.value)}
                              placeholder="0"
                              className={cn(
                                'input px-2 py-1.5 text-center font-bold ltr-num',
                                rowErr ? 'border-red-400 focus:border-red-500' : ''
                              )}
                            />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={dMax}
                              step="0.5"
                              inputMode="decimal"
                              dir="ltr"
                              aria-label={`${s.fullName} ${activeTemplate.secondAssessmentLabel} marks`}
                              value={draft.deeniyaat}
                              onFocus={(e) => handleDecimalFocus(e, (v) => updateCell(s.id, 'deeniyaat', v))}
                              onChange={(e) => updateCell(s.id, 'deeniyaat', e.target.value)}
                              placeholder="0"
                              className={cn(
                                'input px-2 py-1.5 text-center font-bold ltr-num',
                                rowErr ? 'border-red-400 focus:border-red-500' : ''
                              )}
                            />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={aMax}
                              step="0.5"
                              inputMode="decimal"
                              dir="ltr"
                              aria-label={`${s.fullName} ${activeTemplate.attendanceLabel} marks`}
                              value={draft.attendance}
                              onFocus={(e) => handleDecimalFocus(e, (v) => updateCell(s.id, 'attendance', v))}
                              onChange={(e) => updateCell(s.id, 'attendance', e.target.value)}
                              placeholder="0.5"
                              className={cn(
                                'input px-2 py-1.5 text-center font-bold ltr-num',
                                rowErr ? 'border-red-400 focus:border-red-500' : ''
                              )}
                            />
                          </td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            {calc ? (
                              calc.ok ? (
                                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-extrabold text-emerald-800 ltr-num">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  {formatNumber(calc.grandObtained)} / {formatCompactMark(grandMax)}
                                </span>
                              ) : (
                                <Badge variant="red">Invalid</Badge>
                              )
                            ) : (
                              <span className="text-navy-400 font-semibold ltr-num">— / {formatCompactMark(grandMax)}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-cream-200">
          <p className="text-xs text-navy-600">
            <strong>{eligibleStudents.length}</strong> active student(s) •{' '}
            <strong>{filledRowsCount}</strong> row(s) with marks
          </p>
          <div className="flex items-center gap-2 ms-auto">
            <button type="button" onClick={onClose} className="btn-secondary" disabled={saving}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || eligibleStudents.length === 0}
              className="btn-gold"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving Marks...' : 'Save All Marks'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
