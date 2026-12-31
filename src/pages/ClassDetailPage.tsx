import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Printer, Save, Users, Award } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { BatchExamMarksModal } from '@/components/exams/BatchExamMarksModal';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { resolveEffectiveExamTemplate } from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatCompactMark, formatNumber, ordinalSuffix } from '@/lib/utils';

export const ClassDetailPage: React.FC = () => {
  const { classId } = useParams<{ classId: string }>();
  const { db, currentSession, getClassResults, notify } = usePortal();
  const { tTerm } = useLanguage();

  const activeTemplate = useMemo(
    () => resolveEffectiveExamTemplate(db.examFieldTemplate),
    [db.examFieldTemplate]
  );
  const quranMaxTotal = Math.round(
    activeTemplate.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0) * 100
  ) / 100;
  const deeniyaatMaxTotal = Math.round(
    activeTemplate.deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0) * 100
  ) / 100;
  const overallMaxTotal = Math.round(
    (quranMaxTotal + deeniyaatMaxTotal + (Number(activeTemplate.attendanceMaxMarks) || 0)) * 100
  ) / 100;

  const [tab, setTab] = useState<'syllabus' | 'students' | 'results'>('syllabus');
  const [scope, setScope] = useState<'monthly' | 'yearly'>('monthly');
  const [monthKey, setMonthKey] = useState(new Date().toISOString().slice(0, 7));
  const [quranSyllabus, setQuranSyllabus] = useState('');
  const [deeniyaatSyllabus, setDeeniyaatSyllabus] = useState('');
  const [notes, setNotes] = useState('');
  const [batchMarksOpen, setBatchMarksOpen] = useState(false);

  const maktabClass = db.classes.find((c) => c.id === classId);
  const classResults = useMemo(
    () => (classId ? getClassResults(classId) : []),
    [classId, getClassResults]
  );

  if (!maktabClass) {
    return (
      <div className="card p-8 text-center">
        <p className="text-lg font-bold text-navy-900">Class not found</p>
        <Link to="/classes" className="btn-primary mt-4 inline-flex">
          <ArrowLeft className="h-4 w-4" /> Back to Classes
        </Link>
      </div>
    );
  }

  const handleSaveSyllabus = (e: React.FormEvent) => {
    e.preventDefault();
    const key = scope === 'yearly' ? 'YEARLY' : monthKey;
    localStorage.setItem(
      `aswj_syllabus_${maktabClass.id}_${currentSession?.id}_${scope}_${key}`,
      JSON.stringify({ quranSyllabus, deeniyaatSyllabus, notes, updatedAt: new Date().toISOString() })
    );
    notify('success', 'Class syllabus saved', `${maktabClass.name} — ${scope === 'yearly' ? 'Annual / Yearly Target' : monthKey}`);
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-3">
          <Link to="/classes" className="btn-secondary py-2 px-3">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gold-700">{UMBRELLA_NAME}</p>
            <h2 className="text-2xl font-extrabold text-navy-900">{maktabClass.name}</h2>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setBatchMarksOpen(true)} className="btn-gold">
            <Award className="h-4 w-4" /> Add Exam Marks for All Students
          </button>
          <button onClick={() => window.print()} className="btn-primary">
            <Printer className="h-4 w-4" /> Print Class Sheet
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print-only text-center mb-4 border-b-2 border-navy-800 pb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold-700">{UMBRELLA_NAME}</p>
        <h1 className="text-xl font-extrabold text-navy-900">{db.settings.organizationName}</h1>
        <p className="text-sm font-semibold text-navy-700">{maktabClass.name} • {currentSession?.name}</p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-cream-300 pb-3 no-print">
        {[
          { id: 'syllabus', label: 'Class Syllabus', icon: BookOpen },
          { id: 'students', label: `Students (${classResults.length})`, icon: Users },
          { id: 'results', label: `Class Results (/${formatCompactMark(overallMaxTotal)})`, icon: Award },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === t.id ? 'bg-navy-800 text-gold-300' : 'bg-white border border-cream-300 text-navy-700 hover:bg-cream-50'
              }`}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'syllabus' && (
        <form onSubmit={handleSaveSyllabus} className="card p-6 space-y-5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <select value={scope} onChange={(e) => setScope(e.target.value as 'monthly' | 'yearly')} className="input w-48">
              <option value="monthly">Monthly Target</option>
              <option value="yearly">Annual / Yearly Target</option>
            </select>
            {scope === 'monthly' && (
              <input type="month" value={monthKey} onChange={(e) => setMonthKey(e.target.value)} className="input w-48" />
            )}
          </div>
          <div>
            <label className="label">Quran &amp; Qaida Syllabus</label>
            <textarea
              rows={3}
              value={quranSyllabus}
              onChange={(e) => setQuranSyllabus(e.target.value)}
              className="input"
              placeholder="e.g. Noorani Qaida Lesson 1–6 / Para 1 Ruku 1–5"
            />
          </div>
          <div>
            <label className="label">Deeniyaat Syllabus</label>
            <textarea
              rows={3}
              value={deeniyaatSyllabus}
              onChange={(e) => setDeeniyaatSyllabus(e.target.value)}
              className="input"
              placeholder="e.g. Kalma Tayyiba, Masnoon Duas, Wudu steps"
            />
          </div>
          <div>
            <label className="label">Teacher Notes (Optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" placeholder="Optional revision targets..." />
          </div>
          <button type="submit" className="btn-gold">
            <Save className="h-4 w-4" /> Save Syllabus Target
          </button>
        </form>
      )}

      {tab === 'students' && (
        classResults.length === 0 ? (
          <EmptyState icon={Users} title="No students in this class" description="Enroll students from the Students page to view them here." />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="table-header">
                  <tr>
                    <th className="px-4 py-3">Roll</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Father's Name</th>
                    <th className="px-4 py-3 text-center">Fee Status</th>
                    <th className="px-4 py-3 text-end">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {classResults.map((r) => (
                    <tr key={r.student.id} className="hover:bg-cream-50/70">
                      <td className="px-4 py-3 font-bold text-navy-700">{r.student.rollNumber}</td>
                      <td className="px-4 py-3 font-bold text-navy-900">{r.student.fullName}</td>
                      <td className="px-4 py-3 text-navy-600">{r.student.fatherName}</td>
                      <td className="px-4 py-3 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                      <td className="px-4 py-3 text-end">
                        <Link to={`/students/${r.student.id}`} className="text-xs font-bold text-navy-700 hover:text-gold-600">
                          Open Profile →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {tab === 'results' && (
        <div className="card overflow-hidden">
          <div className="px-5 py-3.5 bg-cream-50 border-b border-cream-200 text-xs text-navy-600">
            Standardized {formatCompactMark(overallMaxTotal)}-Mark Model:{' '}
            <strong>
              {tTerm(activeTemplate.firstAssessmentLabel)} ({formatCompactMark(quranMaxTotal)} ={' '}
              {activeTemplate.quranFields.map((f) => `${tTerm(f.label)} ${formatCompactMark(f.maxMarks)}`).join(' + ')})
            </strong>{' '}
            +{' '}
            <strong>
              {tTerm(activeTemplate.secondAssessmentLabel)} ({formatCompactMark(deeniyaatMaxTotal)}
              {activeTemplate.deeniyaatFields.length > 1 || activeTemplate.deeniyaatFields[0]?.label !== activeTemplate.secondAssessmentLabel
                ? ` = ${activeTemplate.deeniyaatFields.map((f) => `${tTerm(f.label)} ${formatCompactMark(f.maxMarks)}`).join(' + ')}`
                : ''}
              )
            </strong>{' '}
            + <strong>{tTerm(activeTemplate.attendanceLabel)} ({formatCompactMark(activeTemplate.attendanceMaxMarks)})</strong>.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-3 py-3 text-center">Exam</th>
                  <th className="px-3 py-3 text-center">
                    {tTerm(activeTemplate.attendanceLabel)} /{formatCompactMark(activeTemplate.attendanceMaxMarks)}
                  </th>
                  <th className="px-3 py-3 text-center">Total /{formatCompactMark(overallMaxTotal)}</th>
                  <th className="px-3 py-3 text-center">Fee</th>
                  <th className="px-4 py-3 text-center">Rank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {classResults.map((r) => (
                  <tr key={r.student.id} className="hover:bg-cream-50/70">
                    <td className="px-4 py-3 font-bold">{r.student.rollNumber}</td>
                    <td className="px-4 py-3">
                      <Link
                        to={r.savedExam ? `/results/${r.student.id}?examId=${encodeURIComponent(r.savedExam.id)}` : `/students/${r.student.id}`}
                        className="font-bold text-navy-900 hover:text-gold-600"
                      >
                        {r.student.fullName}
                      </Link>
                      <p className="text-[11px] text-navy-500">S/O {r.student.fatherName}</p>
                    </td>
                    <td className="px-3 py-3 text-center">{r.exam.examObtained} / {r.exam.examMaxMarks}</td>
                    <td className="px-3 py-3 text-center">{formatNumber(r.attendance.attendanceMarks)}</td>
                    <td className="px-3 py-3 text-center font-extrabold text-navy-900">{formatNumber(r.grandTotal)} / {r.grandMaxMarks}</td>
                    <td className="px-3 py-3 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                    <td className="px-4 py-3 text-center">
                      {r.isRankingEligible ? (
                        <Badge variant="gold">{ordinalSuffix(r.officialRank)}</Badge>
                      ) : (
                        <span className="text-xs font-semibold text-red-600">Withheld</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <BatchExamMarksModal
        open={batchMarksOpen}
        onClose={() => setBatchMarksOpen(false)}
        initialClassId={maktabClass.id}
      />
    </div>
  );
};
