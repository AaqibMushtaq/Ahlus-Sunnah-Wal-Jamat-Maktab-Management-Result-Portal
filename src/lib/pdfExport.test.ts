import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialDatabase } from '@/lib/seedData';
import type { ComputedStudentResult, Student } from '@/types/database';

const addImageSpy = vi.fn();
const saveSpy = vi.fn();
const rectSpy = vi.fn();
const lineSpy = vi.fn();
const textSpy = vi.fn();
const roundedRectSpy = vi.fn();
const setFillColorSpy = vi.fn();
const setDrawColorSpy = vi.fn();
const setTextColorSpy = vi.fn();
const setFontSpy = vi.fn();
const setFontSizeSpy = vi.fn();
const setLineWidthSpy = vi.fn();
const jsPdfCtorSpy = vi.fn();

const mockJsPdfInstance = {
  internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
  addImage: addImageSpy,
  save: saveSpy,
  rect: rectSpy,
  line: lineSpy,
  text: textSpy,
  roundedRect: roundedRectSpy,
  setFillColor: setFillColorSpy,
  setDrawColor: setDrawColorSpy,
  setTextColor: setTextColorSpy,
  setFont: setFontSpy,
  setFontSize: setFontSizeSpy,
  setLineWidth: setLineWidthSpy,
  lastAutoTable: { finalY: 165 },
};

vi.mock('jspdf', () => ({
  default: class MockJsPdf {
    internal = mockJsPdfInstance.internal;
    addImage = addImageSpy;
    save = saveSpy;
    rect = rectSpy;
    line = lineSpy;
    text = textSpy;
    roundedRect = roundedRectSpy;
    setFillColor = setFillColorSpy;
    setDrawColor = setDrawColorSpy;
    setTextColor = setTextColorSpy;
    setFont = setFontSpy;
    setFontSize = setFontSizeSpy;
    setLineWidth = setLineWidthSpy;
    lastAutoTable = mockJsPdfInstance.lastAutoTable;

    constructor(opts?: unknown) {
      jsPdfCtorSpy(opts);
    }
  },
}));

const autoTableSpy = vi.fn();
vi.mock('jspdf-autotable', () => ({
  default: (...args: unknown[]) => autoTableSpy(...args),
}));

const domToCanvasSpy = vi.fn();
vi.mock('modern-screenshot', () => ({
  domToCanvas: (...args: unknown[]) => domToCanvasSpy(...args),
}));

import {
  A4_HEIGHT_MM,
  A4_HEIGHT_PX,
  A4_WIDTH_MM,
  A4_WIDTH_PX,
  PDF_NORMALIZE_CSS,
  computeA4FitDimensions,
  downloadStudentResultPdf,
  normalizeClonedA4Document,
} from './pdfExport';

function buildFixture() {
  const db = createInitialDatabase();
  const session = db.sessions[0];
  const student: Student = {
    id: 'st-pdf-1',
    maktabId: 'maktab-lone-masjid',
    studentCode: 'ASWJ-2026-0001',
    rollNumber: '#1',
    fullName: 'Ikhlas Riyaz',
    fatherName: 'Riyaz Ahmad Bhat',
    classId: db.classes[0].id,
    sessionId: session.id,
    admissionDate: '2026-09-01',
    quranProgress: 'Para 2 Complete',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };

  const result: ComputedStudentResult = {
    student,
    className: 'Class 2 - Nazra',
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
      examObtained: 175,
      examMaxMarks: 200,
      configuredExamMaxMarks: 200,
      examPercentage: 87.5,
      hasMaxMarksMismatch: false,
      enteredSubjectsCount: 4,
      totalSubjectsCount: 4,
      hasMissingMarks: false,
      breakdown: [
        {
          subjectId: 'df-deeniyaat',
          subjectName: 'Deeniyat',
          groupId: 'deeniyaat',
          maxMarks: 100,
          obtainedMarks: 85,
          isAbsent: false,
          remarks: 'Clear response',
        },
      ],
    },
    fee: {
      totalApplicableFee: 200,
      totalPaid: 200,
      totalWaived: 0,
      outstandingFee: 0,
      status: 'CLEARED',
      paymentCount: 1,
    },
    grandTotal: 265,
    grandMaxMarks: 300,
    percentage: 88.33,
    grade: 'A+',
    gradeRemarks: 'Excellent',
    isComplete: true,
    isPass: true,
    isRankingEligible: true,
    ineligibilityReason: null,
    officialRank: 1,
  };

  return { db, session, result };
}

