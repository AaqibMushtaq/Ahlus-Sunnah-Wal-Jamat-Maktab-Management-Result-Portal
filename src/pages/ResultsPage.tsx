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
  buildResultsTableLayout,
  isActiveRosterStudent,
  isClassArchived,
  resolveEffectiveExamTemplate,
  resolveTemplateFieldScore,
  sortClassesNaturally,
} from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { cn, exportToCsv, formatCompactMark, formatNumber, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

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
  const { isRtl, t, tTerm } = useLanguage();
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

  const tableLayout = useMemo(
    () => buildResultsTableLayout(selectedClassId, activeTemplate),
    [selectedClassId, activeTemplate]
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
    <div className="space-y-4 min-w-0 max-w-full overflow-x-clip">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 no-print">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-extrabold text-navy-900">Class-wise Results</h2>
          <p className="text-xs sm:text-sm text-navy-500">
            Academic marks are preserved for every student. Official rank applies strictly to fee-cleared eligible students.
          </p>
        </div>
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setBatchMarksOpen(true)}
            className="btn-gold px-3 py-1.5 text-xs whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" /> Add Exam Marks for All Students
          </button>
          <button
            type="button"
            onClick={() => setFieldsModalOpen(true)}
            className="btn-secondary px-2.5 py-1.5 text-xs whitespace-nowrap"
          >
            <Settings2 className="h-3.5 w-3.5 text-gold-700" /> {t('template.customizeCompact')} ({formatCompactMark(overallMaxTotal)})
          </button>
          <button
            onClick={handleExportCsv}
            disabled={filteredResults.length === 0}
            className="btn-secondary px-2.5 py-1.5 text-xs whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Export CSV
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
            className="btn-secondary px-2.5 py-1.5 text-xs whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" /> PDF
          </button>
          <button onClick={() => window.print()} className="btn-primary px-2.5 py-1.5 text-xs whitespace-nowrap">
            <Printer className="h-3.5 w-3.5" /> Print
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
          <div
            className={cn(
              tableLayout.useDesktopFixedFit
                ? 'overflow-x-auto lg:overflow-x-visible print:overflow-visible'
                : 'overflow-x-auto print:overflow-visible'
            )}
          >
            <table
              data-testid="results-table"
              className={cn(
                'w-full min-w-[920px] print:min-w-0 text-[11px] xl:text-xs tabular-nums',
                tableLayout.useDesktopFixedFit && 'lg:min-w-0 lg:table-fixed'
              )}
            >
              <colgroup>
                <col style={{ width: `${tableLayout.colWidthsPct.student}%` }} />
                {tableLayout.showClassColumn && (
                  <col style={{ width: `${tableLayout.colWidthsPct.classCol}%` }} />
                )}
                {tableLayout.colWidthsPct.quranFields.map((w, idx) => (
                  <col key={`q-col-${activeTemplate.quranFields[idx]?.id ?? idx}`} style={{ width: `${w}%` }} />
                ))}
                <col style={{ width: `${tableLayout.colWidthsPct.firstAssessmentTotal}%` }} />
                {tableLayout.colWidthsPct.deeniyaatFields.map((w, idx) => (
                  <col key={`d-col-${activeTemplate.deeniyaatFields[idx]?.id ?? idx}`} style={{ width: `${w}%` }} />
                ))}
                <col style={{ width: `${tableLayout.colWidthsPct.attendance}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.grandTotal}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.percentage}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.grade}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.fee}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.rank}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.status}%` }} />
                <col style={{ width: `${tableLayout.colWidthsPct.actions}%` }} />
              </colgroup>
              <thead className="bg-[#0F1E36] text-cream-100 text-[9.5px] xl:text-[10.5px] uppercase tracking-normal">
                <tr>
                  <th
                    rowSpan={2}
                    className="px-1.5 sm:px-2 py-2 text-start border-e border-navy-700/80 whitespace-normal break-normal hyphens-none leading-tight"
                  >
                    {t('dir.colStudent')}
                  </th>
                  {tableLayout.showClassColumn && (
                    <th
                      rowSpan={2}
                      data-testid="results-class-col"
                      className="px-1.5 sm:px-2 py-2 text-start border-e border-navy-700/80 whitespace-normal break-normal hyphens-none leading-tight"
                    >
                      {t('dir.colClass')}
                    </th>
                  )}
                  <th
                    colSpan={activeTemplate.quranFields.length + 1}
                    className="px-1.5 py-1.5 text-center border-b border-e border-navy-700/80 text-[#E5C158] font-extrabold whitespace-normal break-normal hyphens-none leading-tight"
                  >
                    {tTerm(activeTemplate.firstAssessmentLabel)} ({formatCompactMark(quranMaxTotal)} Marks)
                  </th>
                  <th
                    colSpan={activeTemplate.deeniyaatFields.length}
                    className="px-1 py-1.5 text-center border-b border-e border-navy-700/80 text-[#E5C158] font-extrabold whitespace-normal break-normal hyphens-none leading-tight"
                  >
                    <div>{tTerm(activeTemplate.secondAssessmentLabel)}</div>
                    <div className="text-[9px] font-bold text-[#E5C158]/90 ltr-num">
                      ({formatCompactMark(deeniyaatMaxTotal)} Marks)
                    </div>
                  </th>
                  <th
                    rowSpan={2}
                    className="px-1 py-2 text-center border-e border-navy-700/80 normal-case tracking-normal font-bold leading-tight whitespace-normal break-normal hyphens-none"
                  >
                    <div>{tTerm(activeTemplate.attendanceLabel)}</div>
                    <div className="text-[10px] font-normal text-cream-200/80 ltr-num">
                      /{formatCompactMark(activeTemplate.attendanceMaxMarks)}
                    </div>
                  </th>
                  <th
                    rowSpan={2}
                    className="px-1 py-2 text-center border-e border-navy-700/80 normal-case tracking-normal font-bold leading-tight whitespace-normal break-normal hyphens-none"
                  >
                    <div>{t('exam.grandTotal')}</div>
                    <div className="text-[10px] font-normal text-[#E5C158] ltr-num">
                      /{formatCompactMark(overallMaxTotal)}
                    </div>
                  </th>
                  <th rowSpan={2} className="px-1 py-2 text-center normal-case tracking-normal font-bold whitespace-nowrap">
                    %
                  </th>
                  <th rowSpan={2} className="px-1 py-2 text-center normal-case tracking-normal font-bold whitespace-nowrap">
                    {t('result.grade')}
                  </th>
                  <th rowSpan={2} className="px-1 py-2 text-center normal-case tracking-normal font-bold whitespace-nowrap">
                    {t('dir.colFee')}
                  </th>
                  <th rowSpan={2} className="px-1 py-2 text-center normal-case tracking-normal font-bold whitespace-nowrap">
                    {t('result.colRank')}
                  </th>
                  <th rowSpan={2} className="px-1 py-2 text-center normal-case tracking-normal font-bold whitespace-nowrap">
                    {t('dir.colStatus')}
                  </th>
                  <th
                    rowSpan={2}
                    className="px-1.5 sm:px-2 py-2 text-end no-print normal-case tracking-normal font-bold whitespace-nowrap"
                  >
                    {t('result.colActions')}
                  </th>
                </tr>
                <tr className="bg-navy-800/95 text-[10px] xl:text-[10.5px] font-bold normal-case tracking-normal text-cream-100">
                  {activeTemplate.quranFields.map((f) => (
                    <th
                      key={f.id}
                      className="px-1 py-1.5 text-center border-e border-navy-700/60 whitespace-normal break-normal hyphens-none leading-tight"
                    >
                      <div>{tTerm(f.label)}</div>
                      <div className="text-[10px] text-cream-300 font-normal ltr-num">
                        /{formatCompactMark(f.maxMarks)}
                      </div>
                    </th>
                  ))}
                  <th className="px-1 py-1.5 text-center border-e border-navy-700/80 bg-emerald-950/50 text-emerald-200 font-extrabold whitespace-normal break-normal hyphens-none leading-tight">
                    <div>{tTerm(activeTemplate.firstAssessmentTotalLabel)}</div>
                    <div className="text-[10px] font-normal ltr-num">/{formatCompactMark(quranMaxTotal)}</div>
                  </th>
                  {activeTemplate.deeniyaatFields.map((f) => (
                    <th
                      key={f.id}
                      className="px-1 py-1.5 text-center border-e border-navy-700/80 whitespace-normal break-normal hyphens-none leading-tight"
                    >
                      <div>{tTerm(f.label)}</div>
                      <div className="text-[10px] text-cream-300 font-normal ltr-num">
                        /{formatCompactMark(f.maxMarks)}
                      </div>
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
                    <td className="px-1.5 sm:px-2 py-2 text-start">
                      <div className="min-w-0">
                        <p
                          className="font-bold text-navy-900 truncate"
                          title={`${r.student.rollNumber} · ${r.student.fullName}`}
                        >
                          <span className="font-extrabold text-gold-800 ltr-num me-1">
                            {r.student.rollNumber} ·
                          </span>
                          <span>{r.student.fullName}</span>
                        </p>
                        <p
                          className="text-[10px] xl:text-[11px] text-navy-500 truncate"
                          title={`S/O ${r.student.fatherName}`}
                        >
                          S/O {r.student.fatherName}
                        </p>
                      </div>
                    </td>
                    {tableLayout.showClassColumn && (
                      <td className="px-1.5 sm:px-2 py-2 text-start">
                        {!cls ? (
                          <span className="inline-block max-w-full truncate rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                            Unassigned
                          </span>
                        ) : clsArchived ? (
                          <Link
                            to={`/classes/${cls.id}`}
                            title={`${cls.name} • Archived`}
                            className="inline-block max-w-full truncate rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100 transition"
                          >
                            {cls.name}
                          </Link>
                        ) : (
                          <Link
                            to={`/classes/${cls.id}`}
                            title={cls.name}
                            className="inline-block max-w-full truncate rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900 hover:bg-sky-100 transition"
                          >
                            {cls.name}
                          </Link>
                        )}
                      </td>
                    )}
                    {activeTemplate.quranFields.map((f) => {
                      const cell = resolveTemplateFieldScore(r, f, activeTemplate.deeniyaatFields.length);
                      return (
                        <td key={f.id} className="px-1 sm:px-1.5 py-2 text-center font-medium text-navy-800 ltr-num whitespace-nowrap">
                          {cell.obtained !== null ? formatCompactMark(cell.obtained) : '—'}
                        </td>
                      );
                    })}
                    <td className="px-1 sm:px-1.5 py-2 text-center font-extrabold text-emerald-900 bg-emerald-50/45 ltr-num whitespace-nowrap">
                      {quranSubtotalObt !== null
                        ? `${formatCompactMark(quranSubtotalObt)} / ${formatCompactMark(quranSubtotalMaxDisp)}`
                        : '—'}
                    </td>
                    {activeTemplate.deeniyaatFields.map((f) => {
                      const cell = resolveTemplateFieldScore(r, f, activeTemplate.deeniyaatFields.length);
                      return (
                        <td key={f.id} className="px-1 sm:px-1.5 py-2 text-center font-semibold text-navy-800 ltr-num whitespace-nowrap">
                          {cell.obtained !== null ? `${formatCompactMark(cell.obtained)} / ${formatCompactMark(cell.maxMarks)}` : '—'}
                        </td>
                      );
                    })}
                    <td className="px-1 sm:px-1.5 py-2 text-center font-semibold ltr-num leading-tight">
                      <div>{formatNumber(r.attendance.attendanceMarks)}</div>
                      <div className="text-[10px] font-normal text-navy-400">
                        /{formatCompactMark(r.attendance.attendanceMaxMarks)}
                      </div>
                    </td>
                    <td className="px-1 sm:px-1.5 py-2 text-center font-extrabold text-navy-900 ltr-num leading-tight">
                      <div>{formatNumber(r.grandTotal)}</div>
                      <div className="text-[10px] font-semibold text-navy-500">
                        /{formatCompactMark(r.grandMaxMarks)}
                      </div>
                    </td>
                    <td className="px-1 py-2 text-center font-bold ltr-num whitespace-nowrap">{formatNumber(r.percentage)}%</td>
                    <td className="px-1 py-2 text-center">
                      <Badge variant="navy" className="px-1.5 py-0.5 text-[10px] leading-tight">
                        {r.grade}
                      </Badge>
                    </td>
                    <td className="px-1 py-2 text-center">
                      <FeeStatusBadge status={r.fee.status} compact />
                    </td>
                    <td className="px-1 py-2 text-center">
                      {r.isRankingEligible ? (
                        <span className="inline-flex items-center rounded-md bg-gold-100 border border-gold-300 px-1.5 py-0.5 text-[10px] font-extrabold text-gold-900 ltr-num">
                          {ordinalSuffix(r.officialRank)}
                        </span>
                      ) : (
                        <span className="inline-block text-[10px] leading-tight font-semibold text-red-600 whitespace-normal" title={r.ineligibilityReason || ''}>
                          Not Eligible
                        </span>
                      )}
                    </td>
                    <td className="px-1 py-2 text-center">
                      {r.savedExam?.examStatus === 'draft' ? (
                        <Badge variant="gold" className="px-1.5 py-0.5 text-[10px] leading-tight">Draft</Badge>
                      ) : r.savedExam?.examStatus === 'pending' ? (
                        <Badge variant="amber" className="px-1.5 py-0.5 text-[10px] leading-tight">Pending</Badge>
                      ) : !r.isComplete ? (
                        <Badge variant="amber" className="px-1 py-0.5 text-[9.5px] leading-tight tracking-tight">Incomplete</Badge>
                      ) : r.isPass ? (
                        <Badge variant="green" className="px-1.5 py-0.5 text-[10px] leading-tight">Pass</Badge>
                      ) : (
                        <Badge variant="red" className="px-1.5 py-0.5 text-[10px] leading-tight">Fail</Badge>
                      )}
                    </td>
                    <td className="px-1.5 py-2 text-end no-print">
                      <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                        <Link
                          to={r.savedExam ? `/results/${r.student.id}?examId=${encodeURIComponent(r.savedExam.id)}` : `/results/${r.student.id}`}
                          className="inline-flex items-center gap-0.5 rounded bg-[#0F1E36] px-1.5 py-0.5 text-[10px] font-bold text-[#E5C158] hover:bg-navy-800 transition"
                          title="Open Official Result Card"
                        >
                          {t('result.colCard')} <span aria-hidden="true">{isRtl ? '←' : '→'}</span>
                        </Link>
                        {r.savedExam && r.savedExam.examStatus !== 'published' && (
                          <button
                            type="button"
                            onClick={() => publishExamResult(r.savedExam!.id)}
                            className="rounded bg-emerald-600 px-1 py-0.5 text-[9.5px] font-bold text-white hover:bg-emerald-700"
                            title="Publish exam result"
                          >
                            Pub
                          </button>
                        )}
                        <Link
                          to={`/students/${r.student.id}`}
                          className="p-1 text-emerald-700 hover:bg-emerald-50 rounded transition"
                          title="Add / Edit 300-Mark Exam"
                          aria-label={`Edit marks for ${r.student.fullName}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Link>
                        {r.savedExam && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Delete saved exam result for ${r.student.fullName}?`)) {
                                deleteExamResult(r.savedExam!.id);
                              }
                            }}
                            className="p-1 text-navy-400 hover:text-red-600 rounded transition"
                            title="Delete exam result"
                            aria-label={`Delete exam result for ${r.student.fullName}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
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
