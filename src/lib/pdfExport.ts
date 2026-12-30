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
  formatExamBasisLabel,
  resolveDisplayExamTemplate,
  resolveScopedResultRowBadge,
} from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatDate, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

export function downloadStudentResultPdf(
  result: ComputedStudentResult,
  session: AcademicSession,
  settings: ApplicationSettings,
  activeTemplate?: SavedExamFieldTemplate
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(11, 30, 51); // navy-800
  doc.rect(0, 0, pageWidth, 38, 'F');
  doc.setDrawColor(201, 151, 34); // gold-500
  doc.setLineWidth(1);
  doc.line(0, 38, pageWidth, 38);

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(223, 176, 59);
  doc.text(UMBRELLA_NAME.toUpperCase(), pageWidth / 2, 8.5, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(settings.organizationName.toUpperCase(), pageWidth / 2, 16.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(223, 176, 59);
  const examMeta = result.savedExam
    ? `  •  ${formatExamBasisLabel(result.savedExam.examType)} (${result.savedExam.examStatus.toUpperCase()})`
    : '';
  doc.text(`${settings.appName}  •  Student Result Card${examMeta}`, pageWidth / 2, 24, { align: 'center' });

  doc.setFontSize(8.5);
  doc.setTextColor(220, 228, 236);
  const datePart = result.savedExam ? `  •  Exam Date: ${formatDate(result.savedExam.examDate)}` : '';
  doc.text(`Academic Session: ${session.name}${datePart}`, pageWidth / 2, 31.5, { align: 'center' });

  // Student info box
  doc.setTextColor(11, 30, 51);
  doc.setFillColor(248, 246, 241);
  doc.roundedRect(14, 44, pageWidth - 28, 42, 3, 3, 'F');
  doc.setDrawColor(227, 220, 201);
  doc.roundedRect(14, 44, pageWidth - 28, 42, 3, 3, 'S');

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Student Name:', 20, 54);
  doc.text("Father's Name:", 20, 62);
  doc.text('Class:', 20, 70);
  doc.text('Quran Studied:', 20, 78);

  doc.setFont('helvetica', 'normal');
  doc.text(result.student.fullName, 54, 54);
  doc.text(result.student.fatherName, 54, 62);
  doc.text(result.className, 54, 70);
  doc.text(result.savedExam?.quranSyllabusCovered || result.student.quranProgress || '—', 54, 78);

  doc.setFont('helvetica', 'bold');
  doc.text('Student ID:', 114, 54);
  doc.text('Roll Number:', 114, 62);
  doc.text('Fee Status:', 114, 70);
  doc.text('Official Rank:', 114, 78);

  doc.setFont('helvetica', 'normal');
  doc.text(result.student.studentCode, 144, 54);
  doc.text(result.student.rollNumber, 144, 62);
  doc.text(getFeeStatusLabel(result.fee.status), 144, 70);
  doc.text(
    result.isRankingEligible ? ordinalSuffix(result.officialRank) : 'Withheld',
    144,
    78
  );

  let currentY = 94;

  // Attendance Breakdown Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(11, 30, 51);
  doc.text('Attendance Summary', 14, currentY);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Period', 'Working Days', 'Present Days', 'Absent Days']],
    body: [
      ...result.attendance.breakdown.map((p) => [
        p.label,
        String(p.workingDays),
        p.presentDays !== null ? String(p.presentDays) : 'Missing',
        p.absentDays !== null ? String(p.absentDays) : '—',
      ]),
      [
        'TOTAL',
        String(result.attendance.totalWorkingDays),
        String(result.attendance.totalPresentDays),
        String(result.attendance.totalAbsentDays),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [11, 30, 51], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [11, 30, 51] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Examination Marks Table (matching scoped Passed badges + Remarks column)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Examination Marks', 14, currentY);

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
        ? `${((s.obtainedMarks / s.maxMarks) * 100).toFixed(2)}%`
        : '—';

    examRowsBody.push([
      s.subjectName,
      `${s.isAbsent ? 'AB' : s.obtainedMarks !== null ? s.obtainedMarks : '—'} / ${s.maxMarks}`,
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
        `${quranSubObt.toFixed(2)} / ${quranSubMax}`,
        quranSubMax > 0 ? `${((quranSubObt / quranSubMax) * 100).toFixed(2)}%` : '—',
        subBadge.statusKey === 'passed' ? 'Passed' : 'Failed',
        result.savedExam?.subjectRemarks?.quran_subtotal || '—',
      ]);
    }
  });

  examRowsBody.push([
    displayTpl.attendanceLabel,
    `${result.attendance.attendanceMarks.toFixed(2)} / ${result.attendance.attendanceMaxMarks}`,
    `${result.attendance.attendancePercentage.toFixed(2)}%`,
    '—',
    result.savedExam?.subjectRemarks?.attendance || '—',
  ]);
  examRowsBody.push([
    'Grand Total',
    `${result.grandTotal.toFixed(2)} / ${result.grandMaxMarks}`,
    `${result.percentage.toFixed(2)}%`,
    `Grade ${result.grade}`,
    result.savedExam?.remarks || result.gradeRemarks || '—',
  ]);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Subject / Component', 'Marks', '%', 'Status', 'Remarks']],
    body: examRowsBody,
    theme: 'grid',
    headStyles: { fillColor: [11, 30, 51], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 8.5, textColor: [11, 30, 51] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  const resultLabel =
    result.savedExam?.examStatus === 'draft'
      ? 'Draft'
      : result.savedExam?.examStatus === 'pending'
        ? 'Pending'
        : !result.isComplete
          ? 'Incomplete'
          : result.isPass
            ? 'PASS'
            : 'FAIL';

  // Grand Total Summary
  autoTable(doc, {
    startY: currentY,
    head: [['Exam Total', 'Attendance Marks', 'Grand Total', 'Percentage', 'Grade', 'Result']],
    body: [
      [
        `${result.exam.examObtained} / ${result.exam.examMaxMarks}`,
        `${result.attendance.attendanceMarks.toFixed(2)} / ${result.attendance.attendanceMaxMarks}`,
        `${result.grandTotal.toFixed(2)} / ${result.grandMaxMarks}`,
        `${result.percentage.toFixed(2)}%`,
        result.grade,
        resultLabel,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [201, 151, 34], textColor: [11, 30, 51], fontSize: 9, fontStyle: 'bold' },
    bodyStyles: { fontSize: 9.5, fontStyle: 'bold', textColor: [11, 30, 51], halign: 'center' },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  if (!result.isRankingEligible && result.ineligibilityReason) {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(239, 68, 68);
    doc.roundedRect(14, currentY, pageWidth - 28, 12, 2, 2, 'FD');
    doc.setTextColor(153, 27, 27);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text(result.ineligibilityReason, pageWidth / 2, currentY + 7.5, { align: 'center' });
    currentY += 18;
  }

  // Signature lines
  const sigY = Math.max(currentY + 22, 255);
  doc.setDrawColor(100, 116, 139);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);

  doc.line(20, sigY, 68, sigY);
  doc.text('Class Teacher', 44, sigY + 5, { align: 'center' });

  doc.line(pageWidth / 2 - 24, sigY, pageWidth / 2 + 24, sigY);
  doc.text('Controller of Exams', pageWidth / 2, sigY + 5, { align: 'center' });

  doc.line(pageWidth - 68, sigY, pageWidth - 20, sigY);
  doc.text('Head of Maktab', pageWidth - 44, sigY + 5, { align: 'center' });

  doc.save(`${result.student.studentCode}_${result.student.fullName.replace(/\s+/g, '_')}_Result.pdf`);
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
        if (cIdx === examTotalIdx) return `${r.exam.examObtained}/${r.exam.examMaxMarks}`;
        if (cIdx === grandTotalIdx) return `${r.grandTotal.toFixed(2)}/${r.grandMaxMarks}`;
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
