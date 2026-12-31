import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AcademicSession,
  ApplicationSettings,
  ComputedStudentResult,
  FeePayment,
  SavedExamFieldTemplate,
  Student,
} from '@/types/database';
import {
  buildDynamicResultsTableExport,
  formatExamCardTitle,
  formatRollNoPlain,
  resolveDisplayExamTemplate,
  resolveScopedResultRowBadge,
} from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatCompactMark, formatDate, formatNumber, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const A4_WIDTH_PX = 794;
export const A4_HEIGHT_PX = 1123;

export interface A4FitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DownloadStudentPdfOptions {
  element?: HTMLElement | null;
  scale?: number;
}

/** Fits a captured image proportionally inside a 210mm × 297mm A4 portrait sheet centered with balanced margins. */
export function computeA4FitDimensions(
  imgWidthPx: number,
  imgHeightPx: number,
  paddingMm = 0
): A4FitRect {
  const availW = Math.max(1, A4_WIDTH_MM - paddingMm * 2);
  const availH = Math.max(1, A4_HEIGHT_MM - paddingMm * 2);
  if (
    !Number.isFinite(imgWidthPx) ||
    !Number.isFinite(imgHeightPx) ||
    imgWidthPx <= 0 ||
    imgHeightPx <= 0
  ) {
    return { x: paddingMm, y: paddingMm, width: availW, height: availH };
  }
  const scale = Math.min(availW / imgWidthPx, availH / imgHeightPx);
  const width = Number((imgWidthPx * scale).toFixed(4));
  const height = Number((imgHeightPx * scale).toFixed(4));
  const x = Number(((A4_WIDTH_MM - width) / 2).toFixed(4));
  const y = Number(((A4_HEIGHT_MM - height) / 2).toFixed(4));
  return { x, y, width, height };
}

export function buildStudentResultPdfFilename(result: ComputedStudentResult): string {
  return `${formatRollNoPlain(result.student.rollNumber)}_${result.student.fullName.replace(/\s+/g, '_')}_Result.pdf`;
}

export const PDF_NORMALIZE_CSS = `
.pdf-capture-a4,
.pdf-capture-a4 * {
  box-sizing: border-box !important;
}
.pdf-capture-a4 {
  width: 794px !important;
  max-width: 794px !important;
  min-width: 794px !important;
  height: auto !important;
  min-height: 0 !important;
  max-height: none !important;
  overflow: visible !important;
  transform: none !important;
  margin: 0 !important;
  line-height: 1.35 !important;
  word-break: normal !important;
  overflow-wrap: normal !important;
  hyphens: none !important;
}
.pdf-capture-a4 .a4-pill {
  display: inline-block !important;
  vertical-align: middle !important;
  line-height: 1.2 !important;
  padding: 3px 10px !important;
  text-align: center !important;
  box-sizing: border-box !important;
}
.pdf-capture-a4 .a4-cell {
  overflow: visible !important;
  line-height: 1.35 !important;
  word-break: normal !important;
  overflow-wrap: normal !important;
  hyphens: none !important;
}
.pdf-capture-a4 [data-a4-num="true"],
.pdf-capture-a4 td[dir="ltr"],
.pdf-capture-a4 .ltr-num {
  letter-spacing: normal !important;
  font-variant-numeric: tabular-nums !important;
  direction: ltr !important;
}
.pdf-capture-a4 .a4-header-bar,
.pdf-capture-a4 .a4-outcome-card {
  display: table !important;
  width: 100% !important;
  table-layout: fixed !important;
}
.pdf-capture-a4 .a4-header-bar > :first-child,
.pdf-capture-a4 .a4-outcome-card > :first-child {
  display: table-cell !important;
  vertical-align: middle !important;
  text-align: start !important;
}
.pdf-capture-a4 .a4-header-bar > :last-child,
.pdf-capture-a4 .a4-outcome-card > :last-child {
  display: table-cell !important;
  vertical-align: middle !important;
  text-align: end !important;
  white-space: nowrap !important;
}
.pdf-capture-a4 table {
  table-layout: fixed !important;
  width: 100% !important;
  border-collapse: collapse !important;
  font-variant-numeric: tabular-nums !important;
}
.pdf-capture-a4 table td,
.pdf-capture-a4 table th {
  box-sizing: border-box !important;
  line-height: 1.35 !important;
  vertical-align: middle !important;
  padding: 6px 10px !important;
}
.pdf-capture-a4 svg {
  display: inline-block !important;
  vertical-align: middle !important;
}
`;

