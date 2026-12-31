import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Edit3,
  GraduationCap,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { getApplicableSubjects } from '@/lib/calculations';
import { Modal } from '@/components/ui/Modal';
import { BatchExamMarksModal } from '@/components/exams/BatchExamMarksModal';
import { ExamFieldTemplateModal } from '@/components/exams/ExamFieldTemplateEditor';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import {
  isActiveRosterStudent,
  isClassArchived,
  resolveEffectiveExamTemplate,
  sortClassesNaturally,
} from '@/lib/maktabModel';
import { formatCompactMark, formatNumber, handleDecimalFocus, normalizeDecimalInput } from '@/lib/utils';
import type { Subject } from '@/types/database';

export const SubjectsExamsPage: React.FC = () => {
  const {
    db,
    currentSession,
    addSubject,
    updateSubject,
    deleteSubject,
    reorderSubject,
    upsertStudentMark,
    updateExamFieldTemplate,
    notify,
  } = usePortal();
  const { t, tTerm } = useLanguage();

  const [searchParams, setSearchParams] = useSearchParams();
  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );
  const [selectedClassId, setSelectedClassId] = useState(activeClasses[0]?.id || '');

  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [batchMarksOpen, setBatchMarksOpen] = useState(false);
  const [fieldsModalOpen, setFieldsModalOpen] = useState(false);

  const activeTemplate = useMemo(
    () => resolveEffectiveExamTemplate(db.examFieldTemplate),
    [db.examFieldTemplate]
  );
  const templateQuranMax = useMemo(
    () =>
      Math.round(
        activeTemplate.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0) * 100
      ) / 100,
    [activeTemplate]
  );
  const templateDeenMax = useMemo(
    () =>
      Math.round(
        activeTemplate.deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0) * 100
      ) / 100,
    [activeTemplate]
  );
  const templateGrandMax = useMemo(
    () =>
      Math.round(
        (templateQuranMax + templateDeenMax + (Number(activeTemplate.attendanceMaxMarks) || 0)) *
          100
      ) / 100,
    [templateQuranMax, templateDeenMax, activeTemplate.attendanceMaxMarks]
  );
  const [editingSubject, setEditingSubject] = useState<Subject | null>(null);
  const [subName, setSubName] = useState('');
  const [subMax, setSubMax] = useState('50');
  const [subPass, setSubPass] = useState('');
  const [subGroupId, setSubGroupId] = useState('');
  const [subClassId, setSubClassId] = useState(''); // '' = all classes
  const [error, setError] = useState('');

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openAddSubject();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const sessionSubjects = useMemo(
    () => getApplicableSubjects(db.subjects, currentSession?.id || '', selectedClassId),
    [db.subjects, currentSession, selectedClassId]
  );

  const totalSubjectMax = sessionSubjects.reduce((s, sub) => s + sub.maxMarks, 0);
  const hasMismatch =
    sessionSubjects.length > 0 &&
    Math.abs(totalSubjectMax - (currentSession?.examMaxMarks ?? 200)) > 0.01;

  const classStudents = useMemo(
    () =>
      db.students
        .filter(
          (s) =>
            s.sessionId === currentSession?.id &&
            s.classId === selectedClassId &&
            isActiveRosterStudent(s)
        )
        .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })),
    [db.students, currentSession, selectedClassId]
  );

  const openAddSubject = () => {
    setEditingSubject(null);
    setSubName('');
    setSubMax('50');
    setSubPass('');
    setSubGroupId(db.examinationGroups[0]?.id || '');
    setSubClassId('');
    setError('');
    setSubjectModalOpen(true);
  };

  const openEditSubject = (sub: Subject) => {
    setEditingSubject(sub);
    setSubName(sub.name);
    setSubMax(String(sub.maxMarks));
    setSubPass(sub.passMarks !== null && sub.passMarks !== undefined ? String(sub.passMarks) : '');
    setSubGroupId(sub.groupId || '');
    setSubClassId(sub.classId || '');
    setError('');
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = (e: React.FormEvent) => {
    e.preventDefault();
    const maxMarks = Number(subMax);
    const passMarks = subPass.trim() === '' ? null : Number(subPass);

    if (editingSubject) {
      const res = updateSubject(editingSubject.id, {
        name: subName.trim(),
        maxMarks,
        passMarks,
        groupId: subGroupId || null,
        classId: subClassId || null,
      });
      if (!res.ok) {
        setError(res.error || 'Could not update subject.');
        return;
      }
    } else {
      const res = addSubject({
        name: subName,
        maxMarks,
        passMarks,
        groupId: subGroupId || null,
        classId: subClassId || null,
      });
      if (!res.ok) {
        setError(res.error || 'Could not add subject.');
        return;
      }
    }
    setSubjectModalOpen(false);
  };

  const handleLoadSuggestedSubjects = () => {
    const samples = [
      ...activeTemplate.quranFields.map((f) => ({ name: f.label, maxMarks: f.maxMarks })),
      ...activeTemplate.deeniyaatFields.map((f) => ({ name: f.label, maxMarks: f.maxMarks })),
    ];
    samples.forEach((s) =>
      addSubject({
        name: s.name,
        maxMarks: s.maxMarks,
        groupId: db.examinationGroups[0]?.id || null,
        classId: null,
      })
    );
  };

  const handleMarkChange = (studentId: string, subjectId: string, raw: string) => {
    if (raw.trim() === '') {
      upsertStudentMark(studentId, subjectId, null, false);
      return;
    }
    const res = upsertStudentMark(studentId, subjectId, Number(raw), false);
    if (!res.ok) notify('error', 'Invalid mark', res.error);
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Subjects &amp; Examinations</h2>
          <p className="text-sm text-navy-500">
            Customize the Maktab&apos;s standardized assessment template or manage per-class examination subjects. Totals and results recalculate automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setFieldsModalOpen(true)} className="btn-secondary">
            <Settings2 className="h-4 w-4 text-gold-700" /> {t('template.customizeButton')} ({formatCompactMark(templateGrandMax)})
          </button>
          <button type="button" onClick={() => setBatchMarksOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> Add Exam Marks for All Students
          </button>
          {sessionSubjects.length === 0 && (
            <button onClick={handleLoadSuggestedSubjects} className="btn-secondary">
              Add Example Subjects ({formatCompactMark(templateQuranMax + templateDeenMax)})
            </button>
          )}
          <button onClick={openAddSubject} className="btn-gold">
            <Plus className="h-4 w-4" /> Add Subject
          </button>
        </div>
      </div>

      {/* Synchronized Assessment Template Summary Card */}
      <div className="card px-5 py-3.5 bg-[#FAF8F3] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 text-xs">
          <p className="font-extrabold text-[#0F1E36] uppercase tracking-wide">
            Active Standardized Assessment Template ({formatCompactMark(templateGrandMax)} Marks)
          </p>
          <p className="text-navy-600">
            <strong>{tTerm(activeTemplate.firstAssessmentLabel)} ({formatCompactMark(templateQuranMax)})</strong>:{' '}
            {activeTemplate.quranFields.map((f) => `${tTerm(f.label)} /${formatCompactMark(f.maxMarks)}`).join(' • ')}{' '}
            <span className="mx-1.5 text-navy-300">|</span>
            <strong>{tTerm(activeTemplate.secondAssessmentLabel)} ({formatCompactMark(templateDeenMax)})</strong>:{' '}
            {activeTemplate.deeniyaatFields.map((f) => `${tTerm(f.label)} /${formatCompactMark(f.maxMarks)}`).join(' • ')}{' '}
            <span className="mx-1.5 text-navy-300">|</span>
            <strong>{tTerm(activeTemplate.attendanceLabel)} /{formatCompactMark(activeTemplate.attendanceMaxMarks)}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setFieldsModalOpen(true)}
          className="text-xs font-bold text-gold-700 hover:underline shrink-0"
        >
          {t('template.customizeButton')} →
        </button>
      </div>

      {/* Mismatch Warning */}
      {hasMismatch && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">Subject Maximum Marks Mismatch</p>
            <p className="text-xs mt-0.5">
              Active subjects sum to <strong>{totalSubjectMax}</strong> marks, while the session configured examination maximum is{' '}
              <strong>{currentSession?.examMaxMarks}</strong> marks. Update your subjects or session settings so they align.
            </p>
          </div>
        </div>
      )}

      {/* Subjects Management Card */}
      <div className="card overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-cream-200">
          <div className="flex items-center gap-3">
            <label className="text-xs font-bold uppercase text-navy-600">Viewing Class:</label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="input py-1.5 w-52"
            >
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={hasMismatch ? 'amber' : 'green'}>
              Subjects Total: {totalSubjectMax} / {currentSession?.examMaxMarks}
            </Badge>
          </div>
        </div>

        {sessionSubjects.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={GraduationCap}
              title="No examination subjects configured"
              description="Add subjects manually (e.g., Adayigi 50, Rawani 30, Tajweed & Qawaid 20, Deeniyat 100) or use any custom subjects and marks."
              action={
                <button onClick={openAddSubject} className="btn-primary">
                  <Plus className="h-4 w-4" /> Add First Subject
                </button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Subject Name</th>
                  <th className="px-4 py-3">Scope</th>
                  <th className="px-4 py-3 text-center">Max Marks</th>
                  <th className="px-4 py-3 text-center">Pass Marks</th>
                  <th className="px-4 py-3 text-end">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {sessionSubjects.map((sub, idx) => {
                  const scopeCls = sub.classId ? db.classes.find((c) => c.id === sub.classId)?.name : 'All Classes';
                  return (
                    <tr key={sub.id} className="hover:bg-cream-50/70">
                      <td className="px-4 py-2.5">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => reorderSubject(sub.id, 'up')}
                            disabled={idx === 0}
                            className="p-1 text-navy-500 hover:text-navy-900 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => reorderSubject(sub.id, 'down')}
                            disabled={idx === sessionSubjects.length - 1}
                            className="p-1 text-navy-500 hover:text-navy-900 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-bold text-navy-900">{sub.name}</td>
                      <td className="px-4 py-2.5"><Badge variant="navy">{scopeCls}</Badge></td>
                      <td className="px-4 py-2.5 text-center font-extrabold text-navy-800">{sub.maxMarks}</td>
                      <td className="px-4 py-2.5 text-center text-navy-500">{sub.passMarks ?? '—'}</td>
                      <td className="px-4 py-2.5 text-end">
                        <button onClick={() => openEditSubject(sub)} className="rounded-lg p-1.5 text-navy-600 hover:bg-cream-200">
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            if (confirm(`Delete subject "${sub.name}" and all recorded marks for it?`)) {
                              deleteSubject(sub.id);
                            }
                          }}
                          className="rounded-lg p-1.5 text-navy-600 hover:bg-red-50 hover:text-red-700 ms-1"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Marks Entry Matrix */}
      {sessionSubjects.length > 0 && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200">
            <h3 className="text-base font-bold text-navy-900">Marks Entry Matrix</h3>
            <p className="text-xs text-navy-500">
              Enter obtained marks for each student. Empty fields are tracked as missing (never silently treated as zero).
            </p>
          </div>
          {classStudents.length === 0 ? (
            <div className="p-6 text-center text-sm text-navy-500">
              No students enrolled in this class yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="table-header">
                  <tr>
                    <th className="px-4 py-3">Roll</th>
                    <th className="px-4 py-3">Student Name</th>
                    {sessionSubjects.map((sub) => (
                      <th key={sub.id} className="px-3 py-3 text-center whitespace-nowrap">
                        <div>{sub.name}</div>
                        <div className="text-[10px] font-normal text-gold-300">Max {sub.maxMarks}</div>
                      </th>
                    ))}
                    <th className="px-4 py-3 text-center">Exam Total</th>
                    <th className="px-4 py-3 text-center">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {classStudents.map((student) => {
                    let totalObtained = 0;
                    let entered = 0;
                    sessionSubjects.forEach((sub) => {
                      const m = db.studentMarks.find(
                        (mk) =>
                          mk.sessionId === currentSession?.id &&
                          mk.studentId === student.id &&
                          mk.subjectId === sub.id
                      );
                      if (m?.isAbsent) {
                        entered++;
                      } else if (m && m.obtainedMarks !== null) {
                        totalObtained += m.obtainedMarks;
                        entered++;
                      }
                    });
                    const pct = totalSubjectMax > 0 ? (totalObtained / totalSubjectMax) * 100 : 0;

                    return (
                      <tr key={student.id} className="hover:bg-cream-50/70">
                        <td className="px-4 py-3 font-bold text-navy-700">{student.rollNumber}</td>
                        <td className="px-4 py-3">
                          <p className="font-bold text-navy-900">{student.fullName}</p>
                          {entered < sessionSubjects.length && (
                            <span className="text-[10px] font-semibold text-amber-700">
                              {entered}/{sessionSubjects.length} entered
                            </span>
                          )}
                        </td>
                        {sessionSubjects.map((sub) => {
                          const mark = db.studentMarks.find(
                            (mk) =>
                              mk.sessionId === currentSession?.id &&
                              mk.studentId === student.id &&
                              mk.subjectId === sub.id
                          );
                          return (
                            <td key={sub.id} className="px-3 py-2 text-center">
                              <div className="inline-flex flex-col items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={sub.maxMarks}
                                  step="0.5"
                                  inputMode="decimal"
                                  dir="ltr"
                                  disabled={Boolean(mark?.isAbsent)}
                                  value={mark?.isAbsent ? '' : mark?.obtainedMarks ?? ''}
                                  placeholder={mark?.isAbsent ? 'AB' : '0'}
                                  onFocus={(e) => handleDecimalFocus(e)}
                                  onChange={(e) =>
                                    handleMarkChange(student.id, sub.id, normalizeDecimalInput(e.target.value))
                                  }
                                  className="w-20 rounded-lg border border-cream-300 bg-white px-2 py-1 text-center text-sm font-semibold focus:border-gold-500 focus:outline-none disabled:bg-cream-100"
                                />
                                <label className="inline-flex items-center gap-1 text-[10px] text-navy-500 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(mark?.isAbsent)}
                                    onChange={(e) =>
                                      upsertStudentMark(student.id, sub.id, e.target.checked ? 0 : null, e.target.checked)
                                    }
                                    className="rounded border-cream-300"
                                  />
                                  Absent
                                </label>
                              </div>
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-center font-extrabold text-navy-900">
                          {formatNumber(totalObtained)} / {totalSubjectMax}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge variant={pct >= (currentSession?.passingPercentage ?? 33) ? 'green' : 'red'}>
                            {formatNumber(pct, 1)}%
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Subject Modal */}
      <Modal
        open={subjectModalOpen}
        onClose={() => setSubjectModalOpen(false)}
        title={editingSubject ? 'Edit Subject' : 'Add Examination Subject'}
        size="sm"
      >
        <form onSubmit={handleSaveSubject} className="space-y-4">
          {error && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>}
          <div>
            <label className="label">Subject Name *</label>
            <input value={subName} onChange={(e) => setSubName(e.target.value)} className="input" placeholder="e.g. Adayigi / Tajweed & Qawaid" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Maximum Marks *</label>
              <input type="number" min="0" step="0.5" inputMode="decimal" dir="ltr" onFocus={(e) => handleDecimalFocus(e)} value={subMax} onChange={(e) => setSubMax(normalizeDecimalInput(e.target.value))} className="input" required />
            </div>
            <div>
              <label className="label">Pass Marks (Optional)</label>
              <input type="number" min="0" step="0.5" inputMode="decimal" dir="ltr" onFocus={(e) => handleDecimalFocus(e)} value={subPass} onChange={(e) => setSubPass(normalizeDecimalInput(e.target.value))} className="input" />
            </div>
          </div>
          <div>
            <label className="label">Applies To Class</label>
            <select value={subClassId} onChange={(e) => setSubClassId(e.target.value)} className="input">
              <option value="">All Classes in Session</option>
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Examination Group</label>
            <select value={subGroupId} onChange={(e) => setSubGroupId(e.target.value)} className="input">
              <option value="">None</option>
              {db.examinationGroups.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSubjectModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{editingSubject ? 'Save Subject' : 'Add Subject'}</button>
          </div>
        </form>
      </Modal>

      <BatchExamMarksModal
        open={batchMarksOpen}
        onClose={() => setBatchMarksOpen(false)}
        initialClassId={selectedClassId}
      />

      <ExamFieldTemplateModal
        open={fieldsModalOpen}
        onClose={() => setFieldsModalOpen(false)}
        template={db.examFieldTemplate}
        onSave={updateExamFieldTemplate}
      />
    </div>
  );
};
