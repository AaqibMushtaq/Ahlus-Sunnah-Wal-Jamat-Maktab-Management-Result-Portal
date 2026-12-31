import { describe, expect, it } from 'vitest';
import { createInitialDatabase } from './seedData';
import {
  DEFAULT_DEENIYAAT_FIELDS,
  DEFAULT_QURAN_FIELDS,
  applySavedExamResultsToClassResults,
  buildTransferClassHistoryEntry,
  calculateCombinedExamsSummary,
  calculateDynamicExamTotals,
  findActiveRollConflict,
  getHistoryEntryExams,
  getLatestStudentTransferEntry,
  getSessionDeleteGuard,
  getStudentDeleteGuard,
  inferTransferTypeForTargetClass,
  isStudentTaggedTransferred,
  resolveEffectiveStudentApplicableFee,
  resolveRestoreRollNumber,
  resolveScopedResultRowBadge,
  resolveTransferRollSuggestion,
  suggestNextClassForTransfer,
  suggestNextRollNumber,
  validateAcademicSessionInput,
} from './maktabModel';
import type { ComputedStudentResult, MaktabClass, SavedExamResultRecord, Student } from '@/types/database';

describe('360° Student Profile — Combined Exams Summary', () => {
  it('computes Monthly (210.00/300) + 6-Month (210.22/300) -> 2 of 3, 420.22/600 (70.04%), Avg 210.11/300', () => {
    const summary = calculateCombinedExamsSummary([
      { examType: 'monthly', grandObtained: 210, grandMax: 300 },
      { examType: 'six_month', grandObtained: 210.22, grandMax: 300 },
    ]);

    expect(summary.hasExams).toBe(true);
    expect(summary.recordedCount).toBe(2);
    expect(summary.totalSlots).toBe(3);
    expect(summary.recordedTypes).toEqual(['monthly', 'six_month']);
    expect(summary.missingTypes).toEqual(['yearly']);
    expect(summary.combinedObtained).toBe(420.22);
    expect(summary.combinedMax).toBe(600);
    expect(summary.combinedPercentage).toBe(70.04);
    expect(summary.avgObtained).toBe(210.11);
    expect(summary.avgMax).toBe(300);
  });

  it('handles 0 saved exams cleanly without NaN or Infinity', () => {
    const summary = calculateCombinedExamsSummary([]);

    expect(summary.hasExams).toBe(false);
    expect(summary.recordedCount).toBe(0);
    expect(summary.missingTypes).toEqual(['monthly', 'six_month', 'yearly']);
    expect(summary.combinedObtained).toBe(0);
    expect(summary.combinedMax).toBe(0);
    expect(summary.combinedPercentage).toBe(0);
    expect(Number.isNaN(summary.combinedPercentage)).toBe(false);
    expect(Number.isFinite(summary.avgObtained)).toBe(true);
  });
});

describe('360° Student Profile — Safe Archive / Delete Guard', () => {
  it('blocks hard delete when fee payments or exam results exist', () => {
    const blocked = getStudentDeleteGuard({
      studentId: 'st-1',
      feePayments: [{ studentId: 'st-1' }],
      examResults: [{ studentId: 'st-1' }, { studentId: 'st-1' }],
      studentMarks: [],
      attendanceRecords: [],
    });

    expect(blocked.canHardDelete).toBe(false);
    expect(blocked.examResultCount).toBe(2);
    expect(blocked.feePaymentCount).toBe(1);
    expect(blocked.totalLinked).toBe(3);
    expect(blocked.reason).toContain('2 exam results');
    expect(blocked.reason).toContain('1 fee payment');
  });

  it('allows hard delete only when student has zero linked records', () => {
    const allowed = getStudentDeleteGuard({
      studentId: 'st-empty',
      feePayments: [{ studentId: 'st-other' }],
      examResults: [],
      studentMarks: [],
      attendanceRecords: [],
    });

    expect(allowed.canHardDelete).toBe(true);
    expect(allowed.totalLinked).toBe(0);
    expect(allowed.reason).toBeNull();
  });
});

