import React, { useMemo } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Award, Download, Printer, Wallet } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Badge } from '@/components/ui/Badge';
import { downloadStudentResultPdf } from '@/lib/pdfExport';
import {
  applySavedExamResultsToClassResults,
  formatExamBasisLabel,
  resolveScopedResultRowBadge,
} from '@/lib/maktabModel';
import { getFeeDotMeta, getStudentInitials, resolveStudentMaktab } from '@/lib/studentDirectory';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { cn, formatDate, formatNumber, ordinalSuffix } from '@/lib/utils';

export const StudentResultPage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { db, currentSession, activeMaktab, assignedMaktabId, getClassResults } = usePortal();
  const { isRtl, t, tTerm } = useLanguage();

  const student = db.students.find((s) => s.id === studentId);
  const requestedExamId = searchParams.get('examId') || '';
  const requestedExam = useMemo(() => {
    if (!student || !requestedExamId) return undefined;
    return (db.examResults ?? []).find((er) => er.id === requestedExamId && er.studentId === student.id);
  }, [db.examResults, requestedExamId, student]);

  const targetClassId = requestedExam?.classId || student?.classId || '';
  const targetSessionId = requestedExam?.sessionId || student?.sessionId || '';
  const isHistoricalExam = Boolean(
    student &&
      requestedExam &&
      (requestedExam.classId !== student.classId || requestedExam.sessionId !== student.sessionId)
  );
  const fromHistory = searchParams.get('from') === 'history' || isHistoricalExam;

  const session = db.sessions.find((s) => s.id === targetSessionId) ?? currentSession;

  const studentExams = useMemo(() => {
    if (!student || !session) return [];
    return (db.examResults ?? [])
      .filter(
        (er) =>
          er.studentId === student.id &&
          er.sessionId === session.id &&
          (!er.classId || !targetClassId || er.classId === targetClassId)
      )
      .sort((a, b) => {
        const byDate = b.examDate.localeCompare(a.examDate);
        if (byDate !== 0) return byDate;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [db.examResults, student, session, targetClassId]);

  const activeExamId = useMemo(() => {
    if (requestedExam) return requestedExam.id;
    if (!studentExams.length) return '';
    return studentExams[0].id;
  }, [requestedExam, studentExams]);

  const classResults = useMemo(() => {
    if (!student || !session) return [];
    if (!isHistoricalExam) {
      const base = getClassResults(student.classId, student.sessionId);
      if (!activeExamId) return base;
      return applySavedExamResultsToClassResults({
        baseResults: base,
        examResults: db.examResults ?? [],
        session,
        settings: db.settings,
        preferredExamIdByStudent: { [student.id]: activeExamId },
      });
    }

    const histClass = db.classes.find((c) => c.id === targetClassId);
    const histEntry = (db.classHistory ?? []).find(
      (h) =>
        h.studentId === student.id &&
        h.fromClassId === targetClassId &&
        h.sessionId === targetSessionId
    );
    const histStudent = {
      ...student,
      classId: targetClassId,
      sessionId: targetSessionId,
      rollNumber: histEntry?.previousRollNumber || student.rollNumber,
    };
    const fallbackClassName =
      requestedExam?.classNameSnapshot || histEntry?.fromClassName || histClass?.name || 'Previous Class';
    const currentBase = getClassResults(student.classId, student.sessionId).find(
      (r) => r.student.id === student.id
    );
    const syntheticBase = {
      student: histStudent,
      className: fallbackClassName,
      attendance: currentBase?.attendance ?? {
        totalWorkingDays: 0,
        totalPresentDays: 0,
        totalAbsentDays: 0,
        attendancePercentage: 0,
        attendanceMarks: 0,
        attendanceMaxMarks: 100,
        enteredPeriodsCount: 0,
        totalPeriodsCount: 0,
        hasMissingEntries: true,
        breakdown: [],
      },
      exam: {
        examObtained: 0,
        examMaxMarks: 200,
        configuredExamMaxMarks: 200,
        examPercentage: 0,
        hasMaxMarksMismatch: false,
        enteredSubjectsCount: 0,
        totalSubjectsCount: 0,
        hasMissingMarks: true,
        breakdown: [],
      },
      fee: currentBase?.fee ?? {
        totalApplicableFee: 0,
        totalPaid: 0,
        totalWaived: 0,
        outstandingFee: 0,
        status: 'CLEARED' as const,
        paymentCount: 0,
      },
      grandTotal: 0,
      grandMaxMarks: 300,
      percentage: 0,
      grade: 'F',
      gradeRemarks: '',
      isComplete: false,
      isPass: false,
      isRankingEligible: false,
      ineligibilityReason: null,
      officialRank: null,
    };
    return applySavedExamResultsToClassResults({
      baseResults: [syntheticBase],
      examResults: db.examResults ?? [],
      session,
      settings: db.settings,
      preferredExamIdByStudent: { [student.id]: activeExamId },
    });
  }, [
    student,
    session,
    isHistoricalExam,
    getClassResults,
    activeExamId,
    db.examResults,
    db.settings,
    db.classes,
    db.classHistory,
    targetClassId,
    targetSessionId,
    requestedExam,
  ]);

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
  const quranRows = result.exam.breakdown.filter((b) => b.groupId === 'quran');
  const hasMultipleQuranRows = quranRows.length > 1;
  const quranSubtotalMax = quranRows.reduce((s, r) => s + r.maxMarks, 0);
  const quranSubtotalObtained = quranRows.reduce((s, r) => s + (r.obtainedMarks ?? 0), 0);
  const quranSubtotalBadge = resolveScopedResultRowBadge({
    rowKind: 'quran_subtotal',
    obtainedMarks: quranSubtotalObtained,
    maxMarks: quranSubtotalMax,
    passingPercentage: session.passingPercentage,
  });
  const attendanceBadge = resolveScopedResultRowBadge({ rowKind: 'attendance' });
  const grandTotalBadge = resolveScopedResultRowBadge({
    rowKind: 'grand_total',
    grade: result.grade,
  });

  const quranSubtotalRemark = savedExam?.subjectRemarks?.quran_subtotal?.trim() || '';
  const attendanceRemark = savedExam?.subjectRemarks?.attendance?.trim() || '';
  const overallRemark = savedExam?.remarks?.trim() || '';

  const studentMaktab = resolveStudentMaktab(
    student,
    db.maktabs ?? [],
    activeMaktab,
    assignedMaktabId
  );
  const maktabTitle = studentMaktab?.name || db.settings.organizationName;
  const feeDot = getFeeDotMeta(result.fee.status);

  const renderStatusPill = (
    badge: ReturnType<typeof resolveScopedResultRowBadge>,
    gradeValue?: string
  ) => {
    if (!badge.showBadge) {
      return <span className="text-xs text-navy-400">—</span>;
    }
    if (badge.statusKey === 'grade') {
      return (
        <Badge variant="gold" className="ltr-num">
          {t('result.grade')} {gradeValue}
        </Badge>
      );
    }
    if (badge.statusKey === 'passed') {
      return <Badge variant="green">{t('result.passed')}</Badge>;
    }
    if (badge.statusKey === 'failed') {
      return <Badge variant="red">{t('result.failed')}</Badge>;
    }
    return <Badge variant="amber">{t('exam.pending')}</Badge>;
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto bg-[#FAF8F3] overflow-x-hidden">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <Link
          to={fromHistory ? `/students/${student.id}?tab=history` : `/results?classId=${targetClassId || student.classId}`}
          className="btn-secondary px-3 py-1.5 text-xs"
        >
          <ArrowLeft className={cn('h-3.5 w-3.5', isRtl && 'rotate-180')} /> {t('common.back')}
        </Link>
        <div className="hidden sm:flex flex-wrap gap-2">
          <Link to={`/fees?studentId=${student.id}`} className="btn-secondary px-3 py-1.5 text-xs">
            <Wallet className="h-3.5 w-3.5" /> {t('nav.fees')}
          </Link>
          <button
            type="button"
            onClick={() => downloadStudentResultPdf(result, session, db.settings)}
            className="btn-gold px-3 py-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" /> {t('common.downloadPdf')}
          </button>
          <button type="button" onClick={() => window.print()} className="btn-primary px-3 py-1.5 text-xs">
            <Printer className="h-3.5 w-3.5" /> {t('common.print')}
          </button>
        </div>
      </div>

      {/* Multi-Exam Selector Bar */}
      {studentExams.length > 1 && (
        <div className="card p-2.5 flex flex-wrap items-center gap-2 no-print">
          <span className="text-xs font-bold uppercase text-navy-500 me-1">{t('exam.basis')}:</span>
          {studentExams.map((ex) => {
            const active = ex.id === activeExamId;
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => setSearchParams({ examId: ex.id })}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition border ${
                  active
                    ? 'bg-[#0F1E36] text-[#C59B27] border-[#0F1E36]'
                    : 'bg-white text-navy-700 border-cream-300 hover:bg-cream-50'
                }`}
              >
                {tTerm(formatExamBasisLabel(ex.examType))} • <span className="ltr-num">{formatDate(ex.examDate)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Printable A4 Result Card */}
      <article className="card overflow-hidden border-2 border-[#0F1E36]/15 bg-white">
        {/* Deep Navy & Gold Masthead */}
        <div className="bg-[#0F1E36] text-white px-5 sm:px-8 py-5 border-b-4 border-[#C59B27] text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#C59B27]">
            {t('app.umbrella')}
          </p>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cream-200/85 mt-0.5">
            {t('result.officialCardTitle')}
          </p>
          <h1 className="mt-1 text-xl sm:text-2xl font-extrabold tracking-tight">
            {maktabTitle}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-cream-200/90">
            {t('app.session')}: <strong className="ltr-num">{session.name}</strong>
          </p>
          {savedExam && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 text-xs">
              <span className="rounded-lg bg-navy-800 border border-[#C59B27]/40 px-2.5 py-0.5 font-bold text-[#C59B27]">
                {tTerm(formatExamBasisLabel(savedExam.examType))}
              </span>
              <span className="rounded-lg bg-navy-800/80 px-2.5 py-0.5 text-cream-100 ltr-num">
                {formatDate(savedExam.examDate)}
              </span>
              {(savedExam.periodFromDate || savedExam.periodTillDate) && (
                <span className="rounded-lg bg-navy-800/80 px-2.5 py-0.5 text-cream-100 ltr-num">
                  {savedExam.periodFromDate ? formatDate(savedExam.periodFromDate) : '—'} →{' '}
                  {savedExam.periodTillDate ? formatDate(savedExam.periodTillDate) : '—'}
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
                {t(`exam.${savedExam.examStatus}` as 'exam.published' | 'exam.draft' | 'exam.pending')}
              </Badge>
            </div>
          )}
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {/* Compact Student Identity Card */}
          <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 rounded-xl border border-cream-300 bg-[#FAF8F3] p-4">
            <div className="h-24 w-20 sm:h-28 sm:w-24 shrink-0 rounded-xl border-2 border-[#C59B27]/70 bg-white overflow-hidden flex items-center justify-center mx-auto sm:mx-0">
              {student.photoDataUrl ? (
                <img
                  src={student.photoDataUrl}
                  alt={student.fullName}
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-xl font-extrabold text-navy-400 ltr-num">
                  {getStudentInitials(student.fullName)}
                </span>
              )}
            </div>

            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs sm:text-sm">
              <div>
                <span className="text-[11px] font-semibold uppercase text-navy-400 block">{t('result.studentName')}</span>
                <span className="font-extrabold text-[#0F1E36] text-sm sm:text-base">{student.fullName}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase text-navy-400 block">{t('result.fatherName')}</span>
                <span className="font-bold text-navy-800">{student.fatherName}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase text-navy-400 block">{t('dir.colClass')}</span>
                <span className="font-bold text-navy-800">{result.className}</span>
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase text-navy-400 block">{t('dir.colRollId')}</span>
                <span className="font-bold text-navy-800 ltr-num">
                  #{student.rollNumber} • <span className="font-mono text-xs">{student.studentCode}</span>
                </span>
              </div>
              <div className={savedExam?.deeniyaatSyllabusCovered ? '' : 'sm:col-span-2'}>
                <span className="text-[11px] font-semibold uppercase text-navy-400 block">{t('result.quranMemorised')}</span>
                <span className="font-semibold text-navy-800">
                  {savedExam?.quranSyllabusCovered || student.quranProgress || '—'}
                </span>
              </div>
              {savedExam?.deeniyaatSyllabusCovered && (
                <div>
                  <span className="text-[11px] font-semibold uppercase text-navy-400 block">{t('exam.deeniyaatSyllabus')}</span>
                  <span className="font-semibold text-navy-800">{savedExam.deeniyaatSyllabusCovered}</span>
                </div>
              )}
            </div>
          </div>

          {/* Soft-Rose Eligibility Alert Banner */}
          {!result.isRankingEligible && result.ineligibilityReason && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
              <AlertCircle
                className={`h-5 w-5 shrink-0 mt-0.5 ${
                  isDraftOrPending && !feeWithheld ? 'text-rose-500' : 'text-rose-600'
                }`}
              />
              <div className="text-xs sm:text-sm">
                <p className="font-bold">{result.ineligibilityReason}</p>
                <p className="text-xs mt-0.5 text-rose-700">{t('result.rankWithheldNote')}</p>
              </div>
            </div>
          )}

          {/* Slim Attendance Summary Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cream-300 bg-[#FAF8F3] px-4 py-2.5 text-xs">
            <span className="font-extrabold uppercase tracking-wide text-[#0F1E36]">
              {t('result.totalAttendance')}
            </span>
            <div className="flex flex-wrap items-center gap-3 text-navy-700 font-semibold ltr-num">
              <span>
                {t('exam.workingDays')}: <strong>{result.attendance.totalWorkingDays}</strong>
              </span>
              <span>·</span>
              <span>
                {t('exam.presentDays')}: <strong className="text-emerald-700">{result.attendance.totalPresentDays}</strong>
              </span>
              <span>·</span>
              <span>
                {t('exam.absentDays')}: <strong className="text-red-600">{result.attendance.totalAbsentDays}</strong>
              </span>
              <span>·</span>
              <span className="rounded-lg bg-white border border-cream-300 px-2 py-0.5 font-extrabold text-[#0F1E36]">
                {formatNumber(result.attendance.attendanceMarks)} / {result.attendance.attendanceMaxMarks}
              </span>
            </div>
          </div>

          {/* Editorial Marks Table (Desktop) + Stacked Mobile Marks */}
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold uppercase tracking-wide text-[#0F1E36] mb-2">
              {t('result.marksTableTitle')}
            </h3>

            {/* Mobile Stacked Marks */}
            <div className="md:hidden rounded-xl border border-cream-300 bg-white divide-y divide-cream-200 overflow-hidden">
              {result.exam.breakdown.map((sub, idx) => {
                const isQuran = sub.groupId === 'quran';
                const rowKind = isQuran
                  ? hasMultipleQuranRows
                    ? 'quran_component'
                    : 'quran_subtotal'
                  : sub.groupId === 'deeniyaat' || sub.subjectName.toLowerCase().includes('deeniyaat')
                    ? 'deeniyaat'
                    : 'other_subject';
                const badge = resolveScopedResultRowBadge({
                  rowKind,
                  obtainedMarks: sub.obtainedMarks,
                  maxMarks: sub.maxMarks,
                  passingPercentage: session.passingPercentage,
                });
                const rowPct =
                  sub.maxMarks > 0 && sub.obtainedMarks !== null
                    ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100, 1)}%`
                    : '—';
                const isLastQuranRow =
                  hasMultipleQuranRows &&
                  isQuran &&
                  result.exam.breakdown[idx + 1]?.groupId !== 'quran';

                return (
                  <React.Fragment key={sub.subjectId}>
                    <div className="p-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F1E36]">{tTerm(sub.subjectName)}</p>
                        {sub.remarks && (
                          <p className="text-[11px] text-navy-500 mt-0.5 break-words">{sub.remarks}</p>
                        )}
                      </div>
                      <div className="text-end shrink-0 space-y-1">
                        <p className="text-xs font-extrabold text-[#0F1E36] ltr-num">
                          {sub.isAbsent ? 'AB' : sub.obtainedMarks !== null ? sub.obtainedMarks : '—'} / {sub.maxMarks}{' '}
                          <span className="font-normal text-navy-500">({rowPct})</span>
                        </p>
                        {badge.showBadge && <div>{renderStatusPill(badge)}</div>}
                      </div>
                    </div>
                    {isLastQuranRow && (
                      <div className="p-3 bg-emerald-50/70 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#0F1E36]">{t('exam.quranSubtotal')}</p>
                          {quranSubtotalRemark && (
                            <p className="text-[11px] text-emerald-800/80 mt-0.5 break-words">{quranSubtotalRemark}</p>
                          )}
                        </div>
                        <div className="text-end shrink-0 space-y-1">
                          <p className="text-xs font-extrabold text-[#0F1E36] ltr-num">
                            {formatNumber(quranSubtotalObtained)} / {quranSubtotalMax}{' '}
                            <span className="font-normal text-navy-600">
                              ({quranSubtotalMax > 0 ? `${formatNumber((quranSubtotalObtained / quranSubtotalMax) * 100, 1)}%` : '—'})
                            </span>
                          </p>
                          <div>{renderStatusPill(quranSubtotalBadge)}</div>
                        </div>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}

              {/* Attendance Row (Mobile) */}
              <div className="p-3 bg-cream-50/60 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F1E36]">{t('exam.attendance')}</p>
                  {attendanceRemark && (
                    <p className="text-[11px] text-navy-500 mt-0.5 break-words">{attendanceRemark}</p>
                  )}
                </div>
                <p className="text-xs font-bold text-[#0F1E36] ltr-num shrink-0">
                  {formatNumber(result.attendance.attendanceMarks)} / {result.attendance.attendanceMaxMarks}{' '}
                  <span className="font-normal text-navy-500">({formatNumber(result.attendance.attendancePercentage, 1)}%)</span>
                </p>
              </div>

              {/* Grand Total Footer Row (Mobile) */}
              <div className="p-3 bg-[#0F1E36] text-white flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#C59B27]">{t('exam.grandTotal')}</p>
                  {(overallRemark || result.gradeRemarks) && (
                    <p className="text-[11px] text-cream-200/85 mt-0.5 break-words">
                      {overallRemark || result.gradeRemarks}
                    </p>
                  )}
                </div>
                <div className="text-end shrink-0 space-y-1">
                  <p className="text-xs font-extrabold text-[#C59B27] ltr-num">
                    {formatNumber(result.grandTotal)} / {result.grandMaxMarks} ({formatNumber(result.percentage)}%)
                  </p>
                  <div>{renderStatusPill(grandTotalBadge, result.grade)}</div>
                </div>
              </div>
            </div>

            {/* Desktop Editorial Table */}
            <div className="hidden md:block overflow-x-auto rounded-xl border border-cream-300">
              <table className="w-full text-sm">
                <thead className="bg-[#0F1E36] text-cream-100 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-2.5 text-start">{t('result.colSubject')}</th>
                    <th className="px-3 py-2.5 text-center">{t('result.colMarks')}</th>
                    <th className="px-3 py-2.5 text-center">{t('result.colPct')}</th>
                    <th className="px-3 py-2.5 text-center">{t('result.colStatus')}</th>
                    <th className="px-4 py-2.5 text-start">{t('result.colRemarks')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {result.exam.breakdown.map((sub, idx) => {
                    const isQuran = sub.groupId === 'quran';
                    const rowKind = isQuran
                      ? hasMultipleQuranRows
                        ? 'quran_component'
                        : 'quran_subtotal'
                      : sub.groupId === 'deeniyaat' || sub.subjectName.toLowerCase().includes('deeniyaat')
                        ? 'deeniyaat'
                        : 'other_subject';
                    const badge = resolveScopedResultRowBadge({
                      rowKind,
                      obtainedMarks: sub.obtainedMarks,
                      maxMarks: sub.maxMarks,
                      passingPercentage: session.passingPercentage,
                    });
                    const rowPct =
                      sub.maxMarks > 0 && sub.obtainedMarks !== null
                        ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100)}%`
                        : '—';
                    const isLastQuranRow =
                      hasMultipleQuranRows &&
                      isQuran &&
                      result.exam.breakdown[idx + 1]?.groupId !== 'quran';

                    return (
                      <React.Fragment key={sub.subjectId}>
                        <tr>
                          <td className="px-4 py-2.5 font-semibold text-[#0F1E36]">{tTerm(sub.subjectName)}</td>
                          <td className="px-3 py-2.5 text-center font-bold ltr-num">
                            {sub.isAbsent ? 'AB' : sub.obtainedMarks !== null ? sub.obtainedMarks : '—'} / {sub.maxMarks}
                          </td>
                          <td className="px-3 py-2.5 text-center text-navy-700 ltr-num">{rowPct}</td>
                          <td className="px-3 py-2.5 text-center">{renderStatusPill(badge)}</td>
                          <td className="px-4 py-2.5 text-xs text-navy-600">{sub.remarks || '—'}</td>
                        </tr>
                        {isLastQuranRow && (
                          <tr className="bg-emerald-50/75 font-bold text-[#0F1E36]">
                            <td className="px-4 py-2.5">{t('exam.quranSubtotal')}</td>
                            <td className="px-3 py-2.5 text-center ltr-num">
                              {formatNumber(quranSubtotalObtained)} / {quranSubtotalMax}
                            </td>
                            <td className="px-3 py-2.5 text-center ltr-num">
                              {quranSubtotalMax > 0
                                ? `${formatNumber((quranSubtotalObtained / quranSubtotalMax) * 100)}%`
                                : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center">{renderStatusPill(quranSubtotalBadge)}</td>
                            <td className="px-4 py-2.5 text-xs text-emerald-900 font-medium">
                              {quranSubtotalRemark || '—'}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                  <tr className="bg-cream-50 font-semibold text-[#0F1E36]">
                    <td className="px-4 py-2.5">{t('exam.attendance')}</td>
                    <td className="px-3 py-2.5 text-center ltr-num">
                      {formatNumber(result.attendance.attendanceMarks)} / {result.attendance.attendanceMaxMarks}
                    </td>
                    <td className="px-3 py-2.5 text-center ltr-num">
                      {formatNumber(result.attendance.attendancePercentage)}%
                    </td>
                    <td className="px-3 py-2.5 text-center">{renderStatusPill(attendanceBadge)}</td>
                    <td className="px-4 py-2.5 text-xs text-navy-600">{attendanceRemark || '—'}</td>
                  </tr>
                  <tr className="bg-[#0F1E36] text-white font-extrabold">
                    <td className="px-4 py-3">{t('exam.grandTotal')}</td>
                    <td className="px-3 py-3 text-center text-[#C59B27] ltr-num">
                      {formatNumber(result.grandTotal)} / {result.grandMaxMarks}
                    </td>
                    <td className="px-3 py-3 text-center text-[#C59B27] ltr-num">
                      {formatNumber(result.percentage)}%
                    </td>
                    <td className="px-3 py-3 text-center">
                      {renderStatusPill(grandTotalBadge, result.grade)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-cream-200/90">
                      {overallRemark || result.gradeRemarks || '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* 6 Compact Summary Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">{t('exam.grandTotal')}</p>
              <p className="mt-1 text-sm sm:text-base font-extrabold text-[#0F1E36] ltr-num">
                {formatNumber(result.grandTotal)} / {result.grandMaxMarks}
              </p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">{t('result.percentage')}</p>
              <p className="mt-1 text-sm sm:text-base font-extrabold text-[#0F1E36] ltr-num">{formatNumber(result.percentage)}%</p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">{t('result.grade')}</p>
              <p className="mt-1 text-sm sm:text-base font-extrabold text-[#0F1E36] ltr-num">{result.grade}</p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">{t('result.result')}</p>
              <p className="mt-1">
                {savedExam?.examStatus === 'draft' ? (
                  <Badge variant="gold">{t('exam.draft')}</Badge>
                ) : savedExam?.examStatus === 'pending' ? (
                  <Badge variant="amber">{t('exam.pending')}</Badge>
                ) : !result.isComplete ? (
                  <Badge variant="amber">Incomplete</Badge>
                ) : result.isPass ? (
                  <Badge variant="green">{t('result.passed')}</Badge>
                ) : (
                  <Badge variant="red">{t('result.failed')}</Badge>
                )}
              </p>
            </div>
            <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-500">{t('profile.feeStatus')}</p>
              <div className="mt-1.5 inline-flex items-center justify-center gap-1.5 text-xs font-extrabold">
                <span className={cn('h-2.5 w-2.5 rounded-full shrink-0', feeDot.dotClass)} />
                <span className={feeDot.textClass}>
                  {t(`fee.${feeDot.labelKey}` as 'fee.paid' | 'fee.due' | 'fee.unknown')}
                </span>
              </div>
            </div>
            <div className="rounded-xl border border-[#C59B27]/50 bg-gold-50 p-2.5 text-center">
              <p className="text-[10px] font-bold uppercase text-gold-800">{t('result.officialRank')}</p>
              <p className="mt-1 text-sm sm:text-base font-extrabold text-[#0F1E36] flex items-center justify-center gap-1 ltr-num">
                {result.isRankingEligible ? (
                  <>
                    <Award className="h-4 w-4 text-[#C59B27]" />
                    {ordinalSuffix(result.officialRank)}
                  </>
                ) : (
                  <span className="text-xs text-rose-700">{t('result.withheld')}</span>
                )}
              </p>
            </div>
          </div>

          {/* 3 Clean Signature Lines */}
          <div className="grid grid-cols-3 gap-4 sm:gap-6 pt-10 text-center text-xs font-semibold text-navy-600">
            <div className="border-t border-navy-400 pt-2">{t('result.sigTeacher')}</div>
            <div className="border-t border-navy-400 pt-2">{t('result.sigController')}</div>
            <div className="border-t border-navy-400 pt-2">{t('result.sigHead')}</div>
          </div>

          {/* Mobile Bottom Action Buttons */}
          <div className="sm:hidden grid grid-cols-2 gap-2.5 pt-2 no-print">
            <button type="button" onClick={() => window.print()} className="btn-primary py-2 text-xs">
              <Printer className="h-4 w-4" /> {t('common.print')}
            </button>
            <button
              type="button"
              onClick={() => downloadStudentResultPdf(result, session, db.settings)}
              className="btn-gold py-2 text-xs"
            >
              <Download className="h-4 w-4" /> {t('common.downloadPdf')}
            </button>
          </div>
        </div>
      </article>
    </div>
  );
};
