import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { useLanguage } from '@/context/LanguageContext';
import {
  createDefaultExamFieldTemplate,
  moveExamField,
  resolveEffectiveExamTemplate,
  validateExamFieldTemplate,
  type ExamFieldDefinition,
} from '@/lib/maktabModel';
import { formatCompactMark, generateIdSafe, handleDecimalFocus, normalizeDecimalInput } from '@/lib/utils';
import type { SavedExamFieldTemplate } from '@/types/database';

interface ExamFieldTemplateModalProps {
  open: boolean;
  onClose: () => void;
  template?: SavedExamFieldTemplate;
  onSave: (template: SavedExamFieldTemplate) => void;
}

/**
 * Shared Customize Exam Fields & Assessment Structure modal used on both ResultsPage
 * and SubjectsExamsPage. Supports editing group headers, field names, integer/decimal
 * max marks, adding unlimited extra fields in both groups, reordering, safe delete,
 * and confirmed Reset to Default without disturbing historical saved snapshots.
 */
export const ExamFieldTemplateModal: React.FC<ExamFieldTemplateModalProps> = ({
  open,
  onClose,
  template,
  onSave,
}) => {
  const { t, tTerm } = useLanguage();

  const resolvedInitial = useMemo(
    () => resolveEffectiveExamTemplate(template),
    [template]
  );

  const [firstAssessmentLabel, setFirstAssessmentLabel] = useState(
    resolvedInitial.firstAssessmentLabel
  );
  const [firstAssessmentTotalLabel, setFirstAssessmentTotalLabel] = useState(
    resolvedInitial.firstAssessmentTotalLabel
  );
  const [secondAssessmentLabel, setSecondAssessmentLabel] = useState(
    resolvedInitial.secondAssessmentLabel
  );
  const [attendanceLabel, setAttendanceLabel] = useState(resolvedInitial.attendanceLabel);
  const [attendanceMax, setAttendanceMax] = useState(String(resolvedInitial.attendanceMaxMarks));
  const [quranFields, setQuranFields] = useState<ExamFieldDefinition[]>(
    resolvedInitial.quranFields
  );
  const [deeniyaatFields, setDeeniyaatFields] = useState<ExamFieldDefinition[]>(
    resolvedInitial.deeniyaatFields
  );
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [resetLoadedNotice, setResetLoadedNotice] = useState(false);

  useEffect(() => {
    if (!open) return;
    const eff = resolveEffectiveExamTemplate(template);
    setFirstAssessmentLabel(eff.firstAssessmentLabel);
    setFirstAssessmentTotalLabel(eff.firstAssessmentTotalLabel);
    setSecondAssessmentLabel(eff.secondAssessmentLabel);
    setAttendanceLabel(eff.attendanceLabel);
    setAttendanceMax(String(eff.attendanceMaxMarks));
    setQuranFields(eff.quranFields.map((f) => ({ ...f })));
    setDeeniyaatFields(eff.deeniyaatFields.map((f) => ({ ...f })));
    setFieldErrors([]);
    setConfirmResetOpen(false);
    setResetLoadedNotice(false);
  }, [open, template]);

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

  const quranMaxTotal = useMemo(
    () => round2(quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)),
    [quranFields]
  );
  const deeniyaatMaxTotal = useMemo(
    () => round2(deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)),
    [deeniyaatFields]
  );
  const attendanceMaxNum = Number(attendanceMax) || 0;
  const overallMaxTotal = useMemo(
    () => round2(quranMaxTotal + deeniyaatMaxTotal + attendanceMaxNum),
    [quranMaxTotal, deeniyaatMaxTotal, attendanceMaxNum]
  );

  const handleApplyResetDefaults = () => {
    const def = createDefaultExamFieldTemplate();
    setFirstAssessmentLabel(def.firstAssessmentLabel);
    setFirstAssessmentTotalLabel(def.firstAssessmentTotalLabel);
    setSecondAssessmentLabel(def.secondAssessmentLabel);
    setAttendanceLabel(def.attendanceLabel);
    setAttendanceMax(String(def.attendanceMaxMarks));
    setQuranFields(def.quranFields.map((f) => ({ ...f })));
    setDeeniyaatFields(def.deeniyaatFields.map((f) => ({ ...f })));
    setFieldErrors([]);
    setConfirmResetOpen(false);
    setResetLoadedNotice(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateExamFieldTemplate(
      quranFields,
      deeniyaatFields,
      attendanceMaxNum,
      {
        firstAssessmentLabel,
        firstAssessmentTotalLabel,
        secondAssessmentLabel,
        attendanceLabel,
      }
    );
    if (!check.ok) {
      setFieldErrors(check.errors);
      return;
    }

    setFieldErrors([]);
    onSave({
      firstAssessmentLabel: firstAssessmentLabel.trim(),
      firstAssessmentTotalLabel: firstAssessmentTotalLabel.trim(),
      secondAssessmentLabel: secondAssessmentLabel.trim(),
      quranFields: quranFields.map((f, idx) => ({
        ...f,
        label: f.label.trim(),
        maxMarks: round2(Number(f.maxMarks) || 0),
        order: idx,
      })),
      deeniyaatFields: deeniyaatFields.map((f, idx) => ({
        ...f,
        label: f.label.trim(),
        maxMarks: round2(Number(f.maxMarks) || 0),
        order: idx,
      })),
      attendanceLabel: attendanceLabel.trim(),
      attendanceMaxMarks: round2(attendanceMaxNum),
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  const renderGroupRow = (
    group: 'quran' | 'deeniyaat',
    field: ExamFieldDefinition,
    idx: number,
    list: ExamFieldDefinition[],
    setList: React.Dispatch<React.SetStateAction<ExamFieldDefinition[]>>
  ) => {
    const canDelete = list.length > 1;
    return (
      <div
        key={field.id}
        className="flex flex-wrap sm:flex-nowrap items-center gap-2 rounded-xl border border-cream-200 bg-white p-2"
      >
        <div className="inline-flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => setList((prev) => moveExamField(prev, idx, 'up'))}
            className="rounded-lg p-1.5 text-navy-500 hover:bg-cream-100 hover:text-[#0F1E36] disabled:opacity-30"
            title={t('template.moveUp')}
            aria-label={`${field.label} ${t('template.moveUp')}`}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={idx === list.length - 1}
            onClick={() => setList((prev) => moveExamField(prev, idx, 'down'))}
            className="rounded-lg p-1.5 text-navy-500 hover:bg-cream-100 hover:text-[#0F1E36] disabled:opacity-30"
            title={t('template.moveDown')}
            aria-label={`${field.label} ${t('template.moveDown')}`}
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <input
          type="text"
          dir="auto"
          value={field.label}
          onChange={(e) => {
            setResetLoadedNotice(false);
            const nextVal = e.target.value;
            setList((prev) =>
              prev.map((item, i) => (i === idx ? { ...item, label: nextVal } : item))
            );
          }}
          className="input py-1.5 flex-1 min-w-[140px] text-xs sm:text-sm font-semibold"
          placeholder={group === 'quran' ? 'e.g. Adayigi' : 'e.g. Deeniyat'}
          aria-label={t('template.fieldName')}
        />

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] font-bold text-navy-400">/</span>
          <input
            type="number"
            min="0"
            step="0.5"
            inputMode="decimal"
            dir="ltr"
            value={Number.isNaN(field.maxMarks) ? '' : field.maxMarks}
            onFocus={(e) =>
              handleDecimalFocus(e, () =>
                setList((prev) =>
                  prev.map((item, i) => (i === idx ? { ...item, maxMarks: 0 } : item))
                )
              )
            }
            onChange={(e) => {
              setResetLoadedNotice(false);
              const cleaned = normalizeDecimalInput(e.target.value);
              const val = cleaned === '' ? 0 : Number.parseFloat(cleaned);
              setList((prev) =>
                prev.map((item, i) =>
                  i === idx ? { ...item, maxMarks: Number.isFinite(val) ? val : 0 } : item
                )
              );
            }}
            placeholder="0"
            className="input py-1.5 w-20 text-center text-xs sm:text-sm font-bold ltr-num"
            aria-label={`${field.label} ${t('template.maxMarks')}`}
          />
          <button
            type="button"
            disabled={!canDelete}
            onClick={() => {
              setResetLoadedNotice(false);
              setList((prev) =>
                prev
                  .filter((_, i) => i !== idx)
                  .map((item, i) => ({ ...item, order: i }))
              );
            }}
            className="rounded-lg p-1.5 text-navy-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent"
            title={canDelete ? t('common.delete') : t('template.minOneField')}
            aria-label={`${t('common.delete')} ${field.label}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('template.customizeTitle')}
      subtitle={t('template.customizeSubtitle')}
      size="lg"
    >
      <form onSubmit={handleSave} className="space-y-4">
        {fieldErrors.length > 0 && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 space-y-1">
            {fieldErrors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        )}

        {resetLoadedNotice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800">
            Default template loaded ({tTerm('First Assessment')} 100 + {tTerm('Second Assessment')} 100 + {tTerm('Attendance')} 100 = 300). Save to apply.
          </div>
        )}

        {/* Group 1 Section */}
        <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wide text-[#0F1E36]">
              1. {firstAssessmentLabel || t('exam.firstAssessment')} ({t('template.totalOutOf')}:{' '}
              <span className="text-gold-700 ltr-num">{formatCompactMark(quranMaxTotal)}</span>)
            </p>
            <button
              type="button"
              onClick={() => {
                setResetLoadedNotice(false);
                setQuranFields((prev) => [
                  ...prev,
                  {
                    id: generateIdSafe(),
                    key: `q-${prev.length + 1}`,
                    group: 'quran',
                    label: `Field ${prev.length + 1}`,
                    maxMarks: 20,
                    order: prev.length,
                  },
                ]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-white px-2.5 py-1 text-xs font-bold text-gold-800 hover:bg-gold-50"
            >
              <Plus className="h-3.5 w-3.5" /> {t('template.addField')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="label text-[11px]" htmlFor="tpl-g1-label">
                {t('template.groupHeaderLabel')}
              </label>
              <input
                id="tpl-g1-label"
                type="text"
                dir="auto"
                value={firstAssessmentLabel}
                onChange={(e) => {
                  setResetLoadedNotice(false);
                  setFirstAssessmentLabel(e.target.value);
                }}
                className="input py-1.5 text-xs sm:text-sm font-bold"
                placeholder="First Assessment"
              />
            </div>
            <div>
              <label className="label text-[11px]" htmlFor="tpl-g1-subtotal-label">
                {t('template.subtotalLabel')}
              </label>
              <input
                id="tpl-g1-subtotal-label"
                type="text"
                dir="auto"
                value={firstAssessmentTotalLabel}
                onChange={(e) => {
                  setResetLoadedNotice(false);
                  setFirstAssessmentTotalLabel(e.target.value);
                }}
                className="input py-1.5 text-xs sm:text-sm font-bold"
                placeholder="First Assessment Total"
              />
            </div>
          </div>

          <div className="space-y-2">
            {quranFields.map((f, idx) =>
              renderGroupRow('quran', f, idx, quranFields, setQuranFields)
            )}
          </div>
        </div>

        {/* Group 2 Section */}
        <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wide text-[#0F1E36]">
              2. {secondAssessmentLabel || t('exam.secondAssessment')} ({t('template.totalOutOf')}:{' '}
              <span className="text-gold-700 ltr-num">{formatCompactMark(deeniyaatMaxTotal)}</span>)
            </p>
            <button
              type="button"
              onClick={() => {
                setResetLoadedNotice(false);
                setDeeniyaatFields((prev) => [
                  ...prev,
                  {
                    id: generateIdSafe(),
                    key: `d-${prev.length + 1}`,
                    group: 'deeniyaat',
                    label: `Subject ${prev.length + 1}`,
                    maxMarks: 50,
                    order: prev.length,
                  },
                ]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-white px-2.5 py-1 text-xs font-bold text-gold-800 hover:bg-gold-50"
            >
              <Plus className="h-3.5 w-3.5" /> {t('template.addField')}
            </button>
          </div>

          <div>
            <label className="label text-[11px]" htmlFor="tpl-g2-label">
              {t('template.groupHeaderLabel')}
            </label>
            <input
              id="tpl-g2-label"
              type="text"
              dir="auto"
              value={secondAssessmentLabel}
              onChange={(e) => {
                setResetLoadedNotice(false);
                setSecondAssessmentLabel(e.target.value);
              }}
              className="input py-1.5 text-xs sm:text-sm font-bold"
              placeholder="Second Assessment"
            />
          </div>

          <div className="space-y-2">
            {deeniyaatFields.map((f, idx) =>
              renderGroupRow('deeniyaat', f, idx, deeniyaatFields, setDeeniyaatFields)
            )}
          </div>
        </div>

        {/* Attendance + Live Overall Total Bar */}
        <div className="rounded-xl bg-[#0F1E36] text-white px-4 py-3.5 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-1">
              <label className="block text-[10px] font-bold uppercase text-[#C59B27] mb-1" htmlFor="tpl-att-label">
                {t('template.attendanceLabel')}
              </label>
              <input
                id="tpl-att-label"
                type="text"
                dir="auto"
                value={attendanceLabel}
                onChange={(e) => {
                  setResetLoadedNotice(false);
                  setAttendanceLabel(e.target.value);
                }}
                className="w-full rounded-lg bg-navy-800 border border-navy-600 px-2.5 py-1.5 text-xs sm:text-sm font-bold text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#C59B27] mb-1" htmlFor="tpl-att-max">
                {t('template.attendanceOutOf')}
              </label>
              <input
                id="tpl-att-max"
                type="number"
                min="0"
                step="0.5"
                inputMode="decimal"
                dir="ltr"
                value={attendanceMax}
                onFocus={(e) =>
                  handleDecimalFocus(e, (nextVal) => {
                    setResetLoadedNotice(false);
                    setAttendanceMax(nextVal);
                  })
                }
                onChange={(e) => {
                  setResetLoadedNotice(false);
                  setAttendanceMax(normalizeDecimalInput(e.target.value));
                }}
                placeholder="100"
                className="w-full sm:w-28 rounded-lg bg-navy-800 border border-navy-600 px-2.5 py-1.5 text-center text-xs sm:text-sm font-bold text-white ltr-num"
              />
            </div>
            <div className="sm:text-end">
              <p className="text-[10px] font-bold uppercase text-cream-200/80">
                {t('template.overallTotal')}
              </p>
              <p className="text-lg font-extrabold text-[#C59B27] ltr-num">
                {formatCompactMark(overallMaxTotal)} Marks
              </p>
            </div>
          </div>
          <p className="text-[11px] text-cream-200/80 ltr-num">
            {firstAssessmentLabel || 'First Assessment'} ({formatCompactMark(quranMaxTotal)}) +{' '}
            {secondAssessmentLabel || 'Second Assessment'} ({formatCompactMark(deeniyaatMaxTotal)}) +{' '}
            {attendanceLabel || 'Attendance'} ({formatCompactMark(attendanceMaxNum)}) ={' '}
            <strong className="text-white">{formatCompactMark(overallMaxTotal)}</strong>
          </p>
        </div>

        {/* Reset to Default confirmation + Footer buttons */}
        {confirmResetOpen && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-start gap-2 text-amber-900 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{t('template.confirmReset')}</span>
            </div>
            <div className="flex items-center gap-2 ms-auto">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-900 hover:bg-amber-100"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleApplyResetDefaults}
                className="rounded-lg bg-amber-700 px-3 py-1 font-bold text-white hover:bg-amber-800"
              >
                {t('template.confirmResetBtn')}
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-cream-300 bg-white px-3 py-2 text-xs font-bold text-navy-700 hover:bg-cream-50"
          >
            <RotateCcw className="h-3.5 w-3.5 text-gold-700" /> {t('template.resetDefault')}
          </button>

          <div className="flex items-center gap-2 ms-auto">
            <button type="button" onClick={onClose} className="btn-secondary">
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-gold">
              <Save className="h-4 w-4" /> {t('template.saveTemplate')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