const STRIP_LAYOUT_CLASSES = [
  'overflow-hidden',
  'lg:overflow-hidden',
  'min-h-[297mm]',
  'sm:min-h-[297mm]',
  'print:min-h-[297mm]',
  'h-screen',
  'h-dvh',
  'mt-auto',
];

export function normalizeClonedA4Node(
  clonedEl: HTMLElement,
  docRef?: Document | null
): void {
  const targetDoc =
    docRef ??
    (typeof clonedEl.ownerDocument !== 'undefined' ? clonedEl.ownerDocument : undefined) ??
    (typeof document !== 'undefined' ? document : undefined);

  STRIP_LAYOUT_CLASSES.forEach((cls) => clonedEl.classList?.remove(cls));
  clonedEl.classList?.remove('justify-between');
  clonedEl.classList?.add('pdf-capture-a4');

  const docDir = targetDoc?.documentElement?.getAttribute?.('dir');
  if (docDir && clonedEl.setAttribute) {
    clonedEl.setAttribute('dir', docDir);
  }

  if (clonedEl.style) {
    clonedEl.style.boxSizing = 'border-box';
    clonedEl.style.width = `${A4_WIDTH_PX}px`;
    clonedEl.style.maxWidth = `${A4_WIDTH_PX}px`;
    clonedEl.style.minWidth = `${A4_WIDTH_PX}px`;
    clonedEl.style.minHeight = '0';
    clonedEl.style.height = 'auto';
    clonedEl.style.maxHeight = 'none';
    clonedEl.style.overflow = 'visible';
    clonedEl.style.transform = 'none';
    clonedEl.style.lineHeight = '1.35';
    clonedEl.style.wordBreak = 'normal';
    clonedEl.style.hyphens = 'none';
    clonedEl.style.margin = '0';
    clonedEl.style.boxShadow = 'none';
  }

  clonedEl.querySelectorAll?.('*')?.forEach((node) => {
    STRIP_LAYOUT_CLASSES.forEach((cls) => node.classList?.remove(cls));
    if (node.classList?.contains('flex-col')) {
      node.classList.remove('justify-between');
    }

    if (
      (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) ||
      (node && typeof node === 'object' && 'style' in node)
    ) {
      const htmlNode = node as HTMLElement;
      htmlNode.style.boxSizing = 'border-box';

      if (
        htmlNode.classList?.contains('no-print') ||
        htmlNode.classList?.contains('a4-mobile-only') ||
        htmlNode.dataset?.pdfExclude === 'true'
      ) {
        htmlNode.style.display = 'none';
        return;
      }

      if (htmlNode.classList?.contains('a4-desktop-table')) {
        htmlNode.style.display = 'block';
        htmlNode.style.overflow = 'visible';
      }
      if (htmlNode.classList?.contains('a4-grid-2')) {
        htmlNode.style.display = 'grid';
        htmlNode.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
      }
      if (htmlNode.classList?.contains('a4-grid-4')) {
        htmlNode.style.display = 'grid';
        htmlNode.style.gridTemplateColumns = 'repeat(4, minmax(0, 1fr))';
      }
      if (htmlNode.classList?.contains('a4-grid-row2')) {
        htmlNode.style.display = 'grid';
        htmlNode.style.gridTemplateColumns = '1.6fr 0.55fr 1.2fr 0.95fr';
      }
      if (htmlNode.classList?.contains('a4-pill')) {
        htmlNode.style.display = 'inline-block';
        htmlNode.style.verticalAlign = 'middle';
        htmlNode.style.lineHeight = '1.2';
        htmlNode.style.padding = '3px 10px';
        htmlNode.style.textAlign = 'center';
      }
      if (htmlNode.dataset?.a4Num === 'true' || htmlNode.getAttribute?.('dir') === 'ltr') {
        htmlNode.style.letterSpacing = 'normal';
        htmlNode.style.direction = 'ltr';
      }
      const tag = (htmlNode as { tagName?: string }).tagName?.toUpperCase();
      if (tag === 'TABLE') {
        htmlNode.style.tableLayout = 'fixed';
        htmlNode.style.width = '100%';
        htmlNode.style.borderCollapse = 'collapse';
      } else if (tag === 'TD' || tag === 'TH') {
        htmlNode.style.verticalAlign = 'middle';
        htmlNode.style.lineHeight = '1.35';
      }
    }
  });

  // Scope normalization CSS directly inside the cloned root (applies inside SVG <foreignObject>)
  const styleCreator = targetDoc?.createElement ? targetDoc : null;
  if (styleCreator) {
    const styleEl = styleCreator.createElement('style');
    styleEl.setAttribute('data-pdf-normalize', 'true');
    styleEl.textContent = PDF_NORMALIZE_CSS;
    if (typeof clonedEl.insertBefore === 'function') {
      clonedEl.insertBefore(styleEl, clonedEl.firstChild ?? null);
    } else if (typeof clonedEl.appendChild === 'function') {
      clonedEl.appendChild(styleEl);
    }
  }
}