describe('360° Student Profile — Dynamic ExamFieldTemplate (Default & Legacy)', () => {
  it('computes totals accurately using default 50/30/20 First Assessment + Deeniyat 100 fields AND legacy 4-field snapshots', () => {
    const defaultRes = calculateDynamicExamTotals({
      quranFields: DEFAULT_QURAN_FIELDS,
      deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
      attendanceMaxMarks: 100,
      scoresByFieldId: {
        'qf-adayegi': 45,
        'qf-rawanee': 27,
        'qf-lehja': 18,
        'df-deeniyaat': 84,
      },
      attendanceObtained: 80,
    });

    expect(defaultRes.errors).toHaveLength(0);
    expect(defaultRes.quranObtained).toBe(90);
    expect(defaultRes.quranMax).toBe(100);
    expect(defaultRes.deeniyaatObtained).toBe(84);
    expect(defaultRes.grandObtained).toBe(254);
    expect(defaultRes.grandMax).toBe(300);
    expect(defaultRes.percentage).toBe(84.67);

    const legacyRes = calculateDynamicExamTotals({
      quranFields: [
        { id: 'qf-adayegi', key: 'adayegi', group: 'quran', label: 'Adayegi', maxMarks: 30, order: 1 },
        { id: 'qf-rawanee', key: 'rawanee', group: 'quran', label: 'Rawanee', maxMarks: 25, order: 2 },
        { id: 'qf-makharij', key: 'makharij', group: 'quran', label: 'Makharij', maxMarks: 25, order: 3 },
        { id: 'qf-lehja', key: 'lehja', group: 'quran', label: 'Lehja', maxMarks: 20, order: 4 },
      ],
      deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
      attendanceMaxMarks: 100,
      scoresByFieldId: {
        'qf-adayegi': 27,
        'qf-rawanee': 22,
        'qf-makharij': 23,
        'qf-lehja': 18,
        'df-deeniyaat': 84,
      },
      attendanceObtained: 80,
    });
    expect(legacyRes.errors).toHaveLength(0);
    expect(legacyRes.quranObtained).toBe(90);
    expect(legacyRes.grandObtained).toBe(254);
  });
});

