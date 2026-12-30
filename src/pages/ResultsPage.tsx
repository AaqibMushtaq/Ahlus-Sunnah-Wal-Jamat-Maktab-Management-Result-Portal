import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, Download, Edit3, FileSpreadsheet, Plus, Printer, Search, Settings2, Trash2 } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { BatchExamMarksModal } from '@/components/exams/BatchExamMarksModal';
import { ExamFieldTemplateModal } from '@/components/exams/ExamFieldTemplateEditor';
import { EmptyState } from '@/components/ui/StatCard';
import { downloadClassResultsPdf } from '@/lib/pdfExport';
import {
  buildDynamicResultsTableExport,
  isActiveRosterStudent,
  isClassArchived,
  resolveEffectiveExamTemplate,
  resolveTemplateFieldScore,
  sortClassesNaturally,
} from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { exportToCsv, formatCompactMark, formatNumber, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

export const ResultsPage: React.FC = () => {
  const {
    db,
    currentSession,
    getClassResults,
    getAllSessionResults,
    publishExamResult,
    deleteExamResult,
    updateExamFieldTemplate,
  } = usePortal();
  const { t, tTerm } = useLanguage();
  const [searchParams] = useSearchParams();

  const sortedActiveClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );

  const archivedWithStudents = useMemo(() => {
    const studentClassIds = new Set(
      db.students
        .filter((s) => s.sessionId === currentSession?.id && isActiveRosterStudent(s))
        .map((s) => s.classId)
    );
    return sortClassesNaturally(
      db.classes.filter((c) => isClassArchived(c) && studentClassIds.has(c.id))
    );
  }, [db.classes, db.students, currentSession?.id]);

  // Default to 'all' so students in Class 2 - Nazra / Class 3 - Hifz always render immediately!
  const [selectedClassId, setSelectedClassId] = useState(
    searchParams.get('classId') || 'all'
  );
  const [search, setSearch] = useState('');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | 'eligible' | 'ineligible'>('all');
  const [sortBy, setSortBy] = useState<'class' | 'roll' | 'rank' | 'grand_desc' | 'name'>('class');

  // Reset stale class filter if deleted
  useEffect(() => {
    if (selectedClassId !== 'all' && !db.classes.some((c) => c.id === selectedClassId)) {
      setSelectedClassId('all');
    }
  }, [selectedClassId, db.classes]);

  const classById = useMemo(() => {
    const map = new Map<string, (typeof db.classes)[number]>();
    db.classes.forEach((c) => map.set(c.id, c));
    return map;
  }, [db.classes]);

  const classOrderIndex = useMemo(() => {
    const map = new Map<string, number>();
    sortClassesNaturally(db.classes).forEach((c, idx) => map.set(c.id, idx));
    return map;
  }, [db.classes]);

  // Customizable Exam Fields Modal state (synced to PortalContext!)
  const [fieldsModalOpen, setFieldsModalOpen] = useState(false);
  const [batchMarksOpen, setBatchMarksOpen] = useState(false);

  const activeTemplate = useMemo(
    () => resolveEffectiveExamTemplate(db.examFieldTemplate),
    [db.examFieldTemplate]
  );

  const selectedClass = selectedClassId === 'all' ? undefined : db.classes.find((c) => c.id === selectedClassId);
  const rawResults = useMemo(() => {
    return selectedClassId === 'all' ? getAllSessionResults() : getClassResults(selectedClassId);
  }, [selectedClassId, getAllSessionResults, getClassResults]);

  const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const quranMaxTotal = round2(
    activeTemplate.quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)
  );
  const deeniyaatMaxTotal = round2(
    activeTemplate.deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0)
  );
  const overallMaxTotal = round2(
    quranMaxTotal + deeniyaatMaxTotal + (Number(activeTemplate.attendanceMaxMarks) || 0)
  );

  const filteredResults = useMemo(() => {
    const list = rawResults
      .filter((r) => {
        if (eligibilityFilter === 'eligible') return r.isRankingEligible;
        if (eligibilityFilter === 'ineligible') return !r.isRankingEligible;
        return true;
      })
      .filter((r) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          r.student.fullName.toLowerCase().includes(q) ||
          r.student.rollNumber.toLowerCase().includes(q) ||
          r.student.studentCode.toLowerCase().includes(q)
        );
      });

    return [...list].sort((a, b) => {
      if (sortBy === 'class') {
        const aIdx = classOrderIndex.get(a.student.classId) ?? 9999;
        const bIdx = classOrderIndex.get(b.student.classId) ?? 9999;
        if (aIdx !== bIdx) return aIdx - bIdx;
        return a.student.rollNumber.localeCompare(b.student.rollNumber, undefined, { numeric: true });
      }
      if (sortBy === 'rank') {
        if (a.officialRank !== null && b.officialRank !== null) return a.officialRank - b.officialRank;
        if (a.officialRank !== null) return -1;
        if (b.officialRank !== null) return 1;
        return b.grandTotal - a.grandTotal;
      }
      if (sortBy === 'grand_desc') return b.grandTotal - a.grandTotal;
      if (sortBy === 'name') return a.student.fullName.localeCompare(b.student.fullName);
      return a.student.rollNumber.localeCompare(b.student.rollNumber, undefined, { numeric: true });
    });
  }, [rawResults, eligibilityFilter, search, sortBy, classOrderIndex]);

  const handleExportCsv = () => {
    const exported = buildDynamicResultsTableExport(
      filteredResults,
      activeTemplate,
      (status) => getFeeStatusLabel(status as Parameters<typeof getFeeStatusLabel>[0]),
      ordinalSuffix
    );
    exportToCsv(
      exported.headers,
      exported.rows,
      `${selectedClass?.name.replace(/\s+/g, '_') || 'Class'}_Results.csv`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Class-wise Results</h2>
          <p className="text-sm text-navy-500">
            Academic marks are preserved for every student. Official rank is assigned strictly to fee-cleared eligible students.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setBatchMarksOpen(true)}
            className="btn-gold"
          >
            <Plus className="h-4 w-4" /> Add Exam Marks for All Students
          </button>
          <button
            type="button"
            onClick={() => setFieldsModalOpen(true)}
            className="btn-secondary"
          >
            <Settings2 className="h-4 w-4 text-gold-700" /> {t('template.customizeButton')} ({formatCompactMark(overallMaxTotal)})
          </button>
          <button
            onClick={handleExportCsv}
            disabled={filteredResults.length === 0}
            className="btn-secondary"
          >
            <FileSpreadsheet className="h-4 w-4" /> Export CSV
          </button>
          <button
            onClick={() =>
              downloadClassResultsPdf(
                selectedClass?.name || 'All Classes',
                currentSession?.name || '',
                filteredResults,
                db.settings,
                'Class Result Sheet',
                activeTemplate
              )
            }
            disabled={filteredResults.length === 0}
            className="btn-secondary"
          >
            <Download className="h-4 w-4" /> PDF
          </button>
          <button onClick={() => window.print()} className="btn-primary">
            <Printer className="h-4 w-4" /> Print
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print-only text-center mb-4 border-b-2 border-navy-800 pb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold-700">{UMBRELLA_NAME}</p>
        <h1 className="text-xl font-extrabold text-navy-900">{db.settings.organizationName}</h1>
        <p className="text-sm font-semibold text-navy-700">
          {selectedClass?.name || 'All Classes'} — Complete Result Sheet • Session: {currentSession?.name}
        </p>
      </div>

      {/* Filters */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="input">
          <option value="all">All Classes</option>
          {sortedActiveClasses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
          {archivedWithStudents.length > 0 && (
            <optgroup label="Archived Classes (With Students)">
              {archivedWithStudents.map((c) => (
                <option key={c.id} value={c.id}>{c.name} (Archived)</option>
              ))}
            </optgroup>
          )}
        </select>
        <div className="relative">
          <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student..." className="input ps-10" />
        </div>
        <select value={eligibilityFilter} onChange={(e) => setEligibilityFilter(e.target.value as 'all' | 'eligible' | 'ineligible')} className="input">
          <option value="all">All Students</option>
          <option value="eligible">Ranking Eligible Only</option>
          <option value="ineligible">Ineligible Only</option>
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as 'class' | 'roll' | 'rank' | 'grand_desc' | 'name')} className="input">
          <option value="class">Sort by Class (1 → N)</option>
          <option value="roll">Sort by Roll Number</option>
          <option value="rank">Sort by Official Rank</option>
          <option value="grand_desc">Sort by Grand Total (High → Low)</option>
          <option value="name">Sort by Name</option>
        </select>
      </div>

      {filteredResults.length === 0 ? (
        <EmptyState
          icon={Award}
          title="No results to display"
          description="Enroll students in this class and enter attendance and examination marks."
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#0F1E36] text-cream-100 text-xs uppercase tracking-wider">
                <tr>
                  <th rowSpan={2} className="px-3 py-2.5 text-start whitespace-nowrap border-e border-navy-700/80">
                    Roll
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-start whitespace-nowrap border-e border-navy-700/80">
                    Student
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-start whitespace-nowrap border-e border-navy-700/80">
                    Class
                  </th>
                  <th
                    colSpan={activeTemplate.quranFields.length + 1}
                    className="px-3 py-2 text-center whitespace-nowrap border-b border-e border-navy-700/80 text-[#E5C158] font-extrabold"
                  >
                    {tTerm(activeTemplate.firstAssessmentLabel)} ({formatCompactMark(quranMaxTotal)} Marks)
                  </th>
                  <th
                    colSpan={activeTemplate.deeniyaatFields.length}
                    className="px-3 py-2 text-center whitespace-nowrap border-b border-e border-navy-700/80 text-[#E5C158] font-extrabold"
                  >
                    {tTerm(activeTemplate.secondAssessmentLabel)} ({formatCompactMark(deeniyaatMaxTotal)} Marks)
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap border-e border-navy-700/80">
                    <div>{tTerm(activeTemplate.attendanceLabel)}</div>
                    <div className="text-[10px] font-normal text-cream-200/80 ltr-num">
                      (/{formatCompactMark(activeTemplate.attendanceMaxMarks)})
                    </div>
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap border-e border-navy-700/80">
                    <div>{t('exam.grandTotal')}</div>
                    <div className="text-[10px] font-normal text-[#E5C158] ltr-num">
                      (/{formatCompactMark(overallMaxTotal)})
                    </div>
                  </th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap">%</th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap">Grade</th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap">Fee</th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap">Rank</th>
                  <th rowSpan={2} className="px-3 py-2.5 text-center whitespace-nowrap">Status</th>
                  <th rowSpan={2} className="px-3 py-2.5 text-end no-print whitespace-nowrap">Actions</th>
                </tr>
                <tr className="bg-navy-800/95 text-[11px] font-bold normal-case tracking-normal text-cream-100">
                  {activeTemplate.quranFields.map((f) => (
                    <th key={f.id} className="px-2.5 py-2 text-center whitespace-nowrap border-e border-navy-700/60">
                      <span>{tTerm(f.label)}</span>{' '}
                      <span className="text-cream-300 font-normal ltr-num">(/{formatCompactMark(f.maxMarks)})</span>
                    </th>
                  ))}
                  <th className="px-2.5 py-2 text-center whitespace-nowrap border-e border-navy-700/80 bg-emerald-950/50 text-emerald-200 font-extrabold">
                    <span>{tTerm(activeTemplate.firstAssessmentTotalLabel)}</span>{' '}
                    <span className="font-normal ltr-num">(/{formatCompactMark(quranMaxTotal)})</span>
                  </th>
                  {activeTemplate.deeniyaatFields.map((f) => (
                    <th key={f.id} className="px-2.5 py-2 text-center whitespace-nowrap border-e border-navy-700/80">
                      <span>{tTerm(f.label)}</span>{' '}
                      <span className="text-cream-300 font-normal ltr-num">(/{formatCompactMark(f.maxMarks)})</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {filteredResults.map((r) => {
                  const cls = classById.get(r.student.classId);
                  const clsArchived = isClassArchived(cls);
                  const quranSubtotalObt = r.savedExam
                    ? r.savedExam.quranObtained
                    : r.exam.breakdown.some((b) => b.groupId === 'quran')
                      ? r.exam.breakdown
                          .filter((b) => b.groupId === 'quran')
                          .reduce((s, b) => s + (b.obtainedMarks ?? 0), 0)
                      : null;
                  const quranSubtotalMaxDisp = r.savedExam ? r.savedExam.quranMax : quranMaxTotal;

                  return (
                  <tr key={r.student.id} className="hover:bg-cream-50/70">
                    <td className="px-3 py-3 font-bold text-navy-700 whitespace-nowrap ltr-num">{r.student.rollNumber}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <p className="font-bold text-navy-900">{r.student.fullName}</p>
                      <p className="text-[11px] text-navy-500">S/O {r.student.fatherName}</p>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {!cls ? (
                        <span className="inline-flex items-center rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                          Unassigned / Removed
                        </span>
                      ) : clsArchived ? (
                        <Link
                          to={`/classes/${cls.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition"
                        >
                          {cls.name} <span className="text-[10px] font-bold uppercase text-amber-700">• Archived</span>
                        </Link>
                      ) : (
                        <Link
                          to={`/classes/${cls.id}`}
                          className="inline-flex items-center rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-0.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 transition"
                        >
                          {cls.name}
                        </Link>
                      )}
                    </td>
                    {activeTemplate.quranFields.map((f) => {
                      const cell = resolveTemplateFieldScore(r, f, activeTemplate.deeniyaatFields.length);
                      return (
                        <td key={f.id} className="px-2.5 py-3 text-center font-medium text-navy-800 whitespace-nowrap ltr-num">
                          {cell.obtained !== null ? formatCompactMark(cell.obtained) : '—'}
                        </td>
                      );
                    })}
                    <td className="px-2.5 py-3 text-center font-extrabold text-emerald-900 bg-emerald-50/45 whitespace-nowrap ltr-num">
                      {quranSubtotalObt !== null
                        ? `${formatCompactMark(quranSubtotalObt)} / ${formatCompactMark(quranSubtotalMaxDisp)}`
                        : '—'}
                    </td>
                    {activeTemplate.deeniyaatFields.map((f) => {
                      const cell = resolveTemplateFieldScore(r, f, activeTemplate.deeniyaatFields.length);
                      return (
                        <td key={f.id} className="px-2.5 py-3 text-center font-semibold text-navy-800 whitespace-nowrap ltr-num">
                          {cell.obtained !== null ? `${formatCompactMark(cell.obtained)} / ${formatCompactMark(cell.maxMarks)}` : '—'}
                        </td>
                      );
                    })}
                    <td className="px-3 py-3 text-center font-semibold whitespace-nowrap ltr-num">
                      {formatNumber(r.attendance.attendanceMarks)} / {formatCompactMark(r.attendance.attendanceMaxMarks)}
                    </td>
                    <td className="px-3 py-3 text-center font-extrabold text-navy-900 whitespace-nowrap ltr-num">
                      {formatNumber(r.grandTotal)} / {formatCompactMark(r.grandMaxMarks)}
                    </td>
                    <td className="px-3 py-3 text-center font-bold whitespace-nowrap ltr-num">{formatNumber(r.percentage)}%</td>
                    <td className="px-3 py-3 text-center whitespace-nowrap"><Badge variant="navy">{r.grade}</Badge></td>
                    <td className="px-3 py-3 text-center whitespace-nowrap"><FeeStatusBadge status={r.fee.status} /></td>
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      {r.isRankingEligible ? (
                        <span className="inline-flex items-center rounded-lg bg-gold-100 border border-gold-300 px-2.5 py-0.5 text-xs font-extrabold text-gold-900">
                          {ordinalSuffix(r.officialRank)}
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-red-600" title={r.ineligibilityReason || ''}>
                          Not Eligible
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center whitespace-nowrap">
                      {r.savedExam?.examStatus === 'draft' ? (
                        <Badge variant="gold">Draft</Badge>
                      ) : r.savedExam?.examStatus === 'pending' ? (
                        <Badge variant="amber">Pending</Badge>
                      ) : !r.isComplete ? (
                        <Badge variant="amber">Incomplete</Badge>
                      ) : r.isPass ? (
                        <Badge variant="green">Pass</Badge>
                      ) : (
                        <Badge variant="red">Fail</Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right no-print whitespace-nowrap space-x-2">
                      {r.savedExam && r.savedExam.examStatus !== 'published' && (
                        <button
                          type="button"
                          onClick={() => publishExamResult(r.savedExam!.id)}
                          className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          Publish
                        </button>
                      )}
                      {r.savedExam && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Delete saved exam result for ${r.student.fullName}?`)) {
                              deleteExamResult(r.savedExam!.id);
                            }
                          }}
                          className="p-1 text-navy-400 hover:text-red-600 inline-flex align-middle"
                          title="Delete exam result"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <Link
                        to={`/students/${r.student.id}`}
                        className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                        title="Add / Edit 300-Mark Exam"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Marks
                      </Link>
                      <Link
                        to={r.savedExam ? `/results/${r.student.id}?examId=${encodeURIComponent(r.savedExam.id)}` : `/results/${r.student.id}`}
                        className="text-xs font-bold text-navy-700 hover:text-gold-600"
                      >
                        Marksheet →
                      </Link>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Batch Exam Marks Modal */}
      <BatchExamMarksModal
        open={batchMarksOpen}
        onClose={() => setBatchMarksOpen(false)}
        initialClassId={selectedClassId}
      />

      {/* Shared Customize Exam Fields & Assessment Structure Modal */}
      <ExamFieldTemplateModal
        open={fieldsModalOpen}
        onClose={() => setFieldsModalOpen(false)}
        template={db.examFieldTemplate}
        onSave={updateExamFieldTemplate}
      />
    </div>
  );
};
