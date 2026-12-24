import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AcademicSession,
  ApplicationSettings,
  ComputedStudentResult,
  FeePayment,
  Student,
} from '@/types/database';
import { formatDate, getFeeStatusLabel, ordinalSuffix } from '@/lib/utils';

export function downloadStudentResultPdf(
  result: ComputedStudentResult,
  session: AcademicSession,
  settings: ApplicationSettings
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header band
  doc.setFillColor(11, 30, 51); // navy-800
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setDrawColor(201, 151, 34); // gold-500
  doc.setLineWidth(1);
  doc.line(0, 34, pageWidth, 34);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(settings.organizationName.toUpperCase(), pageWidth / 2, 14, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.setTextColor(223, 176, 59);
  doc.text(`${settings.appName}  •  Student Result Card`, pageWidth / 2, 22, { align: 'center' });

  doc.setFontSize(9);
  doc.setTextColor(220, 228, 236);
  doc.text(`Academic Session: ${session.name}`, pageWidth / 2, 29, { align: 'center' });

  // Student info box
  doc.setTextColor(11, 30, 51);
  doc.setFillColor(248, 246, 241);
  doc.roundedRect(14, 42, pageWidth - 28, 42, 3, 3, 'F');
  doc.setDrawColor(227, 220, 201);
  doc.roundedRect(14, 42, pageWidth - 28, 42, 3, 3, 'S');

  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Student Name:', 20, 52);
  doc.text("Father's Name:", 20, 60);
  doc.text('Class:', 20, 68);
  doc.text('Quran Memorised/Studied:', 20, 76);

  doc.setFont('helvetica', 'normal');
  doc.text(result.student.fullName, 58, 52);
  doc.text(result.student.fatherName, 58, 60);
  doc.text(result.className, 58, 68);
  doc.text(result.student.quranProgress || '—', 68, 76);

  doc.setFont('helvetica', 'bold');
  doc.text('Student ID:', 118, 52);
  doc.text('Roll Number:', 118, 60);
  doc.text('Fee Status:', 118, 68);
  doc.text('Official Rank:', 118, 76);

  doc.setFont('helvetica', 'normal');
  doc.text(result.student.studentCode, 145, 52);
  doc.text(result.student.rollNumber, 145, 60);
  doc.text(getFeeStatusLabel(result.fee.status), 145, 68);
  doc.text(
    result.isRankingEligible ? ordinalSuffix(result.officialRank) : 'Not Eligible',
    145,
    76
  );

  // Add student photo if available as data URL
  if (result.student.photoDataUrl && result.student.photoDataUrl.startsWith('data:image/')) {
    try {
      const format = result.student.photoDataUrl.includes('png') ? 'PNG' : 'JPEG';
      doc.addImage(result.student.photoDataUrl, format, pageWidth - 42, 46, 24, 30, undefined, 'FAST');
    } catch {
      // Skip invalid image safely
    }
  }

  let currentY = 92;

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

  // Examination Marks Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Examination Marks', 14, currentY);

  autoTable(doc, {
    startY: currentY + 3,
    head: [['Subject', 'Max Marks', 'Obtained Marks', 'Status']],
    body: [
      ...result.exam.breakdown.map((s) => [
        s.subjectName,
        String(s.maxMarks),
        s.isAbsent ? 'AB' : s.obtainedMarks !== null ? String(s.obtainedMarks) : 'Missing',
        s.isAbsent
          ? 'Absent'
          : s.obtainedMarks === null
            ? 'Pending'
            : s.passMarks !== null && s.passMarks !== undefined && s.obtainedMarks < s.passMarks
              ? 'Below Pass'
              : 'Recorded',
      ]),
      [
        'Examination Total',
        String(result.exam.examMaxMarks),
        String(result.exam.examObtained),
        `${result.exam.examPercentage.toFixed(2)}%`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [11, 30, 51], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9, textColor: [11, 30, 51] },
    margin: { left: 14, right: 14 },
  });

  currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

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
        !result.isComplete ? 'Incomplete' : result.isPass ? 'PASS' : 'FAIL',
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
  title: string = 'Class Result Sheet'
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

  autoTable(doc, {
    startY: 30,
    head: [['Roll', 'Student Name', 'Exam Marks', 'Attendance', 'Grand Total', '%', 'Grade', 'Fee Status', 'Eligibility', 'Rank']],
    body: results.map((r) => [
      r.student.rollNumber,
      r.student.fullName,
      `${r.exam.examObtained}/${r.exam.examMaxMarks}`,
      `${r.attendance.attendanceMarks.toFixed(2)}/${r.attendance.attendanceMaxMarks}`,
      `${r.grandTotal.toFixed(2)}/${r.grandMaxMarks}`,
      `${r.percentage.toFixed(2)}%`,
      r.grade,
      getFeeStatusLabel(r.fee.status),
      r.isRankingEligible ? 'Eligible' : 'Ineligible',
      r.isRankingEligible ? ordinalSuffix(r.officialRank) : '—',
    ]),
    theme: 'grid',
    headStyles: { fillColor: [11, 30, 51], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [11, 30, 51] },
    margin: { left: 10, right: 10 },
  });

  doc.save(`${className.replace(/\s+/g, '_')}_${title.replace(/\s+/g, '_')}.pdf`);
}

export function downloadFeeReceiptPdf(
  payment: FeePayment,
  student: Student,
  className: string,
  session: AcademicSession,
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
  row('Session:', session.name);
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