/**
 * Normalizes a cloned DOM tree inside an isolated 794px offscreen A4 container: strips transforms,
 * viewport locks, overflow clips, and stretch helpers; enforces table-fixed geometry and pill CSS.
 */
export function normalizeClonedA4Document(clonedDoc: Document | null | undefined, clonedEl: HTMLElement): void {
  if (
    clonedDoc &&
    typeof clonedDoc.createElement === 'function' &&
    clonedDoc.body &&
    typeof clonedDoc.body.appendChild === 'function'
  ) {
    const offscreenHost = clonedDoc.createElement('div');
    offscreenHost.setAttribute('data-a4-offscreen-host', 'true');
    if (offscreenHost.style) {
      offscreenHost.style.position = 'relative';
      offscreenHost.style.width = `${A4_WIDTH_PX}px`;
      offscreenHost.style.maxWidth = `${A4_WIDTH_PX}px`;
      offscreenHost.style.margin = '0';
      offscreenHost.style.padding = '0';
      offscreenHost.style.backgroundColor = '#FFFFFF';
      offscreenHost.style.transform = 'none';
      offscreenHost.style.overflow = 'visible';
      const docDir = clonedDoc.documentElement?.getAttribute?.('dir');
      if (docDir) offscreenHost.setAttribute('dir', docDir);
    }

    Array.from(clonedDoc.body.children || []).forEach((sibling) => {
      if (
        (typeof HTMLElement !== 'undefined' && sibling instanceof HTMLElement) ||
        (sibling && typeof sibling === 'object' && 'style' in sibling)
      ) {
        (sibling as HTMLElement).style.display = 'none';
      }
    });

    offscreenHost.appendChild(clonedEl);
    clonedDoc.body.style.margin = '0';
    clonedDoc.body.style.padding = '0';
    clonedDoc.body.style.backgroundColor = '#FFFFFF';
    clonedDoc.body.style.overflow = 'visible';
    clonedDoc.body.appendChild(offscreenHost);
  } else {
    let ancestor = clonedEl.parentElement;
    while (ancestor) {
      STRIP_LAYOUT_CLASSES.forEach((cls) => ancestor?.classList?.remove(cls));
      if (ancestor.style) {
        ancestor.style.transform = 'none';
        ancestor.style.height = 'auto';
        ancestor.style.minHeight = '0';
        ancestor.style.maxHeight = 'none';
        ancestor.style.overflow = 'visible';
        ancestor.style.margin = '0';
      }
      ancestor = ancestor.parentElement;
    }

    clonedDoc
      ?.querySelectorAll?.('[data-a4-transform-layer], [data-a4-scale-wrapper]')
      ?.forEach((wrapper) => {
        STRIP_LAYOUT_CLASSES.forEach((cls) => wrapper.classList?.remove(cls));
        if (
          (typeof HTMLElement !== 'undefined' && wrapper instanceof HTMLElement) ||
          (wrapper && typeof wrapper === 'object' && 'style' in wrapper)
        ) {
          const el = wrapper as HTMLElement;
          el.style.transform = 'none';
          el.style.width = `${A4_WIDTH_PX}px`;
          el.style.maxWidth = `${A4_WIDTH_PX}px`;
          el.style.height = 'auto';
          el.style.minHeight = '0';
          el.style.overflow = 'visible';
        }
      });
  }

  normalizeClonedA4Node(clonedEl, clonedDoc);

  if (clonedDoc && typeof clonedDoc.createElement === 'function' && clonedDoc.head?.appendChild) {
    const headStyle = clonedDoc.createElement('style');
    headStyle.setAttribute('data-pdf-normalize', 'true');
    headStyle.textContent = PDF_NORMALIZE_CSS;
    clonedDoc.head.appendChild(headStyle);
  }
}