describe('Official Result Card — Scoped Passed Badges & Per-Subject Remarks', () => {
  it('shows Passed/Failed ONLY on Quran Subtotal & Deeniyaat, never on Adayegi/Rawanee/Lehja/Attendance, and shows Grade on Grand Total', () => {
    expect(
      resolveScopedResultRowBadge({
        rowKind: 'quran_component',
        obtainedMarks: 45,
        maxMarks: 50,
      }).showBadge
    ).toBe(false);

    expect(
      resolveScopedResultRowBadge({
        rowKind: 'attendance',
        obtainedMarks: 95,
        maxMarks: 100,
      }).showBadge
    ).toBe(false);

    const quranSubPass = resolveScopedResultRowBadge({
      rowKind: 'quran_subtotal',
      obtainedMarks: 78,
      maxMarks: 100,
      passingPercentage: 33,
    });
    expect(quranSubPass).toEqual({ showBadge: true, tone: 'green', statusKey: 'passed' });

    const deeniyaatFail = resolveScopedResultRowBadge({
      rowKind: 'deeniyaat',
      obtainedMarks: 20,
      maxMarks: 100,
      passingPercentage: 33,
    });
    expect(deeniyaatFail).toEqual({ showBadge: true, tone: 'red', statusKey: 'failed' });

    const grandGrade = resolveScopedResultRowBadge({
      rowKind: 'grand_total',
      grade: 'B+',
    });
    expect(grandGrade).toEqual({ showBadge: true, tone: 'navy', statusKey: 'grade' });
  });

  it('hydrates per-subject and overall teacher remarks onto exam breakdown cleanly', () => {
    const init = createInitialDatabase();
    const session = init.sessions[0];
    const studentId = 'stu-rem-1';
    const baseResults: ComputedStudentResult[] = [
      {
        student: {
          id: studentId,
          studentCode: 'ASWJ-2026-0009',
          rollNumber: '9',
          fullName: 'Bilal Ahmad',
          fatherName: 'Bashir Ahmad',
          classId: init.classes[0].id,
          sessionId: session.id,
          admissionDate: '2026-09-01',
          quranProgress: 'Para 3',
          status: 'active',
          createdAt: '2026-09-01T00:00:00Z',
          updatedAt: '2026-09-01T00:00:00Z',
        },
        className: init.classes[0].name,
        attendance: {
          totalWorkingDays: 30,
          totalPresentDays: 24,
          totalAbsentDays: 6,
          attendancePercentage: 80,
          attendanceMarks: 80,
          attendanceMaxMarks: 100,
          enteredPeriodsCount: 1,
          totalPeriodsCount: 1,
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
          totalApplicableFee: 1500,
          totalPaid: 1500,
          totalWaived: 0,
          outstandingFee: 0,
          status: 'CLEARED',
          paymentCount: 1,
        },
        grandTotal: 80,
        grandMaxMarks: 300,
        percentage: 26.67,
        grade: 'F',
        gradeRemarks: 'Needs Improvement',
        isComplete: false,
        isPass: false,
        isRankingEligible: false,
        ineligibilityReason: null,
        officialRank: null,
      },
    ];

    const savedExam: SavedExamResultRecord = {
      id: 'ex-rem-1',
      sessionId: session.id,
      classId: init.classes[0].id,
      studentId,
      examType: 'monthly',
      examDate: '2026-12-20',
      examStatus: 'published',
      quranAdayegi: 42,
      quranRawanee: 26,
      quranLehja: 17,
      quranObtained: 85,
      quranMax: 100,
      deeniyaatObtained: 88,
      deeniyaatMax: 100,
      attendanceObtained: 90,
      attendanceMax: 100,
      grandObtained: 263,
      grandMax: 300,
      percentage: 87.67,
      remarks: 'Ma sha Allah, steady improvement overall',
      subjectRemarks: {
        'qf-adayegi': 'Makharij واضح ہیں',
        'qf-rawanee': 'Good fluency',
        'qf-lehja': 'Needs gentle tone practice',
        'df-deeniyaat': 'All 5 Kalmas memorised',
      },
      updatedAt: '2026-12-20T00:00:00Z',
    };

    const computed = applySavedExamResultsToClassResults({
      baseResults,
      examResults: [savedExam],
      session,
      settings: init.settings,
    });

    expect(computed[0].grandTotal).toBe(263);
    expect(computed[0].exam.breakdown[0].remarks).toBe('Makharij واضح ہیں');
    expect(computed[0].exam.breakdown[1].remarks).toBe('Good fluency');
    expect(computed[0].exam.breakdown[2].remarks).toBe('Needs gentle tone practice');
    expect(computed[0].exam.breakdown[3].remarks).toBe('All 5 Kalmas memorised');
    expect(computed[0].savedExam?.remarks).toBe('Ma sha Allah, steady improvement overall');
  });
});

