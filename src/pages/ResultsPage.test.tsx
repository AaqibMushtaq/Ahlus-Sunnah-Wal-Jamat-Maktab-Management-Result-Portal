import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { StaticRouter } from 'react-router-dom/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageProvider, LOCALE_STORAGE_KEY } from '@/context/LanguageContext';
import {
  applySavedExamResultsToClassResults,
  buildResultsTableLayout,
  resolveEffectiveExamTemplate,
} from '@/lib/maktabModel';
import { createInitialDatabase } from '@/lib/seedData';
import type { ComputedStudentResult, PortalDatabase, SavedExamFieldTemplate, Student } from '@/types/database';

const stateHolder: { db: PortalDatabase; results: ComputedStudentResult[] } = {
  db: createInitialDatabase(),
  results: [],
};

vi.mock('@/context/PortalContext', () => ({
  usePortal: () => ({
    db: stateHolder.db,
    currentSession: stateHolder.db.sessions[0],
    getClassResults: () => stateHolder.results,
    getAllSessionResults: () => stateHolder.results,
    publishExamResult: vi.fn(),
    deleteExamResult: vi.fn(),
    updateExamFieldTemplate: vi.fn(),
    batchUpsertExamResults: vi.fn(async () => ({ ok: true, savedCount: 0 })),
    isSuperAdmin: true,
    assignedMaktabId: null,
    activeMaktabId: 'maktab-lone-masjid',
    activeMaktab: stateHolder.db.maktabs?.[0] ?? null,
    maktabs: stateHolder.db.maktabs ?? [],
  }),
}));

import { ResultsPage } from './ResultsPage';
import { ExamFieldTemplateModal } from '@/components/exams/ExamFieldTemplateEditor';