/** Captures the rendered A4 Result Card DOM element pixel-faithfully via modern-screenshot into a single A4 portrait PDF. */
export async function captureA4ElementToPdf(
  element: HTMLElement,
  filename: string,
  options?: { scale?: number }
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const { domToCanvas } = await import('modern-screenshot');
  const captureScale = Math.max(2, options?.scale ?? 2);

  // If element is narrower than desktop A4 width (e.g. mobile capture), measure in a temporary 794px offscreen host
  let offscreenHost: HTMLDivElement | null = null;
  let captureTarget: HTMLElement = element;

  try {
    if (
      typeof element.cloneNode === 'function' &&
      typeof element.offsetWidth === 'number' &&
      element.offsetWidth > 0 &&
      element.offsetWidth < 720 &&
      document.body &&
      typeof document.createElement === 'function'
    ) {
      offscreenHost = document.createElement('div');
      offscreenHost.setAttribute('data-a4-offscreen-host', 'true');
      offscreenHost.style.position = 'fixed';
      offscreenHost.style.left = '-99999px';
      offscreenHost.style.top = '0';
      offscreenHost.style.width = `${A4_WIDTH_PX}px`;
      offscreenHost.style.backgroundColor = '#FFFFFF';
      offscreenHost.style.pointerEvents = 'none';
      const docDir = document.documentElement?.getAttribute?.('dir');
      if (docDir) offscreenHost.setAttribute('dir', docDir);

      const staged = element.cloneNode(true) as HTMLElement;
      normalizeClonedA4Node(staged, document);
      offscreenHost.appendChild(staged);
      document.body.appendChild(offscreenHost);
      captureTarget = staged;
    }

    const naturalHeight = Math.max(
      captureTarget.scrollHeight || 0,
      captureTarget.offsetHeight || 0,
      700
    );

    const canvas = await domToCanvas(captureTarget, {
      width: A4_WIDTH_PX,
      height: naturalHeight,
      scale: captureScale,
      backgroundColor: '#FFFFFF',
      features: {
        restoreScrollPosition: false,
      },
      fetch: {
        requestInit: {
          mode: 'cors',
          cache: 'force-cache',
        },
      },
      font: {
        preferredFormat: 'woff2',
      },
      filter: (node) => {
        if (typeof HTMLElement !== 'undefined' && node instanceof HTMLElement) {
          return !(
            node.classList.contains('no-print') ||
            node.classList.contains('a4-mobile-only') ||
            node.dataset.pdfExclude === 'true'
          );
        }
        return true;
      },
      onCloneNode: (cloned) => {
        if (cloned && typeof cloned === 'object' && 'style' in cloned) {
          normalizeClonedA4Node(cloned as HTMLElement, document);
        }
      },
    });

    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
      return false;
    }

    const imgData = canvas.toDataURL('image/png', 1.0);
    const fit = computeA4FitDimensions(canvas.width, canvas.height, 8);
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    doc.addImage(imgData, 'PNG', fit.x, fit.y, fit.width, fit.height, undefined, 'FAST');
    doc.save(filename);
    return true;
  } finally {
    if (offscreenHost?.parentNode) {
      offscreenHost.parentNode.removeChild(offscreenHost);
    }
  }
}