describe('Class Transfer Workflow, Historical Marks Preservation & Linked Delete Guard', () => {
  it('pre-suggests next natural class & next available roll number and snapshots outgoing class + marks without leakage', () => {
    const init = createInitialDatabase();
    const session = init.sessions[0];
    const classes: MaktabClass[] = [
      { ...init.classes[0], id: 'c3', name: 'Class 3', code: 'CLS-3', displayOrder: 3 },
      { ...init.classes[1], id: 'c4', name: 'Class 4', code: 'CLS-4', displayOrder: 4 },
    ];
    const existingClass4Student: Student = {
      id: 'st-c4-1',
      maktabId: 'maktab-lone-masjid',
      studentCode: 'ASWJ-2026-0001',
      rollNumber: '4',
      fullName: 'Existing Class 4 Student',
      fatherName: 'Father',
      classId: 'c4',
      sessionId: session.id,
      admissionDate: '2026-09-01',
      quranProgress: '',
      status: 'active',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    };
    const movingStudent: Student = {
      id: 'st-move',
      maktabId: 'maktab-lone-masjid',
      studentCode: 'ASWJ-2026-0002',
      rollNumber: '2',
      fullName: 'Bilal Tariq',
      fatherName: 'Tariq Ahmad',
      classId: 'c3',
      sessionId: session.id,
      admissionDate: '2026-09-01',
      quranProgress: 'Para 4',
      status: 'active',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    };

    expect(suggestNextClassForTransfer('c3', classes)).toBe('c4');
    expect(suggestNextRollNumber('c4', session.id, [existingClass4Student, movingStudent])).toBe('5');

    const oldClassExam: SavedExamResultRecord = {
      id: 'ex-c3-1',
      sessionId: session.id,
      classId: 'c3',
      studentId: movingStudent.id,
      examType: 'yearly',
      examDate: '2026-12-20',
      examStatus: 'published',
      quranAdayegi: 45,
      quranRawanee: 27,
      quranLehja: 18,
      quranObtained: 90,
      quranMax: 100,
      deeniyaatObtained: 85,
      deeniyaatMax: 100,
      attendanceObtained: 92,
      attendanceMax: 100,
      grandObtained: 267,
      grandMax: 300,
      percentage: 89,
      remarks: 'Excellent Class 3 yearly performance',
      updatedAt: '2026-12-20T00:00:00Z',
    };

    const historyEntry = buildTransferClassHistoryEntry({
      id: 'hist-1',
      student: movingStudent,
      fromClassName: 'Class 3',
      toClassId: 'c4',
      toClassName: 'Class 4',
      sessionName: session.name,
      newRollNumber: '5',
      transferDate: '2026-12-29',
      reason: 'Annual Promotion',
      examResults: [oldClassExam],
    });

    expect(historyEntry.fromClassId).toBe('c3');
    expect(historyEntry.toClassId).toBe('c4');
    expect(historyEntry.previousRollNumber).toBe('2');
    expect(historyEntry.marksSummary).toEqual({
      examCount: 1,
      combinedObtained: 267,
      combinedMax: 300,
      combinedPercentage: 89,
    });

    // Historical exam remains retrievable via Class History
    const histExams = getHistoryEntryExams(historyEntry, [oldClassExam]);
    expect(histExams).toHaveLength(1);
    expect(histExams[0].id).toBe('ex-c3-1');

    // Once transferred to Class 4, Class 4 results must NOT show old Class 3 exam unless explicitly requested via View Marksheet
    const movedStudent = { ...movingStudent, classId: 'c4', rollNumber: '5' };
    const cleanClass4Base: ComputedStudentResult = {
      student: movedStudent,
      className: 'Class 4',
      attendance: {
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
        examMaxMarks: 0,
        configuredExamMaxMarks: 200,
        examPercentage: 0,
        hasMaxMarksMismatch: false,
        enteredSubjectsCount: 0,
        totalSubjectsCount: 0,
        hasMissingMarks: true,
        breakdown: [],
      },
      fee: {
        totalApplicableFee: 1500,
        totalPaid: 0,
        totalWaived: 0,
        outstandingFee: 1500,
        status: 'DUE',
        paymentCount: 0,
      },
      grandTotal: 0,
      grandMaxMarks: 300,
      percentage: 0,
      grade: 'F',
      gradeRemarks: 'Needs Improvement',
      isComplete: false,
      isPass: false,
      isRankingEligible: false,
      ineligibilityReason: 'Incomplete',
      officialRank: null,
    };

    const activeClass4Results = applySavedExamResultsToClassResults({
      baseResults: [cleanClass4Base],
      examResults: [oldClassExam],
      session,
      settings: init.settings,
    });
    expect(activeClass4Results[0].savedExam).toBeUndefined();
    expect(activeClass4Results[0].grandTotal).toBe(0);

    // Explicit View Marksheet lookup STILL renders the historical exam cleanly
    const historicalMarksheet = applySavedExamResultsToClassResults({
      baseResults: [{ ...cleanClass4Base, student: movingStudent, className: 'Class 3' }],
      examResults: [oldClassExam],
      session,
      settings: init.settings,
      preferredExamIdByStudent: { [movingStudent.id]: 'ex-c3-1' },
    });
    expect(historicalMarksheet[0].savedExam?.id).toBe('ex-c3-1');
    expect(historicalMarksheet[0].grandTotal).toBe(267);
  });

  it('includes classHistory in delete guard and unlocks hard delete only with zero linked records', () => {
    const blockedByHistory = getStudentDeleteGuard({
      studentId: 'st-hist-only',
      feePayments: [],
      examResults: [],
      studentMarks: [],
      attendanceRecords: [],
      classHistory: [{ studentId: 'st-hist-only' }],
    });

    expect(blockedByHistory.canHardDelete).toBe(false);
    expect(blockedByHistory.hasLinkedRecords).toBe(true);
    expect(blockedByHistory.classHistoryCount).toBe(1);
    expect(blockedByHistory.reason).toContain('1 class transfer');
  });

  it('allows transferring Roll #1 into a class whose Roll #1 is held only by an archived student & resolves active collisions inline', () => {
    const init = createInitialDatabase();
    const session = init.sessions[0];
    const classes: MaktabClass[] = [
      { ...init.classes[0], id: 'c-test', name: 'testting', code: 'CLS-1', displayOrder: 1 },
      { ...init.classes[1], id: 'c5', name: '5Th Class-Deeeniyat-5Th', code: 'CLS-5', displayOrder: 5 },
    ];

    const muzamil: Student = {
      id: 'st-muzamil',
      maktabId: 'maktab-lone-masjid',
      studentCode: 'ASWJ-2026-0001',
      rollNumber: '1',
      fullName: 'Muzamil',
      fatherName: 'Father',
      classId: 'c-test',
      sessionId: session.id,
      admissionDate: '2026-09-01',
      quranProgress: '',
      status: 'active',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    };

    const archivedHolderInC5: Student = {
      ...muzamil,
      id: 'st-old-archived',
      studentCode: 'ASWJ-2025-0099',
      rollNumber: '1',
      fullName: 'Old Archived Student',
      classId: 'c5',
      status: 'archived',
      archived: true,
    };

    // Archived student holding #1 in c5 MUST NOT block Muzamil keeping #1!
    const archivedFreeResolution = resolveTransferRollSuggestion({
      student: muzamil,
      targetClassId: 'c5',
      targetSessionId: session.id,
      students: [muzamil, archivedHolderInC5],
      activeClasses: classes,
    });

    expect(archivedFreeResolution.suggestedRoll).toBe('1');
    expect(archivedFreeResolution.keptCurrentRoll).toBe(true);
    expect(archivedFreeResolution.occupiedByActiveStudentName).toBeNull();
    expect(archivedFreeResolution.targetDirection).toBe('forward');
    expect(
      findActiveRollConflict({
        rollNumber: '1',
        targetClassId: 'c5',
        targetSessionId: session.id,
        excludeStudentId: muzamil.id,
        students: [muzamil, archivedHolderInC5],
      })
    ).toBeUndefined();

    // Active student holding #1 -> auto-suggest #2 with holder name, and inline conflict on typing #1
    const activeHolderInC5: Student = {
      ...archivedHolderInC5,
      id: 'st-active-1',
      fullName: 'Amaan Tariq',
      status: 'active',
      archived: false,
    };

    const collisionResolution = resolveTransferRollSuggestion({
      student: muzamil,
      targetClassId: 'c5',
      targetSessionId: session.id,
      students: [muzamil, archivedHolderInC5, activeHolderInC5],
      activeClasses: classes,
    });

    expect(collisionResolution.suggestedRoll).toBe('2');
    expect(collisionResolution.keptCurrentRoll).toBe(false);
    expect(collisionResolution.occupiedByActiveStudentName).toBe('Amaan Tariq');
    expect(collisionResolution.nextFreeRoll).toBe('2');

    const conflict = findActiveRollConflict({
      rollNumber: '1',
      targetClassId: 'c5',
      targetSessionId: session.id,
      excludeStudentId: muzamil.id,
      students: [muzamil, activeHolderInC5],
    });
    expect(conflict?.fullName).toBe('Amaan Tariq');

    // Bidirectional transfer back: Class 5 -> testting suggests previous class & keeps history
    expect(suggestNextClassForTransfer('c5', classes)).toBe('c-test');
    const movedMuzamil: Student = { ...muzamil, classId: 'c5', rollNumber: '2' };
    const backResolution = resolveTransferRollSuggestion({
      student: movedMuzamil,
      targetClassId: 'c-test',
      targetSessionId: session.id,
      students: [movedMuzamil, activeHolderInC5],
      activeClasses: classes,
    });
    expect(backResolution.targetDirection).toBe('back');
    expect(backResolution.suggestedRoll).toBe('2');

    const forwardHist = buildTransferClassHistoryEntry({
      id: 'h-fwd',
      student: muzamil,
      fromClassName: 'testting',
      toClassId: 'c5',
      toClassName: '5Th Class-Deeeniyat-5Th',
      sessionName: session.name,
      newRollNumber: '2',
      transferDate: '2026-12-28',
      reason: 'Annual Promotion',
      examResults: [],
    });
    const backHist = buildTransferClassHistoryEntry({
      id: 'h-back',
      student: movedMuzamil,
      fromClassName: '5Th Class-Deeeniyat-5Th',
      toClassId: 'c-test',
      toClassName: 'testting',
      sessionName: session.name,
      newRollNumber: '2',
      transferDate: '2026-12-29',
      reason: 'Class Reassignment',
      examResults: [],
    });
    expect([forwardHist, backHist]).toHaveLength(2);
    expect(backHist.fromClassId).toBe('c5');
    expect(backHist.toClassId).toBe('c-test');
  });

  it('infers Promotion vs Demotion, tags only Demotion as Transferred, and resolves Restore roll conflicts safely', () => {
    const db = createInitialDatabase();
    const classes: MaktabClass[] = [
      { ...db.classes[0], id: 'cls-1', name: 'Class 1 - Qaida', isArchived: false },
      { ...db.classes[0], id: 'cls-2', name: 'Class 2 - Nazra', isArchived: false },
      { ...db.classes[0], id: 'cls-3', name: 'Class 3 - Deeniyaat', isArchived: false },
    ];
    const session = db.sessions[0];

    // 1. Smart auto-default inference
    expect(inferTransferTypeForTargetClass('cls-1', 'cls-2', classes)).toBe('promoted');
    expect(inferTransferTypeForTargetClass('cls-2', 'cls-1', classes)).toBe('demoted');
    expect(inferTransferTypeForTargetClass('cls-2', 'unknown-cls', classes)).toBe('promoted');

    // 2. Demotion-only 'Transferred' tag rule & automatic clear on subsequent promotion
    const baseStudent: Student = {
      ...db.students[0],
      id: 'st-tag-1',
      studentCode: 'ASWJ-2026-9901',
      rollNumber: '1',
      classId: 'cls-2',
      sessionId: session.id,
      status: 'active',
      archived: false,
    };

    expect(isStudentTaggedTransferred(baseStudent.id, [])).toBe(false);

    const promo1 = buildTransferClassHistoryEntry({
      id: 'h-p1',
      student: baseStudent,
      fromClassName: 'Class 1 - Qaida',
      toClassId: 'cls-2',
      toClassName: 'Class 2 - Nazra',
      sessionName: session.name,
      newRollNumber: '1',
      transferDate: '2026-10-01',
      transferType: 'promoted',
      reason: 'Annual Promotion',
      examResults: [],
      createdAt: '2026-10-01T10:00:00Z',
    });
    expect(isStudentTaggedTransferred(baseStudent.id, [promo1])).toBe(false);

    // Manual override to Demotion even if moving laterally/upward also persists 'demoted'
    const demote1 = buildTransferClassHistoryEntry({
      id: 'h-d1',
      student: baseStudent,
      fromClassName: 'Class 2 - Nazra',
      toClassId: 'cls-1',
      toClassName: 'Class 1 - Qaida',
      sessionName: session.name,
      newRollNumber: '3',
      transferDate: '2026-11-01',
      transferType: 'demoted',
      reason: 'Revision Demotion',
      examResults: [],
      createdAt: '2026-11-01T10:00:00Z',
    });
    expect(isStudentTaggedTransferred(baseStudent.id, [promo1, demote1])).toBe(true);
    expect(getLatestStudentTransferEntry(baseStudent.id, [promo1, demote1])?.id).toBe('h-d1');

    // Subsequent promotion automatically clears the 'Transferred' tag
    const promo2 = buildTransferClassHistoryEntry({
      id: 'h-p2',
      student: { ...baseStudent, classId: 'cls-1', rollNumber: '3' },
      fromClassName: 'Class 1 - Qaida',
      toClassId: 'cls-2',
      toClassName: 'Class 2 - Nazra',
      sessionName: session.name,
      newRollNumber: '1',
      transferDate: '2026-12-01',
      transferType: 'promoted',
      reason: 'Promoted Back Up',
      examResults: [],
      createdAt: '2026-12-01T10:00:00Z',
    });
    expect(isStudentTaggedTransferred(baseStudent.id, [promo1, demote1, promo2])).toBe(false);

    // 3. Active-only roll conflict resolution on restore (preserving studentCode & active holder)
    const archivedStudent: Student = {
      ...baseStudent,
      id: 'st-arch-restore',
      studentCode: 'ASWJ-2026-7777',
      rollNumber: '1',
      classId: 'cls-1',
      status: 'archived',
      archived: true,
    };
    const otherArchivedHolder: Student = {
      ...baseStudent,
      id: 'st-arch-other',
      fullName: 'Old Archived Holder',
      rollNumber: '1',
      classId: 'cls-1',
      status: 'archived',
      archived: true,
    };

    const cleanRestore = resolveRestoreRollNumber({
      student: archivedStudent,
      students: [archivedStudent, otherArchivedHolder],
    });
    expect(cleanRestore.canKeepOriginalRoll).toBe(true);
    expect(cleanRestore.resolvedRollNumber).toBe('1');
    expect(cleanRestore.conflictHolderName).toBeNull();

    const activeHolder: Student = {
      ...baseStudent,
      id: 'st-active-holder',
      fullName: 'Amaan Tariq',
      rollNumber: '1',
      classId: 'cls-1',
      status: 'active',
      archived: false,
    };
    const conflictedRestore = resolveRestoreRollNumber({
      student: archivedStudent,
      students: [archivedStudent, activeHolder],
    });
    expect(conflictedRestore.canKeepOriginalRoll).toBe(false);
    expect(conflictedRestore.resolvedRollNumber).toBe('2');
    expect(conflictedRestore.conflictHolderName).toBe('Amaan Tariq');
    expect(archivedStudent.studentCode).toBe('ASWJ-2026-7777');
  });

  it('validates multi-Maktab Academic Sessions & delete guards cleanly', () => {
    const db = createInitialDatabase();
    const mktA = '550e8400-e29b-41d4-a716-446655440001';
    const mktB = '550e8400-e29b-41d4-a716-446655440002';
    const sessA = { ...db.sessions[0], id: 'sess-a', maktabId: mktA, name: '2026-2027', isCurrent: true };

    // 1. Blocks duplicate name within SAME Maktab (case-insensitive)
    const dupSameMkt = validateAcademicSessionInput({
      maktabId: mktA,
      name: ' 2026-2027 ',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      existingSessions: [sessA],
      isSupabaseConfigured: true,
    });
    expect(dupSameMkt.ok).toBe(false);

    // 2. Allows same name in DIFFERENT Maktab
    const sameNameOtherMkt = validateAcademicSessionInput({
      maktabId: mktB,
      name: '2026-2027',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      existingSessions: [sessA],
      isSupabaseConfigured: true,
    });
    expect(sameNameOtherMkt.ok).toBe(true);

    // 3. Blocks invalid date order & non-UUID in Live Mode
    expect(
      validateAcademicSessionInput({
        maktabId: mktA,
        name: '2027',
        startDate: '2027-06-01',
        endDate: '2027-01-01',
        existingSessions: [],
        isSupabaseConfigured: false,
      }).ok
    ).toBe(false);
    expect(
      validateAcademicSessionInput({
        maktabId: 'maktab-slug-not-uuid',
        name: '2027',
        startDate: '2027-01-01',
        endDate: '2027-12-31',
        existingSessions: [],
        isSupabaseConfigured: true,
      }).ok
    ).toBe(false);

    // 4. Delete guard blocks active session & linked sessions, allows empty inactive session
    const activeGuard = getSessionDeleteGuard({
      session: sessA,
      students: [],
      attendancePeriods: [],
      attendanceRecords: [],
      subjects: [],
      examResults: [],
      feePayments: [],
      feeWaivers: [],
    });
    expect(activeGuard.canDelete).toBe(false);
    expect(activeGuard.reason).toContain('Active session');

    const linkedGuard = getSessionDeleteGuard({
      session: { ...sessA, isCurrent: false },
      students: [{ ...db.students[0], id: 'st-1', sessionId: 'sess-a' } as Student],
      attendancePeriods: [],
      attendanceRecords: [],
      subjects: [],
      examResults: [],
      feePayments: [],
      feeWaivers: [],
    });
    expect(linkedGuard.canDelete).toBe(false);
    expect(linkedGuard.reason).toContain('1 student');

    const emptyGuard = getSessionDeleteGuard({
      session: { ...sessA, isCurrent: false },
      students: [],
      attendancePeriods: [],
      attendanceRecords: [],
      subjects: [],
      examResults: [],
      feePayments: [],
      feeWaivers: [],
    });
    expect(emptyGuard.canDelete).toBe(true);
  });

  it('resolves canonical applicable fee for monthly overrides, ranges, and auto mode', () => {
    expect(
      resolveEffectiveStudentApplicableFee({
        feePaymentMode: 'monthly',
        monthlyFeeAmount: 500,
        existingApplicableFee: 200,
        classDefaultFee: 200,
      })
    ).toBe(500);

    expect(
      resolveEffectiveStudentApplicableFee({
        feePaymentMode: 'monthly',
        monthlyFeeAmount: 200,
        feePendingFromDate: '2024-03-01',
        feePendingTillDate: '2026-12-24',
        existingApplicableFee: 200,
      })
    ).toBe(6800);

    expect(
      resolveEffectiveStudentApplicableFee({
        feePaymentMode: 'auto',
        monthlyFeeAmount: 500,
        feePendingFromDate: '2024-03-01',
        feePendingTillDate: '2026-12-24',
        existingApplicableFee: 200,
      })
    ).toBe(500);
  });

  it('removes all student avatars/photo UI controls from UI pages while keeping admin header initials', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

    for (const file of [
      'src/pages/StudentsPage.tsx',
      'src/pages/StudentProfilePage.tsx',
      'src/pages/StudentResultPage.tsx',
      'src/lib/pdfExport.ts',
    ]) {
      const code = read(file);
      expect(code).not.toContain('getStudentInitials');
      expect(code).not.toContain('photoDataUrl');
      expect(code).not.toContain('<Camera');
    }

    const settingsCode = read('src/pages/SettingsPage.tsx');
    expect(settingsCode).not.toContain('Auto 4 Months');

    const appLayoutCode = read('src/components/layout/AppLayout.tsx');
    expect(appLayoutCode).toContain('presentation.accountInitials');
  });
});
