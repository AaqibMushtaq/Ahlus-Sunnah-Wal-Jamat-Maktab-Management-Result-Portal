import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Badge } from '@/components/ui/Badge';
import { downloadStudentResultPdf } from '@/lib/pdfExport';
import {
  applySavedExamResultsToClassResults,
  computeResultPreviewScale,
  formatExamCardTitle,
  formatRollNoPlain,
  normalizeExamBasis,
  resolveDisplayExamTemplate,
  resolveScopedResultRowBadge,
} from '@/lib/maktabModel';
import { resolveStudentMaktab } from '@/lib/studentDirectory';
import { cn, formatCompactMark, formatDate, formatNumber, ordinalSuffix } from '@/lib/utils';

export const StudentResultPage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { db, currentSession, activeMaktab, assignedMaktabId, getClassResults } = usePortal();
  const { isRtl, t, tTerm } = useLanguage();
  const cardRef = useRef<HTMLElement | null>(null);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [previewScale, setPreviewScale] = useState(1);
  const [scaledBoxHeight, setScaledBoxHeight] = useState<number | null>(null);

  const student = db.students.find((s) => s.id === studentId);
  const requestedExamId = searchParams.get('examId') || '';
  const requestedExam = useMemo(() => {
    if (!student || !requestedExamId) return undefined;
    return (db.examResults ?? []).find(
      (er) => er.id === requestedExamId && er.studentId === student.id
    );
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
      const base = getClassResults(student.classId, student.sessionId ?? undefined);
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
    const currentBase = getClassResults(student.classId, student.sessionId ?? undefined).find(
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

  // Proportionally scale the fixed-width (794px) desktop A4 card preview without flex-shrinking its inner width
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const measureAndScale = () => {
      if (cancelled) return;
      const stageEl = previewStageRef.current;
      const cardEl = cardRef.current;
      if (!stageEl || !cardEl) return;

      if (window.innerWidth < 1024) {
        setPreviewScale(1);
        setScaledBoxHeight(null);
        return;
      }

      const availW = stageEl.clientWidth;
      const availH = stageEl.clientHeight;
      const naturalH = cardEl.scrollHeight;
      if (availW <= 0 || availH <= 0 || naturalH <= 0) return;

      const nextScale = computeResultPreviewScale(availW, availH, naturalH, 820);
      setPreviewScale(nextScale);
      setScaledBoxHeight(nextScale < 0.999 ? Math.ceil(naturalH * nextScale) : null);
    };

    measureAndScale();
    const raf =
      typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(measureAndScale)
        : 0;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(measureAndScale);
    }
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureAndScale) : null;
    if (observer && previewStageRef.current) observer.observe(previewStageRef.current);
    window.addEventListener?.('resize', measureAndScale);

    return () => {
      cancelled = true;
      if (raf && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(raf);
      }
      observer?.disconnect();
      window.removeEventListener?.('resize', measureAndScale);
    };
  }, [activeExamId, studentId, isRtl]);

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
  const displayTpl = resolveDisplayExamTemplate(savedExam, db.examFieldTemplate);
  const isDraftOrPending =
    savedExam && (savedExam.examStatus === 'draft' || savedExam.examStatus === 'pending');

  const quranRows = result.exam.breakdown.filter((b) => b.groupId === 'quran');
  const deeniyaatRows = result.exam.breakdown.filter(
    (b) => b.groupId === 'deeniyaat' || (b.groupId !== 'quran' && b.subjectName.toLowerCase().includes('deen'))
  );
  const otherRows = result.exam.breakdown.filter(
    (b) => !quranRows.includes(b) && !deeniyaatRows.includes(b)
  );
  const hasMultipleQuranRows = quranRows.length > 1;
  const quranSubtotalMax = quranRows.reduce((s, r) => s + r.maxMarks, 0);
  const quranSubtotalObtained = quranRows.reduce((s, r) => s + (r.obtainedMarks ?? 0), 0);
  const deeniyaatSubtotalMax = deeniyaatRows.reduce((s, r) => s + r.maxMarks, 0);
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
  const quranStudiedText = (savedExam?.quranSyllabusCovered || student.quranProgress || '').trim();
  const deeniyaatSyllabusText = (savedExam?.deeniyaatSyllabusCovered || '').trim();

  const studentMaktab = resolveStudentMaktab(
    student,
    db.maktabs ?? [],
    activeMaktab,
    assignedMaktabId
  );
  const maktabTitle = studentMaktab?.name || db.settings.organizationName;
  const cardTypeLabel = tTerm(formatExamCardTitle(savedExam?.examType ?? 'monthly'));
  const plainRollNo = formatRollNoPlain(student.rollNumber);
  const gradeScaleList = [...(db.settings.gradeBoundaries ?? [])].sort(
    (a, b) => b.minPercentage - a.minPercentage
  );

  const renderStatusPill = (
    badge: ReturnType<typeof resolveScopedResultRowBadge>,
    gradeValue?: string
  ) => {
    if (!badge.showBadge) {
      return <span className="text-xs text-slate-400">—</span>;
    }
    const pillClasses =
      'a4-pill inline-flex items-center justify-center py-1 px-2.5 leading-[1.35] box-border';
    if (badge.statusKey === 'grade') {
      return (
        <Badge variant="gold" className={cn(pillClasses, 'ltr-num bg-[#C59B27] text-[#0F1E36] border-[#C59B27] font-extrabold')}>
          {t('result.grade')} {gradeValue}
        </Badge>
      );
    }
    if (badge.statusKey === 'passed') {
      return (
        <Badge variant="green" className={pillClasses}>
          {t('result.passed')}
        </Badge>
      );
    }
    if (badge.statusKey === 'failed') {
      return (
        <Badge variant="red" className={pillClasses}>
          {t('result.failed')}
        </Badge>
      );
    }
    return (
      <Badge variant="amber" className={pillClasses}>
        {t('exam.pending')}
      </Badge>
    );
  };

  const handleDownloadPdf = async () => {
    if (isDownloadingPdf) return;
    setIsDownloadingPdf(true);
    try {
      await downloadStudentResultPdf(result, session, db.settings, db.examFieldTemplate, {
        element: cardRef.current,
      });
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 lg:gap-2.5 lg:h-[calc(100vh-var(--topbar-h,6.5rem))] lg:overflow-hidden max-w-[820px] mx-auto w-full bg-[#FAF8F3] print:p-0 print:h-auto print:overflow-visible print:bg-white print:max-w-none print:gap-0 overflow-x-hidden">
      {/* Slim Web Action Bar (Hidden in Print) */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 no-print">
        <Link
          to={
            fromHistory
              ? `/students/${student.id}?tab=history`
              : `/results?classId=${targetClassId || student.classId}`
          }
          className="btn-secondary px-2.5 py-1 text-xs"
        >
          <ArrowLeft className={cn('h-3.5 w-3.5', isRtl && 'rotate-180')} /> {t('common.back')}
        </Link>
        <div className="hidden sm:flex flex-wrap gap-2">
          <button
            type="button"
            disabled={isDownloadingPdf}
            onClick={() => void handleDownloadPdf()}
            className="btn-gold px-3 py-1 text-xs disabled:opacity-70"
          >
            <Download className="h-3.5 w-3.5" />{' '}
            {isDownloadingPdf ? t('common.downloadingPdf') : t('common.downloadPdf')}
          </button>
          <button type="button" onClick={() => window.print()} className="btn-primary px-3 py-1 text-xs">
            <Printer className="h-3.5 w-3.5" /> {t('common.print')}
          </button>
        </div>
      </div>

      {/* Fallback Exam Switcher — only rendered when examId is not already selected in URL */}
      {!requestedExamId && studentExams.length > 1 && (
        <div
          data-testid="exam-basis-switcher"
          className="card p-2 flex flex-wrap items-center gap-1.5 shrink-0 no-print"
        >
          <span className="text-xs font-bold uppercase text-navy-500 me-1">{t('exam.basis')}:</span>
          {studentExams.map((ex) => {
            const active =
              ex.id === activeExamId &&
              normalizeExamBasis(ex.examType) === normalizeExamBasis(savedExam?.examType ?? ex.examType);
            return (
              <button
                key={ex.id}
                type="button"
                onClick={() => setSearchParams({ examId: ex.id })}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-bold transition border',
                  active
                    ? 'bg-[#0F1E36] text-[#C59B27] border-[#0F1E36]'
                    : 'bg-white text-navy-700 border-cream-300 hover:bg-cream-50'
                )}
              >
                {tTerm(formatExamCardTitle(ex.examType))} •{' '}
                <span className="ltr-num">{formatDate(ex.examDate)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Viewport Preview Stage (scales proportionally on lg: while keeping inner card locked at full 794px width; unscaled on print & PDF) */}
      <div
        ref={previewStageRef}
        className="w-full lg:flex-1 lg:min-h-0 flex justify-center items-start overflow-x-auto lg:overflow-hidden print:block print:overflow-visible"
      >
        <div
          data-a4-scale-wrapper="true"
          data-testid="a4-scale-wrapper"
          className="w-full print:w-full print:h-auto print-reset-transform flex justify-center"
          style={scaledBoxHeight ? { height: `${scaledBoxHeight}px` } : undefined}
        >
          <div
            data-a4-transform-layer="true"
            className="w-full lg:w-[794px] lg:min-w-[794px] max-w-[820px] shrink-0 origin-top print-reset-transform"
            style={
              previewScale < 0.999
                ? {
                    transform: `scale(${previewScale})`,
                    transformOrigin: 'top center',
                  }
                : undefined
            }
          >
      {/* Printable A4 Official Result Card — Fixed A4 Width & Balanced Vertical Spacing */}
      <article
        ref={cardRef}
        id="official-result-card-a4"
        data-testid="a4-result-card"
        className="result-card-a4 relative mx-auto w-full lg:w-[794px] lg:min-w-[794px] max-w-[820px] shrink-0 print:w-full print:max-w-none print:min-w-0 rounded-2xl border-2 border-[#C59B27]/55 bg-white shadow-card print:rounded-xl print:border print:border-[#C59B27]/60 print:shadow-none"
      >
        {/* Subtle Gold Corner Flourishes (Pointer-free Decorative Frame) */}
        <span aria-hidden="true" className="pointer-events-none absolute top-2 start-2 z-20 h-3.5 w-3.5 border-t-2 border-s-2 border-[#C59B27]/75 rounded-tl-[2px]" />
        <span aria-hidden="true" className="pointer-events-none absolute top-2 end-2 z-20 h-3.5 w-3.5 border-t-2 border-e-2 border-[#C59B27]/75 rounded-tr-[2px]" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2 start-2 z-20 h-3.5 w-3.5 border-b-2 border-s-2 border-[#C59B27]/75 rounded-bl-[2px]" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2 end-2 z-20 h-3.5 w-3.5 border-b-2 border-e-2 border-[#C59B27]/75 rounded-br-[2px]" />

        {/* 1. Clean Navy Masthead (Zero Pills, Zero Date Chips, Subtle Geometric Lattice, NO overflow-hidden text clipping) */}
        <header
          className="relative rounded-t-[14px] bg-[#0F1E36] text-white px-5 sm:px-7 py-3 sm:py-3.5 border-b-[3px] border-[#C59B27] text-center"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 25%, rgba(197, 155, 39, 0.08) 0%, transparent 45%), repeating-linear-gradient(45deg, rgba(197, 155, 39, 0.035) 0px, rgba(197, 155, 39, 0.035) 1px, transparent 1px, transparent 18px), repeating-linear-gradient(-45deg, rgba(197, 155, 39, 0.035) 0px, rgba(197, 155, 39, 0.035) 1px, transparent 1px, transparent 18px)',
          }}
        >
          <div className="relative z-10 flex flex-col items-center">
            <div className="mb-1 inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#C59B27]/50 bg-[#C59B27]/10 text-[#C59B27]">
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.22em] text-[#C59B27] leading-normal">
              {t('app.umbrella')}
            </p>
            <h1 className="mt-0.5 text-lg sm:text-xl font-extrabold tracking-tight text-white leading-normal">
              {maktabTitle}
            </h1>
            <div className="my-1 flex items-center justify-center gap-2 w-40 opacity-85" aria-hidden="true">
              <span className="h-px flex-1 bg-gradient-to-r from-transparent to-[#C59B27]" />
              <span className="h-1.5 w-1.5 rotate-45 bg-[#C59B27]" />
              <span className="h-px flex-1 bg-gradient-to-l from-transparent to-[#C59B27]" />
            </div>
            <p className="text-[10.5px] sm:text-xs font-bold uppercase tracking-[0.16em] text-cream-200/90 leading-normal">
              {t('result.officialCardTitle')}
            </p>
            <p className="mt-0.5 text-[11px] text-cream-200/85 leading-normal">
              {t('app.session')}: <strong className="text-white ltr-num">{session.name}</strong>
            </p>
          </div>
        </header>

        <div className="p-4 sm:p-5 print:p-5 space-y-3.5 box-border">
          {/* 2. Student Details Grid (No Student ID, No Avatar, Single-Line Class, box-border + line-height: 1.35) */}
          <section
            aria-label="Student Details"
            className="box-border rounded-xl border border-cream-300/90 border-s-4 border-s-[#C59B27] bg-[#FAF8F3] divide-y divide-cream-200/90 text-start"
          >
            {/* Row 1: Student Name | Father's Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 a4-grid-2 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse print:divide-y-0 print:divide-x divide-cream-200/90">
              <div className="a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                  {t('result.studentName')}
                </span>
                <span className="text-sm sm:text-[15px] font-extrabold text-[#0F1E36] leading-[1.35] break-normal hyphens-none block">
                  {student.fullName}
                </span>
              </div>
              <div className="a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                  {t('result.fatherName')}
                </span>
                <span className="text-xs sm:text-sm font-bold text-navy-800 leading-[1.35] break-normal hyphens-none block">
                  {student.fatherName}
                </span>
              </div>
            </div>

            {/* Row 2: Class (single-line) | Roll No. | Exam Type | Highlighted Exam Date */}
            <div className="grid grid-cols-2 sm:grid-cols-[1.6fr_0.55fr_1.2fr_0.95fr] print:grid-cols-[1.6fr_0.55fr_1.2fr_0.95fr] a4-grid-row2 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse print:divide-y-0 print:divide-x divide-cream-200/90">
              <div className="a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                  {t('dir.colClass')}
                </span>
                <span
                  data-testid="card-class-value"
                  className="text-xs sm:text-[13px] font-bold text-[#0F1E36] leading-[1.35] whitespace-nowrap break-normal hyphens-none block"
                >
                  {result.className}
                </span>
              </div>
              <div className="a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                  {t('result.rollNo')}
                </span>
                <span
                  dir="ltr"
                  data-a4-num="true"
                  className="text-xs sm:text-sm font-extrabold text-[#0F1E36] leading-[1.35] tracking-normal tabular-nums ltr-num whitespace-nowrap block"
                >
                  {plainRollNo}
                </span>
              </div>
              <div className="a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                  {t('exam.type')}
                </span>
                <span className="a4-pill inline-flex items-center justify-center rounded-md bg-white border border-cream-300 px-2.5 py-1 text-[11px] font-extrabold text-[#0F1E36] leading-[1.2] box-border whitespace-nowrap">
                  {cardTypeLabel}
                </span>
              </div>
              <div className="a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]">
                <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                  {t('exam.date')}
                </span>
                <span
                  dir="ltr"
                  data-a4-num="true"
                  className="text-xs sm:text-[13px] font-extrabold text-[#0F1E36] leading-[1.35] tracking-normal tabular-nums ltr-num whitespace-nowrap block"
                >
                  {savedExam?.examDate ? formatDate(savedExam.examDate) : '—'}
                </span>
              </div>
            </div>

            {/* Optional Row 3: Only rendered if Quran Memorised / Deeniyat Syllabus is non-empty */}
            {(quranStudiedText || deeniyaatSyllabusText) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 a4-grid-2 divide-y sm:divide-y-0 sm:divide-x sm:rtl:divide-x-reverse print:divide-y-0 print:divide-x divide-cream-200/90">
                {quranStudiedText && (
                  <div className={cn('a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]', !deeniyaatSyllabusText && 'sm:col-span-2')}>
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                      {t('result.quranMemorised')}
                    </span>
                    <span dir="auto" className="text-xs font-semibold text-navy-800 leading-[1.35] break-normal hyphens-none block">
                      {quranStudiedText}
                    </span>
                  </div>
                )}
                {deeniyaatSyllabusText && (
                  <div className={cn('a4-cell min-w-0 box-border px-3.5 py-2.5 leading-[1.35]', !quranStudiedText && 'sm:col-span-2')}>
                    <span className="text-[9.5px] font-bold uppercase tracking-wider text-navy-400 block leading-[1.35] mb-0.5">
                      {t('exam.deeniyaatSyllabus')}
                    </span>
                    <span dir="auto" className="text-xs font-semibold text-navy-800 leading-[1.35] break-normal hyphens-none block">
                      {deeniyaatSyllabusText}
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Draft / Pending / Ineligibility Alert Banner (when applicable) */}
          {!result.isRankingEligible && result.ineligibilityReason && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900">
              <AlertCircle
                className={cn(
                  'h-4 w-4 shrink-0',
                  isDraftOrPending ? 'text-rose-500' : 'text-rose-600'
                )}
              />
              <div className="text-[11px] leading-[1.35]">
                <span className="font-bold">{result.ineligibilityReason}</span>{' '}
                <span className="text-rose-700">{t('result.rankWithheldNote')}</span>
              </div>
            </div>
          )}

          {/* 3. Academic Performance Table (No Progress Bars, Grouped Highlights) */}
          <section aria-label="Academic Performance">
            <div className="a4-header-bar flex items-center justify-between gap-2 w-full box-border mb-2 px-0.5">
              <div className="inline-flex items-center gap-2">
                <span className="h-4 w-1 rounded-full bg-[#C59B27] shrink-0" aria-hidden="true" />
                <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F1E36] leading-[1.35]">
                  {t('result.academicPerformance')}
                </h2>
              </div>
              <span
                dir="ltr"
                data-a4-num="true"
                className="a4-pill inline-flex items-center justify-center shrink-0 rounded-md border border-[#C59B27]/45 bg-[#FAF8F3] px-2.5 py-1 text-[10.5px] font-extrabold text-[#0F1E36] leading-[1.2] tracking-normal tabular-nums ltr-num box-border whitespace-nowrap"
              >
                {t('result.maxMarks')}: {formatCompactMark(result.grandMaxMarks)}
              </span>
            </div>

            {/* Mobile Stacked View (< sm) */}
            <div
              data-pdf-exclude="true"
              className="sm:hidden print:hidden a4-mobile-only rounded-xl border border-cream-300 bg-white divide-y divide-cream-200 overflow-hidden"
            >
              {quranRows.length > 0 && (
                <>
                  <div className="flex items-center justify-between bg-amber-50/80 border-s-4 border-s-[#C59B27] px-3 py-1.5 text-[11px] font-extrabold uppercase text-[#0F1E36]">
                    <span>{tTerm(displayTpl.firstAssessmentLabel)}</span>
                    <span className="rounded bg-white px-2 py-0.5 text-[10px] border border-gold-300 ltr-num">
                      {formatCompactMark(quranSubtotalMax)} Marks
                    </span>
                  </div>
                  {quranRows.map((sub) => {
                    const rowPct =
                      sub.maxMarks > 0 && sub.obtainedMarks !== null
                        ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100, 1)}%`
                        : '—';
                    return (
                      <div key={sub.subjectId} className="p-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#0F1E36]">{tTerm(sub.subjectName)}</p>
                          {sub.remarks && (
                            <p dir="auto" className="text-[11px] text-navy-500 mt-0.5 break-words">
                              {sub.remarks}
                            </p>
                          )}
                        </div>
                        <div className="text-end shrink-0 tabular-nums ltr-num">
                          <p className="text-xs font-extrabold text-[#0F1E36]">
                            {sub.isAbsent
                              ? 'AB'
                              : sub.obtainedMarks !== null
                                ? formatCompactMark(sub.obtainedMarks)
                                : '—'}{' '}
                            / {formatCompactMark(sub.maxMarks)}
                          </p>
                          <p className="text-[11px] font-semibold text-navy-600">{rowPct}</p>
                        </div>
                      </div>
                    );
                  })}
                  <div className="p-3 bg-[#E6F6EC] text-[#15803D] flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#0F1E36]">
                        {tTerm(displayTpl.firstAssessmentTotalLabel)}
                      </p>
                      {quranSubtotalRemark && (
                        <p dir="auto" className="text-[11px] text-[#15803D] mt-0.5 break-words">
                          {quranSubtotalRemark}
                        </p>
                      )}
                    </div>
                    <div className="text-end shrink-0 space-y-1">
                      <p className="text-xs font-extrabold text-[#0F1E36] tabular-nums ltr-num">
                        {formatCompactMark(quranSubtotalObtained)} / {formatCompactMark(quranSubtotalMax)} (
                        {quranSubtotalMax > 0
                          ? `${formatNumber((quranSubtotalObtained / quranSubtotalMax) * 100, 1)}%`
                          : '—'}
                        )
                      </p>
                      <div>{renderStatusPill(quranSubtotalBadge)}</div>
                    </div>
                  </div>
                </>
              )}

              {deeniyaatRows.length > 0 && (
                <>
                  <div className="flex items-center justify-between bg-amber-50/80 border-s-4 border-s-[#C59B27] px-3 py-1.5 text-[11px] font-extrabold uppercase text-[#0F1E36]">
                    <span>{tTerm(displayTpl.secondAssessmentLabel)}</span>
                    <span className="rounded bg-white px-2 py-0.5 text-[10px] border border-gold-300 ltr-num">
                      {formatCompactMark(deeniyaatSubtotalMax)} Marks
                    </span>
                  </div>
                  {deeniyaatRows.map((sub) => {
                    const badge = resolveScopedResultRowBadge({
                      rowKind: 'deeniyaat',
                      obtainedMarks: sub.obtainedMarks,
                      maxMarks: sub.maxMarks,
                      passingPercentage: session.passingPercentage,
                    });
                    const rowPct =
                      sub.maxMarks > 0 && sub.obtainedMarks !== null
                        ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100, 1)}%`
                        : '—';
                    return (
                      <div key={sub.subjectId} className="p-3 bg-[#E6F6EC] flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-[#0F1E36]">{tTerm(sub.subjectName)}</p>
                          {sub.remarks && (
                            <p dir="auto" className="text-[11px] text-[#15803D] mt-0.5 break-words">
                              {sub.remarks}
                            </p>
                          )}
                        </div>
                        <div className="text-end shrink-0 space-y-1">
                          <p className="text-xs font-extrabold text-[#0F1E36] tabular-nums ltr-num">
                            {sub.isAbsent
                              ? 'AB'
                              : sub.obtainedMarks !== null
                                ? formatCompactMark(sub.obtainedMarks)
                                : '—'}{' '}
                            / {formatCompactMark(sub.maxMarks)} ({rowPct})
                          </p>
                          <div>{renderStatusPill(badge)}</div>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              {otherRows.map((sub) => {
                const badge = resolveScopedResultRowBadge({
                  rowKind: 'other_subject',
                  obtainedMarks: sub.obtainedMarks,
                  maxMarks: sub.maxMarks,
                  passingPercentage: session.passingPercentage,
                });
                return (
                  <div key={sub.subjectId} className="p-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F1E36]">{tTerm(sub.subjectName)}</p>
                      {sub.remarks && (
                        <p dir="auto" className="text-[11px] text-navy-500 mt-0.5 break-words">
                          {sub.remarks}
                        </p>
                      )}
                    </div>
                    <div className="text-end shrink-0 space-y-1">
                      <p className="text-xs font-extrabold text-[#0F1E36] tabular-nums ltr-num">
                        {sub.obtainedMarks ?? '—'} / {formatCompactMark(sub.maxMarks)}
                      </p>
                      <div>{renderStatusPill(badge)}</div>
                    </div>
                  </div>
                );
              })}

              {/* Attendance Section Band + Row (Mobile) */}
              <div className="flex items-center justify-between bg-amber-50/80 border-s-4 border-s-[#C59B27] px-3 py-1.5 text-[11px] font-extrabold uppercase text-[#0F1E36]">
                <span>{tTerm(displayTpl.attendanceLabel)}</span>
                <span className="rounded bg-white px-2 py-0.5 text-[10px] border border-gold-300 ltr-num">
                  {formatCompactMark(result.attendance.attendanceMaxMarks)} Marks
                </span>
              </div>
              <div className="p-3 bg-[#EEF4FA] text-[#334155] flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F1E36]">{tTerm(displayTpl.attendanceLabel)}</p>
                  <p className="text-[11px] font-semibold mt-0.5 tabular-nums ltr-num whitespace-nowrap">
                    <span>{t('result.attTotalShort')}: {formatCompactMark(result.attendance.totalWorkingDays)}</span>
                    {' · '}
                    <span className="text-[#15803D] font-bold">{t('result.attPresentShort')}: {formatCompactMark(result.attendance.totalPresentDays)}</span>
                    {' · '}
                    <span className="text-red-600 font-bold">{t('result.attAbsentShort')}: {formatCompactMark(result.attendance.totalAbsentDays)}</span>
                  </p>
                  {attendanceRemark && (
                    <p dir="auto" className="text-[11px] text-[#334155] mt-0.5 break-words">
                      {attendanceRemark}
                    </p>
                  )}
                </div>
                <div className="text-end shrink-0 tabular-nums ltr-num">
                  <p className="text-xs font-extrabold text-[#0F1E36]">
                    {formatNumber(result.attendance.attendanceMarks)} / {formatCompactMark(result.attendance.attendanceMaxMarks)}
                  </p>
                  <p className="text-[11px] font-semibold text-[#334155]">
                    {formatNumber(result.attendance.attendancePercentage, 1)}%
                  </p>
                </div>
              </div>

              {/* Grand Total Footer Row (Mobile) */}
              <div className="p-3 bg-[#0F1E36] text-white flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-[#C59B27]">{t('exam.grandTotal')}</p>
                  {(overallRemark || result.gradeRemarks) && (
                    <p dir="auto" className="text-[11px] text-cream-200/85 mt-0.5 break-words">
                      {overallRemark || result.gradeRemarks}
                    </p>
                  )}
                </div>
                <div className="text-end shrink-0 space-y-1">
                  <p className="text-xs font-extrabold text-[#C59B27] tabular-nums ltr-num">
                    {formatNumber(result.grandTotal)} / {formatCompactMark(result.grandMaxMarks)} ({formatNumber(result.percentage)}%)
                  </p>
                  <div>{renderStatusPill(grandTotalBadge, result.grade)}</div>
                </div>
              </div>
            </div>

            {/* Desktop & Print Editorial 6-Column Table */}
            <div className="hidden sm:block print:block a4-desktop-table overflow-x-auto lg:overflow-visible rounded-xl border border-cream-300 bg-white box-border">
              <table
                data-testid="a4-marks-table"
                className="table-fixed w-full min-w-[640px] lg:min-w-0 text-xs print:text-xs border-collapse tabular-nums box-border"
              >
                <colgroup>
                  <col style={{ width: '32%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '14%' }} />
                  <col style={{ width: '22%' }} />
                </colgroup>
                <thead className="bg-[#0F1E36] text-cream-100 text-[10.5px] uppercase tracking-wide">
                  <tr>
                    <th className="px-3 py-2 text-start font-bold align-middle leading-[1.35] box-border">{t('result.colSubject')}</th>
                    <th
                      dir="ltr"
                      data-a4-num="true"
                      className="px-2 py-2 text-center font-bold align-middle leading-[1.35] tracking-normal tabular-nums box-border"
                    >
                      {t('result.colObtained')}
                    </th>
                    <th
                      dir="ltr"
                      data-a4-num="true"
                      className="px-2 py-2 text-center font-bold align-middle leading-[1.35] tracking-normal tabular-nums box-border"
                    >
                      {t('result.colOutOf')}
                    </th>
                    <th
                      dir="ltr"
                      data-a4-num="true"
                      className="px-2 py-2 text-center font-bold align-middle leading-[1.35] tracking-normal tabular-nums box-border"
                    >
                      {t('result.colPct')}
                    </th>
                    <th className="px-2 py-2 text-center font-bold align-middle leading-[1.35] box-border">{t('result.colStatus')}</th>
                    <th className="px-3 py-2 text-start font-bold align-middle leading-[1.35] box-border">{t('result.colRemarks')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {quranRows.length > 0 && (
                    <>
                      <tr className="bg-amber-50/75">
                        <td
                          colSpan={6}
                          className="box-border px-3 py-2 align-middle [box-shadow:inset_4px_0_0_#C59B27] rtl:[box-shadow:inset_-4px_0_0_#C59B27]"
                        >
                          <div className="a4-header-bar flex items-center justify-between gap-2 w-full box-border">
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0F1E36] leading-[1.35]">
                              {tTerm(displayTpl.firstAssessmentLabel)}
                            </span>
                            <span
                              dir="ltr"
                              data-a4-num="true"
                              className="a4-pill inline-flex items-center justify-center shrink-0 rounded-md border border-gold-300 bg-white px-2.5 py-1 text-[10px] font-bold text-[#0F1E36] leading-[1.2] tracking-normal tabular-nums ltr-num box-border whitespace-nowrap"
                            >
                              {formatCompactMark(quranSubtotalMax)} Marks
                            </span>
                          </div>
                        </td>
                      </tr>
                      {quranRows.map((sub) => {
                        const rowKind = hasMultipleQuranRows ? 'quran_component' : 'quran_subtotal';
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
                        return (
                          <tr key={sub.subjectId}>
                            <td className="px-3 py-2 font-semibold text-[#0F1E36] align-middle leading-[1.35] box-border">
                              {tTerm(sub.subjectName)}
                            </td>
                            <td
                              dir="ltr"
                              data-a4-num="true"
                              className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                            >
                              {sub.isAbsent
                                ? 'AB'
                                : sub.obtainedMarks !== null
                                  ? formatCompactMark(sub.obtainedMarks)
                                  : '—'}
                            </td>
                            <td
                              dir="ltr"
                              data-a4-num="true"
                              className="px-3 py-2 text-center font-semibold text-navy-600 align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                            >
                              {formatCompactMark(sub.maxMarks)}
                            </td>
                            <td
                              dir="ltr"
                              data-a4-num="true"
                              className="px-3 py-2 text-center font-semibold text-navy-700 align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                            >
                              {rowPct}
                            </td>
                            <td className="px-3 py-2 text-center align-middle box-border">{renderStatusPill(badge)}</td>
                            <td dir="auto" className="px-3 py-2 text-[11px] text-navy-600 align-middle leading-[1.35] box-border">
                              {sub.remarks || '—'}
                            </td>
                          </tr>
                        );
                      })}
                      {hasMultipleQuranRows && (
                        <tr className="bg-[#E6F6EC] text-[#15803D] font-bold">
                          <td className="px-3 py-2 text-[#0F1E36] font-extrabold align-middle leading-[1.35] box-border">
                            {tTerm(displayTpl.firstAssessmentTotalLabel)}
                          </td>
                          <td
                            dir="ltr"
                            data-a4-num="true"
                            className="px-3 py-2 text-center font-extrabold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                          >
                            {formatCompactMark(quranSubtotalObtained)}
                          </td>
                          <td
                            dir="ltr"
                            data-a4-num="true"
                            className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                          >
                            {formatCompactMark(quranSubtotalMax)}
                          </td>
                          <td
                            dir="ltr"
                            data-a4-num="true"
                            className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                          >
                            {quranSubtotalMax > 0
                              ? `${formatNumber((quranSubtotalObtained / quranSubtotalMax) * 100)}%`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 text-center align-middle box-border">{renderStatusPill(quranSubtotalBadge)}</td>
                          <td dir="auto" className="px-3 py-2 text-[11px] text-[#15803D] font-medium align-middle leading-[1.35] box-border">
                            {quranSubtotalRemark || '—'}
                          </td>
                        </tr>
                      )}
                    </>
                  )}

                  {deeniyaatRows.length > 0 && (
                    <>
                      <tr className="bg-amber-50/75">
                        <td
                          colSpan={6}
                          className="box-border px-3 py-2 align-middle [box-shadow:inset_4px_0_0_#C59B27] rtl:[box-shadow:inset_-4px_0_0_#C59B27]"
                        >
                          <div className="a4-header-bar flex items-center justify-between gap-2 w-full box-border">
                            <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0F1E36] leading-[1.35]">
                              {tTerm(displayTpl.secondAssessmentLabel)}
                            </span>
                            <span
                              dir="ltr"
                              data-a4-num="true"
                              className="a4-pill inline-flex items-center justify-center shrink-0 rounded-md border border-gold-300 bg-white px-2.5 py-1 text-[10px] font-bold text-[#0F1E36] leading-[1.2] tracking-normal tabular-nums ltr-num box-border whitespace-nowrap"
                            >
                              {formatCompactMark(deeniyaatSubtotalMax)} Marks
                            </span>
                          </div>
                        </td>
                      </tr>
                      {deeniyaatRows.map((sub) => {
                        const badge = resolveScopedResultRowBadge({
                          rowKind: 'deeniyaat',
                          obtainedMarks: sub.obtainedMarks,
                          maxMarks: sub.maxMarks,
                          passingPercentage: session.passingPercentage,
                        });
                        const rowPct =
                          sub.maxMarks > 0 && sub.obtainedMarks !== null
                            ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100)}%`
                            : '—';
                        return (
                          <tr key={sub.subjectId} className="bg-[#E6F6EC] text-[#15803D] font-bold">
                            <td className="px-3 py-2 font-extrabold text-[#0F1E36] align-middle leading-[1.35] box-border">
                              {tTerm(sub.subjectName)}
                            </td>
                            <td
                              dir="ltr"
                              data-a4-num="true"
                              className="px-3 py-2 text-center font-extrabold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                            >
                              {sub.isAbsent
                                ? 'AB'
                                : sub.obtainedMarks !== null
                                  ? formatCompactMark(sub.obtainedMarks)
                                  : '—'}
                            </td>
                            <td
                              dir="ltr"
                              data-a4-num="true"
                              className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                            >
                              {formatCompactMark(sub.maxMarks)}
                            </td>
                            <td
                              dir="ltr"
                              data-a4-num="true"
                              className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                            >
                              {rowPct}
                            </td>
                            <td className="px-3 py-2 text-center align-middle box-border">{renderStatusPill(badge)}</td>
                            <td dir="auto" className="px-3 py-2 text-[11px] text-[#15803D] font-medium align-middle leading-[1.35] box-border">
                              {sub.remarks || '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </>
                  )}

                  {otherRows.map((sub) => {
                    const badge = resolveScopedResultRowBadge({
                      rowKind: 'other_subject',
                      obtainedMarks: sub.obtainedMarks,
                      maxMarks: sub.maxMarks,
                      passingPercentage: session.passingPercentage,
                    });
                    const rowPct =
                      sub.maxMarks > 0 && sub.obtainedMarks !== null
                        ? `${formatNumber((sub.obtainedMarks / sub.maxMarks) * 100)}%`
                        : '—';
                    return (
                      <tr key={sub.subjectId}>
                        <td className="px-3 py-2 font-semibold text-[#0F1E36] align-middle leading-[1.35] box-border">
                          {tTerm(sub.subjectName)}
                        </td>
                        <td
                          dir="ltr"
                          data-a4-num="true"
                          className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                        >
                          {sub.obtainedMarks !== null ? formatCompactMark(sub.obtainedMarks) : '—'}
                        </td>
                        <td
                          dir="ltr"
                          data-a4-num="true"
                          className="px-3 py-2 text-center font-semibold text-navy-600 align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                        >
                          {formatCompactMark(sub.maxMarks)}
                        </td>
                        <td
                          dir="ltr"
                          data-a4-num="true"
                          className="px-3 py-2 text-center font-semibold text-navy-700 align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                        >
                          {rowPct}
                        </td>
                        <td className="px-3 py-2 text-center align-middle box-border">{renderStatusPill(badge)}</td>
                        <td dir="auto" className="px-3 py-2 text-[11px] text-navy-600 align-middle leading-[1.35] box-border">
                          {sub.remarks || '—'}
                        </td>
                      </tr>
                    );
                  })}

                  {/* Attendance Section Header Band + Row (Slate Blue with Inline Summary) */}
                  <tr className="bg-amber-50/75">
                    <td
                      colSpan={6}
                      className="box-border px-3 py-1.5 align-middle [box-shadow:inset_4px_0_0_#C59B27] rtl:[box-shadow:inset_-4px_0_0_#C59B27]"
                    >
                      <div className="a4-header-bar flex items-center justify-between gap-2 w-full box-border">
                        <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0F1E36] leading-[1.35]">
                          {tTerm(displayTpl.attendanceLabel)}
                        </span>
                        <span
                          dir="ltr"
                          data-a4-num="true"
                          className="a4-pill inline-flex items-center justify-center shrink-0 rounded-md border border-gold-300 bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#0F1E36] leading-[1.2] tracking-normal tabular-nums ltr-num box-border whitespace-nowrap"
                        >
                          {formatCompactMark(result.attendance.attendanceMaxMarks)} Marks
                        </span>
                      </div>
                    </td>
                  </tr>
                  <tr className="bg-[#EEF4FA] text-[#334155]">
                    <td className="px-3 py-2 align-middle leading-[1.35] box-border">
                      <div className="font-bold text-[#0F1E36]">{tTerm(displayTpl.attendanceLabel)}</div>
                      <div className="text-[10.5px] font-semibold tabular-nums ltr-num whitespace-nowrap">
                        <span>{t('result.attTotalShort')}: {formatCompactMark(result.attendance.totalWorkingDays)}</span>
                        {' · '}
                        <span className="text-[#15803D] font-bold">{t('result.attPresentShort')}: {formatCompactMark(result.attendance.totalPresentDays)}</span>
                        {' · '}
                        <span className="text-red-600 font-bold">{t('result.attAbsentShort')}: {formatCompactMark(result.attendance.totalAbsentDays)}</span>
                      </div>
                    </td>
                    <td
                      dir="ltr"
                      data-a4-num="true"
                      className="px-3 py-2 text-center font-bold text-[#0F1E36] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                    >
                      {formatNumber(result.attendance.attendanceMarks)}
                    </td>
                    <td
                      dir="ltr"
                      data-a4-num="true"
                      className="px-3 py-2 text-center font-semibold text-[#334155] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                    >
                      {formatCompactMark(result.attendance.attendanceMaxMarks)}
                    </td>
                    <td
                      dir="ltr"
                      data-a4-num="true"
                      className="px-3 py-2 text-center font-semibold text-[#334155] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                    >
                      {formatNumber(result.attendance.attendancePercentage)}%
                    </td>
                    <td className="px-3 py-2 text-center align-middle box-border">{renderStatusPill(attendanceBadge)}</td>
                    <td dir="auto" className="px-3 py-2 text-[11px] text-[#334155] align-middle leading-[1.35] box-border">
                      {attendanceRemark || '—'}
                    </td>
                  </tr>

                  {/* Deep Navy Grand Total Row */}
                  <tr className="bg-[#0F1E36] text-white font-extrabold">
                    <td className="px-3 py-2 align-middle leading-[1.35] box-border">{t('exam.grandTotal')}</td>
                    <td
                      dir="ltr"
                      data-a4-num="true"
                      className="px-3 py-2 text-center text-[#C59B27] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                    >
                      {formatNumber(result.grandTotal)}
                    </td>
                    <td
                      dir="ltr"
                      data-a4-num="true"
                      className="px-3 py-2 text-center text-cream-100 align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                    >
                      {formatCompactMark(result.grandMaxMarks)}
                    </td>
                    <td
                      dir="ltr"
                      data-a4-num="true"
                      className="px-3 py-2 text-center text-[#C59B27] align-middle tracking-normal tabular-nums ltr-num leading-[1.35] box-border"
                    >
                      {formatNumber(result.percentage)}%
                    </td>
                    <td className="px-3 py-2 text-center align-middle box-border">
                      {renderStatusPill(grandTotalBadge, result.grade)}
                    </td>
                    <td dir="auto" className="px-3 py-2 text-[11px] font-medium text-cream-200/90 align-middle leading-[1.35] box-border">
                      {overallRemark || result.gradeRemarks || '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 4. Executive Split-Tile Outcome Row (2 Cards Only: RESULT & OFFICIAL RANK — NO Fee Status, NO Duplicate Totals) */}
          <section
            aria-label="Result Outcome"
            className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 a4-grid-2 gap-2.5"
          >
            <div
              data-testid="outcome-tile-result"
              className="a4-outcome-card min-w-0 rounded-xl border border-cream-300 bg-white ps-4 pe-3.5 py-2.5 flex items-center justify-between gap-3 box-border leading-[1.35] shadow-sm"
              style={{
                backgroundImage: 'linear-gradient(180deg, #0F1E36 0%, #15803D 100%)',
                backgroundSize: '4px 100%',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: isRtl ? 'right top' : 'left top',
              }}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F1E36] leading-[1.35]">
                  {t('result.result')}
                </p>
              </div>
              <div className="shrink-0 text-end">
                {savedExam?.examStatus === 'draft' ? (
                  <Badge variant="gold" className="a4-pill py-1 px-3 font-bold leading-[1.2] inline-flex items-center justify-center box-border">
                    {t('exam.draft')}
                  </Badge>
                ) : savedExam?.examStatus === 'pending' ? (
                  <Badge variant="amber" className="a4-pill py-1 px-3 font-bold leading-[1.2] inline-flex items-center justify-center box-border">
                    {t('exam.pending')}
                  </Badge>
                ) : !result.isComplete ? (
                  <Badge variant="amber" className="a4-pill py-1 px-3 font-bold leading-[1.2] inline-flex items-center justify-center box-border">
                    Incomplete
                  </Badge>
                ) : result.isPass ? (
                  <Badge
                    variant="green"
                    className="a4-pill py-1 px-3 font-extrabold leading-[1.2] inline-flex items-center justify-center gap-1.5 box-border border border-[#15803D]/40 bg-[#E6F6EC] text-[#15803D]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 inline-block align-middle" aria-hidden="true" />
                    <span className="ml-0.5">{t('result.passed')}</span>
                  </Badge>
                ) : (
                  <Badge variant="red" className="a4-pill py-1 px-3 font-bold leading-[1.2] inline-flex items-center justify-center box-border">
                    {t('result.failed')}
                  </Badge>
                )}
              </div>
            </div>

            <div
              data-testid="outcome-tile-rank"
              className="a4-outcome-card min-w-0 rounded-xl border border-[#C59B27]/50 bg-[#FAF8F3] ps-4 pe-3.5 py-2 flex items-center justify-between gap-3 box-border leading-[1.35] shadow-sm"
              style={{
                backgroundImage: 'linear-gradient(180deg, #C59B27 0%, #C59B27 100%)',
                backgroundSize: '4px 100%',
                backgroundRepeat: 'no-repeat',
                backgroundPosition: isRtl ? 'right top' : 'left top',
              }}
            >
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0F1E36] leading-[1.35]">
                  {t('result.officialRank')}
                </p>
              </div>
              <div className="shrink-0 text-end">
                {result.isRankingEligible ? (
                  <div className="inline-block text-center leading-none shrink-0" data-testid="rank-medal-badge">
                    <span
                      dir="ltr"
                      data-a4-num="true"
                      className="inline-block h-9 w-9 rounded-full border-2 border-[#C59B27] bg-gradient-to-b from-[#FFFDF5] to-[#F7E5AC] text-center leading-[32px] text-xs font-extrabold text-[#0F1E36] shadow-sm tabular-nums ltr-num box-border"
                    >
                      {ordinalSuffix(result.officialRank)}
                    </span>
                    <svg viewBox="0 0 24 10" className="block mx-auto -mt-1 h-2.5 w-6" aria-hidden="true">
                      <polygon points="4,0 10,0 8,10 5,7 2,10" fill="#C59B27" />
                      <polygon points="14,0 20,0 22,10 19,7 16,10" fill="#B5891D" />
                    </svg>
                  </div>
                ) : (
                  <Badge variant="red" className="a4-pill py-1 px-3 font-bold leading-[1.2] inline-flex items-center justify-center box-border">
                    {t('result.withheld')}
                  </Badge>
                )}
              </div>
            </div>
          </section>

          {/* 5. Four Signatures & Marks/Grade Scale Footer (natural ink-signing gap — zero empty void) */}
          <section aria-label="Official Verification and Signatures" className="pt-3 mt-1 space-y-3 box-border">
            <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-navy-500 leading-[1.35]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#C59B27] shrink-0" />
              <span>{t('result.signaturesTitle')}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 a4-grid-4 gap-3 sm:gap-4 pt-6 text-center text-[11px] font-bold text-navy-700 leading-[1.35]">
              <div className="border-t border-navy-400 pt-1.5">{t('result.sigTeacher1')}</div>
              <div className="border-t border-navy-400 pt-1.5">{t('result.sigTeacher2')}</div>
              <div className="border-t border-navy-400 pt-1.5">{t('result.sigController')}</div>
              <div className="border-t border-navy-400 pt-1.5">{t('result.sigHead')}</div>
            </div>

            <footer className="border-t border-cream-200 pt-2.5 space-y-1.5">
              <div className="rounded-lg border border-cream-300 bg-[#FAF8F3] px-3.5 py-2 text-center space-y-1.5">
                <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0F1E36] leading-[1.35]">
                  {t('result.marksGradeScale')}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] text-navy-700 leading-[1.35]">
                  {gradeScaleList.map((g, idx) => {
                    const label =
                      g.minPercentage > 0
                        ? `${g.grade} ≥${g.minPercentage}%`
                        : `${g.grade} <${gradeScaleList[idx - 1]?.minPercentage ?? 33}%`;
                    return (
                      <span
                        key={g.grade}
                        dir="ltr"
                        data-a4-num="true"
                        className="a4-pill inline-flex items-center justify-center rounded border border-cream-300 bg-white px-2.5 py-1 font-bold text-[#0F1E36] leading-[1.2] tracking-normal box-border ltr-num"
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>
              </div>
              <p className="text-center text-[10px] font-bold tracking-wide text-navy-500 leading-[1.35]">
                {t('result.officialRecordFooter')}
              </p>
            </footer>
          </section>
        </div>
      </article>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Action Buttons (Strictly outside the A4 Result Card) */}
      <div className="sm:hidden grid grid-cols-2 gap-2.5 pt-1 shrink-0 no-print">
        <button type="button" onClick={() => window.print()} className="btn-primary py-2 text-xs">
          <Printer className="h-4 w-4" /> {t('common.print')}
        </button>
        <button
          type="button"
          disabled={isDownloadingPdf}
          onClick={() => void handleDownloadPdf()}
          className="btn-gold py-2 text-xs disabled:opacity-70"
        >
          <Download className="h-4 w-4" />{' '}
          {isDownloadingPdf ? t('common.downloadingPdf') : t('common.downloadPdf')}
        </button>
      </div>
    </div>
  );
};