describe('A4 Result Card PDF export', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: origDocument });
  });

  it('preserves exact A4 portrait aspect ratio across normal, wide, and tall captures', () => {
    const exactMmRatio = computeA4FitDimensions(A4_WIDTH_MM * 10, A4_HEIGHT_MM * 10, 0);
    expect(exactMmRatio.x).toBe(0);
    expect(exactMmRatio.y).toBe(0);
    expect(exactMmRatio.width).toBe(A4_WIDTH_MM);
    expect(exactMmRatio.height).toBe(A4_HEIGHT_MM);

    const cssA4 = computeA4FitDimensions(A4_WIDTH_PX * 3, A4_HEIGHT_PX * 3, 0);
    expect(cssA4.x).toBeCloseTo(0, 1);
    expect(cssA4.y).toBe(0);
    expect(cssA4.width).toBeCloseTo(A4_WIDTH_MM, 1);
    expect(cssA4.height).toBeCloseTo(A4_HEIGHT_MM, 1);

    const wide = computeA4FitDimensions(1600, 1000, 0);
    expect(wide.width).toBeCloseTo(A4_WIDTH_MM, 2);
    expect(wide.height).toBeLessThan(A4_HEIGHT_MM);
    expect(wide.width / wide.height).toBeCloseTo(1.6, 3);

    const tall = computeA4FitDimensions(794, 1600, 0);
    expect(tall.height).toBeCloseTo(A4_HEIGHT_MM, 2);
    expect(tall.width).toBeLessThan(A4_WIDTH_MM);
    expect(tall.x).toBeGreaterThan(0);

    const padded = computeA4FitDimensions(A4_WIDTH_PX, A4_HEIGHT_PX, 5);
    expect(padded.x).toBeGreaterThanOrEqual(5);
    expect(padded.y).toBeGreaterThanOrEqual(5);
    expect(padded.width).toBeLessThanOrEqual(A4_WIDTH_MM - 10);
    expect(padded.height).toBeLessThanOrEqual(A4_HEIGHT_MM - 10);
    expect(A4_WIDTH_MM - padded.width - padded.x).toBeCloseTo(padded.x, 2);
    expect(A4_HEIGHT_MM - padded.height - padded.y).toBeCloseTo(padded.y, 2);
  });

  it('captures #official-result-card-a4 DOM via modern-screenshot domToCanvas at 794px scale 2 onto a single A4 page', async () => {
    const { db, session, result } = buildFixture();
    const addedClasses: string[] = [];
    const removedClasses: string[] = [];
    const clonedStyle: Record<string, string> = { transform: 'scale(0.8)' };
    const pillNode = {
      classList: {
        contains: (c: string) => c === 'a4-pill',
        remove: () => {},
      },
      dataset: {} as Record<string, string>,
      style: {} as Record<string, string>,
      getAttribute: () => null,
    };
    const tableNode = {
      tagName: 'TABLE',
      classList: { contains: () => false, remove: () => {} },
      dataset: {} as Record<string, string>,
      style: {} as Record<string, string>,
      getAttribute: () => null,
    };
    const numericCell = {
      tagName: 'TD',
      classList: { contains: () => false, remove: () => {} },
      dataset: { a4Num: 'true' },
      style: {} as Record<string, string>,
      getAttribute: (k: string) => (k === 'dir' ? 'ltr' : null),
    };
    const noPrintChild = {
      classList: {
        contains: (c: string) => c === 'no-print',
        remove: () => {},
      },
      dataset: {} as Record<string, string>,
      style: {} as Record<string, string>,
      getAttribute: () => null,
    };
    const outcomeTile = {
      classList: {
        contains: (c: string) => c === 'a4-outcome-card',
        remove: () => {},
      },
      dataset: {} as Record<string, string>,
      style: {
        backgroundImage: 'linear-gradient(180deg, #0F1E36 0%, #15803D 100%)',
      } as Record<string, string>,
      getAttribute: () => null,
    };
    const insertedNodes: Array<{ attrs: Record<string, string>; textContent: string | null }> = [];
    const mockCardElement = {
      id: 'official-result-card-a4',
      scrollHeight: 900,
      offsetWidth: A4_WIDTH_PX,
    } as unknown as HTMLElement;

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {},
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        fonts: { ready: Promise.resolve() },
        documentElement: { getAttribute: () => 'ltr' },
        getElementById: (id: string) => (id === 'official-result-card-a4' ? mockCardElement : null),
        createElement: () => {
          const node = {
            attrs: {} as Record<string, string>,
            textContent: '' as string | null,
            setAttribute: (k: string, v: string) => {
              node.attrs[k] = v;
            },
          };
          return node;
        },
      },
    });

    domToCanvasSpy.mockImplementation(
      async (
        _el: unknown,
        opts: {
          onCloneNode?: (node: unknown) => void;
        }
      ) => {
        opts.onCloneNode?.({
          classList: {
            add: (cls: string) => addedClasses.push(cls),
            remove: (cls: string) => removedClasses.push(cls),
          },
          style: clonedStyle,
          setAttribute: () => {},
          firstChild: null,
          insertBefore: (node: { attrs: Record<string, string>; textContent: string | null }) => {
            insertedNodes.push(node);
          },
          querySelectorAll: () => [pillNode, tableNode, numericCell, noPrintChild, outcomeTile],
        });
        return {
          width: A4_WIDTH_PX * 2,
          height: 900 * 2,
          toDataURL: () => 'data:image/png;base64,MOCK_A4_CARD',
        };
      }
    );

    await downloadStudentResultPdf(result, session, db.settings, db.examFieldTemplate);

    expect(domToCanvasSpy).toHaveBeenCalledTimes(1);
    const [capturedNode, captureOpts] = domToCanvasSpy.mock.calls[0];
    expect(capturedNode).toBe(mockCardElement);
    expect(captureOpts.width).toBe(A4_WIDTH_PX);
    expect(captureOpts.height).toBe(900);
    expect(captureOpts.scale).toBe(2);
    expect(captureOpts.backgroundColor).toBe('#FFFFFF');
    expect(captureOpts.features).toEqual({ restoreScrollPosition: false });
    expect(captureOpts.fetch).toEqual({ requestInit: { mode: 'cors', cache: 'force-cache' } });
    expect(captureOpts.font).toEqual({ preferredFormat: 'woff2' });
    expect(typeof captureOpts.filter).toBe('function');

    expect(addedClasses).toContain('pdf-capture-a4');
    expect(removedClasses).toContain('overflow-hidden');
    expect(removedClasses).toContain('min-h-[297mm]');
    expect(removedClasses).toContain('mt-auto');
    expect(clonedStyle.transform).toBe('none');
    expect(clonedStyle.overflow).toBe('visible');
    expect(clonedStyle.boxSizing).toBe('border-box');
    expect(clonedStyle.lineHeight).toBe('1.35');
    expect(clonedStyle.width).toBe(`${A4_WIDTH_PX}px`);
    expect(clonedStyle.minHeight).toBe('0');
    expect(clonedStyle.height).toBe('auto');

    expect(pillNode.style.display).toBe('inline-block');
    expect(pillNode.style.verticalAlign).toBe('middle');
    expect(pillNode.style.lineHeight).toBe('1.2');
    expect(pillNode.style.padding).toBe('3px 10px');
    expect(tableNode.style.tableLayout).toBe('fixed');
    expect(numericCell.style.letterSpacing).toBe('normal');
    expect(numericCell.style.direction).toBe('ltr');
    expect(noPrintChild.style.display).toBe('none');
    expect(outcomeTile.style.backgroundImage).toBe('linear-gradient(180deg, #0F1E36 0%, #15803D 100%)');
    expect(outcomeTile.style.boxSizing).toBe('border-box');

    expect(insertedNodes).toHaveLength(1);
    expect(insertedNodes[0].attrs['data-pdf-normalize']).toBe('true');
    expect(insertedNodes[0].textContent).toBe(PDF_NORMALIZE_CSS);
    expect(PDF_NORMALIZE_CSS).toContain('.pdf-capture-a4 .a4-pill');
    expect(PDF_NORMALIZE_CSS).toContain('display: inline-block !important');
    expect(PDF_NORMALIZE_CSS).toContain('line-height: 1.2 !important');
    expect(PDF_NORMALIZE_CSS).toContain('padding: 3px 10px !important');
    expect(PDF_NORMALIZE_CSS).toContain('table-layout: fixed !important');
    expect(PDF_NORMALIZE_CSS).toContain('vertical-align: middle !important');
    expect(PDF_NORMALIZE_CSS).toContain('letter-spacing: normal !important');

    expect(jsPdfCtorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      })
    );
    expect(addImageSpy).toHaveBeenCalledTimes(1);
    expect(addImageSpy.mock.calls[0][0]).toBe('data:image/png;base64,MOCK_A4_CARD');
    expect(addImageSpy.mock.calls[0][1]).toBe('PNG');
    // 8mm balanced horizontal margins (210 - 16 = 194mm) and vertically centered height (no stretch to 297mm)
    expect(addImageSpy.mock.calls[0][2]).toBeCloseTo(8, 1);
    expect(addImageSpy.mock.calls[0][3]).toBeGreaterThan(8);
    expect(addImageSpy.mock.calls[0][4]).toBeCloseTo(194, 0);
    expect(addImageSpy.mock.calls[0][5]).toBeLessThan(281);
    expect(saveSpy).toHaveBeenCalledWith('1_Ikhlas_Riyaz_Result.pdf');
    expect(autoTableSpy).not.toHaveBeenCalled();
  });

  it('stages narrow mobile cards into a temporary 794px offscreen host before domToCanvas and cleans it up afterwards', async () => {
    const { db, session, result } = buildFixture();
    const removedNodes: unknown[] = [];
    const bodyChildren: unknown[] = [];

    const stagedClone = {
      id: 'official-result-card-a4',
      scrollHeight: 940,
      offsetWidth: A4_WIDTH_PX,
      classList: { add: () => {}, remove: () => {} },
      style: {} as Record<string, string>,
      setAttribute: () => {},
      querySelectorAll: () => [],
    };
    const mobileCardElement = {
      id: 'official-result-card-a4',
      scrollHeight: 1200,
      offsetWidth: 375,
      cloneNode: vi.fn(() => stagedClone),
    } as unknown as HTMLElement;

    const createdHosts: Array<{
      attrs: Record<string, string>;
      style: Record<string, string>;
      children: unknown[];
      parentNode: { removeChild: (n: unknown) => void } | null;
      setAttribute: (k: string, v: string) => void;
      appendChild: (c: unknown) => void;
    }> = [];

    const mockBody = {
      appendChild: (el: { parentNode?: unknown }) => {
        el.parentNode = mockBody;
        bodyChildren.push(el);
      },
      removeChild: (el: unknown) => {
        removedNodes.push(el);
      },
    };

    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        fonts: { ready: Promise.resolve() },
        documentElement: { getAttribute: () => 'ltr' },
        body: mockBody,
        getElementById: (id: string) => (id === 'official-result-card-a4' ? mobileCardElement : null),
        createElement: (tag: string) => {
          const el = {
            tag,
            attrs: {} as Record<string, string>,
            style: {} as Record<string, string>,
            children: [] as unknown[],
            parentNode: null as { removeChild: (n: unknown) => void } | null,
            textContent: '' as string | null,
            setAttribute: (k: string, v: string) => {
              el.attrs[k] = v;
            },
            appendChild: (c: unknown) => {
              el.children.push(c);
            },
          };
          if (tag === 'div') createdHosts.push(el);
          return el;
        },
      },
    });

    domToCanvasSpy.mockResolvedValue({
      width: A4_WIDTH_PX * 2,
      height: 940 * 2,
      toDataURL: () => 'data:image/png;base64,MOCK_MOBILE_STAGED',
    });

    await downloadStudentResultPdf(result, session, db.settings, db.examFieldTemplate);

    expect(createdHosts).toHaveLength(1);
    expect(createdHosts[0].attrs['data-a4-offscreen-host']).toBe('true');
    expect(createdHosts[0].style.width).toBe(`${A4_WIDTH_PX}px`);
    expect(createdHosts[0].children).toContain(stagedClone);
    expect(domToCanvasSpy).toHaveBeenCalledTimes(1);
    expect(domToCanvasSpy.mock.calls[0][0]).toBe(stagedClone);
    expect(removedNodes).toContain(createdHosts[0]);
    expect(saveSpy).toHaveBeenCalledWith('1_Ikhlas_Riyaz_Result.pdf');
  });

  it('normalizes ancestor viewport locks, flex-col stretch classes, and preserves horizontal justify-between rows inside onclone', () => {
    const makeClassList = (initial: string[]) => {
      const set = new Set(initial);
      return {
        add: (c: string) => set.add(c),
        remove: (c: string) => set.delete(c),
        contains: (c: string) => set.has(c),
        toArray: () => Array.from(set),
      };
    };

    const grandParent = {
      parentElement: null,
      classList: makeClassList(['h-dvh', 'overflow-hidden']),
      style: { height: '100dvh', overflow: 'hidden' } as Record<string, string>,
    };
    const parentStage = {
      parentElement: grandParent,
      classList: makeClassList(['lg:overflow-hidden', 'min-h-[297mm]', 'h-screen']),
      style: { transform: 'scale(0.74)', overflow: 'hidden' } as Record<string, string>,
    };
    const verticalColChild = {
      classList: makeClassList(['flex-col', 'justify-between', 'mt-auto']),
      style: {} as Record<string, string>,
    };
    const horizontalBarChild = {
      classList: makeClassList(['flex', 'items-center', 'justify-between']),
      style: {} as Record<string, string>,
    };
    const clonedRoot = {
      parentElement: parentStage,
      classList: makeClassList(['overflow-hidden', 'min-h-[297mm]']),
      style: {} as Record<string, string>,
      querySelectorAll: () => [verticalColChild, horizontalBarChild],
    };

    normalizeClonedA4Document(null, clonedRoot as unknown as HTMLElement);

    expect(grandParent.classList.contains('h-dvh')).toBe(false);
    expect(grandParent.classList.contains('overflow-hidden')).toBe(false);
    expect(grandParent.style.overflow).toBe('visible');
    expect(grandParent.style.height).toBe('auto');

    expect(parentStage.classList.contains('h-screen')).toBe(false);
    expect(parentStage.classList.contains('min-h-[297mm]')).toBe(false);
    expect(parentStage.style.transform).toBe('none');

    expect(verticalColChild.classList.contains('justify-between')).toBe(false);
    expect(verticalColChild.classList.contains('mt-auto')).toBe(false);
    expect(horizontalBarChild.classList.contains('justify-between')).toBe(true);
    expect(clonedRoot.classList.contains('pdf-capture-a4')).toBe(true);
  });

  it('mounts cloned card inside an isolated 794px offscreen host on body and enforces normal letter-spacing on numeric cells', () => {
    const makeClassList = (initial: string[] = []) => {
      const set = new Set(initial);
      return {
        add: (c: string) => set.add(c),
        remove: (c: string) => set.delete(c),
        contains: (c: string) => set.has(c),
      };
    };

    const siblingShell = { style: {} as Record<string, string> };
    const offscreenHostChildren: unknown[] = [];
    const createdNodes: Array<{
      tag: string;
      attrs: Record<string, string>;
      style: Record<string, string>;
      textContent: string | null;
      setAttribute: (k: string, v: string) => void;
      appendChild: (c: unknown) => void;
    }> = [];

    const mockNumericCell = {
      classList: makeClassList(),
      dataset: { a4Num: 'true' },
      style: {} as Record<string, string>,
      getAttribute: (k: string) => (k === 'dir' ? 'ltr' : null),
    };

    const clonedCard = {
      parentElement: null,
      classList: makeClassList(['overflow-hidden']),
      style: { transform: 'scale(0.7)' } as Record<string, string>,
      querySelectorAll: () => [mockNumericCell],
    };

    const bodyChildren: unknown[] = [siblingShell];
    const bodyObj = {
      children: bodyChildren,
      style: {} as Record<string, string>,
      appendChild: (n: unknown) => bodyChildren.push(n),
    };

    const mockDoc = {
      documentElement: { getAttribute: (k: string) => (k === 'dir' ? 'rtl' : null) },
      head: { appendChild: () => {} },
      body: bodyObj,
      createElement: (tag: string) => {
        const el = {
          tag,
          attrs: {} as Record<string, string>,
          style: {} as Record<string, string>,
          textContent: '' as string | null,
          setAttribute: (k: string, v: string) => {
            el.attrs[k] = v;
          },
          appendChild: (c: unknown) => {
            offscreenHostChildren.push(c);
          },
        };
        createdNodes.push(el);
        return el;
      },
    };

    normalizeClonedA4Document(mockDoc as unknown as Document, clonedCard as unknown as HTMLElement);

    const host = createdNodes.find((n) => n.attrs['data-a4-offscreen-host'] === 'true');
    expect(host).toBeDefined();
    expect(host!.style.width).toBe(`${A4_WIDTH_PX}px`);
    expect(host!.style.overflow).toBe('visible');
    expect(host!.style.transform).toBe('none');
    expect(host!.attrs.dir).toBe('rtl');
    expect(siblingShell.style.display).toBe('none');
    expect(offscreenHostChildren).toContain(clonedCard);
    expect(mockNumericCell.style.letterSpacing).toBe('normal');
  });

  it('falls back cleanly to vector PDF generation when no DOM element is present', async () => {
    const { db, session, result } = buildFixture();
    await downloadStudentResultPdf(result, session, db.settings, db.examFieldTemplate);

    expect(domToCanvasSpy).not.toHaveBeenCalled();
    expect(autoTableSpy).toHaveBeenCalled();
    expect(saveSpy).toHaveBeenCalledWith('1_Ikhlas_Riyaz_Result.pdf');
  });
});
