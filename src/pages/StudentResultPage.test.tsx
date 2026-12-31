import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { StaticRouter } from 'react-router-dom/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageProvider, LOCALE_STORAGE_KEY } from '@/context/LanguageContext';
import {
  applySavedExamResultsToClassResults,
  computeResultPreviewScale,
  createDefaultExamFieldTemplate,
} from '@/lib/maktabModel';
import { createInitialDatabase } from '@/lib/seedData';
import type { ComputedStudentResult, PortalDatabase, SavedExamResultRecord, Student } from '@/types/database';

const stateHolder: {
  db: PortalDatabase;
  results: ComputedStudentResult[];
} = {
  db: createInitialDatabase(),
  results: [],
};

vi.mock('@/context/PortalContext', () => ({
  usePortal: () => ({
    db: stateHolder.db,
    currentSession: stateHolder.db.sessions[0],
    activeMaktab: stateHolder.db.maktabs?.[0] ?? null,
    assignedMaktabId: null,
    getClassResults: () => stateHolder.results,
  }),
}));

import { StudentResultPage } from './StudentResultPage';
import { Route, Routes } from 'react-router-dom';

function setupCardFixture(options: {
  examType?: SavedExamResultRecord['examType'];
  quranSyllabusCovered?: string;
  studentQuranProgress?: string;
  examStatus?: SavedExamResultRecord['examStatus'];
  rollNumber?: string;
}) {
  const db = createInitialDatabase();
  const session = db.sessions[0];
  const tpl = createDefaultExamFieldTemplate();
  const student: Student = {
    id: 'st-card-1',
    maktabId: 'maktab-lone-masjid',
    studentCode: 'ASWJ-2026-0001',
    rollNumber: options.rollNumber ?? '#1',
    fullName: 'Ikhlas Riyaz',
    fatherName: 'Riyaz Ahmad Bhat',
    classId: db.classes[0].id,
    sessionId: session.id,
    admissionDate: '2026-09-01',
    quranProgress: options.studentQuranProgress ?? '',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };

  const savedExam: SavedExamResultRecord = {
    id: 'er-card-1',
    sessionId: session.id,
    classId: db.classes[0].id,
    studentId: student.id,
    examType: options.examType ?? 'yearly',
    examDate: '2026-12-30',
    examStatus: options.examStatus ?? 'published',
    quranAdayegi: 45,
    quranRawanee: 27,
    quranLehja: 18,
    quranObtained: 90,
    quranMax: 100,
    deeniyaatObtained: 85,
    deeniyaatMax: 100,
    attendanceObtained: 90,
    attendanceMax: 100,
    attendancePresentDays: 81,
    attendanceWorkingDays: 90,
    attendanceSundaysCount: 12,
    attendanceMonths: [
      { monthKey: '2026-10', workingDays: 31, presentDays: 28 },
      { monthKey: '2026-11', workingDays: 29, presentDays: 26 },
      { monthKey: '2026-12', workingDays: 30, presentDays: 27 },
    ],
    grandObtained: 265,
    grandMax: 300,
    percentage: 88.33,
    quranSyllabusCovered: options.quranSyllabusCovered ?? '',
    deeniyaatSyllabusCovered: '',
    remarks: 'Ma sha Allah very consistent',
    subjectRemarks: {
      'qf-adayegi': 'Clear pronunciation',
      quran_subtotal: 'Strong recitation',
      'df-deeniyaat': 'Neat responses',
      attendance: 'Regular attendance',
    },
    customScoresByFieldId: {
      'qf-adayegi': 45,
      'qf-rawanee': 27,
      'qf-lehja': 18,
      'df-deeniyaat': 85,
    },
    fieldSchemaSnapshot: tpl,
    updatedAt: '2026-12-30T10:00:00Z',
  };

  db.students = [student];
  db.examResults = [savedExam];
  db.examFieldTemplate = tpl;

  const baseResult: ComputedStudentResult = {
    student,
    className: db.classes[0].name,
    attendance: {
      totalWorkingDays: 90,
      totalPresentDays: 81,
      totalAbsentDays: 9,
      attendancePercentage: 90,
      attendanceMarks: 90,
      attendanceMaxMarks: 100,
      enteredPeriodsCount: 3,
      totalPeriodsCount: 3,
      hasMissingEntries: false,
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
    fee: {
      totalApplicableFee: 200,
      totalPaid: 200,
      totalWaived: 0,
      outstandingFee: 0,
      status: 'CLEARED',
      paymentCount: 1,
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

  const results = applySavedExamResultsToClassResults({
    baseResults: [baseResult],
    examResults: [savedExam],
    session,
    settings: db.settings,
  });

  stateHolder.db = db;
  stateHolder.results = results;
}

function renderCard(url = '/results/st-card-1?examId=er-card-1') {
  return renderToStaticMarkup(
    <StaticRouter location={url}>
      <LanguageProvider>
        <Routes>
          <Route path="/results/:studentId" element={<StudentResultPage />} />
        </Routes>
      </LanguageProvider>
    </StaticRouter>
  );
}

describe('Redesigned A4 Official Academic Result Card', () => {
  it('renders clean Navy header without pills/dates, plain Roll No., Annual Marks Card, no Student ID/Fee Status, and 4 signatures', () => {
    setupCardFixture({ examType: 'annual', rollNumber: '#1' });
    const html = renderCard();

    // Extract clean <header> element
    const headerMatch = html.match(/<header[\s\S]*?<\/header>/i);
    expect(headerMatch).toBeTruthy();
    const headerHtml = headerMatch![0];
    expect(headerHtml).toContain('Ihya-ul-Makatib Khrew');
    expect(headerHtml).toContain('OFFICIAL ACADEMIC RESULT CARD');
    expect(headerHtml).toContain('Session:');
    // Header has zero exam type pills, zero status chips, zero exam date
    expect(headerHtml).not.toContain('Annual Marks Card');
    expect(headerHtml).not.toContain('Published');
    expect(headerHtml).not.toContain('30 Dec 2026');

    // Student Details: plain Roll No (no '#'), Exam Date + Annual Marks Card, no Student ID, no blank Quran row
    const detailsMatch = html.match(/<section aria-label="Student Details"[\s\S]*?<\/section>/i);
    expect(detailsMatch).toBeTruthy();
    const detailsHtml = detailsMatch![0];
    expect(detailsHtml).toContain('Roll No.');
    expect(detailsHtml).not.toMatch(/#1\b/);
    expect(detailsHtml).toContain('>1<');
    expect(detailsHtml).toContain('Annual Marks Card');
    expect(detailsHtml).toContain('30 Dec 2026');
    expect(html).not.toContain('ASWJ-2026-0001');
    expect(html).not.toContain('Quran Memorised / Studied');

    // 6-col Academic Performance table without progress bars (full spellings)
    expect(html).toContain('Academic Performance');
    expect(html).toContain('Max Marks: 300');
    expect(html).toContain('Obtained');
    expect(html).toContain('Out Of');
    expect(html).toContain('First Assessment Total');
    expect(html).not.toContain('1st Assess. Total');
    expect(html).toContain('Deeniyat');
    expect(html).toContain('Total: 90');
    expect(html).toContain('P: 81');
    expect(html).toContain('A: 9');
    expect(html).toContain('whitespace-nowrap');
    expect(html).not.toContain('progressbar');

    // Executive Split-Tile Outcome Cards ONLY (NO Fee Status, NO duplicate Grand Total cards)
    const outcomeMatch = html.match(/<section aria-label="Result Outcome"[\s\S]*?<\/section>/i);
    expect(outcomeMatch).toBeTruthy();
    const outcomeHtml = outcomeMatch![0];
    expect(outcomeHtml).toContain('data-testid="outcome-tile-result"');
    expect(outcomeHtml).toContain('bg-white');
    expect(outcomeHtml).toContain('#0F1E36 0%, #15803D 100%');
    expect(outcomeHtml).toContain('border-[#15803D]/40 bg-[#E6F6EC] text-[#15803D]');
    expect(outcomeHtml).toContain('Passed');
    expect(outcomeHtml).toContain('data-testid="outcome-tile-rank"');
    expect(outcomeHtml).toContain('data-testid="rank-medal-badge"');
    expect(outcomeHtml).toContain('bg-[#FAF8F3]');
    expect(outcomeHtml).toContain('Official Rank');
    expect(outcomeHtml).toContain('border-2 border-[#C59B27]');
    expect(outcomeHtml).toContain('>1st<');
    expect(html).toContain('100 Marks');
    expect(html).not.toContain('Fee Status');
    expect(html).not.toContain('Official Class Merit List');

    // 4 Signature Lines + Multi-Line Marks & Grade Scale Footer Card
    expect(html).toContain('Official Verification &amp; Signatures');
    expect(html).toContain('Class Teacher 1');
    expect(html).toContain('Class Teacher 2');
    expect(html).toContain('Controller of Exams');
    expect(html).toContain('Head of Maktab');
    const footerMatch = html.match(/<footer[\s\S]*?<\/footer>/i);
    expect(footerMatch).toBeTruthy();
    const footerHtml = footerMatch![0];
    expect(footerHtml).toContain('Marks &amp; Grade Scale');
    expect(footerHtml).toContain('Ihya-ul-Makatib Khrew · Official Academic Record');
    expect(footerHtml.indexOf('Marks &amp; Grade Scale')).toBeLessThan(
      footerHtml.indexOf('Ihya-ul-Makatib Khrew · Official Academic Record')
    );

    // Explicit single-screen 100vh desktop scaled wrapper + balanced A4 card without stretch void
    expect(html).toContain('lg:h-[calc(100vh-var(--topbar-h,6.5rem))]');
    expect(html).toContain('lg:overflow-hidden');
    expect(html).toContain('print:p-0');
    expect(html).toContain('data-testid="a4-scale-wrapper"');
    expect(html).toContain('data-a4-transform-layer="true"');
    expect(html).toContain('print-reset-transform');

    const articleMatch = html.match(/<article[^>]*id="official-result-card-a4"[\s\S]*?<\/article>/i);
    expect(articleMatch).toBeTruthy();
    const articleHtml = articleMatch![0];
    expect(articleHtml).toContain('data-testid="a4-result-card"');
    // Card MUST keep fixed full 794px A4 width (`shrink-0`, never collapsed by flexbox or `aspect-[210/297]`)
    expect(articleHtml).toContain('lg:w-[794px]');
    expect(articleHtml).toContain('lg:min-w-[794px]');
    expect(articleHtml).toContain('max-w-[820px]');
    expect(articleHtml).toContain('shrink-0');
    expect(articleHtml).not.toContain('aspect-[210/297]');
    expect(articleHtml).toContain('print:max-w-none');
    expect(articleHtml).not.toContain('min-h-[297mm]');
    expect(articleHtml).not.toContain('flex-col justify-between');
    expect(articleHtml).not.toContain('mt-auto');
    expect(articleHtml).toContain('Official Verification &amp; Signatures');
    expect(articleHtml).toContain('Marks &amp; Grade Scale');
    expect(articleHtml).toContain('a4-desktop-table');
    expect(articleHtml).toContain('a4-mobile-only');
    expect(articleHtml).toContain('a4-pill');
    expect(articleHtml).toContain('a4-header-bar');
    expect(articleHtml).toContain('a4-outcome-card');
    expect(articleHtml).toContain('data-testid="a4-marks-table"');
    expect(articleHtml).toContain('table-fixed w-full min-w-[640px] lg:min-w-0 text-xs print:text-xs border-collapse tabular-nums box-border');
    expect(articleHtml).toContain('<colgroup><col style="width:32%"/><col style="width:11%"/><col style="width:10%"/><col style="width:11%"/><col style="width:14%"/><col style="width:22%"/></colgroup>');
    expect(articleHtml).toContain('flex items-center justify-between gap-2');
    expect(articleHtml).not.toContain('flex-wrap items-center justify-between');
    expect(articleHtml).not.toContain('<tr class="bg-amber-50/75 border-s-4');
    expect(articleHtml).not.toContain('no-print');
    expect(articleHtml).not.toContain('Download PDF');
    expect(html).not.toContain('Download PDF');
    expect(html).not.toContain('Generating PDF...');
    expect(html).toContain('Print');

    // Student Details must NEVER clip descenders with overflow-hidden or truncate, and keeps single-line CLASS + min-w-0 + 1.35 line-height
    expect(detailsHtml).toContain('data-testid="card-class-value"');
    expect(detailsHtml).toContain('a4-cell');
    expect(detailsHtml).toContain('a4-pill');
    expect(detailsHtml).toContain('min-w-0');
    expect(detailsHtml).toContain('box-border');
    expect(detailsHtml).toContain('whitespace-nowrap');
    expect(detailsHtml).toContain('leading-[1.35]');
    expect(detailsHtml).toContain('dir="ltr"');
    expect(detailsHtml).toContain('data-a4-num="true"');
    expect(detailsHtml).toContain('break-normal');
    expect(detailsHtml).toContain('hyphens-none');
    expect(detailsHtml).toContain('a4-grid-row2');
    expect(detailsHtml).not.toContain('overflow-hidden');
    expect(detailsHtml).not.toContain('truncate');
    expect(detailsHtml).not.toContain('leading-none');
    expect(detailsHtml).not.toContain('leading-tight');
  });

  it('hides redundant Exam Basis switcher when examId is already present in URL and shows fallback only without examId', () => {
    setupCardFixture({ examType: 'annual' });
    const baseExam = stateHolder.db.examResults![0];
    stateHolder.db.examResults = [
      baseExam,
      {
        ...baseExam,
        id: 'er-card-2',
        examType: 'monthly',
        examDate: '2026-11-30',
      },
    ];

    const withExamIdHtml = renderCard('/results/st-card-1?examId=er-card-1');
    expect(withExamIdHtml).not.toContain('data-testid="exam-basis-switcher"');

    const withoutExamIdHtml = renderCard('/results/st-card-1');
    expect(withoutExamIdHtml).toContain('data-testid="exam-basis-switcher"');
  });

  it('switches card label cleanly between Semester Marks Card and Monthly Marks Card and shows Quran Studied only when non-empty', () => {
    setupCardFixture({ examType: 'semester', quranSyllabusCovered: 'Para 2 Completed' });
    const semesterHtml = renderCard();
    expect(semesterHtml).toContain('Semester Marks Card');
    expect(semesterHtml).toContain('Quran Memorised / Studied');
    expect(semesterHtml).toContain('Para 2 Completed');

    setupCardFixture({ examType: 'monthly', quranSyllabusCovered: '' });
    const monthlyHtml = renderCard();
    expect(monthlyHtml).toContain('Monthly Marks Card');
    expect(monthlyHtml).not.toContain('Quran Memorised / Studied');
  });

  it('renders complete Urdu RTL labels when locale is set to ur', () => {
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => (k === LOCALE_STORAGE_KEY ? 'ur' : null),
          setItem: () => {},
        },
      },
    });

    try {
      setupCardFixture({ examType: 'yearly' });
      const html = renderCard();
      expect(html).toContain('سالانہ نمبرات کارڈ');
      expect(html).toContain('تعلیمی کارکردگی');
      expect(html).toContain('کلاس ٹیچر ۱');
      expect(html).toContain('کلاس ٹیچر ۲');
      expect(html).toContain('ناظم امتحانات');
      expect(html).toContain('مہتمم مکتب');
      expect(html).toContain('نمبرات و درجہ بندی کا پیمانہ');
      expect(html).toContain('کل: 90');
      expect(html).toContain('حاضر: 81');
      expect(html).toContain('غیر حاضر: 9');
      expect(html).toContain('نتیجہ');
      expect(html).toContain('مقام / پوزیشن');
      // Numeric/percentage cells keep explicit dir="ltr" isolation even in Urdu RTL mode
      expect(html).toContain('<td dir="ltr" data-a4-num="true"');
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: origWindow,
      });
    }
  });

  it('computes proportional outer preview scale cleanly without collapsing fixed desktop card width', () => {
    // Plenty of room on 1080p monitor -> full 1.0 unscaled preview
    expect(computeResultPreviewScale(900, 900, 780)).toBe(1);
    // 1366x768 laptop (~610px available height, ~820px card scrollHeight) -> scaled ~0.74x cleanly
    const laptopScale = computeResultPreviewScale(820, 610, 820);
    expect(laptopScale).toBeCloseTo(0.7439, 3);
    // Narrow lg: container (e.g. 700px wide with ample height) -> scaled cleanly to fit 820px card
    expect(computeResultPreviewScale(700, 900, 780)).toBeCloseTo(700 / 820, 3);
    // Guard against zero / invalid bounds
    expect(computeResultPreviewScale(0, 600, 800)).toBe(1);
    expect(computeResultPreviewScale(820, 0, 800)).toBe(1);
  });

  it('enforces @page { size: A4 portrait; margin: 8mm; } inside @media print stylesheet', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toMatch(/@media print\s*\{[\s\S]*@page\s*\{\s*size:\s*A4 portrait;\s*margin:\s*8mm;\s*\}/);
  });

  it('renders decimal attendance (28.5 present, 1.5 absent, 30 total) cleanly without trailing .00 noise and enables decimal inputs', () => {
    setupCardFixture({ examType: 'monthly' });
    const base = stateHolder.db.examResults![0];
    const decimalExam: SavedExamResultRecord = {
      ...base,
      id: 'er-decimal-card',
      attendanceObtained: 95,
      attendancePresentDays: 28.5,
      attendanceWorkingDays: 30,
      attendanceSundaysCount: 5,
      attendanceMonths: [{ monthKey: '2026-11', workingDays: 30, presentDays: 28.5 }],
      grandObtained: 270,
      percentage: 90,
    };
    stateHolder.db.examResults = [decimalExam];
    stateHolder.results = applySavedExamResultsToClassResults({
      baseResults: stateHolder.results,
      examResults: [decimalExam],
      session: stateHolder.db.sessions[0],
      settings: stateHolder.db.settings,
    });

    const html = renderCard('/results/st-card-1?examId=er-decimal-card');
    expect(html).toContain('Total: 30');
    expect(html).toContain('P: 28.5');
    expect(html).toContain('A: 1.5');
    expect(html).toContain('>95<');
    expect(html).toContain('>270<');
    expect(html).not.toContain('>270.00<');
    expect(html).not.toContain('>95.00<');

    const attPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/AttendancePage.tsx'), 'utf8');
    const profilePageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/StudentProfilePage.tsx'), 'utf8');
    expect(attPageSrc).toContain('step="0.5"');
    expect(attPageSrc).toContain('inputMode="decimal"');
    expect(attPageSrc).toContain('dir="ltr"');
    expect(attPageSrc).toContain('handleDecimalFocus');
    expect(profilePageSrc).toContain('step="0.5"');
    expect(profilePageSrc).toContain('inputMode="decimal"');
    expect(profilePageSrc).toContain('dir="ltr"');
    expect(profilePageSrc).toContain('handleDecimalFocus');
    expect(profilePageSrc).toContain('mobile-attendance-cards');
  });
});
