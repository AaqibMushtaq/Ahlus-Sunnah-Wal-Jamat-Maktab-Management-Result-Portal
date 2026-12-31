import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Clock } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { splitQuranMarksIntoBuckets } from '@/lib/examEntry';
import {
  calculateDynamicExamTotals,
  formatExamBasisLabel,
  formatExamCardTitle,
  matchLegacyBucketKind,
  normalizeExamBasis,
  resolveEffectiveExamTemplate,
  type CanonicalDbExamType,
  type ExamType,
} from '@/lib/maktabModel';
import { formatCompactMark, formatNumber, generateId, handleDecimalFocus, normalizeDecimalInput } from '@/lib/utils';
import type {
  SavedExamFieldTemplate,
  SavedExamResultRecord,
  Student,
} from '@/types/database';

interface SingleStudentExamModalProps {
  open: boolean;
  onClose: () => void;
  student: Student;
  className: string;
  initialExamType: ExamType;
  studentExams: SavedExamResultRecord[];
  template?: SavedExamFieldTemplate;
  onSave: (record: SavedExamResultRecord) => void;
}

export const SingleStudentExamModal: React.FC<SingleStudentExamModalProps> = ({
  open,
  onClose,
  student,
  className,
  initialExamType,
  studentExams,
  template,
  onSave,
}) => {
  const { t, tTerm } = useLanguage();
  const [examType, setExamType] = useState<CanonicalDbExamType>(() => normalizeExamBasis(initialExamType));
  const [scoresByFieldId, setScoresByFieldId] = useState<Record<string, string>>({});
  const [attendanceInput, setAttendanceInput] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const existingForSlot = useMemo(
    () => studentExams.find((ex) => normalizeExamBasis(ex.examType) === normalizeExamBasis(examType)),
    [studentExams, examType]
  );

  const activeTemplate = useMemo(
    () =>
      resolveEffectiveExamTemplate(
        existingForSlot?.fieldSchemaSnapshot ?? template
      ),
    [existingForSlot?.fieldSchemaSnapshot, template]
  );

  useEffect(() => {
    if (!open) return;
    setExamType(normalizeExamBasis(initialExamType));
  }, [open, initialExamType]);

  useEffect(() => {
    if (!open) return;
    const match = studentExams.find((ex) => normalizeExamBasis(ex.examType) === normalizeExamBasis(examType));
    const tpl = resolveEffectiveExamTemplate(match?.fieldSchemaSnapshot ?? template);
    if (match) {
      const nextScores: Record<string, string> = {};
      if (match.customScoresByFieldId && Object.keys(match.customScoresByFieldId).length > 0) {
        for (const f of [...tpl.quranFields, ...tpl.deeniyaatFields]) {
          const val = match.customScoresByFieldId[f.id];
          if (val !== undefined && val !== null) nextScores[f.id] = String(val);
        }
      } else {
        for (const f of tpl.quranFields) {
          const kind = matchLegacyBucketKind(f);
          if (kind === 'adayegi') nextScores[f.id] = String(Math.min(f.maxMarks, match.quranAdayegi ?? 0));
          else if (kind === 'rawanee') nextScores[f.id] = String(Math.min(f.maxMarks, match.quranRawanee ?? 0));
          else if (kind === 'lehja') nextScores[f.id] = String(Math.min(f.maxMarks, match.quranLehja ?? 0));
        }
        const firstDeen = tpl.deeniyaatFields[0];
        if (firstDeen) {
          nextScores[firstDeen.id] = String(Math.min(firstDeen.maxMarks, match.deeniyaatObtained ?? 0));
        }
      }
      setScoresByFieldId(nextScores);
      setAttendanceInput(String(match.attendanceObtained));
    } else {
      setScoresByFieldId({});
      setAttendanceInput('');
    }
    setErrors([]);
  }, [open, examType, studentExams, template]);

  const numericScores = useMemo(() => {
    const out: Record<string, number> = {};
    for (const f of [...activeTemplate.quranFields, ...activeTemplate.deeniyaatFields]) {
      const raw = scoresByFieldId[f.id] ?? '';
      out[f.id] = raw.trim() === '' ? 0 : Number(raw);
    }
    return out;
  }, [activeTemplate, scoresByFieldId]);

  const liveComputation = useMemo(
    () =>
      calculateDynamicExamTotals({
        quranFields: activeTemplate.quranFields,
        deeniyaatFields: activeTemplate.deeniyaatFields,
        attendanceMaxMarks: activeTemplate.attendanceMaxMarks,
        scoresByFieldId: numericScores,
        attendanceObtained: attendanceInput.trim() === '' ? 0 : Number(attendanceInput),
      }),
    [activeTemplate, numericScores, attendanceInput]
  );

  const hasTypedAny =
    Object.values(scoresByFieldId).some((v) => v.trim() !== '') ||
    attendanceInput.trim() !== '';

  const isRecorded = Boolean(existingForSlot);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors: string[] = [];

    for (const f of [...activeTemplate.quranFields, ...activeTemplate.deeniyaatFields]) {
      const raw = (scoresByFieldId[f.id] ?? '').trim();
      if (raw === '') {
        validationErrors.push(`${f.label} marks are required (0–${f.maxMarks}).`);
      } else if (!Number.isFinite(Number(raw))) {
        validationErrors.push(`${f.label} must be a valid number.`);
      }
    }

    const attRaw = attendanceInput.trim();
    if (attRaw === '') {
      validationErrors.push(
        `${activeTemplate.attendanceLabel} marks are required (0–${activeTemplate.attendanceMaxMarks}).`
      );
    } else if (!Number.isFinite(Number(attRaw))) {
      validationErrors.push(`${activeTemplate.attendanceLabel} must be a valid number.`);
    }

    const check = calculateDynamicExamTotals({
      quranFields: activeTemplate.quranFields,
      deeniyaatFields: activeTemplate.deeniyaatFields,
      attendanceMaxMarks: activeTemplate.attendanceMaxMarks,
      scoresByFieldId: numericScores,
      attendanceObtained: attRaw === '' ? 0 : Number(attRaw),
    });

    const allErrors = [...validationErrors, ...check.errors];
    if (allErrors.length > 0) {
      setErrors(allErrors);
      return;
    }

    // Legacy 005 bucket compatibility (must stay within <= 50 / <= 30 / <= 20)
    let qAdayegi = 0;
    let qRawanee = 0;
    let qLehja = 0;
    for (const f of activeTemplate.quranFields) {
      const val = numericScores[f.id] ?? 0;
      const kind = matchLegacyBucketKind(f);
      if (kind === 'adayegi') qAdayegi += val;
      else if (kind === 'rawanee') qRawanee += val;
      else if (kind === 'lehja') qLehja += val;
    }
    const clampedTotal = Math.max(0, Math.min(100, check.quranObtained));
    const exceedsLegacyBounds =
      qAdayegi > 50 ||
      qRawanee > 30 ||
      qLehja > 20 ||
      Math.abs(qAdayegi + qRawanee + qLehja - clampedTotal) > 0.05;
    const legacyBuckets = exceedsLegacyBounds
      ? splitQuranMarksIntoBuckets(clampedTotal)
      : { quranAdayegi: qAdayegi, quranRawanee: qRawanee, quranLehja: qLehja };

    const record: SavedExamResultRecord = {
      id: existingForSlot?.id || generateId(),
      sessionId: student.sessionId,
      classId: student.classId,
      studentId: student.id,
      examType,
      examDate: existingForSlot?.examDate || new Date().toISOString().slice(0, 10),
      examStatus: 'published',
      periodFromDate: existingForSlot?.periodFromDate ?? null,
      periodTillDate: existingForSlot?.periodTillDate ?? null,
      quranAdayegi: legacyBuckets.quranAdayegi,
      quranRawanee: legacyBuckets.quranRawanee,
      quranLehja: legacyBuckets.quranLehja,
      quranObtained: check.quranObtained,
      quranMax: check.quranMax,
      deeniyaatObtained: check.deeniyaatObtained,
      deeniyaatMax: check.deeniyaatMax,
      attendanceObtained: check.attendanceObtained,
      attendanceMax: check.attendanceMax,
      attendancePresentDays: existingForSlot?.attendancePresentDays ?? null,
      attendanceWorkingDays: existingForSlot?.attendanceWorkingDays ?? null,
      attendanceSundaysCount: existingForSlot?.attendanceSundaysCount ?? null,
      attendanceMonths: existingForSlot?.attendanceMonths ?? [],
      grandObtained: check.grandObtained,
      grandMax: check.grandMax,
      percentage: check.percentage,
      quranSyllabusCovered: existingForSlot?.quranSyllabusCovered || student.quranProgress || '',
      deeniyaatSyllabusCovered: existingForSlot?.deeniyaatSyllabusCovered || '',
      remarks: existingForSlot?.remarks ?? '',
      subjectRemarks: existingForSlot?.subjectRemarks ?? {},
      customScoresByFieldId: { ...numericScores },
      fieldSchemaSnapshot: activeTemplate,
      updatedAt: new Date().toISOString(),
    };

    onSave(record);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('profile.enterMarks')}
      subtitle={`${student.fullName} • ${className} • #${student.rollNumber}`}
      size="md"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cream-200 bg-[#FAF8F3] px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[#0F1E36] truncate">{student.fullName}</p>
            <p className="text-[11px] text-navy-500 ltr-num">
              {tTerm(formatExamCardTitle(examType))} • {tTerm(formatExamBasisLabel(examType))} • /{formatCompactMark(liveComputation.grandMax)}
            </p>
          </div>
          <Badge variant={isRecorded ? 'green' : 'amber'}>
            {isRecorded ? (
              <>
                <CheckCircle2 className="h-3 w-3" /> {t('exam.recorded')}
              </>
            ) : (
              <>
                <Clock className="h-3 w-3" /> {t('exam.pending')}
              </>
            )}
          </Badge>
        </div>

        <div>
          <label className="label" htmlFor="single-exam-type">
            {t('exam.basis')}
          </label>
          <select
            id="single-exam-type"
            value={examType}
            onChange={(e) => setExamType(normalizeExamBasis(e.target.value))}
            className="input py-2"
          >
            <option value="monthly">{t('exam.monthly')}</option>
            <option value="six_month">{t('exam.sixMonth')}</option>
            <option value="yearly">{t('exam.yearly')}</option>
          </select>
        </div>

        {/* First Assessment Group */}
        <div className="rounded-xl border border-cream-200 bg-[#FAF8F3] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase text-[#0F1E36]">
              {tTerm(activeTemplate.firstAssessmentLabel)} ({formatCompactMark(liveComputation.quranMax)})
            </p>
            <Badge variant="gold" className="ltr-num">
              {tTerm(activeTemplate.firstAssessmentTotalLabel)}: {formatCompactMark(liveComputation.quranObtained)} / {formatCompactMark(liveComputation.quranMax)}
            </Badge>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {activeTemplate.quranFields.map((f) => (
              <div key={f.id}>
                <label className="label text-[11px]" htmlFor={`single-field-${f.id}`}>
                  {tTerm(f.label)} (/{formatCompactMark(f.maxMarks)})
                </label>
                <input
                  id={`single-field-${f.id}`}
                  type="number"
                  min={0}
                  max={f.maxMarks}
                  step="0.5"
                  inputMode="decimal"
                  dir="ltr"
                  value={scoresByFieldId[f.id] ?? ''}
                  onFocus={(e) =>
                    handleDecimalFocus(e, (nextVal) =>
                      setScoresByFieldId((prev) => ({ ...prev, [f.id]: nextVal }))
                    )
                  }
                  onChange={(e) => {
                    const val = normalizeDecimalInput(e.target.value);
                    setScoresByFieldId((prev) => ({ ...prev, [f.id]: val }));
                    if (errors.length > 0) setErrors([]);
                  }}
                  placeholder="0"
                  className="input py-1.5 text-center font-bold ltr-num"
                  required
                />
              </div>
            ))}
          </div>
        </div>

        {/* Second Assessment Group & Attendance */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-cream-200 bg-[#FAF8F3] p-3">
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase text-[#0F1E36]">
              {tTerm(activeTemplate.secondAssessmentLabel)} ({formatCompactMark(liveComputation.deeniyaatMax)})
            </p>
            {activeTemplate.deeniyaatFields.map((f) => (
              <div key={f.id}>
                <label className="label text-[11px]" htmlFor={`single-field-${f.id}`}>
                  {tTerm(f.label)} (/{formatCompactMark(f.maxMarks)})
                </label>
                <input
                  id={`single-field-${f.id}`}
                  type="number"
                  min={0}
                  max={f.maxMarks}
                  step="0.5"
                  inputMode="decimal"
                  dir="ltr"
                  value={scoresByFieldId[f.id] ?? ''}
                  onFocus={(e) =>
                    handleDecimalFocus(e, (nextVal) =>
                      setScoresByFieldId((prev) => ({ ...prev, [f.id]: nextVal }))
                    )
                  }
                  onChange={(e) => {
                    const val = normalizeDecimalInput(e.target.value);
                    setScoresByFieldId((prev) => ({ ...prev, [f.id]: val }));
                    if (errors.length > 0) setErrors([]);
                  }}
                  placeholder="0"
                  className="input py-1.5 text-center font-bold ltr-num"
                  required
                />
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-extrabold uppercase text-[#0F1E36]">
              {tTerm(activeTemplate.attendanceLabel)} ({formatCompactMark(activeTemplate.attendanceMaxMarks)})
            </p>
            <div>
              <label className="label text-[11px]" htmlFor="single-exam-attendance">
                {tTerm(activeTemplate.attendanceLabel)} (/{formatCompactMark(activeTemplate.attendanceMaxMarks)})
              </label>
              <input
                id="single-exam-attendance"
                type="number"
                min={0}
                max={activeTemplate.attendanceMaxMarks}
                step="0.5"
                inputMode="decimal"
                dir="ltr"
                value={attendanceInput}
                onFocus={(e) => handleDecimalFocus(e, (nextVal) => setAttendanceInput(nextVal))}
                onChange={(e) => {
                  setAttendanceInput(normalizeDecimalInput(e.target.value));
                  if (errors.length > 0) setErrors([]);
                }}
                placeholder="0.5"
                className="input py-1.5 text-center font-bold ltr-num"
                required
              />
            </div>
          </div>
        </div>

        {errors.length > 0 && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 space-y-0.5">
            {errors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between rounded-xl bg-[#0F1E36] px-4 py-3 text-white">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#C59B27]" />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-cream-200/80 ltr-num">
                {t('exam.grandTotal')} / {formatCompactMark(liveComputation.grandMax)}
              </p>
              <p className="text-lg font-extrabold text-[#C59B27] ltr-num">
                {hasTypedAny && liveComputation.errors.length === 0
                  ? `${formatNumber(liveComputation.grandObtained)} / ${formatCompactMark(liveComputation.grandMax)}`
                  : hasTypedAny
                    ? 'Invalid range'
                    : `0 / ${formatCompactMark(liveComputation.grandMax)}`}
              </p>
            </div>
          </div>
          <div className="text-end">
            <p className="text-xs font-bold text-cream-100 ltr-num">
              {liveComputation.errors.length === 0 ? `${formatNumber(liveComputation.percentage)}%` : '—'}
            </p>
            <p className="text-[10px] text-cream-200/80">
              {isRecorded || (hasTypedAny && liveComputation.errors.length === 0) ? t('exam.recorded') : t('exam.pending')}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary">
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn-gold">
            {t('exam.saveMarks')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
