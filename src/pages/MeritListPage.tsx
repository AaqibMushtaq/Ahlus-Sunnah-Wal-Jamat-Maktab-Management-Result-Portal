import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, Award, Download, Printer, ShieldCheck } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { downloadClassResultsPdf } from '@/lib/pdfExport';
import { isClassArchived, sortClassesNaturally } from '@/lib/maktabModel';
import { formatCurrency, formatNumber, ordinalSuffix } from '@/lib/utils';

export const MeritListPage: React.FC = () => {
  const { db, currentSession, getClassResults } = usePortal();
  const [searchParams] = useSearchParams();
  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );
  const [selectedClassId, setSelectedClassId] = useState(
    searchParams.get('classId') || activeClasses[0]?.id || ''
  );

  const selectedClass = db.classes.find((c) => c.id === selectedClassId);
  const classResults = useMemo(
    () => (selectedClassId ? getClassResults(selectedClassId) : []),
    [selectedClassId, getClassResults]
  );

  const eligibleList = useMemo(
    () =>
      classResults
        .filter((r) => r.isRankingEligible)
        .sort((a, b) => (a.officialRank ?? 9999) - (b.officialRank ?? 9999)),
    [classResults]
  );

  const ineligibleList = useMemo(
    () =>
      classResults
        .filter((r) => !r.isRankingEligible)
        .sort((a, b) => b.grandTotal - a.grandTotal),
    [classResults]
  );

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Official Merit List</h2>
          <p className="text-sm text-navy-500">
            Separate ranking per class • Tie handling: <strong className="uppercase">{db.settings.rankingTieStrategy}</strong> • Basis: <strong className="uppercase">{db.settings.rankingBasis.replace('_', ' ')}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="input w-52"
          >
            {activeClasses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button
            onClick={() =>
              selectedClass &&
              downloadClassResultsPdf(
                selectedClass.name,
                currentSession?.name || '',
                eligibleList,
                db.settings,
                'Official Class Merit List'
              )
            }
            disabled={eligibleList.length === 0}
            className="btn-gold"
          >
            <Download className="h-4 w-4" /> Merit PDF
          </button>
          <button onClick={() => window.print()} className="btn-primary">
            <Printer className="h-4 w-4" /> Print
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print-only text-center mb-4 border-b-2 border-navy-800 pb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold-700">Ihya-ul-Makatib Khrew</p>
        <h1 className="text-xl font-extrabold text-navy-900">{db.settings.organizationName}</h1>
        <p className="text-sm font-semibold text-navy-700">
          Official Class Merit List — {selectedClass?.name} • {currentSession?.name}
        </p>
      </div>

      {/* Official Eligible Merit List */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-cream-200 bg-navy-800 text-white">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-gold-400" />
            <h3 className="text-base font-extrabold">
              Eligible Official Merit List — {selectedClass?.name}
            </h3>
          </div>
          <Badge variant="gold">{eligibleList.length} Ranked</Badge>
        </div>

        {eligibleList.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Award}
              title="No eligible students for ranking yet"
              description="Students appear on the official merit list automatically once their marks & attendance are complete and their fees are cleared or officially waived."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs font-bold uppercase text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3 text-center">Official Rank</th>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-center">Exam Marks</th>
                  <th className="px-4 py-3 text-center">Attendance</th>
                  <th className="px-4 py-3 text-center">Grand Total</th>
                  <th className="px-4 py-3 text-center">%</th>
                  <th className="px-4 py-3 text-center">Grade</th>
                  <th className="px-4 py-3 text-center">Fee Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {eligibleList.map((r) => (
                  <tr key={r.student.id} className="hover:bg-gold-50/40">
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-flex items-center justify-center rounded-xl px-3 py-1 text-xs font-extrabold ${
                          r.officialRank === 1
                            ? 'bg-gold-500 text-navy-950'
                            : r.officialRank === 2
                              ? 'bg-navy-800 text-gold-300'
                              : r.officialRank === 3
                                ? 'bg-navy-100 text-navy-800'
                                : 'bg-cream-200 text-navy-700'
                        }`}
                      >
                        {ordinalSuffix(r.officialRank)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold">{r.student.rollNumber}</td>
                    <td className="px-4 py-3">
                      <Link to={`/results/${r.student.id}`} className="font-bold text-navy-900 hover:text-gold-600">
                        {r.student.fullName}
                      </Link>
                      <p className="text-[11px] text-navy-500">S/O {r.student.fatherName}</p>
                    </td>
                    <td className="px-4 py-3 text-center">{r.exam.examObtained} / {r.exam.examMaxMarks}</td>
                    <td className="px-4 py-3 text-center">{formatNumber(r.attendance.attendanceMarks)} / {r.attendance.attendanceMaxMarks}</td>
                    <td className="px-4 py-3 text-center font-extrabold text-navy-900">{formatNumber(r.grandTotal)} / {r.grandMaxMarks}</td>
                    <td className="px-4 py-3 text-center font-bold">{formatNumber(r.percentage)}%</td>
                    <td className="px-4 py-3 text-center"><Badge variant="navy">{r.grade}</Badge></td>
                    <td className="px-4 py-3 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Separate Ineligible Students List */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-red-200 bg-red-50">
          <div className="flex items-center gap-2 text-red-900">
            <AlertCircle className="h-5 w-5 text-red-600" />
            <div>
              <h3 className="text-base font-extrabold">Ineligible for Official Ranking</h3>
              <p className="text-xs text-red-700">
                Academic marks remain fully visible. Clearing dues immediately recalculates and promotes eligible students above.
              </p>
            </div>
          </div>
          <Badge variant="red">{ineligibleList.length} Students</Badge>
        </div>

        {ineligibleList.length === 0 ? (
          <div className="p-6 text-center text-sm text-emerald-700 font-semibold">
            Every student in this class is eligible for official ranking.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs font-bold uppercase text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-center">Grand Total</th>
                  <th className="px-4 py-3 text-center">%</th>
                  <th className="px-4 py-3 text-center">Fee Status</th>
                  <th className="px-4 py-3 text-end">Dues</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-end no-print">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {ineligibleList.map((r) => (
                  <tr key={r.student.id} className="hover:bg-red-50/30">
                    <td className="px-4 py-3 font-semibold">{r.student.rollNumber}</td>
                    <td className="px-4 py-3 font-bold text-navy-900">{r.student.fullName}</td>
                    <td className="px-4 py-3 text-center font-bold">{formatNumber(r.grandTotal)} / {r.grandMaxMarks}</td>
                    <td className="px-4 py-3 text-center">{formatNumber(r.percentage)}%</td>
                    <td className="px-4 py-3 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                    <td className="px-4 py-3 text-end font-bold text-red-600">{formatCurrency(r.fee.outstandingFee)}</td>
                    <td className="px-4 py-3 text-xs text-red-700">{r.ineligibilityReason}</td>
                    <td className="px-4 py-3 text-end no-print">
                      {r.fee.outstandingFee > 0 ? (
                        <Link to={`/fees?studentId=${r.student.id}`} className="text-xs font-bold text-emerald-700 hover:underline">
                          Clear Fee →
                        </Link>
                      ) : (
                        <Link to={`/results/${r.student.id}`} className="text-xs font-bold text-navy-700 hover:underline">
                          View Card →
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
