import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileBarChart2, FileSpreadsheet, Printer } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { isArchivedStudent, isClassArchived, sortClassesNaturally } from '@/lib/maktabModel';
import { exportToCsv, formatCompactMark, formatCurrency, formatDate, formatNumber, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

type ReportType =
  | 'class_results'
  | 'merit_list'
  | 'ineligible'
  | 'attendance_4m'
  | 'fee_collection'
  | 'outstanding_fees'
  | 'payment_history'
  | 'class_performance';

export const ReportsPage: React.FC = () => {
  const { db, currentSession, getClassResults, getAllSessionResults } = usePortal();
  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );
  const [selectedClassId, setSelectedClassId] = useState(activeClasses[0]?.id || '');
  const [reportType, setReportType] = useState<ReportType>('class_results');

  const classResults = useMemo(
    () => (selectedClassId ? getClassResults(selectedClassId) : []),
    [selectedClassId, getClassResults]
  );
  const allResults = useMemo(() => getAllSessionResults(), [getAllSessionResults]);
  const selectedClass = db.classes.find((c) => c.id === selectedClassId);

  const sessionPayments = useMemo(
    () => db.feePayments.filter((p) => p.sessionId === currentSession?.id),
    [db.feePayments, currentSession]
  );

  const reportTabs: { id: ReportType; label: string }[] = [
    { id: 'class_results', label: 'Complete Class Results' },
    { id: 'merit_list', label: 'Official Merit List' },
    { id: 'ineligible', label: 'Ineligible Students' },
    { id: 'attendance_4m', label: 'Attendance Summary' },
    { id: 'fee_collection', label: 'Fee Collection Report' },
    { id: 'outstanding_fees', label: 'Outstanding Dues Report' },
    { id: 'payment_history', label: 'Payment Ledger' },
    { id: 'class_performance', label: 'Class-wise Performance' },
  ];

  const handleExportCurrentCsv = () => {
    if (reportType === 'outstanding_fees') {
      const dues = allResults.filter((r) => r.fee.outstandingFee > 0);
      exportToCsv(
        ['Student ID', 'Name', 'Class', 'Applicable Fee', 'Paid', 'Waived', 'Outstanding', 'Status'],
        dues.map((r) => [
          r.student.studentCode,
          r.student.fullName,
          r.className,
          r.fee.totalApplicableFee,
          r.fee.totalPaid,
          r.fee.totalWaived,
          r.fee.outstandingFee,
          getFeeStatusLabel(r.fee.status),
        ]),
        'Outstanding_Fees_Report.csv'
      );
    } else if (reportType === 'payment_history') {
      exportToCsv(
        ['Receipt No', 'Date', 'Student', 'Method', 'Type', 'Amount'],
        sessionPayments.map((p) => {
          const st = db.students.find((s) => s.id === p.studentId);
          const studentLabel = st ? (isArchivedStudent(st) ? `${st.fullName} (Archived)` : st.fullName) : '';
          return [p.receiptNumber, p.paymentDate, studentLabel, p.paymentMethod, p.entryType, p.amount];
        }),
        'Payment_History_Report.csv'
      );
    } else {
      const list =
        reportType === 'merit_list'
          ? classResults.filter((r) => r.isRankingEligible)
          : reportType === 'ineligible'
            ? allResults.filter((r) => !r.isRankingEligible)
            : classResults;
      exportToCsv(
        ['Roll', 'Student', 'Class', 'Attendance Marks', 'Exam Marks', 'Grand Total', '%', 'Fee Status', 'Rank'],
        list.map((r) => [
          r.student.rollNumber,
          r.student.fullName,
          r.className,
          r.attendance.attendanceMarks,
          r.exam.examObtained,
          r.grandTotal,
          r.percentage,
          getFeeStatusLabel(r.fee.status),
          r.officialRank ?? 'Not Eligible',
        ]),
        `${reportType}_report.csv`
      );
    }
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Reports & Printable Sheets</h2>
          <p className="text-sm text-navy-500">
            A4-ready academic, attendance, financial, and eligibility reports for {currentSession?.name}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={handleExportCurrentCsv} className="btn-secondary">
            <FileSpreadsheet className="h-4 w-4" /> Export CSV
          </button>
          <button onClick={() => window.print()} className="btn-primary">
            <Printer className="h-4 w-4" /> Print A4 Report
          </button>
        </div>
      </div>

      {/* Report Selector */}
      <div className="card p-4 space-y-3 no-print">
        <div className="flex flex-wrap gap-2">
          {reportTabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setReportType(t.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                reportType === t.id
                  ? 'bg-navy-800 text-gold-300 shadow-sm'
                  : 'bg-cream-100 text-navy-700 hover:bg-cream-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {['class_results', 'merit_list', 'attendance_4m'].includes(reportType) && (
          <div className="flex items-center gap-3 pt-2 border-t border-cream-200">
            <span className="text-xs font-bold uppercase text-navy-500">Select Class:</span>
            <select value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)} className="input py-1.5 w-56">
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Printable Report Surface */}
      <div className="card overflow-hidden">
        <div className="bg-navy-900 text-white px-6 py-4 border-b-2 border-gold-500 flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-gold-300 font-bold">Ihya-ul-Makatib Khrew</p>
            <p className="text-xs uppercase tracking-widest text-gold-400 font-bold">{db.settings.organizationName}</p>
            <h3 className="text-lg font-extrabold">
              {reportTabs.find((t) => t.id === reportType)?.label}
              {['class_results', 'merit_list', 'attendance_4m'].includes(reportType) && selectedClass
                ? ` — ${selectedClass.name}`
                : ''}
            </h3>
          </div>
          <span className="text-xs text-cream-200">Session: {currentSession?.name}</span>
        </div>

        <div className="p-0 overflow-x-auto">
          {(reportType === 'class_results' || reportType === 'merit_list') && (
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs uppercase font-bold text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3 text-center">Rank</th>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-center">Exam</th>
                  <th className="px-4 py-3 text-center">Attendance</th>
                  <th className="px-4 py-3 text-center">Grand Total</th>
                  <th className="px-4 py-3 text-center">%</th>
                  <th className="px-4 py-3 text-center">Fee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {(reportType === 'merit_list'
                  ? classResults.filter((r) => r.isRankingEligible).sort((a, b) => (a.officialRank ?? 999) - (b.officialRank ?? 999))
                  : classResults
                ).map((r) => (
                  <tr key={r.student.id}>
                    <td className="px-4 py-2.5 text-center font-bold">
                      {r.isRankingEligible ? ordinalSuffix(r.officialRank) : '—'}
                    </td>
                    <td className="px-4 py-2.5">{r.student.rollNumber}</td>
                    <td className="px-4 py-2.5 font-bold">
                      <Link to={`/results/${r.student.id}`} className="hover:text-gold-600">{r.student.fullName}</Link>
                    </td>
                    <td className="px-4 py-2.5 text-center">{r.exam.examObtained}/{r.exam.examMaxMarks}</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(r.attendance.attendanceMarks)}</td>
                    <td className="px-4 py-2.5 text-center font-extrabold">{formatNumber(r.grandTotal)}/{r.grandMaxMarks}</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(r.percentage)}%</td>
                    <td className="px-4 py-2.5 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportType === 'ineligible' && (
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs uppercase font-bold text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3 text-center">Grand Total</th>
                  <th className="px-4 py-3 text-end">Dues</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {allResults.filter((r) => !r.isRankingEligible).map((r) => (
                  <tr key={r.student.id}>
                    <td className="px-4 py-2.5 font-bold">{r.student.fullName}</td>
                    <td className="px-4 py-2.5">{r.className}</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(r.grandTotal)}/{r.grandMaxMarks}</td>
                    <td className="px-4 py-2.5 text-end font-bold text-red-600">{formatCurrency(r.fee.outstandingFee)}</td>
                    <td className="px-4 py-2.5 text-xs text-red-700">{r.ineligibilityReason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportType === 'attendance_4m' && (
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs uppercase font-bold text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3 text-center">Working Days</th>
                  <th className="px-4 py-3 text-center">Present Days</th>
                  <th className="px-4 py-3 text-center">Absent Days</th>
                  <th className="px-4 py-3 text-center">%</th>
                  <th className="px-4 py-3 text-center">Marks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {classResults.map((r) => (
                  <tr key={r.student.id}>
                    <td className="px-4 py-2.5">{r.student.rollNumber}</td>
                    <td className="px-4 py-2.5 font-bold">{r.student.fullName}</td>
                    <td className="px-4 py-2.5 text-center">{formatCompactMark(r.attendance.totalWorkingDays)}</td>
                    <td className="px-4 py-2.5 text-center font-bold">{formatCompactMark(r.attendance.totalPresentDays)}</td>
                    <td className="px-4 py-2.5 text-center text-red-600">{formatCompactMark(r.attendance.totalAbsentDays)}</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(r.attendance.attendancePercentage)}%</td>
                    <td className="px-4 py-2.5 text-center font-extrabold">{formatNumber(r.attendance.attendanceMarks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {(reportType === 'fee_collection' || reportType === 'outstanding_fees') && (
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs uppercase font-bold text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3 text-end">Applicable</th>
                  <th className="px-4 py-3 text-end">Paid</th>
                  <th className="px-4 py-3 text-end">Waived</th>
                  <th className="px-4 py-3 text-end">Outstanding</th>
                  <th className="px-4 py-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {(reportType === 'outstanding_fees'
                  ? allResults.filter((r) => r.fee.outstandingFee > 0)
                  : allResults
                ).map((r) => (
                  <tr key={r.student.id}>
                    <td className="px-4 py-2.5 font-bold">{r.student.fullName}</td>
                    <td className="px-4 py-2.5">{r.className}</td>
                    <td className="px-4 py-2.5 text-end">{formatCurrency(r.fee.totalApplicableFee)}</td>
                    <td className="px-4 py-2.5 text-end text-emerald-700 font-semibold">{formatCurrency(r.fee.totalPaid)}</td>
                    <td className="px-4 py-2.5 text-end text-gold-700">{formatCurrency(r.fee.totalWaived)}</td>
                    <td className="px-4 py-2.5 text-end font-bold text-red-600">{formatCurrency(r.fee.outstandingFee)}</td>
                    <td className="px-4 py-2.5 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {reportType === 'payment_history' && (
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs uppercase font-bold text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3">Receipt No</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-end">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {sessionPayments.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-navy-400">No payments recorded in this session yet.</td></tr>
                ) : (
                  sessionPayments.map((p) => {
                    const st = db.students.find((s) => s.id === p.studentId);
                    return (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono text-xs">{p.receiptNumber}</td>
                        <td className="px-4 py-2.5">{formatDate(p.paymentDate)}</td>
                        <td className="px-4 py-2.5 font-bold">
                          {st?.fullName || '—'}
                          {st && isArchivedStudent(st) && (
                            <span className="ms-1.5 inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              Archived
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 uppercase text-xs">{p.paymentMethod.replace('_', ' ')}</td>
                        <td className="px-4 py-2.5"><Badge variant={p.entryType === 'payment' ? 'green' : 'red'}>{p.entryType}</Badge></td>
                        <td className={`px-4 py-2.5 text-end font-bold ${p.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                          {formatCurrency(p.amount)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}

          {reportType === 'class_performance' && (
            <table className="w-full text-sm">
              <thead className="bg-cream-100 text-xs uppercase font-bold text-navy-700 border-b border-cream-200">
                <tr>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-4 py-3 text-center">Students</th>
                  <th className="px-4 py-3 text-center">Avg Attendance %</th>
                  <th className="px-4 py-3 text-center">Avg Exam %</th>
                  <th className="px-4 py-3 text-center">Avg Grand %</th>
                  <th className="px-4 py-3 text-center">Eligible</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {activeClasses.map((cls) => {
                  const res = getClassResults(cls.id);
                  const avgAtt = res.length ? res.reduce((s, r) => s + r.attendance.attendancePercentage, 0) / res.length : 0;
                  const avgExam = res.length ? res.reduce((s, r) => s + r.exam.examPercentage, 0) / res.length : 0;
                  const avgGrand = res.length ? res.reduce((s, r) => s + r.percentage, 0) / res.length : 0;
                  return (
                    <tr key={cls.id}>
                      <td className="px-4 py-2.5 font-bold">{cls.name}</td>
                      <td className="px-4 py-2.5 text-center">{res.length}</td>
                      <td className="px-4 py-2.5 text-center">{formatNumber(avgAtt, 1)}%</td>
                      <td className="px-4 py-2.5 text-center">{formatNumber(avgExam, 1)}%</td>
                      <td className="px-4 py-2.5 text-center font-extrabold">{formatNumber(avgGrand, 1)}%</td>
                      <td className="px-4 py-2.5 text-center">{res.filter((r) => r.isRankingEligible).length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
