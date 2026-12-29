import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Clock } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import {
  buildSavedExamResultFromQuickEntry,
  computeQuickExamTotals,
} from '@/lib/examEntry';
import { formatExamBasisLabel, type ExamType } from '@/lib/maktabModel';
import { formatNumber } from '@/lib/utils';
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
  const [examType, setExamType] = useState<ExamType>(initialExamType);
  const [quranInput, setQuranInput] = useState('');
  const [deeniyaatInput, setDeeniyaatInput] = useState('');
  const [attendanceInput, setAttendanceInput] = useState('');
  const [errors, setErrors] = useState<string[]>([]);

  const existingForSlot = useMemo(
    () => studentExams.find((ex) => ex.examType === examType),
    [studentExams, examType]
  );

  useEffect(() => {
    if (!open) return;
    setExamType(initialExamType);
  }, [open, initialExamType]);

  useEffect(() => {
    if (!open) return;
    const match = studentExams.find((ex) => ex.examType === examType);
    if (match) {
      setQuranInput(String(match.quranObtained));
      setDeeniyaatInput(String(match.deeniyaatObtained));
      setAttendanceInput(String(match.attendanceObtained));
    } else {
      setQuranInput('');
      setDeeniyaatInput('');
      setAttendanceInput('');
    }
    setErrors([]);
  }, [open, examType, studentExams]);

  const liveComputation = useMemo(
    () =>
      computeQuickExamTotals({
        quran: quranInput === '' ? 0 : quranInput,
        deeniyaat: deeniyaatInput === '' ? 0 : deeniyaatInput,
        attendance: attendanceInput === '' ? 0 : attendanceInput,
      }),
    [quranInput, deeniyaatInput, attendanceInput]
  );

  const hasTypedAny =
    quranInput.trim() !== '' ||
    deeniyaatInput.trim() !== '' ||
    attendanceInput.trim() !== '';

  const isRecorded = Boolean(existingForSlot);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const check = computeQuickExamTotals({
      quran: quranInput,
      deeniyaat: deeniyaatInput,
      attendance: attendanceInput,
    });
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }

    const record = buildSavedExamResultFromQuickEntry({
      existingRecord: existingForSlot,
      student,
      examType,
      examStatus: 'published',
      quranObtained: check.quranObtained,
      deeniyaatObtained: check.deeniyaatObtained,
      attendanceObtained: check.attendanceObtained,
      template,
    });

    onSave(record);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('profile.enterMarks')}
      subtitle={`${student.fullName} • ${className} • #${student.rollNumber}`}
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cream-200 bg-[#FAF8F3] px-3.5 py-2.5">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[#0F1E36] truncate">{student.fullName}</p>
            <p className="text-[11px] text-navy-500">
              {tTerm(formatExamBasisLabel(examType))} • /300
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
            onChange={(e) => setExamType(e.target.value as ExamType)}
            className="input py-2"
          >
            <option value="monthly">{t('exam.monthly')}</option>
            <option value="six_month">{t('exam.sixMonth')}</option>
            <option value="yearly">{t('exam.yearly')}</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="label" htmlFor="single-exam-quran">
              {t('exam.quranQaida')} (/100)
            </label>
            <input
              id="single-exam-quran"
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={quranInput}
              onChange={(e) => {
                setQuranInput(e.target.value);
                if (errors.length > 0) setErrors([]);
              }}
              placeholder="0–100"
              className="input text-center font-bold ltr-num"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="single-exam-deeniyaat">
              {t('exam.deeniyaat')} (/100)
            </label>
            <input
              id="single-exam-deeniyaat"
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={deeniyaatInput}
              onChange={(e) => {
                setDeeniyaatInput(e.target.value);
                if (errors.length > 0) setErrors([]);
              }}
              placeholder="0–100"
              className="input text-center font-bold ltr-num"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="single-exam-attendance">
              {t('exam.attendance')} (/100)
            </label>
            <input
              id="single-exam-attendance"
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={attendanceInput}
              onChange={(e) => {
                setAttendanceInput(e.target.value);
                if (errors.length > 0) setErrors([]);
              }}
              placeholder="0–100"
              className="input text-center font-bold ltr-num"
              required
            />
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
              <p className="text-[10px] font-bold uppercase tracking-wider text-cream-200/80">
                {t('exam.grandTotal')} / 300
              </p>
              <p className="text-lg font-extrabold text-[#C59B27] ltr-num">
                {hasTypedAny && liveComputation.ok
                  ? `${formatNumber(liveComputation.grandObtained)} / 300`
                  : hasTypedAny
                    ? 'Invalid range'
                    : '0.00 / 300'}
              </p>
            </div>
          </div>
          <div className="text-end">
            <p className="text-xs font-bold text-cream-100 ltr-num">
              {liveComputation.ok ? `${formatNumber(liveComputation.percentage)}%` : '—'}
            </p>
            <p className="text-[10px] text-cream-200/80">
              {isRecorded || (hasTypedAny && liveComputation.ok) ? t('exam.recorded') : t('exam.pending')}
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
