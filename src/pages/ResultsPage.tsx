import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, Download, Edit3, FileSpreadsheet, Plus, Printer, Search, Settings2, Trash2 } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { BatchExamMarksModal } from '@/components/exams/BatchExamMarksModal';
import { EmptyState } from '@/components/ui/StatCard';
import { downloadClassResultsPdf } from '@/lib/pdfExport';
import {
  DEFAULT_DEENIYAAT_FIELDS,
  DEFAULT_QURAN_FIELDS,
  isActiveRosterStudent,
  isClassArchived,
  sortClassesNaturally,
  validateExamFieldTemplate,
  type ExamFieldDefinition,
} from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { exportToCsv, formatNumber, generateIdSafe, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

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
  const [quranFields, setQuranFields] = useState<ExamFieldDefinition[]>(
    () => db.examFieldTemplate?.quranFields ?? DEFAULT_QURAN_FIELDS
  );
  const [deeniyaatFields, setDeeniyaatFields] = useState<ExamFieldDefinition[]>(
    () => db.examFieldTemplate?.deeniyaatFields ?? DEFAULT_DEENIYAAT_FIELDS
  );
  const [attendanceMax, setAttendanceMax] = useState(
    () => String(db.examFieldTemplate?.attendanceMaxMarks ?? 100)
  );
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);

  const selectedClass = selectedClassId === 'all' ? undefined : db.classes.find((c) => c.id === selectedClassId);
  const rawResults = useMemo(() => {
    return selectedClassId === 'all' ? getAllSessionResults() : getClassResults(selectedClassId);
  }, [selectedClassId, getAllSessionResults, getClassResults]);

  const quranMaxTotal = quranFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0);
  const deeniyaatMaxTotal = deeniyaatFields.reduce((s, f) => s + (Number(f.maxMarks) || 0), 0);
  const overallMaxTotal = quranMaxTotal + deeniyaatMaxTotal + (Number(attendanceMax) || 0);

  const handleSaveFieldTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateExamFieldTemplate(quranFields, deeniyaatFields, Number(attendanceMax));
    if (!check.ok) {
      setFieldErrors(check.errors);
      return;
    }
    setFieldErrors([]);
    updateExamFieldTemplate({
      quranFields,
      deeniyaatFields,
      attendanceLabel: 'Attendance',
      attendanceMaxMarks: Number(attendanceMax),
      updatedAt: new Date().toISOString(),
    });
    setFieldsModalOpen(false);
  };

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
    exportToCsv(
      ['Roll', 'Student ID', 'Name', 'Father Name', 'Class', 'Exam Marks', 'Exam Max', 'Attendance Marks', 'Grand Total', 'Grand Max', 'Percentage', 'Grade', 'Fee Status', 'Eligibility', 'Official Rank', 'Result'],
      filteredResults.map((r) => [
        r.student.rollNumber,
        r.student.studentCode,
        r.student.fullName,
        r.student.fatherName,
        r.className,
        r.exam.examObtained,
        r.exam.examMaxMarks,
        r.attendance.attendanceMarks,
        r.grandTotal,
        r.grandMaxMarks,
        `${r.percentage}%`,
        r.grade,
        getFeeStatusLabel(r.fee.status),
        r.isRankingEligible ? 'Eligible' : 'Not Eligible',
        r.officialRank ?? '',
        !r.isComplete ? 'Incomplete' : r.isPass ? 'Pass' : 'Fail',
      ]),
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
            <Settings2 className="h-4 w-4 text-gold-700" /> Customize Exam Fields ({overallMaxTotal})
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
                db.settings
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
              <thead className="table-header">
                <tr>
                  <th className="px-3 py-3 text-start whitespace-nowrap">Roll</th>
                  <th className="px-3 py-3 text-start whitespace-nowrap">Student</th>
                  <th className="px-3 py-3 text-start whitespace-nowrap">Class</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Exam</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Attendance</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Grand Total</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">%</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Grade</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Fee</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Rank</th>
                  <th className="px-3 py-3 text-center whitespace-nowrap">Status</th>
                  <th className="px-3 py-3 text-end no-print whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {filteredResults.map((r) => {
                  const cls = classById.get(r.student.classId);
                  const clsArchived = isClassArchived(cls);
                  return (
                  <tr key={r.student.id} className="hover:bg-cream-50/70">
                    <td className="px-3 py-3 font-bold text-navy-700 whitespace-nowrap">{r.student.rollNumber}</td>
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
                    <td className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                      {r.exam.examObtained} / {r.exam.examMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold whitespace-nowrap">
                      {formatNumber(r.attendance.attendanceMarks)} / {r.attendance.attendanceMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center font-extrabold text-navy-900 whitespace-nowrap">
                      {formatNumber(r.grandTotal)} / {r.grandMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center font-bold whitespace-nowrap">{formatNumber(r.percentage)}%</td>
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

      {/* Customize Exam Fields Modal */}
      <Modal
        open={fieldsModalOpen}
        onClose={() => setFieldsModalOpen(false)}
        title="Customize Exam Fields & Out-Of Marks"
        subtitle="Add, rename, delete fields and configure max marks for Quran & Qaida, Deeniyaat, and Attendance"
        size="lg"
      >
        <form onSubmit={handleSaveFieldTemplate} className="space-y-5">
          {fieldErrors.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 space-y-1">
              {fieldErrors.map((err) => <p key={err}>{err}</p>)}
            </div>
          )}

          {/* Quran & Qaida Fields */}
          <div className="rounded-xl border border-cream-300 bg-cream-50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase text-navy-900">
                Quran &amp; Qaida Fields (Total Out Of: {quranMaxTotal})
              </p>
              <button
                type="button"
                onClick={() =>
                  setQuranFields((prev) => [
                    ...prev,
                    { id: generateIdSafe(), key: `q-${prev.length + 1}`, group: 'quran', label: 'New Field', maxMarks: 20, order: prev.length + 1 },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-white px-2.5 py-1 text-xs font-bold text-gold-800 hover:bg-gold-50"
              >
                <Plus className="h-3.5 w-3.5" /> Add Field
              </button>
            </div>
            <div className="space-y-2">
              {quranFields.map((f, idx) => (
                <div key={f.id} className="flex items-center gap-2">
                  <input
                    value={f.label}
                    onChange={(e) =>
                      setQuranFields((prev) => prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)))
                    }
                    className="input py-1.5 flex-1"
                    placeholder="Field name (e.g. Makharij)"
                  />
                  <input
                    type="number"
                    min="1"
                    value={f.maxMarks}
                    onChange={(e) =>
                      setQuranFields((prev) => prev.map((item, i) => (i === idx ? { ...item, maxMarks: Number(e.target.value) } : item)))
                    }
                    className="input py-1.5 w-24 text-center"
                    placeholder="Max"
                  />
                  <button
                    type="button"
                    onClick={() => setQuranFields((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-navy-400 hover:text-red-600"
                    title="Delete field"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Deeniyaat Fields */}
          <div className="rounded-xl border border-cream-300 bg-cream-50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase text-navy-900">
                Deeniyaat Fields (Total Out Of: {deeniyaatMaxTotal})
              </p>
              <button
                type="button"
                onClick={() =>
                  setDeeniyaatFields((prev) => [
                    ...prev,
                    { id: generateIdSafe(), key: `d-${prev.length + 1}`, group: 'deeniyaat', label: 'Sub-Field', maxMarks: 50, order: prev.length + 1 },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-gold-400 bg-white px-2.5 py-1 text-xs font-bold text-gold-800 hover:bg-gold-50"
              >
                <Plus className="h-3.5 w-3.5" /> Add Field
              </button>
            </div>
            <div className="space-y-2">
              {deeniyaatFields.map((f, idx) => (
                <div key={f.id} className="flex items-center gap-2">
                  <input
                    value={f.label}
                    onChange={(e) =>
                      setDeeniyaatFields((prev) => prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)))
                    }
                    className="input py-1.5 flex-1"
                    placeholder="e.g. Deeniyaat / Fiqh"
                  />
                  <input
                    type="number"
                    min="1"
                    value={f.maxMarks}
                    onChange={(e) =>
                      setDeeniyaatFields((prev) => prev.map((item, i) => (i === idx ? { ...item, maxMarks: Number(e.target.value) } : item)))
                    }
                    className="input py-1.5 w-24 text-center"
                  />
                  <button
                    type="button"
                    onClick={() => setDeeniyaatFields((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-2 text-navy-400 hover:text-red-600"
                    title="Delete field"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-navy-900 text-white px-5 py-3">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold uppercase text-gold-300">Attendance Out Of:</span>
              <input
                type="number"
                min="1"
                value={attendanceMax}
                onChange={(e) => setAttendanceMax(e.target.value)}
                className="w-20 rounded-lg bg-navy-800 border border-navy-600 px-2 py-1 text-center text-sm font-bold text-white"
              />
            </div>
            <div className="text-sm font-extrabold">
              Overall Total: <span className="text-gold-400">{overallMaxTotal} Marks</span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setFieldsModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-gold">Save Field Template</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