/**
 * Downloads an Official Academic Result Card as a single-page A4 PDF identical to
 * the rendered website Result Card when DOM capture is available, with vector fallback.
 */
export async function downloadStudentResultPdf(
  result: ComputedStudentResult,
  session: AcademicSession,
  settings: ApplicationSettings,
  activeTemplate?: SavedExamFieldTemplate,
  options?: DownloadStudentPdfOptions
): Promise<void> {
  const filename = buildStudentResultPdfFilename(result);
  const targetElement =
    options?.element ??
    (typeof document !== 'undefined' ? document.getElementById('official-result-card-a4') : null);

  if (targetElement) {
    try {
      const captured = await captureA4ElementToPdf(targetElement, filename, {
        scale: options?.scale,
      });
      if (captured) return;
    } catch (err) {
      console.warn('A4 Result Card DOM capture failed; using vector PDF fallback:', err);
    }
  }

  renderFallbackStudentResultPdf(result, session, settings, activeTemplate, filename);
}

/** Vector jsPDF fallback used only in non-DOM test/headless contexts. */
export function renderFallbackStudentResultPdf(
  result: ComputedStudentResult,
  session: AcademicSession,
  settings: ApplicationSettings,
  activeTemplate?: SavedExamFieldTemplate,
  filename?: string
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // 1. Clean Navy Masthead (NO pills, NO exam type badges, NO date chips)
  doc.setFillColor(15, 30, 54); // #0F1E36
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setDrawColor(197, 155, 39); // #C59B27
  doc.setLineWidth(0.9);
  doc.line(0, 34, pageWidth, 34);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(197, 155, 39);
  doc.text(UMBRELLA_NAME.toUpperCase(), pageWidth / 2, 8.5, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(settings.organizationName.toUpperCase(), pageWidth / 2, 16, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(235, 226, 200);
  doc.text('OFFICIAL ACADEMIC RESULT CARD', pageWidth / 2, 22.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(220, 228, 236);
  doc.text(`Session: ${session.name}`, pageWidth / 2, 29, { align: 'center' });

  // 2. Student Details Box (No Student ID, No Fee Status, Plain Roll No.)
  const quranStudiedText = (
    result.savedExam?.quranSyllabusCovered ||
    result.student.quranProgress ||
    ''
  ).trim();
  const boxHeight = quranStudiedText ? 34 : 27;

  doc.setTextColor(15, 30, 54);
  doc.setFillColor(250, 248, 243);
  doc.roundedRect(14, 40, pageWidth - 28, boxHeight, 2.5, 2.5, 'F');
  doc.setDrawColor(227, 220, 201);
  doc.roundedRect(14, 40, pageWidth - 28, boxHeight, 2.5, 2.5, 'S');
  doc.setFillColor(197, 155, 39);
  doc.rect(14, 40, 1.5, boxHeight, 'F');

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Student Name:', 19, 48);
  doc.text('Class:', 19, 55.5);
  doc.text('Exam Type:', 19, 63);

  doc.setFont('helvetica', 'normal');
  doc.text(result.student.fullName, 50, 48);
  doc.text(result.className, 50, 55.5);
  doc.text(formatExamCardTitle(result.savedExam?.examType ?? 'monthly'), 50, 63);

  doc.setFont('helvetica', 'bold');
  doc.text("Father's Name:", 112, 48);
  doc.text('Roll No.:', 112, 55.5);
  doc.text('Exam Date:', 112, 63);

  doc.setFont('helvetica', 'normal');
  doc.text(result.student.fatherName, 144, 48);
  doc.text(formatRollNoPlain(result.student.rollNumber), 144, 55.5);
  doc.text(result.savedExam?.examDate ? formatDate(result.savedExam.examDate) : '—', 144, 63);

  if (quranStudiedText) {
    doc.setFont('helvetica', 'bold');
    doc.text('Quran Studied:', 19, 70);
    doc.setFont('helvetica', 'normal');
    doc.text(quranStudiedText, 50, 70);
  }

  let currentY = 40 + boxHeight + 7;

  // 3. Academic Performance Table (6 columns, grouped highlights, NO progress bars)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 30, 54);
  doc.text(
    `ACADEMIC PERFORMANCE   •   Max Marks: ${formatCompactMark(result.grandMaxMarks)}`,
    14,
    currentY
  );

  const displayTpl = resolveDisplayExamTemplate(result.savedExam, activeTemplate);
  const quranRows = result.exam.breakdown.filter((b) => b.groupId === 'quran');
  const hasMultipleQuranRows = quranRows.length > 1;
  const quranSubObt = quranRows.reduce((s, r) => s + (r.obtainedMarks ?? 0), 0);
  const quranSubMax = quranRows.reduce((s, r) => s + r.maxMarks, 0);
  const examRowsBody: string[][] = [];

  result.exam.breakdown.forEach((s, idx) => {
    const isQuran = s.groupId === 'quran';
    const rowKind = isQuran
      ? hasMultipleQuranRows
        ? 'quran_component'
        : 'quran_subtotal'
      : s.groupId === 'deeniyaat' || s.subjectName.toLowerCase().includes('deen')
        ? 'deeniyaat'
        : 'other_subject';
    const badge = resolveScopedResultRowBadge({
      rowKind,
      obtainedMarks: s.obtainedMarks,
      maxMarks: s.maxMarks,
      passingPercentage: session.passingPercentage,
    });
    const statusText = !badge.showBadge
      ? '—'
      : badge.statusKey === 'passed'
        ? 'Passed'
        : badge.statusKey === 'failed'
          ? 'Failed'
          : 'Pending';
    const pctText =
      s.maxMarks > 0 && s.obtainedMarks !== null
        ? `${formatNumber((s.obtainedMarks / s.maxMarks) * 100)}%`
        : '—';

    examRowsBody.push([
      s.subjectName,
      s.isAbsent ? 'AB' : s.obtainedMarks !== null ? formatCompactMark(s.obtainedMarks) : '—',
      formatCompactMark(s.maxMarks),
      pctText,
      statusText,
      s.remarks || '—',
    ]);

    const isLastQuran =
      hasMultipleQuranRows && isQuran && result.exam.breakdown[idx + 1]?.groupId !== 'quran';
    if (isLastQuran) {
      const subBadge = resolveScopedResultRowBadge({
        rowKind: 'quran_subtotal',
        obtainedMarks: quranSubObt,
        maxMarks: quranSubMax,
        passingPercentage: session.passingPercentage,
      });
      examRowsBody.push([
        displayTpl.firstAssessmentTotalLabel,
        formatCompactMark(quranSubObt),
        formatCompactMark(quranSubMax),
        quranSubMax > 0 ? `${formatNumber((quranSubObt / quranSubMax) * 100)}%` : '—',
        subBadge.statusKey === 'passed' ? 'Passed' : 'Failed',
        result.savedExam?.subjectRemarks?.quran_subtotal || '—',
      ]);
    }
  });

  examRowsBody.push([
    `${displayTpl.attendanceLabel} (Total: ${formatCompactMark(result.attendance.totalWorkingDays)} · P: ${formatCompactMark(result.attendance.totalPresentDays)} · A: ${formatCompactMark(result.attendance.totalAbsentDays)})`,
    formatNumber(result.attendance.attendanceMarks),
    formatCompactMark(result.attendance.attendanceMaxMarks),
    `${formatNumber(result.attendance.attendancePercentage)}%`,
    '—',
    result.savedExam?.subjectRemarks?.attendance || '—',
  ]);
  examRowsBody.push([
    'Grand Total',
    formatNumber(result.grandTotal),
    formatCompactMark(result.grandMaxMarks),
    `${formatNumber(result.percentage)}%`,
    `Grade ${result.grade}`,
    result.savedExam?.remarks || result.gradeRemarks || '—',
  ]);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Subject / Component', 'Obtained', 'Out Of', '%', 'Result', 'Remarks']],
    body: examRowsBody,
    theme: 'grid',
    headStyles: { fillColor: [15, 30, 54], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [15, 30, 54] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;

  // 4. Two Outcome Cards Only (Result & Official Rank — NO Fee Status, NO Duplicate Totals)
  const resultLabel =
    result.savedExam?.examStatus === 'draft'
      ? 'Draft'
      : result.savedExam?.examStatus === 'pending'
        ? 'Pending'
        : !result.isComplete
          ? 'Incomplete'
          : result.isPass
            ? 'Passed'
            : 'Failed';
  const rankLabel = result.isRankingEligible ? ordinalSuffix(result.officialRank) : 'Withheld';
  const halfWidth = (pageWidth - 34) / 2;

  doc.setFillColor(250, 248, 243);
  doc.setDrawColor(217, 210, 193);
  doc.roundedRect(14, currentY, halfWidth, 16, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(100, 116, 139);
  doc.text('RESULT', 18, currentY + 5.5);
  doc.setFontSize(11);
  doc.setTextColor(21, 128, 61);
  doc.text(resultLabel, 18, currentY + 12.5);

  doc.setFillColor(254, 249, 232);
  doc.setDrawColor(197, 155, 39);
  doc.roundedRect(14 + halfWidth + 6, currentY, halfWidth, 16, 2, 2, 'FD');
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(146, 112, 20);
  doc.text('OFFICIAL RANK', 18 + halfWidth + 6, currentY + 5.5);
  doc.setFontSize(11);
  doc.setTextColor(15, 30, 54);
  doc.text(rankLabel, 18 + halfWidth + 6, currentY + 12.5);

  currentY += 22;

  if (!result.isRankingEligible && result.ineligibilityReason) {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(239, 68, 68);
    doc.roundedRect(14, currentY, pageWidth - 28, 10, 2, 2, 'FD');
    doc.setTextColor(153, 27, 27);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(result.ineligibilityReason, pageWidth / 2, currentY + 6.5, { align: 'center' });
    currentY += 14;
  }

  // 5. Four Signatures & Multi-Line Marks/Grade Scale Footer Card
  const sigY = Math.max(currentY + 14, 240);
  const sigLabels = ['Class Teacher 1', 'Class Teacher 2', 'Controller of Exams', 'Head of Maktab'];
  const colSpan = (pageWidth - 28) / 4;
  doc.setDrawColor(100, 116, 139);
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');

  sigLabels.forEach((label, idx) => {
    const startX = 14 + idx * colSpan + 3;
    const endX = 14 + (idx + 1) * colSpan - 3;
    doc.line(startX, sigY, endX, sigY);
    doc.text(label, (startX + endX) / 2, sigY + 4.5, { align: 'center' });
  });

  const dividerY = sigY + 11;
  doc.setDrawColor(227, 220, 201);
  doc.setLineWidth(0.35);
  doc.line(14, dividerY, pageWidth - 14, dividerY);

  const scaleCardY = dividerY + 3.5;
  doc.setFillColor(250, 248, 243);
  doc.setDrawColor(217, 210, 193);
  doc.roundedRect(14, scaleCardY, pageWidth - 28, 13, 2, 2, 'FD');

  const sortedScale = [...(settings.gradeBoundaries ?? [])].sort(
    (a, b) => b.minPercentage - a.minPercentage
  );
  const scaleText = sortedScale
    .map((g, i) =>
      g.minPercentage > 0
        ? `${g.grade} >=${g.minPercentage}%`
        : `${g.grade} <${sortedScale[i - 1]?.minPercentage ?? 33}%`
    )
    .join('   ·   ');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(15, 30, 54);
  doc.text('MARKS & GRADE SCALE', pageWidth / 2, scaleCardY + 4.8, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text(scaleText, pageWidth / 2, scaleCardY + 10.2, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`${UMBRELLA_NAME} · Official Academic Record`, pageWidth / 2, scaleCardY + 18, {
    align: 'center',
  });

  doc.save(filename ?? buildStudentResultPdfFilename(result));
}

export function downloadClassResultsPdf(
  className: string,
  sessionName: string,
  results: ComputedStudentResult[],
  settings: ApplicationSettings,
  title: string = 'Class Result Sheet',
  activeTemplate?: SavedExamFieldTemplate
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(11, 30, 51);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${settings.organizationName} — ${title}`, pageWidth / 2, 10, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(223, 176, 59);
  doc.text(`${className}  •  Session: ${sessionName}`, pageWidth / 2, 18, { align: 'center' });

  const exported = buildDynamicResultsTableExport(
    results,
    activeTemplate,
    (status) => getFeeStatusLabel(status as Parameters<typeof getFeeStatusLabel>[0]),
    ordinalSuffix
  );
  // Drop Student ID, Father Name, Exam Max, Grand Max columns in compact landscape PDF table
  const skipIndices = new Set([1, 3, exported.headers.indexOf('Exam Max'), exported.headers.indexOf('Grand Max')]);
  const pdfHead = exported.headers.filter((_, idx) => !skipIndices.has(idx));
  const examTotalIdx = exported.headers.indexOf('Exam Total');
  const grandTotalIdx = exported.headers.indexOf('Grand Total');
  const pdfBody = results.map((r, rIdx) => {
    const rawRow = exported.rows[rIdx];
    return rawRow
      .map((val, cIdx) => {
        if (cIdx === examTotalIdx) return `${formatCompactMark(r.exam.examObtained)}/${formatCompactMark(r.exam.examMaxMarks)}`;
        if (cIdx === grandTotalIdx) return `${formatNumber(r.grandTotal)}/${formatCompactMark(r.grandMaxMarks)}`;
        return String(val ?? '—');
      })
      .filter((_, cIdx) => !skipIndices.has(cIdx));
  });

  autoTable(doc, {
    startY: 30,
    head: [pdfHead],
    body: pdfBody,
    theme: 'grid',
    headStyles: { fillColor: [11, 30, 51], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5, textColor: [11, 30, 51] },
    margin: { left: 8, right: 8 },
  });

  doc.save(`${className.replace(/\s+/g, '_')}_${title.replace(/\s+/g, '_')}.pdf`);
}

export function downloadFeeReceiptPdf(
  payment: FeePayment,
  student: Student,
  className: string,
  session: AcademicSession | undefined,
  settings: ApplicationSettings,
  balanceAfterPayment: number
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a5' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(11, 30, 51);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(settings.organizationName, pageWidth / 2, 11, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(223, 176, 59);
  doc.text('OFFICIAL FEE RECEIPT', pageWidth / 2, 20, { align: 'center' });

  doc.setTextColor(11, 30, 51);
  doc.setFontSize(9.5);
  let y = 38;
  const row = (label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, 12, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, 54, y);
    y += 8;
  };

  row('Receipt No:', payment.receiptNumber);
  row('Date:', formatDate(payment.paymentDate));
  row('Session:', session?.name || '—');
  row('Student:', `${student.fullName} (${student.studentCode})`);
  row("Father's Name:", student.fatherName);
  row('Class:', className);
  row('Payment Method:', payment.paymentMethod.replace('_', ' ').toUpperCase());
  row('Entry Type:', payment.entryType.toUpperCase());
  row('Amount:', `INR ${payment.amount.toFixed(2)}`);
  row('Remaining Balance:', `INR ${Math.max(0, balanceAfterPayment).toFixed(2)}`);
  if (payment.notes) row('Notes:', payment.notes);

  doc.save(`${payment.receiptNumber}_${student.fullName.replace(/\s+/g, '_')}.pdf`);
}
