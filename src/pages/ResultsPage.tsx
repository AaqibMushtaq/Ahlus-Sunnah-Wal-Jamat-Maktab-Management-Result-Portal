import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, Download, FileSpreadsheet, Printer, Search } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { downloadClassResultsPdf } from '@/lib/pdfExport';
import { exportToCsv, formatNumber, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

export const ResultsPage: React.FC = () => {
  const { db, currentSession, getClassResults } = usePortal();
  const [searchParams] = useSearchParams();
  const activeClasses = db.classes.filter((c) => !c.isArchived);

  const [selectedClassId, setSelectedClassId] = useState(
    searchParams.get('classId') || activeClasses[0]?.id || ''
  );
  const [search, setSearch] = useState('');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | 'eligible' | 'ineligible'>('all');
  const [sortBy, setSortBy] = useState<'roll' | 'rank' | 'grand_desc' | 'name'>('roll');

  const selectedClass = db.classes.find((c) => c.id === selectedClassId);
  const rawResults = useMemo(
    () => (selectedClassId ? getClassResults(selectedClassId) : []),
    [selectedClassId, getClassResults]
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
            onClick={handleExportCsv}
            disabled={filteredResults.length === 0}
            className="btn-secondary"
          >
            <FileSpreadsheet className="h-4 w-4" /> Export CSV
          </button>
          <button
            onClick={() =>
              selectedClass &&
              downloadClassResultsPdf(selectedClass.name, currentSession.name, filteredResults, db.settings)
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
        <h1 className="text-xl font-extrabold text-navy-900">{db.settings.organizationName}</h1>
        <p className="text-sm font-semibold text-navy-700">
          {selectedClass?.name} — Complete Result Sheet • Session: {currentSession?.name}
        </p>
      </div>

      {/* Filters */}
      <div className="card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="input">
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
                      {!r.isComplete ? (
                        <Badge variant="amber">Incomplete</Badge>
                      ) : r.isPass ? (
                        <Badge variant="green">Pass</Badge>
                      ) : (
                        <Badge variant="red">Fail</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right no-print">
                      <Link
                        to={`/results/${r.student.id}`}
                        className="text-xs font-bold text-navy-700 hover:text-gold-600 whitespace-nowrap"
                      >
                        View Card →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
