import React, { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Award, Download, Printer, Wallet } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { downloadStudentResultPdf } from '@/lib/pdfExport';
import {
  applySavedExamResultsToClassResults,
  formatExamBasisLabel,
  getMonthDateBounds,
} from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatDate, formatNumber, ordinalSuffix } from '@/lib/utils';

export const StudentResultPage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { db, currentSession, getClassResults } = usePortal();

  const student = db.students.find((s) => s.id === studentId);
  const session = student ? db.sessions.find((s) => s.id === student.sessionId) ?? currentSession : currentSession;

  const studentExams = useMemo(() => {
    if (!student || !session) return [];
    return (db.examResults ?? [])
      .filter((er) => er.studentId === student.id && er.sessionId === session.id)
      .sort((a, b) => {
        const byDate = b.examDate.localeCompare(a.examDate);
        if (byDate !== 0) return byDate;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [db.examResults, student, session]);

  const requestedExamId = searchParams.get('examId') || '';
  const activeExamId = useMemo(() => {
    if (!studentExams.length) return '';
    return studentExams.some((er) => er.id === requestedExamId) ? requestedExamId : studentExams[0].id;
  }, [studentExams, requestedExamId]);

  const classResults = useMemo(() => {
    if (!student || !session) return [];
    const base = getClassResults(student.classId, student.sessionId);
    if (!activeExamId) return base;
    return applySavedExamResultsToClassResults({
      baseResults: base,
      examResults: db.examResults ?? [],
      session,
      settings: db.settings,
      preferredExamIdByStudent: { [student.id]: activeExamId },
    });
  }, [student, session, getClassResults, activeExamId, db.examResults, db.settings]);

  if (!student) {
    return (
      <div className="card p-8 text-center">
        <p className="text-lg font-bold text-navy-900">Student record not found</p>
        <Link to="/results" className="btn-primary mt-4 inline-flex">
          <ArrowLeft className="h-4 w-4" /> Back to Results
        </Link>
      </div>
    );
  }

  const result = classResults.find((r) => r.student.id === student.id);

  if (!result || !session) {
    return (
      <div className="card p-8 text-center">
        <p className="text-lg font-bold text-navy-900">Result data unavailable</p>
        <Link to="/results" className="btn-primary mt-4 inline-flex">
          <ArrowLeft className="h-4 w-4" /> Back to Results
        </Link>
      </div>
    );
  }

  const savedExam = result.savedExam;
  const isDraftOrPending = savedExam && (savedExam.examStatus === 'draft' || savedExam.examStatus === 'pending');
  const feeWithheld = result.fee.status !== 'CLEARED' && result.fee.status !== 'WAIVED';
  const hasMonthlySavedAtt = Boolean(savedExam?.attendanceMonths && savedExam.attendanceMonths.length > 0);
  const quranRows = result.exam.breakdown.filter((b) => b.groupId === 'quran');
  const hasMultipleQuranRows = quranRows.length > 1;
  const quranSubtotalMax = quranRows.reduce((s, r) => s + r.maxMarks, 0);
  const quranSubtotalObtained = quranRows.reduce((s, r) => s + (r.obtainedMarks ?? 0), 0);

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <Link to={`/results?classId=${student.classId}`} className="btn-secondary">
          <ArrowLeft className="h-4 w-4" /> Return to Class
        </Link>
        <div className="flex flex-wrap gap-2">
          <Link to={`/fees?studentId=${student.id}`} className="btn-secondary">
            <Wallet className="h-4 w-4" /> View Fee History
          </Link>
          <button
            onClick={() => downloadStudentResultPdf(result, session, db.settings)}
            className="btn-gold"
          >
            <Download className="h-4 w-4" /> Download PDF
          </button>
          <button onClick={() => window.print()} className="btn-primary">
            <Printer className="h-4 w-4" /> Print Result
          </button>
        </div>
      </div>

      {/* Multi-Exam Selector Bar (hidden in print) */}
      {studentExams.length > 1 && (
        <div className="card p-3 flex flex-wrap items-center gap-2 no-print">
          <span className="text-xs font-bold uppercase text-navy-500 mr-1">Select Exam:</span>
          {studentExams.map((ex) => {
            const active = ex.id === activeExamId;
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => setSearchParams({ examId: ex.id })}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition border ${
                  active
                    ? 'bg-navy-800 text-gold-300 border-navy-800'
                    : 'bg-white text-navy-700 border-cream-300 hover:bg-cream-50'
                }`}
              >
                {formatExamBasisLabel(ex.examType)} • {formatDate(ex.examDate)}{' '}
                <span className="opacity-75 uppercase">({ex.examStatus})</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Printable A4 Result Card */}
      <article className="card overflow-hidden border-2 border-navy-800/15 bg-white">
        {/* Institutional Banner */}
        <div className="bg-navy-900 text-white px-6 sm:px-8 py-6 border-b-4 border-gold-500 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-gold-300">
            {UMBRELLA_NAME}
          </p>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-cream-200/80 mt-0.5">
            Official Academic Result Card
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold tracking-tight">
            {db.settings.organizationName}
          </h1>
          <p className="mt-1 text-sm text-cream-200/90">
            {db.settings.appName} • Academic Session: <strong>{session.name}</strong>
          </p>
          {savedExam && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="rounded-lg bg-navy-800 border border-gold-500/40 px-2.5 py-1 font-bold text-gold-300">
                {formatExamBasisLabel(savedExam.examType)}
              </span>
              <span className="rounded-lg bg-navy-800/80 px-2.5 py-1 text-cream-100">
                Exam Date: <strong>{formatDate(savedExam.examDate)}</strong>
              </span>
              {(savedExam.periodFromDate || savedExam.periodTillDate) && (
                <span className="rounded-lg bg-navy-800/80 px-2.5 py-1 text-cream-100">
                  Period:{' '}
                  <strong>
                    {savedExam.periodFromDate ? formatDate(savedExam.periodFromDate) : '—'} →{' '}
                    {savedExam.periodTillDate ? formatDate(savedExam.periodTillDate) : '—'}
                  </strong>
                </span>
              )}
              <Badge
                variant={
                  savedExam.examStatus === 'published'
                    ? 'green'
                    : savedExam.examStatus === 'draft'
                      ? 'gold'
                      : 'amber'
                }
              >
                {savedExam.examStatus.toUpperCase()}
              </Badge>
            </div>
          )}
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          {/* Student Profile & Photo */}
          <div className="flex flex-col sm:flex-row gap-6 rounded-2xl border border-cream-300 bg-cream-50/80 p-5">
            <div className="h-32 w-28 shrink-0 rounded-xl border-2 border-gold-400/70 bg-white overflow-hidden flex items-center justify-center mx-auto sm:mx-0">
              {student.photoDataUrl ? (
                <img
                  src={student.photoDataUrl}
                  alt={student.fullName}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-2xl font-extrabold text-navy-300">
                  {student.fullName.slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm">
              <div>
                <span className="text-xs font-semibold uppercase text-navy-400 block">Student Name</span>
                <span className="font-extrabold text-navy-900 text-base">{student.fullName}</span>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase text-navy-400 block">Father's Name</span>
                <span className="font-bold text-navy-800">{student.fatherName}</span>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase text-navy-400 block">Class</span>
                <span className="font-bold text-navy-800">{result.className}</span>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase text-navy-400 block">Roll Number / ID</span>
                <span className="font-bold text-navy-800">
                  Roll #{student.rollNumber} • <span className="font-mono text-xs">{student.studentCode}</span>
                </span>
              </div>
              <div className={savedExam?.deeniyaatSyllabusCovered ? '' : 'sm:col-span-2'}>
                <span className="text-xs font-semibold uppercase text-navy-400 block">Quran Memorised / Studied</span>
                <span className="font-semibold text-navy-800">
                  {savedExam?.quranSyllabusCovered || student.quranProgress || '—'}
                </span>
              </div>
              {savedExam?.deeniyaatSyllabusCovered && (
                <div>
                  <span className="text-xs font-semibold uppercase text-navy-400 block">Deeniyaat Syllabus</span>
                  <span className="font-semibold text-navy-800">{savedExam.deeniyaatSyllabusCovered}</span>
                </div>
              )}
            </div>
          </div>

          {/* Eligibility / Draft / Fee Notice */}
          {!result.isRankingEligible && result.ineligibilityReason && (
            <div
              className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${
                isDraftOrPending && !feeWithheld
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              <AlertCircle
                className={`h-5 w-5 shrink-0 mt-0.5 ${
                  isDraftOrPending && !feeWithheld ? 'text-amber-600' : 'text-red-600'
                }`}
              />
              <div className="text-sm">
                <p className="font-bold">{result.ineligibilityReason}</p>
                <p
                  className={`text-xs mt-0.5 ${
                    isDraftOrPending && !feeWithheld ? 'text-amber-800' : 'text-red-700'
                  }`}
                >
                  Actual academic marks, attendance, percentage, and grade are shown below. Official class position is withheld until eligibility criteria are satisfied.
                </p>
              </div>
            </div>
          )}

          {/* Attendance Breakdown */}
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-navy-800 mb-2.5">
              {hasMonthlySavedAtt ? 'Monthly Attendance Summary (Incl. Sundays)' : 'Monthly Attendance Summary'}
            </h3>
            <div className="overflow-x-auto rounded-xl border border-cream-300">
              <table className="w-full text-sm">
                <thead className="bg-navy-800 text-cream-100 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Attendance Period</th>
                    {hasMonthlySavedAtt && <th className="px-4 py-2.5 text-center">Date Range</th>}
                    <th className="px-4 py-2.5 text-center">Working Days</th>
                    <th className="px-4 py-2.5 text-center">Present Days</th>
                    <th className="px-4 py-2.5 text-center">Absent Days</th>
                    {hasMonthlySavedAtt && <th className="px-4 py-2.5 text-center">Month %</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {result.attendance.breakdown.map((p) => {
                    const monthKey = p.year && p.month ? `${p.year}-${String(p.month).padStart(2, '0')}` : '';
                    const bounds = monthKey ? getMonthDateBounds(monthKey) : null;
                    const monthPct =
                      p.workingDays > 0 && p.presentDays !== null
                        ? ((p.presentDays / p.workingDays) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <tr key={p.periodId}>
                        <td className="px-4 py-2 font-medium text-navy-900">{p.label}</td>
                        {hasMonthlySavedAtt && (
                          <td className="px-4 py-2 text-center text-xs text-navy-600">
                            {bounds ? `${formatDate(bounds.fromDate)} → ${formatDate(bounds.tillDate)}` : '—'}
                          </td>
                        )}
                        <td className="px-4 py-2 text-center">{p.workingDays}</td>
                        <td className="px-4 py-2 text-center font-semibold">
                          {p.presentDays !== null ? p.presentDays : 'Missing'}
                        </td>
                        <td className="px-4 py-2 text-center text-red-600">
                          {p.absentDays !== null ? p.absentDays : '—'}
                        </td>
                        {hasMonthlySavedAtt && (
                          <td className="px-4 py-2 text-center font-semibold text-navy-800">{monthPct}%</td>
                        )}
                      </tr>
                    );
                  })}
                  <tr className="bg-cream-100 font-extrabold text-navy-900">
                    <td className="px-4 py-2.5">Total Attendance</td>
                    {hasMonthlySavedAtt && (
                      <td className="px-4 py-2.5 text-center text-xs font-semibold text-navy-600">
                        {savedExam?.attendanceSundaysCount !== null && savedExam?.attendanceSundaysCount !== undefined
                          ? `Incl. ${savedExam.attendanceSundaysCount} Sun`
                          : '—'}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-center">{result.attendance.totalWorkingDays}</td>
                    <td className="px-4 py-2.5 text-center">{result.attendance.totalPresentDays}</td>
                    <td className="px-4 py-2.5 text-center text-red-700">{result.attendance.totalAbsentDays}</td>
                    {hasMonthlySavedAtt && (
                      <td className="px-4 py-2.5 text-center">{formatNumber(result.attendance.attendancePercentage, 1)}%</td>
                    )}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 text-xs text-right font-bold text-navy-700">
              Attendance Marks: {formatNumber(result.attendance.attendanceMarks)} / {result.attendance.attendanceMaxMarks}{' '}
              ({formatNumber(result.attendance.attendancePercentage)}%)
            </p>
          </div>

          {/* Examination Marks */}
          <div>
            <h3 className="text-sm font-extrabold uppercase tracking-wide text-navy-800 mb-2.5">
              Examination Marks
            </h3>
            <div className="overflow-x-auto rounded-xl border border-cream-300">
              <table className="w-full text-sm">
                <thead className="bg-navy-800 text-cream-100 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Subject / Component</th>
                    <th className="px-4 py-2.5 text-center">Obtained Marks</th>
                    <th className="px-4 py-2.5 text-center">Out Of</th>
                    <th className="px-4 py-2.5 text-center">%</th>
                    <th className="px-4 py-2.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {result.exam.breakdown.map((sub, idx) => {
                    const rowPct =
                      sub.maxMarks > 0 && sub.obtainedMarks !== null
                        ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100)}%`
                        : '—';
                    const isLastQuranRow =
                      hasMultipleQuranRows &&
                      sub.groupId === 'quran' &&
                      result.exam.breakdown[idx + 1]?.groupId !== 'quran';

                    return (
                      <React.Fragment key={sub.subjectId}>
                        <tr>
                          <td className="px-4 py-2 font-medium text-navy-900">{sub.subjectName}</td>
                          <td className="px-4 py-2 text-center font-bold">
                            {sub.isAbsent ? 'AB' : sub.obtainedMarks !== null ? sub.obtainedMarks : 'Missing'}
                          </td>
                          <td className="px-4 py-2 text-center">{sub.maxMarks}</td>
                          <td className="px-4 py-2 text-center text-navy-700">{rowPct}</td>
                          <td className="px-4 py-2 text-center text-xs">
                            {sub.isAbsent ? 'Absent' : sub.obtainedMarks === null ? 'Pending' : 'Recorded'}
                          </td>
                        </tr>
                        {isLastQuranRow && (
                          <tr className="bg-cream-50 font-bold text-navy-900">
                            <td className="px-4 py-2">Quran &amp; Qaida Total</td>
                            <td className="px-4 py-2 text-center">{formatNumber(quranSubtotalObtained)}</td>
                            <td className="px-4 py-2 text-center">{quranSubtotalMax}</td>
                            <td className="px-4 py-2 text-center">
                              {quranSubtotalMax > 0
                                ? `${formatNumber((quranSubtotalObtained / quranSubtotalMax) * 100)}%`
                                : '—'}
                            </td>
                            <td className="px-4 py-2 text-center text-xs text-emerald-700">Subtotal</td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  <tr className="bg-cream-100 font-extrabold text-navy-900">
                    <td className="px-4 py-2.5">Examination Total</td>
                    <td className="px-4 py-2.5 text-center">{result.exam.examObtained}</td>
                    <td className="px-4 py-2.5 text-center">{result.exam.examMaxMarks}</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(result.exam.examPercentage)}%</td>
                    <td className="px-4 py-2.5 text-center text-xs">Exam</td>
                  </tr>
                  <tr className="bg-cream-50 font-bold text-navy-900">
                    <td className="px-4 py-2.5">Attendance Marks</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(result.attendance.attendanceMarks)}</td>
                    <td className="px-4 py-2.5 text-center">{result.attendance.attendanceMaxMarks}</td>
                    <td className="px-4 py-2.5 text-center">{formatNumber(result.attendance.attendancePercentage)}%</td>
                    <td className="px-4 py-2.5 text-center text-xs">Attendance</td>
                  </tr>
                  <tr className="bg-navy-900 text-white font-extrabold">
                    <td className="px-4 py-2.5">Grand Total</td>
                    <td className="px-4 py-2.5 text-center text-gold-300">{formatNumber(result.grandTotal)}</td>
                    <td className="px-4 py-2.5 text-center">{result.grandMaxMarks}</td>
                    <td className="px-4 py-2.5 text-center text-gold-300">{formatNumber(result.percentage)}%</td>
                    <td className="px-4 py-2.5 text-center text-xs">Grade {result.grade}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Grand Total Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-cream-300 bg-cream-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">Grand Total</p>
              <p className="mt-1 text-base font-extrabold text-navy-900">
                {formatNumber(result.grandTotal)} / {result.grandMaxMarks}
              </p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-cream-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">Percentage</p>
              <p className="mt-1 text-base font-extrabold text-navy-900">{formatNumber(result.percentage)}%</p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-cream-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">Grade</p>
              <p className="mt-1 text-base font-extrabold text-navy-900">{result.grade}</p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-cream-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">Result</p>
              <p className="mt-1">
                {savedExam?.examStatus === 'draft' ? (
                  <Badge variant="gold">Draft</Badge>
                ) : savedExam?.examStatus === 'pending' ? (
                  <Badge variant="amber">Pending</Badge>
                ) : !result.isComplete ? (
                  <Badge variant="amber">Incomplete</Badge>
                ) : result.isPass ? (
                  <Badge variant="green">PASS</Badge>
                ) : (
                  <Badge variant="red">FAIL</Badge>
                )}
              </p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-cream-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">Fee Status</p>
              <p className="mt-1"><FeeStatusBadge status={result.fee.status} /></p>
            </div>
            <div className="rounded-xl border border-gold-300 bg-gold-50 p-3 text-center">
              <p className="text-[10px] font-bold uppercase text-gold-800">Official Rank</p>
              <p className="mt-1 text-base font-extrabold text-navy-900 flex items-center justify-center gap-1">
                {result.isRankingEligible ? (
                  <>
                    <Award className="h-4 w-4 text-gold-600" />
                    {ordinalSuffix(result.officialRank)}
                  </>
                ) : (
                  <span className="text-xs text-red-700">Withheld</span>
                )}
              </p>
            </div>
          </div>

          {/* Signatures */}
          <div className="grid grid-cols-3 gap-6 pt-12 text-center text-xs font-semibold text-navy-600">
            <div className="border-t border-navy-400 pt-2">Class Teacher</div>
            <div className="border-t border-navy-400 pt-2">Controller of Exams</div>
            <div className="border-t border-navy-400 pt-2">Head of Maktab</div>
          </div>
        </div>
      </article>
    </div>
  );
};