function buildStudentResult(overrides: Partial<ComputedStudentResult> = {}): ComputedStudentResult {
  const baseDb = createInitialDatabase();
  const student: Student = {
    id: 'st-res-1',
    maktabId: 'maktab-lone-masjid',
    studentCode: 'ASWJ-2026-0001',
    rollNumber: '1',
    fullName: 'Ikhlas Riyaz',
    fatherName: 'Riyaz Ahmad',
    classId: baseDb.classes[0].id,
    sessionId: baseDb.sessions[0].id,
    admissionDate: '2026-09-01',
    quranProgress: 'Para 2',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };
  return {
    student,
    className: baseDb.classes[0].name,
    attendance: {
      totalWorkingDays: 30,
      totalPresentDays: 27,
      totalAbsentDays: 3,
      attendancePercentage: 90,
      attendanceMarks: 90,
      attendanceMaxMarks: 100,
      enteredPeriodsCount: 1,
      totalPeriodsCount: 1,
      hasMissingEntries: false,
      breakdown: [],
    },
    exam: {
      examObtained: 180,
      examMaxMarks: 200,
      configuredExamMaxMarks: 200,
      examPercentage: 90,
      hasMaxMarksMismatch: false,
      enteredSubjectsCount: 4,
      totalSubjectsCount: 4,
      hasMissingMarks: false,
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
    grandTotal: 270,
    grandMaxMarks: 300,
    percentage: 90,
    grade: 'A+',
    gradeRemarks: 'Outstanding',
    isComplete: true,
    isPass: true,
    isRankingEligible: true,
    ineligibilityReason: null,
    officialRank: 1,
    ...overrides,
  };
}

describe('ResultsPage Grouped Headers & Shared ExamFieldTemplateModal UI', () => {
  it('renders default 2-row grouped assessment headers (First Assessment: Adayigi/50, Rawani/30, Tajweed & Qawaid/20, First Assessment Total/100; Second Assessment: Deeniyat/100)', () => {
    const db = createInitialDatabase();
    db.examFieldTemplate = undefined;
    const savedNew = {
      id: 'er-1',
      sessionId: db.sessions[0].id,
      classId: db.classes[0].id,
      studentId: 'st-res-1',
      examType: 'monthly' as const,
      examDate: '2026-12-28',
      examStatus: 'published' as const,
      quranAdayegi: 45,
      quranRawanee: 27,
      quranLehja: 18,
      quranObtained: 90,
      quranMax: 100,
      deeniyaatObtained: 88,
      deeniyaatMax: 100,
      attendanceObtained: 92,
      attendanceMax: 100,
      grandObtained: 270,
      grandMax: 300,
      percentage: 90,
      customScoresByFieldId: {
        'qf-adayegi': 45,
        'qf-rawanee': 27,
        'qf-lehja': 18,
        'df-deeniyaat': 88,
      },
      updatedAt: '2026-12-28T00:00:00Z',
    };
    const [result] = applySavedExamResultsToClassResults({
      baseResults: [buildStudentResult()],
      examResults: [savedNew],
      session: db.sessions[0],
      settings: db.settings,
    });
    stateHolder.db = db;
    stateHolder.results = [result];

    const html = renderToStaticMarkup(
      <StaticRouter location="/results">
        <LanguageProvider>
          <ResultsPage />
        </LanguageProvider>
      </StaticRouter>
    );

    expect(html).toContain('First Assessment');
    expect(html).toContain('100 Marks');
    expect(html).toContain('Adayigi');
    expect(html).toContain('/50');
    expect(html).toContain('Rawani');
    expect(html).toContain('/30');
    expect(html).toContain('Tajweed &amp; Qawaid');
    expect(html).toContain('/20');
    expect(html).toContain('First Assessment Total');
    expect(html).toContain('Second Assessment');
    expect(html).toContain('Deeniyat');
    expect(html).toContain('/100');
    expect(html).toContain('90 / 100');
    expect(html).toContain('88 / 100');
  });

  it('renders custom renamed headers, decimal max marks, and added sub-fields across both assessment groups dynamically', () => {
    const db = createInitialDatabase();
    const customTemplate: SavedExamFieldTemplate = {
      firstAssessmentLabel: 'Oral Check',
      firstAssessmentTotalLabel: 'Oral Total',
      secondAssessmentLabel: 'Written Modules',
      quranFields: [
        { id: 'qf-adayegi', key: 'adayigi', group: 'quran', label: 'Adayigi', maxMarks: 40, order: 0 },
        { id: 'qf-hifz', key: 'hifz', group: 'quran', label: 'Hifz Accuracy', maxMarks: 25.5, order: 1 },
      ],
      deeniyaatFields: [
        { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat', label: 'Deeniyat', maxMarks: 60, order: 0 },
        { id: 'df-fiqh', key: 'fiqh', group: 'deeniyaat', label: 'Fiqh', maxMarks: 40, order: 1 },
      ],
      attendanceLabel: 'Hazri',
      attendanceMaxMarks: 50,
      updatedAt: '2026-12-30T00:00:00Z',
    };
    db.examFieldTemplate = customTemplate;
    stateHolder.db = db;
    stateHolder.results = [
      buildStudentResult({
        grandTotal: 195,
        grandMaxMarks: 215.5,
        savedExam: {
          id: 'er-custom',
          sessionId: db.sessions[0].id,
          classId: db.classes[0].id,
          studentId: 'st-res-1',
          examType: 'monthly',
          examDate: '2026-12-30',
          examStatus: 'published',
          quranAdayegi: 38,
          quranRawanee: 20,
          quranLehja: 0,
          quranObtained: 60.5,
          quranMax: 65.5,
          deeniyaatObtained: 89.5,
          deeniyaatMax: 100,
          attendanceObtained: 45,
          attendanceMax: 50,
          grandObtained: 195,
          grandMax: 215.5,
          percentage: 90.49,
          customScoresByFieldId: {
            'qf-adayegi': 38,
            'qf-hifz': 22.5,
            'df-deeniyaat': 54.5,
            'df-fiqh': 35,
          },
          fieldSchemaSnapshot: customTemplate,
          updatedAt: '2026-12-30T00:00:00Z',
        },
      }),
    ];

    const html = renderToStaticMarkup(
      <StaticRouter location="/results">
        <LanguageProvider>
          <ResultsPage />
        </LanguageProvider>
      </StaticRouter>
    );

    expect(html).toContain('Oral Check');
    expect(html).toContain('65.5 Marks');
    expect(html).toContain('Hifz Accuracy');
    expect(html).toContain('/25.5');
    expect(html).toContain('Oral Total');
    expect(html).toContain('Written Modules');
    expect(html).toContain('Fiqh');
    expect(html).toContain('Hazri');
    expect(html).toContain('215.5');
  });

  it('renders ExamFieldTemplateModal controls unconditionally (section labels, Add Field, Move Up/Down, Reset to Default, min-1 guard)', () => {
    const html = renderToStaticMarkup(
      <LanguageProvider>
        <ExamFieldTemplateModal
          open={true}
          onClose={vi.fn()}
          template={undefined}
          onSave={vi.fn()}
        />
      </LanguageProvider>
    );

    expect(html).toContain('Customize Exam Fields &amp; Out-Of Marks');
    expect(html).toContain('value="First Assessment"');
    expect(html).toContain('value="First Assessment Total"');
    expect(html).toContain('value="Second Assessment"');
    expect(html).toContain('value="Adayigi"');
    expect(html).toContain('value="Rawani"');
    expect(html).toContain('value="Tajweed &amp; Qawaid"');
    expect(html).toContain('value="Deeniyat"');
    expect(html).toContain('Add Field');
    expect(html).toContain('Reset to Default');
    expect(html).toContain('Move up');
    expect(html).toContain('Move down');
  });

  it('fits results table inside desktop viewport (`lg:table-fixed`, folded Roll · Student) and hides redundant Class column when single class is selected', () => {
    const db = createInitialDatabase();
    db.examFieldTemplate = undefined;
    const targetClassId = db.classes[0].id;
    stateHolder.db = db;
    stateHolder.results = [buildStudentResult()];

    // All Classes view: shows Class column + 100% normalized colgroup + folded roll
    const allHtml = renderToStaticMarkup(
      <StaticRouter location="/results">
        <LanguageProvider>
          <ResultsPage />
        </LanguageProvider>
      </StaticRouter>
    );

    expect(allHtml).toContain('data-testid="results-table"');
    expect(allHtml).toContain('lg:table-fixed');
    expect(allHtml).toContain('lg:min-w-0');
    expect(allHtml).toContain('overflow-x-auto lg:overflow-x-visible');
    expect(allHtml).toContain('data-testid="results-class-col"');
    expect(allHtml).toContain('>1 ·</span>');
    expect(allHtml).not.toContain('text-right');
    expect(allHtml).not.toContain('space-x-2');

    // Single Class view (?classId=...): hides redundant Class column to reclaim desktop width
    const singleHtml = renderToStaticMarkup(
      <StaticRouter location={`/results?classId=${encodeURIComponent(targetClassId)}`}>
        <LanguageProvider>
          <ResultsPage />
        </LanguageProvider>
      </StaticRouter>
    );

    expect(singleHtml).not.toContain('data-testid="results-class-col"');
    expect(singleHtml).toContain('First Assessment');
    expect(singleHtml).toContain('Second Assessment');
    expect(singleHtml).toContain('Deeniyat');
    expect(singleHtml).toContain('Grand Total');
    expect(singleHtml).toContain('Rank');
    expect(singleHtml).toContain('Actions');
    expect(singleHtml).toContain('Card');
    expect(singleHtml).toContain('Customize Fields');

    // Guard against mid-word splitting inside <thead> (never break-words)
    const theadMatch = singleHtml.match(/<thead[\s\S]*?<\/thead>/i);
    expect(theadMatch).toBeTruthy();
    expect(theadMatch![0]).toContain('break-normal');
    expect(theadMatch![0]).toContain('hyphens-none');
    expect(theadMatch![0]).not.toContain('break-words');

    // Column width plan verification across default and custom templates
    const defaultTpl = resolveEffectiveExamTemplate(undefined);
    const allPlan = buildResultsTableLayout('all', defaultTpl);
    const singlePlan = buildResultsTableLayout(targetClassId, defaultTpl);
    const sumCols = (p: ReturnType<typeof buildResultsTableLayout>) =>
      Number(
        (
          p.colWidthsPct.student +
          p.colWidthsPct.classCol +
          p.colWidthsPct.quranFields.reduce((s, w) => s + w, 0) +
          p.colWidthsPct.firstAssessmentTotal +
          p.colWidthsPct.deeniyaatFields.reduce((s, w) => s + w, 0) +
          p.colWidthsPct.attendance +
          p.colWidthsPct.grandTotal +
          p.colWidthsPct.percentage +
          p.colWidthsPct.grade +
          p.colWidthsPct.fee +
          p.colWidthsPct.rank +
          p.colWidthsPct.status +
          p.colWidthsPct.actions
        ).toFixed(2)
      );

    expect(allPlan.showClassColumn).toBe(true);
    expect(singlePlan.showClassColumn).toBe(false);
    expect(allPlan.useDesktopFixedFit).toBe(true);
    expect(singlePlan.useDesktopFixedFit).toBe(true);
    expect(allPlan.colWidthsPct.deeniyaatFields[0]).toBeGreaterThanOrEqual(8.5);
    expect(sumCols(allPlan)).toBeCloseTo(100, 1);
    expect(sumCols(singlePlan)).toBeCloseTo(100, 1);

    // Oversized custom templates fall back smoothly instead of crushing numeric columns
    const largeTpl = {
      ...defaultTpl,
      quranFields: Array.from({ length: 6 }, (_, i) => ({
        id: `q-${i}`,
        key: `q-${i}`,
        group: 'quran' as const,
        label: `Q${i}`,
        maxMarks: 20,
        order: i,
      })),
      deeniyaatFields: Array.from({ length: 3 }, (_, i) => ({
        id: `d-${i}`,
        key: `d-${i}`,
        group: 'deeniyaat' as const,
        label: `D${i}`,
        maxMarks: 20,
        order: i,
      })),
    };
    expect(buildResultsTableLayout(targetClassId, largeTpl).useDesktopFixedFit).toBe(false);
  });

  it('renders Urdu RTL Rank and Card column headers and logical arrow direction', () => {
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
      const db = createInitialDatabase();
      stateHolder.db = db;
      stateHolder.results = [buildStudentResult()];
      const html = renderToStaticMarkup(
        <StaticRouter location={`/results?classId=${encodeURIComponent(db.classes[0].id)}`}>
          <LanguageProvider>
            <ResultsPage />
          </LanguageProvider>
        </StaticRouter>
      );

      expect(html).toContain('مقام');
      expect(html).toContain('اقدامات');
      expect(html).toContain('کارڈ');
      expect(html).toContain('←');
    } finally {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: origWindow,
      });
    }
  });
});
