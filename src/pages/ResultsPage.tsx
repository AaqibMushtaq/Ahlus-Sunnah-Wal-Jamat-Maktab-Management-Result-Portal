import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, Download, Edit3, FileSpreadsheet, Plus, Printer, Search, Settings2, Trash2 } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/StatCard';
import { downloadClassResultsPdf } from '@/lib/pdfExport';
import {
  DEFAULT_DEENIYAAT_FIELDS,
  DEFAULT_QURAN_FIELDS,
  resolveStudentExamRow,
  validateExamFieldTemplate,
  type ExamFieldDefinition,
} from '@/lib/maktabModel';
import { resolveGrade } from '@/lib/calculations';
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
  const activeClasses = db.classes.filter((c) => !c.isArchived);

  // Default to 'all' so students in Class 2 - Nazra / Class 3 - Hifz always render immediately!
  const [selectedClassId, setSelectedClassId] = useState(
    searchParams.get('classId') || 'all'
  );
  const [search, setSearch] = useState('');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | 'eligible' | 'ineligible'>('all');
  const [sortBy, setSortBy] = useState<'roll' | 'rank' | 'grand_desc' | 'name'>('roll');

  // Customizable Exam Fields Modal state (synced to PortalContext!)
  const [fieldsModalOpen, setFieldsModalOpen] = useState(false);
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
    const base = selectedClassId === 'all' ? getAllSessionResults() : getClassResults(selectedClassId);
    const saved = db.examResults ?? [];
    // Overlay saved 300-mark exam results as single source of truth (Draft/Pending visible with real marks!)
    const overlaid = base.map((r) => {
      const resolved = resolveStudentExamRow({
        studentId: r.student.id,
        sessionId: currentSession?.id || r.student.sessionId,
        examResults: saved,
        feeStatus: r.fee.status,
      });
      if (!resolved.hasSavedExam) return { ...r, savedMeta: resolved };
      const { grade, remarks } = resolveGrade(resolved.percentage, db.settings.gradeBoundaries);
      return {
        ...r,
        exam: {
          ...r.exam,
          examObtained: resolved.examObtained,
          examMaxMarks: resolved.examMax,
        },
        attendance: {
          ...r.attendance,
          attendanceMarks: resolved.attendanceObtained,
          attendanceMaxMarks: resolved.attendanceMax,
        },
        grandTotal: resolved.grandObtained,
        grandMaxMarks: resolved.grandMax,
        percentage: resolved.percentage,
        grade,
        gradeRemarks: remarks,
        isComplete: true,
        isPass: resolved.percentage >= (currentSession?.passingPercentage ?? 33),
        isRankingEligible: resolved.isRankingEligible,
        ineligibilityReason:
          resolved.examStatus !== 'published'
            ? `Unranked (${resolved.examStatus})`
            : r.fee.status !== 'CLEARED' && r.fee.status !== 'WAIVED'
              ? 'Not eligible for official class ranking due to outstanding fees.'
              : null,
        officialRank: null as number | null,
        savedMeta: resolved,
      };
    });

    // Rank strictly published + fee-cleared students per class
    const eligible = overlaid
      .filter((r) => r.isRankingEligible)
      .sort((a, b) => b.grandTotal - a.grandTotal);
    let prevScore: number | null = null;
    let prevRank = 0;
    eligible.forEach((row, idx) => {
      if (prevScore === null || Math.abs(row.grandTotal - prevScore) > 0.001) {
        prevRank = idx + 1;
      }
      row.officialRank = prevRank;
      prevScore = row.grandTotal;
    });
    return overlaid;
  }, [selectedClassId, getAllSessionResults, getClassResults, db.examResults, db.settings.gradeBoundaries, currentSession]);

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
  }, [rawResults, eligibilityFilter, search, sortBy]);

  const handleExportCsv = () => {
    exportToCsv(
      ['Roll', 'Student ID', 'Name', 'Father Name', 'Exam Marks', 'Exam Max', 'Attendance Marks', 'Grand Total', 'Grand Max', 'Percentage', 'Grade', 'Fee Status', 'Eligibility', 'Official Rank', 'Result'],
      filteredResults.map((r) => [
        r.student.rollNumber,
        r.student.studentCode,
        r.student.fullName,
        r.student.fatherName,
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
                currentSession.name,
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
          {activeClasses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student..." className="input pl-10" />
        </div>
        <select value={eligibilityFilter} onChange={(e) => setEligibilityFilter(e.target.value as 'all' | 'eligible' | 'ineligible')} className="input">
          <option value="all">All Students</option>
          <option value="eligible">Ranking Eligible Only</option>
          <option value="ineligible">Ineligible Only</option>
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value as 'roll' | 'rank' | 'grand_desc' | 'name')} className="input">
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
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-3 py-3 text-center">Exam</th>
                  <th className="px-3 py-3 text-center">Attendance</th>
                  <th className="px-3 py-3 text-center">Grand Total</th>
                  <th className="px-3 py-3 text-center">%</th>
                  <th className="px-3 py-3 text-center">Grade</th>
                  <th className="px-3 py-3 text-center">Fee</th>
                  <th className="px-3 py-3 text-center">Rank</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right no-print">Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {filteredResults.map((r) => (
                  <tr key={r.student.id} className="hover:bg-cream-50/70">
                    <td className="px-4 py-3 font-bold text-navy-700">{r.student.rollNumber}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-navy-900">{r.student.fullName}</p>
                      <p className="text-[11px] text-navy-500">S/O {r.student.fatherName}</p>
                    </td>
                    <td className="px-3 py-3 text-center font-semibold">
                      {r.exam.examObtained} / {r.exam.examMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold">
                      {formatNumber(r.attendance.attendanceMarks)} / {r.attendance.attendanceMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center font-extrabold text-navy-900">
                      {formatNumber(r.grandTotal)} / {r.grandMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center font-bold">{formatNumber(r.percentage)}%</td>
                    <td className="px-3 py-3 text-center"><Badge variant="navy">{r.grade}</Badge></td>
                    <td className="px-3 py-3 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                    <td className="px-3 py-3 text-center">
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
                    <td className="px-4 py-3 text-center">
                      {r.savedMeta?.hasSavedExam && r.savedMeta.examStatus === 'draft' ? (
                        <Badge variant="gold">Draft</Badge>
                      ) : r.savedMeta?.hasSavedExam && r.savedMeta.examStatus === 'pending' ? (
                        <Badge variant="amber">Pending</Badge>
                      ) : !r.isComplete ? (
                        <Badge variant="amber">Incomplete</Badge>
                      ) : r.isPass ? (
                        <Badge variant="green">Pass</Badge>
                      ) : (
                        <Badge variant="red">Fail</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right no-print whitespace-nowrap space-x-2">
                      {r.savedMeta?.hasSavedExam && r.savedMeta.examResultId && r.savedMeta.examStatus !== 'published' && (
                        <button
                          type="button"
                          onClick={() => publishExamResult(r.savedMeta!.examResultId!)}
                          className="rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          Publish
                        </button>
                      )}
                      {r.savedMeta?.hasSavedExam && r.savedMeta.examResultId && (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Delete saved exam result for ${r.student.fullName}?`)) {
                              deleteExamResult(r.savedMeta!.examResultId!);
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
                        to={`/results/${r.student.id}`}
                        className="text-xs font-bold text-navy-700 hover:text-gold-600"
                      >
                        Marksheet →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
