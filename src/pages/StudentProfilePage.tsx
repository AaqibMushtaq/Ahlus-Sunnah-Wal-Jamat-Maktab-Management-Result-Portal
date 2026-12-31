import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowLeft,
  ArrowRightLeft,
  Award,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  History,
  LayoutDashboard,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  User,
  Wallet,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Badge } from '@/components/ui/Badge';
import { SingleStudentExamModal } from '@/components/exams/SingleStudentExamModal';
import { splitQuranMarksIntoBuckets } from '@/lib/examEntry';
import { TransferClassModal } from '@/components/students/TransferClassModal';
import { DeleteStudentModal } from '@/components/students/DeleteStudentModal';
import { resolveGrade, calculateFeeSummary } from '@/lib/calculations';
import {
  getFeeDotMeta,
  getMaktabBadgeMeta,
  getStudentStatusBadgeMeta,
  resolveStudentMaktab,
} from '@/lib/studentDirectory';
import {
  calculateCombinedExamsSummary,
  calculateDynamicExamTotals,
  calculateMultiMonthAttendance,
  enumerateExamMonths,
  formatExamBasisLabel,
  formatExamShortLabel,
  formatMonthShortLabel,
  getHistoryEntryExams,
  getMonthDateBounds,
  getNextMonthKey,
  getSessionDisplayLabel,
  isActiveRosterStudent,
  isArchivedStudent,
  isClassArchived,
  isStudentTaggedTransferred,
  isSuspendedStudent,
  matchLegacyBucketKind,
  normalizeExamBasis,
  resolveDisplayExamTemplate,
  resolveEffectiveExamTemplate,
  resolveEffectiveStudentApplicableFee,
  resolveRestoreRollNumber,
  sortClassesNaturally,
  type CanonicalDbExamType,
  type ExamAttendanceMonth,
  type ExamStatus,
  type ExamType,
} from '@/lib/maktabModel';
import { Modal } from '@/components/ui/Modal';
import {
  calculateMonthlyPendingPreview,
  enumerateMonthsInclusive,
  formatMonthLabel,
  getCurrentKolkataMonthKey,
  type FeePaymentMode,
} from '@/lib/feeMode';
import { UMBRELLA_NAME } from '@/lib/seedData';
import {
  cn,
  formatCompactMark,
  formatCurrency,
  formatDate,
  formatNumber,
  generateId,
  handleDecimalFocus,
  normalizeDecimalInput,
  ordinalSuffix,
  round2,
} from '@/lib/utils';
import type { SavedExamResultRecord } from '@/types/database';

type ProfileTab = 'overview' | 'exams' | 'history' | 'attendance' | 'fees';

function parseAttendanceDecimalEntry(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  if (!/^-?\d+(\.\d*)?$/.test(trimmed)) return Number.NaN;
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? round2(num) : Number.NaN;
}

export const StudentProfilePage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    db,
    currentSession,
    isSuperAdmin,
    activeMaktab,
    assignedMaktabId,
    getClassResults,
    updateStudent,
    changeStudentSession,
    transferStudent,
    saveStudentFeePlan,
    upsertExamResult,
    publishExamResult,
    deleteExamResult,
    notify,
  } = usePortal();
  const { isRtl, t, tTerm } = useLanguage();

  const student = db.students.find((s) => s.id === studentId);
  const fromClass = searchParams.get('from') === 'class';

  const initialTab = ((): ProfileTab => {
    const t = searchParams.get('tab');
    if (t === 'exams' || t === 'history' || t === 'attendance' || t === 'fees' || t === 'overview') return t;
    return 'overview';
  })();
  const [tab, setTab] = useState<ProfileTab>(initialTab);

  const switchTab = (nextTab: ProfileTab) => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  // Active exam field template (synced 1:1 with ResultsPage & SubjectsExamsPage)
  const activeTemplate = useMemo(
    () => resolveEffectiveExamTemplate(db.examFieldTemplate),
    [db.examFieldTemplate]
  );

  // Exam form state (Exams & Marks tab)
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const editingExam = useMemo(
    () => (editingExamId ? (db.examResults ?? []).find((ex) => ex.id === editingExamId) : undefined),
    [editingExamId, db.examResults]
  );
  const formTemplate = useMemo(
    () =>
      editingExam?.fieldSchemaSnapshot
        ? resolveDisplayExamTemplate(editingExam, activeTemplate)
        : activeTemplate,
    [editingExam, activeTemplate]
  );
  const [examType, setExamType] = useState<ExamType>('monthly');
  const [examDate, setExamDate] = useState(new Date().toISOString().slice(0, 10));
  const [examStatus, setExamStatus] = useState<ExamStatus>('draft');
  const [periodFrom, setPeriodFrom] = useState('2026-10-01');
  const [periodTill, setPeriodTill] = useState('2026-12-31');
  const [scoresByFieldId, setScoresByFieldId] = useState<Record<string, string>>({});
  const [quranSyllabus, setQuranSyllabus] = useState('');
  const [deeniyaatSyllabus, setDeeniyaatSyllabus] = useState('');
  const [subjectRemarks, setSubjectRemarks] = useState<Record<string, string>>({});
  const [overallRemark, setOverallRemark] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [attMonths, setAttMonths] = useState<ExamAttendanceMonth[]>([
    { monthKey: '2026-10', workingDays: getMonthDateBounds('2026-10').daysInMonth, presentDays: 0 },
    { monthKey: '2026-11', workingDays: getMonthDateBounds('2026-11').daysInMonth, presentDays: 0 },
    { monthKey: '2026-12', workingDays: getMonthDateBounds('2026-12').daysInMonth, presentDays: 0 },
  ]);
  const [attInputDrafts, setAttInputDrafts] = useState<Record<string, string>>(() => ({
    '0:present': '',
    '1:present': '',
    '2:present': '',
  }));

  const studentFeeAccForHydrate = student
    ? db.feeAccounts.find((f) => f.studentId === student.id && f.sessionId === student.sessionId)
    : undefined;
  const studentClsForHydrate = student
    ? db.classes.find((c) => c.id === student.classId)
    : undefined;
  const savedMonthlyRate =
    student?.monthlyFeeAmount ??
    studentFeeAccForHydrate?.totalApplicableFee ??
    studentClsForHydrate?.defaultFee ??
    0;

  // 006 Fee Plan state (always hydrated when student or saved fee plan updates)
  const [feeMode, setFeeMode] = useState<FeePaymentMode>(student?.feePaymentMode === 'auto' ? 'auto' : 'monthly');
  const [monthlyFee, setMonthlyFee] = useState(String(savedMonthlyRate));
  const [autoStartMonth, setAutoStartMonth] = useState(student?.autoStartMonth || getCurrentKolkataMonthKey());
  const [deductDay, setDeductDay] = useState(String(student?.autoDeductDay ?? 1));
  const [pendingFrom, setPendingFrom] = useState(student?.feePendingFromDate || '');
  const [pendingTill, setPendingTill] = useState(student?.feePendingTillDate || '');
  const [legacyArrears, setLegacyArrears] = useState(String(student?.legacyArrearsAmount ?? 0));
  const [showMonthsList, setShowMonthsList] = useState(false);
  const [feeSaveBusy, setFeeSaveBusy] = useState(false);
  const feePlanHydratedKeyRef = useRef<string>('');

  const feeHydrateKey = student
    ? [
        student.id,
        student.feePaymentMode ?? 'monthly',
        student.monthlyFeeAmount ?? '',
        student.autoStartMonth ?? '',
        student.autoDeductDay ?? 1,
        student.feePendingFromDate ?? '',
        student.feePendingTillDate ?? '',
        student.legacyArrearsAmount ?? 0,
        studentFeeAccForHydrate?.totalApplicableFee ?? '',
        studentClsForHydrate?.defaultFee ?? '',
      ].join('|')
    : '';

  useEffect(() => {
    if (!student || feePlanHydratedKeyRef.current === feeHydrateKey) return;
    feePlanHydratedKeyRef.current = feeHydrateKey;
    setFeeMode(student.feePaymentMode === 'auto' ? 'auto' : 'monthly');
    setMonthlyFee(String(savedMonthlyRate));
    setAutoStartMonth(student.autoStartMonth || getCurrentKolkataMonthKey());
    setDeductDay(String(student.autoDeductDay ?? 1));
    setPendingFrom(student.feePendingFromDate || '');
    setPendingTill(student.feePendingTillDate || '');
    setLegacyArrears(String(student.legacyArrearsAmount ?? 0));
  }, [student, feeHydrateKey, savedMonthlyRate]);

  // Edit Details Modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [quickExamModalOpen, setQuickExamModalOpen] = useState(false);
  const [quickExamSlot, setQuickExamSlot] = useState<ExamType>('monthly');
  const [editFullName, setEditFullName] = useState('');
  const [editFatherName, setEditFatherName] = useState('');
  const [editClassId, setEditClassId] = useState('');
  const [editRollNumber, setEditRollNumber] = useState('');
  const [editAdmissionDate, setEditAdmissionDate] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editQuranProgress, setEditQuranProgress] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editMaktabId, setEditMaktabId] = useState('');
  const [editSessionId, setEditSessionId] = useState('');
  const [editStatus, setEditStatus] = useState<'active' | 'suspended' | 'archived'>('active');
  const [editSuspensionReason, setEditSuspensionReason] = useState('');
  const [editError, setEditError] = useState('');

  // Quick Change Session modal state
  const [changeSessionModalOpen, setChangeSessionModalOpen] = useState(false);
  const [nextSessionSelectId, setNextSessionSelectId] = useState('');
  const [changeSessionError, setChangeSessionError] = useState('');

  // Transfer, Suspend / Archive / Delete Modal state
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteModalShowStatus, setDeleteModalShowStatus] = useState(false);
  const [expandedHistoryExamIds, setExpandedHistoryExamIds] = useState<Record<string, boolean>>({});

  const sortedActiveClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );

  // Active class's exams only (keeps current All Exams Summary scoped to current class & session)
  const studentExams = useMemo(() => {
    if (!student) return [];
    return (db.examResults ?? [])
      .filter(
        (er) =>
          er.studentId === student.id &&
          er.sessionId === student.sessionId &&
          (!er.classId || er.classId === student.classId)
      )
      .sort((a, b) => {
        const byDate = b.examDate.localeCompare(a.examDate);
        if (byDate !== 0) return byDate;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [db.examResults, student]);

  // Chronological class transfer history (newest first)
  const studentHistory = useMemo(() => {
    if (!student) return [];
    return (db.classHistory ?? [])
      .filter((h) => h.studentId === student.id)
      .sort(
        (a, b) =>
          (b.transferDate || '').localeCompare(a.transferDate || '') ||
          (b.createdAt || '').localeCompare(a.createdAt || '')
      );
  }, [db.classHistory, student]);

  const combinedExams = useMemo(() => calculateCombinedExamsSummary(studentExams), [studentExams]);

  const studentPayments = useMemo(() => {
    if (!student) return [];
    return db.feePayments
      .filter((p) => p.studentId === student.id)
      .sort((a, b) => {
        const byDate = b.paymentDate.localeCompare(a.paymentDate);
        if (byDate !== 0) return byDate;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }, [db.feePayments, student]);

  const isEditRestoringActive = Boolean(
    student && !isActiveRosterStudent(student) && editStatus === 'active'
  );
  const editRestoreResolution = useMemo(
    () =>
      student && isEditRestoringActive
        ? resolveRestoreRollNumber({
            student,
            students: db.students,
            targetClassId: editClassId || student.classId,
            targetRollNumber: editRollNumber,
          })
        : null,
    [isEditRestoringActive, student, db.students, editClassId, editRollNumber]
  );

  if (!student) {
    return (
      <div className="card p-8 text-center">
        <p className="text-lg font-bold text-navy-900">Student not found</p>
        <Link to="/students" className="btn-primary mt-4 inline-flex">
          <ArrowLeft className="h-4 w-4" /> Back to Students
        </Link>
      </div>
    );
  }

  const studentClass = db.classes.find((c) => c.id === student.classId);
  const classArchived = isClassArchived(studentClass);
  const explicitSession = student.sessionId
    ? db.sessions.find((s) => s.id === student.sessionId) ?? null
    : null;
  const sessionLabel = getSessionDisplayLabel(student.sessionId, db.sessions, t('app.noSession'));
  const hasNoSession = !explicitSession;
  const classResults = explicitSession ? getClassResults(student.classId, explicitSession.id) : [];
  const result = classResults.find((r) => r.student.id === student.id);
  const sessionObj = explicitSession;
  const resolvedFee =
    result?.fee ??
    calculateFeeSummary(
      studentFeeAccForHydrate,
      db.feePayments.filter((p) => p.studentId === student.id),
      db.feeWaivers.filter((w) => w.studentId === student.id),
      studentClass?.defaultFee ?? 0,
      student
    );

  // Dynamic exam form calculations
  const attCalc = calculateMultiMonthAttendance(attMonths);
  const periodInvalid = Boolean(periodFrom && periodTill && periodTill < periodFrom);
  const numericScores: Record<string, number> = {};
  for (const f of [...formTemplate.quranFields, ...formTemplate.deeniyaatFields]) {
    numericScores[f.id] = Number(scoresByFieldId[f.id] ?? 0) || 0;
  }
  const scaledAttendanceObtained =
    formTemplate.attendanceMaxMarks === 100
      ? attCalc.attendanceMarks
      : round2((attCalc.attendanceMarks / 100) * formTemplate.attendanceMaxMarks);

  const dynTotals = calculateDynamicExamTotals({
    quranFields: formTemplate.quranFields,
    deeniyaatFields: formTemplate.deeniyaatFields,
    attendanceMaxMarks: formTemplate.attendanceMaxMarks,
    scoresByFieldId: numericScores,
    attendanceObtained: scaledAttendanceObtained,
  });
  const hasAnyExamError = attCalc.errors.length > 0 || periodInvalid || dynTotals.errors.length > 0;

  const resetExamForm = (presetType: ExamType = 'monthly') => {
    setEditingExamId(null);
    setExamType(normalizeExamBasis(presetType));
    setExamDate(new Date().toISOString().slice(0, 10));
    setExamStatus('draft');
    setPeriodFrom('2026-10-01');
    setPeriodTill('2026-12-31');
    setScoresByFieldId({});
    setQuranSyllabus('');
    setDeeniyaatSyllabus('');
    setSubjectRemarks({});
    setOverallRemark('');
    setFormErrors([]);
    setAttInputDrafts({
      '0:present': '',
      '1:present': '',
      '2:present': '',
    });
    setAttMonths([
      { monthKey: '2026-10', workingDays: getMonthDateBounds('2026-10').daysInMonth, presentDays: 0 },
      { monthKey: '2026-11', workingDays: getMonthDateBounds('2026-11').daysInMonth, presentDays: 0 },
      { monthKey: '2026-12', workingDays: getMonthDateBounds('2026-12').daysInMonth, presentDays: 0 },
    ]);
  };

  const loadExamIntoForm = (ex: SavedExamResultRecord) => {
    setEditingExamId(ex.id);
    setExamType(normalizeExamBasis(ex.examType));
    setExamDate(ex.examDate);
    setExamStatus(ex.examStatus);
    setPeriodFrom(ex.periodFromDate || '');
    setPeriodTill(ex.periodTillDate || '');
    setQuranSyllabus(ex.quranSyllabusCovered || '');
    setDeeniyaatSyllabus(ex.deeniyaatSyllabusCovered || '');
    setSubjectRemarks({ ...(ex.subjectRemarks ?? {}) });
    setOverallRemark(ex.remarks || '');
    setFormErrors([]);

    // Pre-fill custom scores if stored, otherwise map legacy 50/30/20 + Deeniyaat cleanly
    const targetTpl = ex.fieldSchemaSnapshot
      ? resolveDisplayExamTemplate(ex, activeTemplate)
      : activeTemplate;
    if (ex.customScoresByFieldId && Object.keys(ex.customScoresByFieldId).length > 0) {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(ex.customScoresByFieldId)) {
        next[k] = String(v);
      }
      setScoresByFieldId(next);
    } else {
      const mapped: Record<string, string> = {};
      for (const f of targetTpl.quranFields) {
        const kind = matchLegacyBucketKind(f);
        if (kind === 'adayegi') mapped[f.id] = String(Math.min(f.maxMarks, ex.quranAdayegi ?? 0));
        else if (kind === 'rawanee') mapped[f.id] = String(Math.min(f.maxMarks, ex.quranRawanee ?? 0));
        else if (kind === 'lehja') mapped[f.id] = String(Math.min(f.maxMarks, ex.quranLehja ?? 0));
      }
      const firstDeen = targetTpl.deeniyaatFields[0];
      if (firstDeen) mapped[firstDeen.id] = String(Math.min(firstDeen.maxMarks, ex.deeniyaatObtained ?? 0));
      setScoresByFieldId(mapped);
    }

    if (ex.attendanceMonths && ex.attendanceMonths.length > 0) {
      setAttInputDrafts({});
      setAttMonths(ex.attendanceMonths.map((m) => ({ ...m })));
    }
    switchTab('exams');
  };

  const handleSaveExam = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = [...attCalc.errors, ...dynTotals.errors];
    if (periodInvalid) errs.push('Period Till date cannot be earlier than Period From date.');
    if (errs.length > 0) {
      setFormErrors(errs);
      return;
    }
    setFormErrors([]);

    // Preserve legacy Adayegi/Rawanee/Lehja fields safely within Postgres 005 CHECK limits
    let qAdayegi = 0;
    let qRawanee = 0;
    let qLehja = 0;
    for (const f of formTemplate.quranFields) {
      const val = numericScores[f.id] ?? 0;
      const kind = matchLegacyBucketKind(f);
      if (kind === 'adayegi') qAdayegi += val;
      else if (kind === 'rawanee') qRawanee += val;
      else if (kind === 'lehja') qLehja += val;
    }
    const clampedTotal = Math.max(0, Math.min(100, dynTotals.quranObtained));
    const exceedsLegacy =
      qAdayegi > 50 ||
      qRawanee > 30 ||
      qLehja > 20 ||
      Math.abs(qAdayegi + qRawanee + qLehja - clampedTotal) > 0.05;
    const legacyBuckets = exceedsLegacy
      ? splitQuranMarksIntoBuckets(clampedTotal)
      : { quranAdayegi: qAdayegi, quranRawanee: qRawanee, quranLehja: qLehja };

    upsertExamResult({
      id: editingExamId ?? generateId(),
      sessionId: student.sessionId,
      classId: student.classId,
      studentId: student.id,
      examType,
      examDate,
      examStatus,
      periodFromDate: periodFrom || null,
      periodTillDate: periodTill || null,
      quranAdayegi: legacyBuckets.quranAdayegi,
      quranRawanee: legacyBuckets.quranRawanee,
      quranLehja: legacyBuckets.quranLehja,
      quranObtained: dynTotals.quranObtained,
      quranMax: dynTotals.quranMax,
      deeniyaatObtained: dynTotals.deeniyaatObtained,
      deeniyaatMax: dynTotals.deeniyaatMax,
      attendanceObtained: dynTotals.attendanceObtained,
      attendanceMax: dynTotals.attendanceMax,
      attendancePresentDays: attCalc.totalPresentDays,
      attendanceWorkingDays: attCalc.totalWorkingDays,
      attendanceSundaysCount: attCalc.totalSundays,
      attendanceMonths: attMonths,
      grandObtained: dynTotals.grandObtained,
      grandMax: dynTotals.grandMax,
      percentage: dynTotals.percentage,
      quranSyllabusCovered: quranSyllabus,
      deeniyaatSyllabusCovered: deeniyaatSyllabus,
      remarks: overallRemark.trim(),
      subjectRemarks: Object.fromEntries(
        Object.entries(subjectRemarks).filter(([, v]) => v && v.trim() !== '')
      ),
      customScoresByFieldId: { ...numericScores },
      fieldSchemaSnapshot: formTemplate,
      updatedAt: new Date().toISOString(),
    });
    setEditingExamId(null);
  };

  const openEditModal = () => {
    setEditFullName(student.fullName);
    setEditFatherName(student.fatherName);
    setEditClassId(student.classId);
    setEditRollNumber(student.rollNumber);
    setEditAdmissionDate(student.admissionDate || '');
    setEditPhone(student.contactPhone || '');
    setEditAddress(student.guardianAddress || '');
    setEditQuranProgress(student.quranProgress || '');
    setEditNotes(student.notes || '');
    setEditMaktabId(student.maktabId || studentMaktab?.id || '');
    setEditSessionId(student.sessionId || '');
    const statusMeta = getStudentStatusBadgeMeta(student);
    setEditStatus(statusMeta.statusKey);
    setEditSuspensionReason(student.suspensionReason || '');
    setEditError('');
    setEditModalOpen(true);
  };

  const openManageStatusModal = () => {
    setDeleteModalShowStatus(true);
    setDeleteModalOpen(true);
  };

  const openDirectDeleteModal = () => {
    setDeleteModalShowStatus(false);
    setDeleteModalOpen(true);
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFullName.trim() || !editFatherName.trim() || !editClassId) {
      setEditError('Full name, father name, and class are required.');
      return;
    }
    const res = updateStudent(student.id, {
      fullName: editFullName.trim(),
      fatherName: editFatherName.trim(),
      classId: editClassId,
      rollNumber: editRollNumber.trim() || student.rollNumber,
      admissionDate: editAdmissionDate || student.admissionDate,
      contactPhone: editPhone.trim(),
      guardianAddress: editAddress.trim(),
      quranProgress: editQuranProgress.trim(),
      notes: editNotes.trim(),
      sessionId: editSessionId || null,
      ...(isSuperAdmin && editMaktabId ? { maktabId: editMaktabId } : {}),
      status: editStatus,
      suspensionReason: editStatus === 'suspended' ? editSuspensionReason.trim() || null : null,
    });
    if (!res.ok) {
      setEditError(res.error || 'Could not update student details.');
      return;
    }
    setEditModalOpen(false);
  };

  const studentScopedSessions = db.sessions.filter(
    (s) =>
      s.status !== 'archived' &&
      (!student.maktabId || !s.maktabId || s.maktabId === student.maktabId)
  );

  const openChangeSessionModal = () => {
    setNextSessionSelectId(
      student.sessionId ||
        studentScopedSessions.find((s) => s.isCurrent)?.id ||
        studentScopedSessions[0]?.id ||
        ''
    );
    setChangeSessionError('');
    setChangeSessionModalOpen(true);
  };

  const handleConfirmChangeSession = (e: React.FormEvent) => {
    e.preventDefault();
    const res = changeStudentSession(student.id, nextSessionSelectId || null);
    if (!res.ok) {
      setChangeSessionError(res.error || 'Could not change student session.');
      return;
    }
    setChangeSessionModalOpen(false);
  };

  // Derived data for Overview cards
  const latestSavedExam = studentExams[0];
  const latestAttExam = studentExams.find((ex) => ex.attendanceMonths && ex.attendanceMonths.length > 0) ?? latestSavedExam;
  const standardSlots: { type: CanonicalDbExamType; label: string; exam?: SavedExamResultRecord }[] = [
    {
      type: 'monthly',
      label: t('exam.monthly'),
      exam: studentExams.find((e) => normalizeExamBasis(e.examType) === 'monthly'),
    },
    {
      type: 'six_month',
      label: t('exam.sixMonth'),
      exam: studentExams.find((e) => normalizeExamBasis(e.examType) === 'six_month'),
    },
    {
      type: 'yearly',
      label: t('exam.yearly'),
      exam: studentExams.find((e) => normalizeExamBasis(e.examType) === 'yearly'),
    },
  ];
  const extraMonthlyExams = studentExams.filter(
    (e) => normalizeExamBasis(e.examType) === 'monthly' && e.id !== standardSlots[0].exam?.id
  );
  const feePaidManual = studentPayments
    .filter((p) => p.entrySource !== 'auto_deduct' && p.amount > 0)
    .reduce((s, p) => s + p.amount, 0);
  const feePaidAuto = studentPayments
    .filter((p) => p.entrySource === 'auto_deduct' && p.amount > 0)
    .reduce((s, p) => s + p.amount, 0);
  const effectiveFeeLabel =
    student.feePaymentMode === 'auto'
      ? `Auto-Collect (${formatCurrency(student.monthlyFeeAmount ?? studentClass?.defaultFee ?? 0)}/mo)`
      : `Monthly Base (${formatCurrency(student.monthlyFeeAmount ?? studentClass?.defaultFee ?? 0)}/mo)`;

  const statusPillVariant = (st?: ExamStatus) =>
    st === 'published' ? 'green' : st === 'draft' ? 'gold' : 'amber';

  const statusPillLabel = (st?: ExamStatus) =>
    st === 'published' ? t('exam.recorded') : st === 'draft' ? t('exam.draft') : t('exam.pending');

  const studentMaktab = resolveStudentMaktab(
    student,
    db.maktabs ?? [],
    activeMaktab,
    assignedMaktabId
  );
  const maktabBadge = getMaktabBadgeMeta(
    studentMaktab,
    db.settings.organizationName || UMBRELLA_NAME
  );
  const studentStatusMeta = getStudentStatusBadgeMeta(student);
  const feeDot = getFeeDotMeta(resolvedFee.status);
  const isTaggedTransferred = isStudentTaggedTransferred(student.id, db.classHistory);

  const openQuickExamModal = (slotType: ExamType) => {
    setQuickExamSlot(slotType);
    setQuickExamModalOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-5 w-full min-w-0 max-w-6xl mx-auto bg-[#FAF8F3] overflow-x-clip pb-8 sm:pb-0">
      {/* Compact Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <Link
          to={fromClass ? `/classes/${student.classId}` : '/students'}
          className="btn-secondary px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs"
          title={fromClass ? 'Back to Class' : 'Back to Students'}
        >
          <ArrowLeft className={cn('h-3.5 w-3.5', isRtl && 'rotate-180')} /> {t('common.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={openEditModal}
            className="btn-secondary px-2.5 py-1.5 sm:px-3 text-xs"
          >
            <Edit3 className="h-3.5 w-3.5" /> {t('profile.editDetails')}
          </button>
          <button
            type="button"
            onClick={() => setTransferModalOpen(true)}
            className="btn-secondary px-2.5 py-1.5 sm:px-3 text-xs"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" /> {t('dir.transferClass')}
          </button>
          <button
            type="button"
            onClick={openManageStatusModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 sm:px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition"
          >
            {isArchivedStudent(student) ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            {t('profile.suspendArchive')}
          </button>
          <button
            type="button"
            onClick={openDirectDeleteModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50/80 px-2.5 py-1.5 sm:px-3 text-xs font-semibold text-red-700 hover:bg-red-100 transition"
            title={t('dir.deleteStudent')}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('dir.deleteStudent')}</span>
          </button>
          <Link
            to={
              result?.savedExam
                ? `/results/${student.id}?examId=${encodeURIComponent(result.savedExam.id)}`
                : `/results/${student.id}`
            }
            className="btn-gold px-2.5 py-1.5 sm:px-3 text-xs"
          >
            <Award className="h-3.5 w-3.5" /> {t('profile.resultCard')}
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary px-2.5 py-1.5 sm:px-3 text-xs"
          >
            <Printer className="h-3.5 w-3.5" /> {t('profile.printProfile')}
          </button>
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden print-only text-center border-b-2 border-navy-800 pb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold-700">{UMBRELLA_NAME}</p>
        <h1 className="text-xl font-extrabold text-navy-900">{db.settings.organizationName}</h1>
        <p className="text-xs text-navy-600">
          {student.fullName} ({student.studentCode}) • {sessionLabel}
        </p>
      </div>

      {/* Compact Student Hero Card (Two-Zone Responsive Flex, No Avatar Box) */}
      <div className="card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex-1 min-w-0 text-start">
          <h2 className="text-lg sm:text-xl font-extrabold text-[#0F1E36] truncate">{student.fullName}</h2>
          <p className="text-xs sm:text-sm text-navy-600 mt-0.5 break-words">
            {t('dir.sonOf')} <strong>{student.fatherName}</strong> •{' '}
            <Link to={`/classes/${student.classId}`} className="font-semibold text-navy-800 hover:text-gold-700 underline-offset-2 hover:underline">
              {result?.className || studentClass?.name || 'Unassigned'}
            </Link>
            {classArchived && (
              <span className="ms-1 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                {t('status.archived')}
              </span>
            )}{' '}
            • <span className="ltr-num">#{student.rollNumber} · {student.studentCode}</span>
          </p>
          <div className="mt-2.5 flex flex-wrap items-center justify-start gap-2">
            <Badge variant={studentStatusMeta.variant}>
              {t(`status.${studentStatusMeta.statusKey}` as 'status.active' | 'status.suspended' | 'status.archived')}
            </Badge>
            {isTaggedTransferred && (
              <Badge variant="amber">{t('transfer.transferredBadge')}</Badge>
            )}
            <Badge variant={maktabBadge.variant}>
              <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabBadge.dotClass)} />
              <span className="truncate max-w-[160px]">{maktabBadge.shortLabel}</span>
            </Badge>
            <span className={cn('inline-flex items-center gap-1.5 rounded-full border border-cream-300 bg-white px-2.5 py-0.5 text-xs font-bold', feeDot.textClass)}>
              <span className={cn('h-2 w-2 rounded-full shrink-0', feeDot.dotClass)} />
              <span>{t(`fee.${feeDot.labelKey}` as 'fee.paid' | 'fee.due' | 'fee.unknown')}</span>
            </span>
            <button
              type="button"
              onClick={openChangeSessionModal}
              title={t('sessions.changeSession')}
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold transition ltr-num',
                hasNoSession
                  ? 'border border-slate-300 bg-slate-100 text-slate-700 hover:border-[#C59B27] hover:bg-slate-200'
                  : 'bg-navy-800 text-cream-100 hover:bg-navy-700'
              )}
            >
              <span>{sessionLabel}</span>
            </button>
          </div>
          {isSuspendedStudent(student) && (
            <div className="mt-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              {t('profile.suspendedNotice')}
              {student.suspensionReason ? (
                <span className="block font-bold mt-0.5">{student.suspensionReason}</span>
              ) : null}
            </div>
          )}
          {isArchivedStudent(student) && (
            <div className="mt-2.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800">
              {t('profile.archivedNotice')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap lg:flex-col items-start lg:items-end gap-2 border-t lg:border-t-0 lg:border-s border-cream-200 pt-3 lg:pt-0 lg:ps-5 shrink-0">
          <div className="text-start lg:text-end">
            <p className="text-[10px] font-bold uppercase tracking-wider text-navy-400">{effectiveFeeLabel}</p>
            <p className="text-xs font-bold text-navy-800 ltr-num mt-0.5">
              {formatCurrency(resolvedFee.totalPaid)} {t('fee.paid')} •{' '}
              <span className={resolvedFee.outstandingFee > 0 ? 'text-red-600' : 'text-emerald-700'}>
                {formatCurrency(resolvedFee.outstandingFee)} {t('fee.due')}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* 5-Tab Navigation Bar */}
      <div className="flex flex-wrap gap-1.5 sm:gap-2 border-b border-cream-300 pb-2.5 no-print">
        {(
          [
            { id: 'overview', label: t('profile.tabOverview'), icon: LayoutDashboard },
            { id: 'exams', label: `${t('profile.tabExams')} (${studentExams.length})`, icon: Award },
            { id: 'history', label: `${t('profile.tabClassHistory')} (${studentHistory.length})`, icon: History },
            { id: 'attendance', label: t('profile.tabAttendance'), icon: CalendarCheck },
            { id: 'fees', label: t('profile.tabFees'), icon: Wallet },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                active
                  ? 'bg-[#0F1E36] text-[#C59B27] shadow-sm'
                  : 'bg-white border border-cream-300 text-navy-700 hover:bg-cream-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: 360° OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-4 sm:space-y-5">
          {/* 4 Equal KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="card p-3.5 sm:p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">{t('profile.latestResult')}</p>
              {result && result.savedExam ? (
                <>
                  <p className="mt-1 text-2xl font-extrabold text-navy-900">
                    {formatNumber(result.grandTotal)} / {result.grandMaxMarks}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-navy-600">
                    {formatNumber(result.percentage)}% • Grade {result.grade} •{' '}
                    {result.isRankingEligible
                      ? `Rank ${ordinalSuffix(result.officialRank)}`
                      : result.savedExam.examStatus !== 'published'
                        ? `Unranked (${result.savedExam.examStatus})`
                        : 'Rank Withheld'}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1 text-xl font-extrabold text-navy-400">—</p>
                  <p className="mt-1 text-xs text-navy-500">No exams yet</p>
                </>
              )}
            </div>

            <div className="card p-3.5 sm:p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">Attendance</p>
              {latestAttExam ? (
                <>
                  <p className="mt-1 text-2xl font-extrabold text-emerald-700">
                    {formatNumber(latestAttExam.attendanceObtained)} / {latestAttExam.attendanceMax}
                  </p>
                  <p className="mt-1 text-xs text-navy-600">
                    {latestAttExam.attendanceWorkingDays
                      ? `${formatCompactMark(latestAttExam.attendancePresentDays ?? 0)} / ${formatCompactMark(latestAttExam.attendanceWorkingDays)} days (incl. ${latestAttExam.attendanceSundaysCount ?? 0} Sun)`
                      : 'Direct attendance score'}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1 text-xl font-extrabold text-navy-400">—</p>
                  <p className="mt-1 text-xs text-navy-500">Not recorded</p>
                </>
              )}
            </div>

            <div className="card p-3.5 sm:p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">{t('profile.feeStatus')}</p>
              <div className="mt-1.5 flex items-center gap-2">
                <span className={cn('inline-flex items-center gap-1.5 text-sm font-extrabold', feeDot.textClass)}>
                  <span className={cn('h-2.5 w-2.5 rounded-full shrink-0', feeDot.dotClass)} />
                  <span>{t(`fee.${feeDot.labelKey}` as 'fee.paid' | 'fee.due' | 'fee.unknown')}</span>
                </span>
              </div>
              <p className="mt-2 text-xs font-semibold text-navy-600 ltr-num">
                {formatCurrency(resolvedFee.totalPaid)} {t('fee.paid')} •{' '}
                <span className={resolvedFee.outstandingFee > 0 ? 'text-red-600' : 'text-emerald-700'}>
                  {formatCurrency(resolvedFee.outstandingFee)} {t('fee.due')}
                </span>
              </p>
            </div>

            <div className="card p-3.5 sm:p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">{t('profile.examsRecorded')}</p>
              <p className="mt-1 text-2xl font-extrabold text-navy-900">
                {combinedExams.recordedCount} of {combinedExams.totalSlots}
              </p>
              <p className="mt-1 text-xs text-navy-600">
                {combinedExams.recordedTypes.length > 0
                  ? `${combinedExams.recordedTypes.map((slot) => tTerm(formatExamShortLabel(slot))).join(', ')}`
                  : 'None recorded'}
                {combinedExams.missingTypes.length > 0
                  ? ` • ${combinedExams.missingTypes.map((slot) => tTerm(formatExamShortLabel(slot))).join(', ')} ${t('exam.pending')}`
                  : ''}
              </p>
            </div>
          </div>

          {/* 2-Column Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column (~36% -> 4/12 or 5/12) */}
            <div className="lg:col-span-4 space-y-6">
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-cream-200 bg-cream-50">
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-navy-700" />
                    <h3 className="text-sm font-extrabold text-navy-900">{t('profile.detailsTitle')}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="no-print text-xs font-bold text-gold-700 hover:underline"
                  >
                    {t('common.edit')}
                  </button>
                </div>
                <dl className="divide-y divide-cream-200 text-xs">
                  <div className="flex items-start justify-between gap-3 px-4 py-2">
                    <dt className="font-semibold text-navy-500 shrink-0">{t('result.studentName')}</dt>
                    <dd className="text-end font-bold text-navy-900 break-words">{student.fullName}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-4 py-2">
                    <dt className="font-semibold text-navy-500 shrink-0">{t('result.fatherName')}</dt>
                    <dd className="text-end font-bold text-navy-900 break-words">{student.fatherName}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-4 py-2">
                    <dt className="font-semibold text-navy-500 shrink-0">{t('dir.colClass')}</dt>
                    <dd className="text-end font-bold text-navy-900 break-words">{result?.className || studentClass?.name || '—'}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-4 py-2">
                    <dt className="font-semibold text-navy-500 shrink-0">{t('dir.colRollId')}</dt>
                    <dd className="text-end font-bold text-navy-900 break-words ltr-num">#{student.rollNumber} · {student.studentCode}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-4 py-2">
                    <dt className="font-semibold text-navy-500 shrink-0">{t('dir.colMaktab')}</dt>
                    <dd className="text-end font-bold text-navy-900 break-words">{maktabBadge.label}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 px-4 py-2">
                    <dt className="font-semibold text-navy-500 shrink-0">{t('app.session')}</dt>
                    <dd className="text-end font-bold text-navy-900 break-words flex items-center gap-1.5">
                      <span className={cn(hasNoSession && 'text-slate-500 italic')}>{sessionLabel}</span>
                      <button
                        type="button"
                        onClick={openChangeSessionModal}
                        className="no-print text-[11px] font-bold text-gold-700 hover:underline"
                      >
                        {t('common.change')}
                      </button>
                    </dd>
                  </div>
                  {[
                    [t('dir.colStatus'), t(`status.${studentStatusMeta.statusKey}` as 'status.active' | 'status.suspended' | 'status.archived')],
                    ['Fee Mode', effectiveFeeLabel],
                    ...(student.guardianAddress ? [['Area / Address', student.guardianAddress]] : []),
                    ...(student.contactPhone ? [['Phone', student.contactPhone]] : []),
                    ...(student.notes ? [['Notes', student.notes]] : []),
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3 px-4 py-2">
                      <dt className="font-semibold text-navy-500 shrink-0">{k}</dt>
                      <dd className="text-end font-bold text-navy-900 break-words">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              <div className="card overflow-hidden">
                <div className="flex items-center gap-2 px-5 py-3.5 border-b border-cream-200 bg-cream-50">
                  <BookOpen className="h-4 w-4 text-navy-700" />
                  <h3 className="text-sm font-extrabold text-navy-900">Syllabus Progress</h3>
                </div>
                <div className="p-5 space-y-4 text-xs">
                  <div>
                    <p className="font-bold uppercase tracking-wide text-navy-400">Quran / Qaida Covered</p>
                    <p className="mt-1 font-semibold text-navy-900">
                      {latestSavedExam?.quranSyllabusCovered || student.quranProgress || 'Not recorded yet'}
                    </p>
                  </div>
                  <div className="border-t border-cream-200 pt-3">
                    <p className="font-bold uppercase tracking-wide text-navy-400">
                      {tTerm(activeTemplate.secondAssessmentLabel)} Covered
                    </p>
                    <p className="mt-1 font-semibold text-navy-900">
                      {latestSavedExam?.deeniyaatSyllabusCovered || 'Not recorded yet'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Compact Class History Preview Card */}
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 border-b border-cream-200 bg-cream-50">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-navy-700" />
                    <h3 className="text-sm font-extrabold text-navy-900">{t('history.previousClasses')}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => switchTab('history')}
                    className="no-print text-xs font-bold text-gold-700 hover:underline"
                  >
                    {studentHistory.length > 0 ? `${studentHistory.length} →` : t('dir.transferClass')}
                  </button>
                </div>
                <div className="p-4 text-xs">
                  {studentHistory.length === 0 ? (
                    <div className="flex items-center justify-between gap-2 text-navy-500">
                      <span>{t('history.emptyTitle')}</span>
                      <button
                        type="button"
                        onClick={() => setTransferModalOpen(true)}
                        className="no-print font-bold text-[#0F1E36] hover:text-gold-700 whitespace-nowrap"
                      >
                        + {t('dir.transferClass')}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {studentHistory.slice(0, 3).map((h) => {
                        const histExams = getHistoryEntryExams(h, db.examResults ?? []);
                        const examCount = histExams.length || h.marksSummary?.examCount || 0;
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => switchTab('history')}
                            className="w-full text-start rounded-xl border border-cream-200 bg-[#FAF8F3] hover:border-[#C59B27]/60 px-3 py-2 transition"
                          >
                            <div className="flex items-center justify-between gap-2 font-bold text-[#0F1E36]">
                              <span className="truncate">
                                {h.fromClassName} → {h.toClassName}
                              </span>
                              <span className="text-[11px] font-mono text-navy-500 shrink-0 ltr-num">
                                {formatDate(h.transferDate)}
                              </span>
                            </div>
                            <p className="text-[11px] text-navy-500 mt-0.5 truncate">
                              {h.sessionName} · #{h.previousRollNumber}
                              {examCount > 0 ? ` · ${examCount} exam(s)` : ''}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Column (~64% -> 8/12) */}
            <div className="lg:col-span-8 space-y-6">
              {/* All Exams Summary Card */}
              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-cream-200">
                  <h3 className="text-sm font-extrabold text-navy-900">
                    All Exams Summary ({sessionLabel})
                  </h3>
                  <button
                    type="button"
                    onClick={() => openQuickExamModal('monthly')}
                    className="no-print btn-gold py-1.5 px-3 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> Enter Marks
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-navy-800 text-cream-100 uppercase">
                      <tr>
                        <th className="px-3 py-2.5 text-start">Exam</th>
                        <th className="px-3 py-2.5 text-center">Date</th>
                        <th className="px-3 py-2.5 text-center">{tTerm(activeTemplate.firstAssessmentLabel)}</th>
                        <th className="px-3 py-2.5 text-center">{tTerm(activeTemplate.secondAssessmentLabel)}</th>
                        <th className="px-3 py-2.5 text-center">{tTerm(activeTemplate.attendanceLabel)}</th>
                        <th className="px-3 py-2.5 text-center">Total</th>
                        <th className="px-3 py-2.5 text-center">Status</th>
                        <th className="px-3 py-2.5 text-end no-print">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {standardSlots.map((slot) => {
                        const ex = slot.exam;
                        return (
                          <tr key={slot.type} className="hover:bg-cream-50/70">
                            <td className="px-3 py-2.5 font-bold text-navy-900 whitespace-nowrap">{slot.label}</td>
                            <td className="px-3 py-2.5 text-center text-navy-600 whitespace-nowrap">
                              {ex ? formatDate(ex.examDate) : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                              {ex ? `${ex.quranObtained}/${ex.quranMax}` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                              {ex ? `${ex.deeniyaatObtained}/${ex.deeniyaatMax}` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">
                              {ex ? formatNumber(ex.attendanceObtained) : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center font-extrabold text-navy-900 whitespace-nowrap">
                              {ex ? `${formatNumber(ex.grandObtained)} / ${ex.grandMax}` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap">
                              {ex ? (
                                <Badge variant={statusPillVariant(ex.examStatus)}>
                                  {statusPillLabel(ex.examStatus)}
                                </Badge>
                              ) : (
                                <Badge variant="slate">Pending</Badge>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-end no-print whitespace-nowrap space-x-2">
                              {ex ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openQuickExamModal(slot.type)}
                                    className="text-navy-600 hover:text-gold-700 inline-flex"
                                    title="Edit exam marks"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <Link
                                    to={`/results/${student.id}?examId=${encodeURIComponent(ex.id)}`}
                                    className="text-emerald-700 hover:text-emerald-800 inline-flex"
                                    title="View marksheet"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </Link>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openQuickExamModal(slot.type)}
                                  className="text-xs font-bold text-gold-700 hover:underline"
                                >
                                  + Add
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {extraMonthlyExams.map((ex) => (
                        <tr key={ex.id} className="hover:bg-cream-50/70">
                          <td className="px-3 py-2.5 font-bold text-navy-900 whitespace-nowrap">
                            {t('exam.monthly')} (Extra)
                          </td>
                          <td className="px-3 py-2.5 text-center text-navy-600 whitespace-nowrap">{formatDate(ex.examDate)}</td>
                          <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">{ex.quranObtained}/{ex.quranMax}</td>
                          <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">{ex.deeniyaatObtained}/{ex.deeniyaatMax}</td>
                          <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap">{formatNumber(ex.attendanceObtained)}</td>
                          <td className="px-3 py-2.5 text-center font-extrabold text-navy-900 whitespace-nowrap">{formatNumber(ex.grandObtained)} / {ex.grandMax}</td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <Badge variant={statusPillVariant(ex.examStatus)}>
                              {ex.examStatus.charAt(0).toUpperCase() + ex.examStatus.slice(1)}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-end no-print whitespace-nowrap space-x-2">
                            <button type="button" onClick={() => loadExamIntoForm(ex)} className="text-navy-600 hover:text-gold-700 inline-flex" title="Edit exam">
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <Link to={`/results/${student.id}?examId=${encodeURIComponent(ex.id)}`} className="text-emerald-700 hover:text-emerald-800 inline-flex" title="View marksheet">
                              <Eye className="h-3.5 w-3.5" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pale-gold combined footer bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-gold-50/80 border-t border-gold-200 px-5 py-3 text-xs font-extrabold text-navy-900">
                  <span>
                    {combinedExams.hasExams
                      ? `COMBINED: ${formatNumber(combinedExams.combinedObtained)} / ${combinedExams.combinedMax} (${formatNumber(combinedExams.combinedPercentage)}%)`
                      : 'COMBINED: — (No exams recorded yet)'}
                  </span>
                  <span className="text-gold-800">
                    {combinedExams.hasExams
                      ? `Avg: ${formatNumber(combinedExams.avgObtained)} / ${combinedExams.avgMax}`
                      : 'Avg: —'}
                  </span>
                </div>
              </div>

              {/* Fee Summary & Recent Payments Card */}
              <div className="card overflow-hidden">
                <div className="flex items-center justify-between px-5 py-3.5 border-b border-cream-200">
                  <h3 className="text-sm font-extrabold text-navy-900">Fee Summary &amp; Recent Payments</h3>
                  <button
                    type="button"
                    onClick={() => switchTab('fees')}
                    className="no-print text-xs font-bold text-gold-700 hover:underline"
                  >
                    Manage Fees →
                  </button>
                </div>
                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl bg-cream-50 border border-cream-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-navy-400">Applicable</p>
                      <p className="text-base font-extrabold text-navy-900">{formatCurrency(resolvedFee.totalApplicableFee)}</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-emerald-700">Paid</p>
                      <p className="text-base font-extrabold text-emerald-800">{formatCurrency(resolvedFee.totalPaid)}</p>
                      {(feePaidManual > 0 || feePaidAuto > 0) && (
                        <p className="text-[10px] text-emerald-700/80 mt-0.5">
                          Manual {formatCurrency(feePaidManual)} • Auto {formatCurrency(feePaidAuto)}
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-red-700">Outstanding</p>
                      <p className="text-base font-extrabold text-red-700">{formatCurrency(resolvedFee.outstandingFee)}</p>
                    </div>
                  </div>

                  {studentPayments.length === 0 ? (
                    <p className="text-xs text-navy-400">No payments recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {studentPayments.slice(0, 5).map((p) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-cream-200 bg-white px-4 py-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-navy-800">{formatDate(p.paymentDate)}</span>
                            <span className="text-navy-500">{p.feeMonth ? formatMonthLabel(p.feeMonth) : p.receiptNumber}</span>
                            <Badge variant={p.entrySource === 'auto_deduct' ? 'green' : 'gold'}>
                              {p.entrySource === 'auto_deduct' ? 'Auto' : 'Manual'}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`font-extrabold ${p.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                              {formatCurrency(p.amount)}
                            </span>
                            <Badge variant={p.entryType === 'reversal' ? 'red' : 'green'}>
                              {p.entryType === 'reversal' ? 'Reversal' : 'Cleared'}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: EXAMS & MARKS */}
      {tab === 'exams' && (
        <div className="space-y-6">
          {/* Saved Exams List */}
          {studentExams.length > 0 && (
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-cream-200 bg-cream-50">
                <h3 className="text-sm font-extrabold text-navy-900">Saved Exams ({studentExams.length})</h3>
                <button
                  type="button"
                  onClick={() => resetExamForm('monthly')}
                  className="text-xs font-bold text-gold-700 hover:underline"
                >
                  + New Exam Entry
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-navy-800 text-cream-100 uppercase">
                    <tr>
                      <th className="px-4 py-2.5 text-start">Basis</th>
                      <th className="px-3 py-2.5 text-center">Date</th>
                      <th className="px-3 py-2.5 text-center">{tTerm(activeTemplate.firstAssessmentLabel)}</th>
                      <th className="px-3 py-2.5 text-center">{tTerm(activeTemplate.secondAssessmentLabel)}</th>
                      <th className="px-3 py-2.5 text-center">{tTerm(activeTemplate.attendanceLabel)}</th>
                      <th className="px-3 py-2.5 text-center">Total</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-4 py-2.5 text-end">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {studentExams.map((ex) => (
                      <tr key={ex.id} className={editingExamId === ex.id ? 'bg-gold-50/60' : 'hover:bg-cream-50/70'}>
                        <td className="px-4 py-2.5 font-bold text-navy-900 whitespace-nowrap">
                          {tTerm(formatExamBasisLabel(ex.examType))}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">{formatDate(ex.examDate)}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">{ex.quranObtained}/{ex.quranMax}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">{ex.deeniyaatObtained}/{ex.deeniyaatMax}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">{formatNumber(ex.attendanceObtained)}/{ex.attendanceMax}</td>
                        <td className="px-3 py-2.5 text-center font-extrabold text-navy-900 whitespace-nowrap">
                          {formatNumber(ex.grandObtained)}/{ex.grandMax} ({formatNumber(ex.percentage)}%)
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <Badge variant={statusPillVariant(ex.examStatus)}>{ex.examStatus}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-end whitespace-nowrap space-x-2">
                          <button type="button" onClick={() => loadExamIntoForm(ex)} className="text-navy-700 font-bold hover:text-gold-700">
                            Edit
                          </button>
                          {ex.examStatus !== 'published' && (
                            <button
                              type="button"
                              onClick={() => publishExamResult(ex.id)}
                              className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              Publish
                            </button>
                          )}
                          <Link
                            to={`/results/${student.id}?examId=${encodeURIComponent(ex.id)}`}
                            className="text-emerald-700 font-bold hover:underline"
                          >
                            Marksheet →
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm('Delete this saved exam result?')) {
                                deleteExamResult(ex.id);
                                if (editingExamId === ex.id) resetExamForm('monthly');
                              }
                            }}
                            className="text-navy-400 hover:text-red-600 inline-flex align-middle"
                            title="Delete exam"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Enter / Edit Standardized Exam Marks Form */}
          <form onSubmit={handleSaveExam} noValidate className="card p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-navy-900">
                  {editingExamId ? 'Edit Saved Exam Marks' : `Enter Standardized Exam Marks (/${dynTotals.grandMax})`}
                </h3>
                <p className="text-xs text-navy-500 mt-0.5">
                  Uses the active Exam Field Template configured on Results ({formTemplate.quranFields.map((f) => `${f.label} ${f.maxMarks}`).join(' + ')}).
                </p>
              </div>
              {editingExamId && (
                <button type="button" onClick={() => resetExamForm('monthly')} className="btn-secondary py-1.5 text-xs">
                  Cancel Edit
                </button>
              )}
            </div>

            {/* 4-Column Exam Header */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl bg-cream-50 border border-cream-200 p-4">
              <div>
                <label className="label">{t('exam.basis')}</label>
                <select
                  value={normalizeExamBasis(examType)}
                  onChange={(e) => setExamType(normalizeExamBasis(e.target.value))}
                  className="input py-2"
                >
                  <option value="monthly">{t('exam.monthly')}</option>
                  <option value="six_month">{t('exam.sixMonth')}</option>
                  <option value="yearly">{t('exam.yearly')}</option>
                </select>
              </div>
              <div>
                <label className="label">Exam Date (Manual)</label>
                <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="input py-2" required />
              </div>
              <div>
                <label className="label">Exam Status</label>
                <select value={examStatus} onChange={(e) => setExamStatus(e.target.value as ExamStatus)} className="input py-2">
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="pending">Pending</option>
                </select>
              </div>
              <div>
                <label className="label">Period (From → Till)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className="input py-2 px-2 text-xs" />
                  <input type="date" value={periodTill} onChange={(e) => setPeriodTill(e.target.value)} className="input py-2 px-2 text-xs" />
                </div>
              </div>
            </div>

            {formErrors.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 space-y-1">
                {formErrors.map((err) => <p key={err}>{err}</p>)}
              </div>
            )}

            {/* Dynamic First Assessment Fields + Per-Field & Subtotal Remarks */}
            <div className="rounded-xl bg-cream-50 border border-cream-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-navy-800">
                  {tTerm(formTemplate.firstAssessmentLabel)} ({formatCompactMark(dynTotals.quranMax)})
                </p>
                <Badge variant="gold" className="ltr-num">
                  {tTerm(formTemplate.firstAssessmentTotalLabel)}: {formatCompactMark(dynTotals.quranObtained)} / {formatCompactMark(dynTotals.quranMax)}
                </Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {formTemplate.quranFields.map((f) => (
                  <div key={f.id} className="rounded-xl border border-cream-200 bg-white p-3 space-y-2">
                    <label className="label mb-0">{tTerm(f.label)} (0–{formatCompactMark(f.maxMarks)})</label>
                    <input
                      type="number"
                      min="0"
                      max={f.maxMarks}
                      step="0.5"
                      inputMode="decimal"
                      dir="ltr"
                      value={scoresByFieldId[f.id] ?? ''}
                      onFocus={(e) =>
                        handleDecimalFocus(e, (nextVal) =>
                          setScoresByFieldId((prev) => ({ ...prev, [f.id]: nextVal }))
                        )
                      }
                      onChange={(e) =>
                        setScoresByFieldId((prev) => ({
                          ...prev,
                          [f.id]: normalizeDecimalInput(e.target.value),
                        }))
                      }
                      placeholder="0"
                      className="input py-1.5 ltr-num"
                    />
                    <input
                      type="text"
                      dir="auto"
                      value={subjectRemarks[f.id] ?? ''}
                      onChange={(e) =>
                        setSubjectRemarks((prev) => ({ ...prev, [f.id]: e.target.value }))
                      }
                      placeholder={t('exam.teacherRemark')}
                      className="input py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="label">{t('exam.quranSyllabus')}</label>
                  <input dir="auto" value={quranSyllabus} onChange={(e) => setQuranSyllabus(e.target.value)} className="input py-2" placeholder="e.g. Para 1 completed" />
                </div>
                <div>
                  <label className="label">
                    {tTerm(formTemplate.firstAssessmentTotalLabel)} — {t('exam.remarks')}
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    value={subjectRemarks.quran_subtotal ?? ''}
                    onChange={(e) =>
                      setSubjectRemarks((prev) => ({ ...prev, quran_subtotal: e.target.value }))
                    }
                    placeholder={t('exam.teacherRemark')}
                    className="input py-2"
                  />
                </div>
              </div>
            </div>

            {/* Dynamic Second Assessment Fields + Syllabus + Remark */}
            <div className="rounded-xl bg-cream-50 border border-cream-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-navy-800">
                  {tTerm(formTemplate.secondAssessmentLabel)} ({formatCompactMark(dynTotals.deeniyaatMax)})
                </p>
                <Badge variant="gold" className="ltr-num">
                  {tTerm(formTemplate.secondAssessmentLabel)}: {formatCompactMark(dynTotals.deeniyaatObtained)} / {formatCompactMark(dynTotals.deeniyaatMax)}
                </Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {formTemplate.deeniyaatFields.map((f) => (
                  <div key={f.id} className="rounded-xl border border-cream-200 bg-white p-3 space-y-2">
                    <label className="label mb-0">{tTerm(f.label)} (0–{formatCompactMark(f.maxMarks)})</label>
                    <input
                      type="number"
                      min="0"
                      max={f.maxMarks}
                      step="0.5"
                      inputMode="decimal"
                      dir="ltr"
                      value={scoresByFieldId[f.id] ?? ''}
                      onFocus={(e) =>
                        handleDecimalFocus(e, (nextVal) =>
                          setScoresByFieldId((prev) => ({ ...prev, [f.id]: nextVal }))
                        )
                      }
                      onChange={(e) =>
                        setScoresByFieldId((prev) => ({
                          ...prev,
                          [f.id]: normalizeDecimalInput(e.target.value),
                        }))
                      }
                      placeholder="0"
                      className="input py-1.5 ltr-num"
                    />
                    <input
                      type="text"
                      dir="auto"
                      value={subjectRemarks[f.id] ?? ''}
                      onChange={(e) =>
                        setSubjectRemarks((prev) => ({ ...prev, [f.id]: e.target.value }))
                      }
                      placeholder={t('exam.teacherRemark')}
                      className="input py-1.5 text-xs"
                    />
                  </div>
                ))}
                <div className="rounded-xl border border-cream-200 bg-white p-3 flex flex-col justify-between">
                  <label className="label mb-1">{t('exam.deeniyaatSyllabus')}</label>
                  <input dir="auto" value={deeniyaatSyllabus} onChange={(e) => setDeeniyaatSyllabus(e.target.value)} className="input py-1.5" placeholder="e.g. 5 Kalmas & Duas" />
                </div>
              </div>
            </div>

            {/* Multi-Month Attendance Calculator */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-3 border-b border-emerald-200 bg-emerald-50">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-navy-900">
                    {tTerm(formTemplate.attendanceLabel)} Calculator (Out of {formatCompactMark(formTemplate.attendanceMaxMarks)} • Incl. Sundays)
                  </p>
                  <Badge variant="green" className="max-w-full whitespace-normal text-start ltr-num">
                    {tTerm(formTemplate.attendanceLabel)} Marks: {formatNumber(dynTotals.attendanceObtained)} / {formatCompactMark(formTemplate.attendanceMaxMarks)}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const keys = enumerateExamMonths(periodFrom, periodTill);
                      if (keys.length === 0) return;
                      setAttInputDrafts(Object.fromEntries(keys.map((_, i) => [`${i}:present`, ''])));
                      setAttMonths(keys.map((k) => ({ monthKey: k, workingDays: getMonthDateBounds(k).daysInMonth, presentDays: 0 })));
                    }}
                    className="text-[11px] font-bold text-navy-700 hover:text-emerald-800 underline"
                  >
                    Fill from Period
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const lastKey = attMonths[attMonths.length - 1]?.monthKey || '2026-12';
                      const nextKey = getNextMonthKey(lastKey);
                      const nextIdx = attMonths.length;
                      setAttInputDrafts((prev) => ({ ...prev, [`${nextIdx}:present`]: '' }));
                      setAttMonths((prev) => [...prev, { monthKey: nextKey, workingDays: getMonthDateBounds(nextKey).daysInMonth, presentDays: 0 }]);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-white px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Month
                  </button>
                </div>
              </div>

              {(() => {
                const buildMonthHandlers = (idx: number) => {
                  const workingKey = `${idx}:working`;
                  const presentKey = `${idx}:present`;
                  const updateField = (key: string, field: 'workingDays' | 'presentDays', rawInput: string) => {
                    const normalized = normalizeDecimalInput(rawInput);
                    setAttInputDrafts((prev) => ({ ...prev, [key]: normalized }));
                    const parsed = parseAttendanceDecimalEntry(normalized);
                    setAttMonths((prev) => prev.map((m, i) => (i === idx ? { ...m, [field]: parsed } : m)));
                  };
                  const blurField = (key: string, hasError: boolean) => {
                    if (hasError) return;
                    setAttInputDrafts((prev) => {
                      if (prev[key] === '') return prev;
                      const next = { ...prev };
                      delete next[key];
                      return next;
                    });
                  };
                  const changeMonthKey = (nextKey: string) => {
                    if (!nextKey) return;
                    setAttInputDrafts((prev) => {
                      const next = { ...prev };
                      delete next[workingKey];
                      return next;
                    });
                    setAttMonths((prev) =>
                      prev.map((m, i) =>
                        i === idx ? { ...m, monthKey: nextKey, workingDays: getMonthDateBounds(nextKey).daysInMonth } : m
                      )
                    );
                  };
                  const removeMonth = () => {
                    setAttInputDrafts({});
                    setAttMonths((prev) => prev.filter((_, i) => i !== idx));
                  };
                  return { workingKey, presentKey, updateField, blurField, changeMonthKey, removeMonth };
                };

                return (
                  <>
                    {/* Mobile stacked attendance cards (< 640px) */}
                    <div className="sm:hidden space-y-2.5 p-3" data-testid="mobile-attendance-cards">
                      {attCalc.rows.map((row, idx) => {
                        const { workingKey, presentKey, updateField, blurField, changeMonthKey, removeMonth } = buildMonthHandlers(idx);
                        const workingVal = Object.prototype.hasOwnProperty.call(attInputDrafts, workingKey)
                          ? attInputDrafts[workingKey]
                          : Number.isFinite(row.workingDays)
                            ? String(row.workingDays)
                            : '';
                        const presentVal = Object.prototype.hasOwnProperty.call(attInputDrafts, presentKey)
                          ? attInputDrafts[presentKey]
                          : Number.isFinite(row.presentDays)
                            ? String(row.presentDays)
                            : '';
                        return (
                          <div key={`m-${row.monthKey}-${idx}`} className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                type="month"
                                value={row.monthKey}
                                onChange={(e) => changeMonthKey(e.target.value)}
                                className="input py-1 px-2 text-xs flex-1 min-w-0"
                              />
                              <Badge variant="slate" className="ltr-num shrink-0">
                                {formatNumber(row.monthPercent, 1)}%
                              </Badge>
                              <button
                                type="button"
                                onClick={removeMonth}
                                className="text-navy-400 hover:text-red-600 p-1 shrink-0"
                                title="Remove month"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <p className="text-[11px] text-navy-500">
                              {formatDate(row.fromDate)} → {formatDate(row.tillDate)}
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="label text-[10px] mb-1">Working Days (Incl. Sun)</label>
                                <input
                                  type="number"
                                  min="0"
                                  max="31"
                                  step="0.5"
                                  inputMode="decimal"
                                  dir="ltr"
                                  placeholder="30"
                                  value={workingVal}
                                  onFocus={(e) =>
                                    handleDecimalFocus(e, (v) => setAttInputDrafts((prev) => ({ ...prev, [workingKey]: v })))
                                  }
                                  onChange={(e) => updateField(workingKey, 'workingDays', e.target.value)}
                                  onBlur={() => blurField(workingKey, Boolean(row.error))}
                                  className={`input py-1.5 px-2 text-xs text-center w-full ltr-num ${row.error ? 'border-red-500 bg-red-50' : ''}`}
                                />
                              </div>
                              <div>
                                <label className="label text-[10px] mb-1">Present Days</label>
                                <input
                                  type="number"
                                  min="0"
                                  max={Number.isFinite(row.workingDays) ? row.workingDays : 31}
                                  step="0.5"
                                  inputMode="decimal"
                                  dir="ltr"
                                  placeholder="0.5"
                                  value={presentVal}
                                  onFocus={(e) =>
                                    handleDecimalFocus(e, (v) => setAttInputDrafts((prev) => ({ ...prev, [presentKey]: v })))
                                  }
                                  onChange={(e) => updateField(presentKey, 'presentDays', e.target.value)}
                                  onBlur={() => blurField(presentKey, Boolean(row.error))}
                                  className={`input py-1.5 px-2 text-xs text-center w-full ltr-num ${row.error ? 'border-red-500 bg-red-50' : ''}`}
                                />
                              </div>
                            </div>
                            {row.error && <p className="text-[11px] font-semibold text-red-600">{row.error}</p>}
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop attendance table (>= 640px) */}
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-white border-b border-emerald-200 text-navy-600 font-bold uppercase">
                          <tr>
                            <th className="px-3 py-2 text-start">Month</th>
                            <th className="px-3 py-2 text-start">Date Range</th>
                            <th className="px-3 py-2 text-center">Working Days (Incl. Sun)</th>
                            <th className="px-3 py-2 text-center">Present Days</th>
                            <th className="px-3 py-2 text-center">Month %</th>
                            <th className="px-3 py-2 text-center">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-emerald-100 bg-white">
                          {attCalc.rows.map((row, idx) => {
                            const { workingKey, presentKey, updateField, blurField, changeMonthKey, removeMonth } = buildMonthHandlers(idx);
                            const workingVal = Object.prototype.hasOwnProperty.call(attInputDrafts, workingKey)
                              ? attInputDrafts[workingKey]
                              : Number.isFinite(row.workingDays)
                                ? String(row.workingDays)
                                : '';
                            const presentVal = Object.prototype.hasOwnProperty.call(attInputDrafts, presentKey)
                              ? attInputDrafts[presentKey]
                              : Number.isFinite(row.presentDays)
                                ? String(row.presentDays)
                                : '';
                            return (
                              <tr key={`${row.monthKey}-${idx}`}>
                                <td className="px-3 py-2">
                                  <input
                                    type="month"
                                    value={row.monthKey}
                                    onChange={(e) => changeMonthKey(e.target.value)}
                                    className="input py-1 px-2 text-xs w-36"
                                  />
                                </td>
                                <td className="px-3 py-2 text-navy-500 whitespace-nowrap">
                                  {formatDate(row.fromDate)} → {formatDate(row.tillDate)}
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <input
                                    type="number"
                                    min="0"
                                    max="31"
                                    step="0.5"
                                    inputMode="decimal"
                                    dir="ltr"
                                    placeholder="30"
                                    value={workingVal}
                                    onFocus={(e) =>
                                      handleDecimalFocus(e, (v) => setAttInputDrafts((prev) => ({ ...prev, [workingKey]: v })))
                                    }
                                    onChange={(e) => updateField(workingKey, 'workingDays', e.target.value)}
                                    onBlur={() => blurField(workingKey, Boolean(row.error))}
                                    className={`input py-1 px-2 text-xs text-center w-20 mx-auto ltr-num ${row.error ? 'border-red-500 bg-red-50' : ''}`}
                                  />
                                </td>
                                <td className="px-3 py-2 text-center">
                                  <input
                                    type="number"
                                    min="0"
                                    max={Number.isFinite(row.workingDays) ? row.workingDays : 31}
                                    step="0.5"
                                    inputMode="decimal"
                                    dir="ltr"
                                    placeholder="0.5"
                                    value={presentVal}
                                    onFocus={(e) =>
                                      handleDecimalFocus(e, (v) => setAttInputDrafts((prev) => ({ ...prev, [presentKey]: v })))
                                    }
                                    onChange={(e) => updateField(presentKey, 'presentDays', e.target.value)}
                                    onBlur={() => blurField(presentKey, Boolean(row.error))}
                                    className={`input py-1 px-2 text-xs text-center w-20 mx-auto ltr-num ${row.error ? 'border-red-500 bg-red-50' : ''}`}
                                  />
                                  {row.error && <p className="text-[10px] text-red-600 mt-0.5">{row.error}</p>}
                                </td>
                                <td className="px-3 py-2 text-center font-bold text-navy-800 ltr-num">{formatNumber(row.monthPercent, 1)}%</td>
                                <td className="px-3 py-2 text-center">
                                  <button
                                    type="button"
                                    onClick={removeMonth}
                                    className="text-navy-400 hover:text-red-600 p-1"
                                    title="Remove month"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                );
              })()}

              <div className="px-4 py-3 border-t border-emerald-200 bg-emerald-50/70 text-xs font-bold text-navy-900 flex flex-wrap justify-between gap-2">
                <span>
                  {t('exam.presentDays')}: {formatCompactMark(attCalc.totalPresentDays)} / {formatCompactMark(attCalc.totalWorkingDays)} ({attCalc.totalSundays} Sun)
                </span>
                <span className="text-emerald-800 ltr-num">
                  {formatCompactMark(attCalc.totalPresentDays)} ÷ {formatCompactMark(attCalc.totalWorkingDays || 1)} × {formatCompactMark(formTemplate.attendanceMaxMarks)} ={' '}
                  {formatNumber(dynTotals.attendanceObtained)} / {formatCompactMark(formTemplate.attendanceMaxMarks)}
                </span>
              </div>
              <div className="px-4 py-3 bg-white border-t border-emerald-100">
                <label className="label">{t('exam.attendance')} — {t('exam.remarks')}</label>
                <input
                  type="text"
                  dir="auto"
                  value={subjectRemarks.attendance ?? ''}
                  onChange={(e) =>
                    setSubjectRemarks((prev) => ({ ...prev, attendance: e.target.value }))
                  }
                  placeholder={t('exam.teacherRemark')}
                  className="input py-2"
                />
              </div>
            </div>

            <div>
              <label className="label">{t('exam.overallRemark')}</label>
              <input
                type="text"
                dir="auto"
                value={overallRemark}
                onChange={(e) => setOverallRemark(e.target.value)}
                placeholder={t('exam.teacherRemark')}
                className="input py-2"
              />
            </div>

            {/* Live Grand Total Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#0F1E36] text-white px-5 py-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[#C59B27] font-bold">{t('exam.grandTotal')}</p>
                <p className="text-2xl font-extrabold ltr-num">
                  {formatNumber(dynTotals.grandObtained)} / {formatCompactMark(dynTotals.grandMax)} ({formatNumber(dynTotals.percentage)}%)
                </p>
                <p className="text-xs text-cream-200/80 mt-0.5 ltr-num">
                  {tTerm(formTemplate.firstAssessmentLabel)} {formatCompactMark(dynTotals.quranObtained)} • {tTerm(formTemplate.secondAssessmentLabel)} {formatCompactMark(dynTotals.deeniyaatObtained)} • {tTerm(formTemplate.attendanceLabel)} {formatNumber(dynTotals.attendanceObtained)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetExamForm('monthly');
                    switchTab('overview');
                  }}
                  className="rounded-xl border border-navy-600 bg-navy-800 px-3.5 py-2 text-xs font-semibold text-cream-100 hover:bg-navy-700"
                >
                  {t('common.cancel')}
                </button>
                <button type="submit" disabled={hasAnyExamError} className="btn-gold">
                  <Save className="h-4 w-4" /> {t('exam.saveMarks')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: CLASS HISTORY & PREVIOUS MARKS */}
      {tab === 'history' && (
        <div className="space-y-4">
          <div className="card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F1E36] text-[#E5C158]">
                <History className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#0F1E36]">
                  {t('profile.tabClassHistory')} ({studentHistory.length})
                </h3>
                <p className="text-xs text-navy-500">{t('transfer.preserveNote')}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTransferModalOpen(true)}
              className="btn-gold py-1.5 px-3 text-xs"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" /> {t('dir.transferClass')}
            </button>
          </div>

          {studentHistory.length === 0 ? (
            <div className="card p-8 text-center space-y-3">
              <History className="h-9 w-9 text-navy-300 mx-auto" />
              <p className="text-sm font-bold text-navy-800">{t('history.emptyTitle')}</p>
              <button
                type="button"
                onClick={() => setTransferModalOpen(true)}
                className="btn-primary text-xs inline-flex"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" /> {t('transfer.title')}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {studentHistory.map((entry) => {
                const classExams = getHistoryEntryExams(entry, db.examResults ?? []);
                const combined = calculateCombinedExamsSummary(classExams);
                const hasAnySummary = combined.hasExams || (entry.marksSummary?.examCount ?? 0) > 0;
                const summaryObtained = combined.hasExams
                  ? combined.combinedObtained
                  : entry.marksSummary?.combinedObtained ?? 0;
                const summaryMax = combined.hasExams
                  ? combined.combinedMax
                  : entry.marksSummary?.combinedMax ?? 0;
                const summaryPct = combined.hasExams
                  ? combined.combinedPercentage
                  : entry.marksSummary?.combinedPercentage ?? 0;
                const summaryGrade = resolveGrade(summaryPct, db.settings.gradeBoundaries);

                return (
                  <div key={entry.id} className="card overflow-hidden">
                    <div className="bg-[#FAF8F3] border-b border-cream-200 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="navy">{entry.fromClassName}</Badge>
                          <span className="text-navy-400 font-bold">→</span>
                          <Badge variant="gold">{entry.toClassName}</Badge>
                          {entry.transferType === 'demoted' ? (
                            <Badge variant="amber">
                              {t('transfer.demotedFromLabel').replace('{className}', entry.fromClassName)}
                            </Badge>
                          ) : (
                            <Badge variant="green">
                              {t('transfer.promotedFromLabel').replace('{className}', entry.fromClassName)}
                            </Badge>
                          )}
                          <Badge variant="slate" className="ltr-num">
                            {entry.sessionName}
                            {entry.toSessionName && entry.toSessionName !== entry.sessionName
                              ? ` → ${entry.toSessionName}`
                              : ''}
                          </Badge>
                        </div>
                        <p className="text-xs text-navy-600 flex flex-wrap items-center gap-2">
                          <span className="ltr-num">
                            {t('transfer.date')}: <strong>{formatDate(entry.transferDate)}</strong>
                          </span>
                          <span>•</span>
                          <span className="ltr-num">
                            Roll: <strong>#{entry.previousRollNumber}</strong>
                            {entry.newRollNumber ? ` → #${entry.newRollNumber}` : ''}
                          </span>
                          {entry.reason && (
                            <>
                              <span>•</span>
                              <span dir="auto" className="font-semibold text-navy-800">
                                {entry.reason}
                              </span>
                            </>
                          )}
                        </p>
                      </div>

                      {hasAnySummary && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="green" className="ltr-num">
                            {t('history.previousMarks')}: {formatNumber(summaryObtained)} / {summaryMax} (
                            {formatNumber(summaryPct)}%) · Grade {summaryGrade.grade}
                          </Badge>
                        </div>
                      )}
                    </div>

                    {classExams.length === 0 ? (
                      <div className="px-5 py-4 text-xs text-navy-500 flex flex-wrap items-center justify-between gap-2">
                        <span>{t('history.noExamsInClass')}</span>
                        {entry.marksSummary && entry.marksSummary.examCount > 0 && (
                          <span className="font-semibold text-navy-700 ltr-num">
                            Archived snapshot: {entry.marksSummary.examCount} exam(s) ·{' '}
                            {formatNumber(entry.marksSummary.combinedObtained)} / {entry.marksSummary.combinedMax} (
                            {formatNumber(entry.marksSummary.combinedPercentage)}%)
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="divide-y divide-cream-200">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead className="bg-navy-800 text-cream-100 uppercase">
                              <tr>
                                <th className="ps-4 pe-3 py-2.5 text-start">{t('exam.basis')}</th>
                                <th className="px-3 py-2.5 text-center">{t('exam.date')}</th>
                                <th className="px-3 py-2.5 text-center">{t('exam.quranQaida')}</th>
                                <th className="px-3 py-2.5 text-center">{t('exam.deeniyaat')}</th>
                                <th className="px-3 py-2.5 text-center">{t('exam.attendance')}</th>
                                <th className="px-3 py-2.5 text-center">{t('exam.grandTotal')}</th>
                                <th className="px-3 py-2.5 text-center">{t('exam.status')}</th>
                                <th className="ps-3 pe-4 py-2.5 text-end">{t('super.colActions')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-cream-200">
                              {classExams.map((ex) => {
                                const isExpanded = Boolean(expandedHistoryExamIds[ex.id]);
                                const schemaFields = ex.fieldSchemaSnapshot;
                                return (
                                  <React.Fragment key={ex.id}>
                                    <tr className="hover:bg-cream-50/70">
                                      <td className="ps-4 pe-3 py-2.5 font-bold text-[#0F1E36] whitespace-nowrap">
                                        {tTerm(formatExamBasisLabel(ex.examType))}
                                      </td>
                                      <td className="px-3 py-2.5 text-center whitespace-nowrap ltr-num">
                                        {formatDate(ex.examDate)}
                                      </td>
                                      <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap ltr-num">
                                        {ex.quranObtained} / {ex.quranMax}
                                      </td>
                                      <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap ltr-num">
                                        {ex.deeniyaatObtained} / {ex.deeniyaatMax}
                                      </td>
                                      <td className="px-3 py-2.5 text-center font-semibold whitespace-nowrap ltr-num">
                                        {formatNumber(ex.attendanceObtained)} / {ex.attendanceMax}
                                      </td>
                                      <td className="px-3 py-2.5 text-center font-extrabold text-navy-900 whitespace-nowrap ltr-num">
                                        {formatNumber(ex.grandObtained)} / {ex.grandMax} ({formatNumber(ex.percentage)}%)
                                      </td>
                                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                        <Badge variant={statusPillVariant(ex.examStatus)}>
                                          {t(`exam.${ex.examStatus}` as 'exam.published' | 'exam.draft' | 'exam.pending')}
                                        </Badge>
                                      </td>
                                      <td className="ps-3 pe-4 py-2.5 text-end whitespace-nowrap">
                                        <div className="inline-flex items-center justify-end gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedHistoryExamIds((prev) => ({
                                                ...prev,
                                                [ex.id]: !prev[ex.id],
                                              }))
                                            }
                                            className="inline-flex items-center gap-1 text-navy-600 hover:text-[#0F1E36] font-semibold"
                                          >
                                            {isExpanded ? (
                                              <ChevronUp className="h-3.5 w-3.5" />
                                            ) : (
                                              <ChevronDown className="h-3.5 w-3.5" />
                                            )}
                                            <span>{t('history.showBreakdown')}</span>
                                          </button>
                                          <Link
                                            to={`/results/${student.id}?examId=${encodeURIComponent(ex.id)}&from=history`}
                                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F1E36] px-2.5 py-1 text-[11px] font-bold text-[#E5C158] hover:bg-navy-800"
                                          >
                                            <Eye className="h-3 w-3" /> {t('history.viewMarksheet')}
                                          </Link>
                                        </div>
                                      </td>
                                    </tr>
                                    {isExpanded && (() => {
                                      const histTpl = resolveDisplayExamTemplate(ex, activeTemplate);
                                      return (
                                      <tr className="bg-[#FAF8F3]/80">
                                        <td colSpan={8} className="px-4 py-3 text-xs">
                                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                            <div className="rounded-lg border border-cream-200 bg-white p-2.5 space-y-1">
                                              <p className="font-bold text-navy-800">{tTerm(histTpl.firstAssessmentLabel)}</p>
                                              {schemaFields && ex.customScoresByFieldId ? (
                                                schemaFields.quranFields.map((qf) => (
                                                  <p key={qf.id} className="text-[11px] text-navy-600 flex justify-between gap-2">
                                                    <span>{tTerm(qf.label)}</span>
                                                    <span className="font-bold ltr-num">
                                                      {ex.customScoresByFieldId?.[qf.id] ?? 0} / {qf.maxMarks}
                                                    </span>
                                                  </p>
                                                ))
                                              ) : (
                                                <p className="text-[11px] text-navy-600 ltr-num">
                                                  Adayegi {ex.quranAdayegi} • Rawanee {ex.quranRawanee} • Lehja {ex.quranLehja}
                                                </p>
                                              )}
                                              {ex.quranSyllabusCovered && (
                                                <p dir="auto" className="text-[11px] text-navy-500 pt-1 border-t border-cream-100">
                                                  {ex.quranSyllabusCovered}
                                                </p>
                                              )}
                                            </div>
                                            <div className="rounded-lg border border-cream-200 bg-white p-2.5 space-y-1">
                                              <p className="font-bold text-navy-800">{tTerm(histTpl.secondAssessmentLabel)}</p>
                                              {schemaFields && ex.customScoresByFieldId && schemaFields.deeniyaatFields.length > 1 ? (
                                                schemaFields.deeniyaatFields.map((df) => (
                                                  <p key={df.id} className="text-[11px] text-navy-600 flex justify-between gap-2">
                                                    <span>{tTerm(df.label)}</span>
                                                    <span className="font-bold ltr-num">
                                                      {ex.customScoresByFieldId?.[df.id] ?? 0} / {df.maxMarks}
                                                    </span>
                                                  </p>
                                                ))
                                              ) : (
                                                <p className="text-[11px] text-navy-600 ltr-num">
                                                  {ex.deeniyaatObtained} / {ex.deeniyaatMax}
                                                </p>
                                              )}
                                              {ex.deeniyaatSyllabusCovered && (
                                                <p dir="auto" className="text-[11px] text-navy-500 pt-1 border-t border-cream-100">
                                                  {ex.deeniyaatSyllabusCovered}
                                                </p>
                                              )}
                                            </div>
                                            <div className="rounded-lg border border-cream-200 bg-white p-2.5 space-y-1">
                                              <p className="font-bold text-navy-800">
                                                {tTerm(histTpl.attendanceLabel)} &amp; {t('exam.remarks')}
                                              </p>
                                              <p className="text-[11px] text-navy-600 ltr-num">
                                                {formatNumber(ex.attendanceObtained)} / {ex.attendanceMax}
                                                {ex.attendanceWorkingDays
                                                  ? ` (${ex.attendancePresentDays ?? 0}/${ex.attendanceWorkingDays} days)`
                                                  : ''}
                                              </p>
                                              {ex.remarks && (
                                                <p dir="auto" className="text-[11px] italic text-navy-700 pt-1 border-t border-cream-100">
                                                  “{ex.remarks}”
                                                </p>
                                              )}
                                            </div>
                                          </div>
                                        </td>
                                      </tr>
                                      );
                                    })()}
                                  </React.Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ATTENDANCE */}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-400">Working Days</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900">{formatCompactMark(result?.attendance.totalWorkingDays ?? 0)}</p>
            </div>
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Present Days</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700">{formatCompactMark(result?.attendance.totalPresentDays ?? 0)}</p>
            </div>
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-red-700">Absent Days</p>
              <p className="mt-1 text-xl font-extrabold text-red-600">{formatCompactMark(result?.attendance.totalAbsentDays ?? 0)}</p>
            </div>
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-400">Overall %</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900">{formatNumber(result?.attendance.attendancePercentage ?? 0, 1)}%</p>
            </div>
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-gold-700">Attendance Marks</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900">
                {formatNumber(result?.attendance.attendanceMarks ?? 0)} / {result?.attendance.attendanceMaxMarks ?? 100}
              </p>
            </div>
          </div>

          <div className="flex justify-end no-print">
            <button type="button" onClick={() => switchTab('exams')} className="btn-gold py-2 text-xs">
              <Edit3 className="h-3.5 w-3.5" /> Update Attendance in Exam Marks
            </button>
          </div>

          {studentExams.some((ex) => ex.attendanceMonths && ex.attendanceMonths.length > 0) ? (
            studentExams
              .filter((ex) => ex.attendanceMonths && ex.attendanceMonths.length > 0)
              .map((ex) => (
                <div key={ex.id} className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 bg-navy-800 text-white">
                    <span className="text-sm font-bold">
                      {tTerm(formatExamBasisLabel(ex.examType))} — {formatDate(ex.examDate)}
                    </span>
                    <Badge variant="gold">
                      {formatNumber(ex.attendanceObtained)} / {ex.attendanceMax} Marks
                    </Badge>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-100 text-navy-700 uppercase font-bold">
                        <tr>
                          <th className="px-4 py-2.5 text-start">Month</th>
                          <th className="px-3 py-2.5 text-center">Date Range</th>
                          <th className="px-3 py-2.5 text-center">Working Days (Incl. Sun)</th>
                          <th className="px-3 py-2.5 text-center">Present Days</th>
                          <th className="px-3 py-2.5 text-center">Absent Days</th>
                          <th className="px-4 py-2.5 text-center">Month %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-cream-200">
                        {ex.attendanceMonths!.map((m) => {
                          const bounds = getMonthDateBounds(m.monthKey);
                          const absent = round2(Math.max(0, m.workingDays - m.presentDays));
                          const pctNum = m.workingDays > 0 ? Math.min(100, (m.presentDays / m.workingDays) * 100) : 0;
                          const pct = formatNumber(pctNum, 1);
                          return (
                            <tr key={m.monthKey}>
                              <td className="px-4 py-2.5 font-bold text-navy-900">{formatMonthShortLabel(m.monthKey)}</td>
                              <td className="px-3 py-2.5 text-center text-navy-600 ltr-num">{formatDate(bounds.fromDate)} → {formatDate(bounds.tillDate)}</td>
                              <td className="px-3 py-2.5 text-center ltr-num">{formatCompactMark(m.workingDays)}</td>
                              <td className="px-3 py-2.5 text-center font-bold text-emerald-700 ltr-num">{formatCompactMark(m.presentDays)}</td>
                              <td className="px-3 py-2.5 text-center text-red-600 ltr-num">{formatCompactMark(absent)}</td>
                              <td className="px-4 py-2.5 text-center font-bold min-w-[110px]">
                                <div className="flex items-center gap-2 justify-center">
                                  <div className="w-16 h-1.5 rounded-full bg-cream-200 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${pctNum >= 75 ? 'bg-emerald-500' : pctNum >= 50 ? 'bg-amber-500' : 'bg-red-500'}`}
                                      style={{ width: `${pctNum}%` }}
                                    />
                                  </div>
                                  <span className="ltr-num">{pct}%</span>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
          ) : (
            <div className="card p-8 text-center text-sm text-navy-500">
              No monthly attendance calculator breakdown recorded yet. Click <strong>Update Attendance in Exam Marks</strong> to add monthly attendance.
            </div>
          )}
        </div>
      )}

      {/* TAB 4: FEES & AUTO-COLLECT */}
      {tab === 'fees' && (
        <div className="card p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-cream-50 border border-cream-200 p-3">
              <p className="text-[11px] font-bold uppercase text-navy-400">Applicable</p>
              <p className="text-lg font-extrabold text-navy-900">{formatCurrency(resolvedFee.totalApplicableFee)}</p>
            </div>
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
              <p className="text-[11px] font-bold uppercase text-emerald-700">Paid</p>
              <p className="text-lg font-extrabold text-emerald-800">{formatCurrency(resolvedFee.totalPaid)}</p>
            </div>
            <div className="rounded-xl bg-gold-50 border border-gold-200 p-3">
              <p className="text-[11px] font-bold uppercase text-gold-800">Waived</p>
              <p className="text-lg font-extrabold text-gold-800">{formatCurrency(resolvedFee.totalWaived)}</p>
            </div>
            <div className="rounded-xl bg-red-50 border border-red-200 p-3">
              <p className="text-[11px] font-bold uppercase text-red-700">Outstanding</p>
              <p className="text-lg font-extrabold text-red-700">{formatCurrency(resolvedFee.outstandingFee)}</p>
            </div>
          </div>

          <div className="rounded-xl border border-cream-300 bg-cream-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-navy-900">Fee Payment Mode (Monthly Base vs Auto-Collect)</p>
                <p className="text-xs text-navy-500">
                  Internal monthly ledger auto-posting (not bank/UPI AutoPay debit).
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFeeMode('monthly')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
                    feeMode === 'monthly' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-white text-navy-600 border-cream-300'
                  }`}
                >
                  Monthly Base
                </button>
                <button
                  type="button"
                  onClick={() => setFeeMode('auto')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
                    feeMode === 'auto' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-navy-600 border-cream-300'
                  }`}
                >
                  Auto-Collect
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div>
                <label className="label">Monthly Fee (INR)</label>
                <input type="number" min="0" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} className="input" />
              </div>
              {feeMode === 'monthly' ? (
                <>
                  <div>
                    <label className="label">Pending From</label>
                    <input type="date" value={pendingFrom} onChange={(e) => setPendingFrom(e.target.value)} className="input" />
                  </div>
                  <div>
                    <label className="label">Pending Till</label>
                    <input type="date" value={pendingTill} onChange={(e) => setPendingTill(e.target.value)} className="input" />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="label">Auto Start Month</label>
                    <input type="month" value={autoStartMonth} onChange={(e) => setAutoStartMonth(e.target.value)} className="input" />
                  </div>
                  <div>
                    <label className="label">Collection Day (1–28)</label>
                    <input type="number" min="1" max="28" value={deductDay} onChange={(e) => setDeductDay(e.target.value)} className="input" />
                  </div>
                </>
              )}
            </div>

            {feeMode === 'auto' && (
              <div className="sm:w-1/3">
                <label className="label">Legacy Arrears (Optional INR)</label>
                <input type="number" min="0" value={legacyArrears} onChange={(e) => setLegacyArrears(e.target.value)} className="input" />
              </div>
            )}

            {/* Unsaved Changes & After-Save Preview */}
            {(() => {
              const savedMode = student.feePaymentMode === 'auto' ? 'auto' : 'monthly';
              const savedFee = String(savedMonthlyRate);
              const savedFrom = student.feePendingFromDate || '';
              const savedTill = student.feePendingTillDate || '';
              const savedStart = student.autoStartMonth || getCurrentKolkataMonthKey();
              const savedDay = String(student.autoDeductDay ?? 1);
              const savedArrears = String(student.legacyArrearsAmount ?? 0);
              const dirty =
                feeMode !== savedMode ||
                monthlyFee !== savedFee ||
                (feeMode === 'monthly' && (pendingFrom !== savedFrom || pendingTill !== savedTill)) ||
                (feeMode === 'auto' && (autoStartMonth !== savedStart || deductDay !== savedDay || legacyArrears !== savedArrears));
              const previewApplicable = resolveEffectiveStudentApplicableFee({
                feePaymentMode: feeMode,
                monthlyFeeAmount: monthlyFee.trim() === '' ? null : Number(monthlyFee),
                feePendingFromDate: feeMode === 'monthly' ? (pendingFrom || null) : null,
                feePendingTillDate: feeMode === 'monthly' ? (pendingTill || null) : null,
                existingApplicableFee: studentFeeAccForHydrate?.totalApplicableFee,
                classDefaultFee: studentClsForHydrate?.defaultFee,
                sessionDefaultFee: sessionObj?.defaultAnnualFee,
              });
              if (!dirty) return null;
              return (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Unsaved changes — click <strong>Save Fee Plan</strong> to update KPI cards, Fee Management &amp; Dashboard.
                  </span>
                  <span className="rounded-md bg-white border border-amber-300 px-2 py-0.5 font-extrabold text-navy-900 ltr-num">
                    {t('fee.previewAfterSave')}: {formatCurrency(previewApplicable)}
                  </span>
                </div>
              );
            })()}

            {/* Live Pending Months & Total Pending Fee Preview */}
            {feeMode === 'monthly' && pendingFrom && pendingTill && (() => {
              const invalidRange = pendingTill < pendingFrom;
              const feeNum = Number(monthlyFee) || 0;
              const preview = invalidRange ? { months: 0, totalDue: 0 } : calculateMonthlyPendingPreview(feeNum, pendingFrom, pendingTill);
              const paidAmt = result?.fee.totalPaid ?? 0;
              const waivedAmt = result?.fee.totalWaived ?? 0;
              const remaining = Math.max(0, preview.totalDue - paidAmt - waivedAmt);
              const monthsList = invalidRange ? [] : enumerateMonthsInclusive(pendingFrom.slice(0, 7), pendingTill.slice(0, 7));

              if (invalidRange) {
                return (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
                    Pending Till date cannot be earlier than Pending From date.
                  </div>
                );
              }

              return (
                <div className="rounded-xl border border-gold-300 bg-gold-50/70 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-navy-900">
                      Pending Period: {formatMonthLabel(pendingFrom.slice(0, 7))} → {formatMonthLabel(pendingTill.slice(0, 7))}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMonthsList((v) => !v)}
                      className="font-bold text-gold-800 hover:underline"
                    >
                      {showMonthsList ? 'Hide months' : `View ${preview.months} pending months`}
                    </button>
                  </div>
                  <p className="text-sm font-extrabold text-navy-900">
                    {preview.months} pending month{preview.months === 1 ? '' : 's'} × {formatCurrency(feeNum)}/month ={' '}
                    <span className="text-red-700">{formatCurrency(preview.totalDue)}</span> total applicable
                  </p>
                  <p className="text-xs text-navy-700">
                    After Paid ({formatCurrency(paidAmt)}) &amp; Waived ({formatCurrency(waivedAmt)}) →{' '}
                    <strong className={remaining > 0 ? 'text-red-700' : 'text-emerald-700'}>
                      {formatCurrency(remaining)} Total Pending
                    </strong>
                  </p>
                  {showMonthsList && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gold-200 max-h-40 overflow-y-auto">
                      {monthsList.map((mk) => (
                        <span key={mk} className="rounded-md bg-white border border-gold-200 px-2 py-0.5 text-[11px] font-semibold text-navy-800">
                          {formatMonthLabel(mk)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              disabled={feeSaveBusy}
              onClick={async () => {
                if (feeMode === 'monthly' && pendingFrom && pendingTill && pendingTill < pendingFrom) {
                  notify('error', 'Invalid date range', 'Pending Till date cannot be earlier than Pending From date.');
                  return;
                }
                const feeVal = monthlyFee.trim() === '' ? null : Number(monthlyFee);
                setFeeSaveBusy(true);
                const res = await saveStudentFeePlan(student.id, {
                  feePaymentMode: feeMode,
                  monthlyFeeAmount: feeVal,
                  autoStartMonth: feeMode === 'auto' ? autoStartMonth : null,
                  autoDeductDay: Math.max(1, Math.min(28, Number(deductDay) || 1)),
                  feePendingFromDate: feeMode === 'monthly' && pendingFrom ? pendingFrom : null,
                  feePendingTillDate: feeMode === 'monthly' && pendingTill ? pendingTill : null,
                  legacyArrearsAmount: feeMode === 'auto' ? Math.max(0, Number(legacyArrears) || 0) : 0,
                });
                setFeeSaveBusy(false);
                if (res.ok) {
                  feePlanHydratedKeyRef.current = '';
                }
              }}
              className="btn-gold py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" /> {feeSaveBusy ? 'Saving…' : t('fee.savePlan')}
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase text-navy-500">Complete Payment History</p>
            {studentPayments.length === 0 ? (
              <p className="text-xs text-navy-400">No payments recorded yet.</p>
            ) : (
              studentPayments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-cream-200 bg-white px-4 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold text-navy-800">{p.receiptNumber}</span>
                    <span className="text-navy-500 ltr-num">{formatDate(p.paymentDate)}</span>
                    <Badge variant={p.amount < 0 ? 'red' : p.entrySource === 'auto_deduct' ? 'green' : 'gold'}>
                      {p.amount < 0 ? 'Reversal' : p.entrySource === 'auto_deduct' ? t('fee.auto') : t('fee.manual')}
                    </Badge>
                    {p.feeMonth && (
                      <Badge variant="navy" className="ltr-num">
                        {formatMonthLabel(p.feeMonth)}
                      </Badge>
                    )}
                  </div>
                  <span className={`font-extrabold ltr-num ${p.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                    {formatCurrency(p.amount)}
                  </span>
                </div>
              ))
            )}
          </div>

          <Link to={`/fees?studentId=${student.id}`} className="btn-primary inline-flex">
            <Wallet className="h-4 w-4" /> Open Full Fee Ledger &amp; Record Payment
          </Link>
        </div>
      )}

      {/* Edit Student Details Modal */}
      <Modal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title="Edit Student Details"
        subtitle={`${student.studentCode} • Update personal, class, and guardian information`}
      >
        <form onSubmit={handleSaveDetails} className="space-y-4">
          {editError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {editError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">{t('result.studentName')} *</label>
              <input dir="auto" value={editFullName} onChange={(e) => setEditFullName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">{t('result.fatherName')} *</label>
              <input dir="auto" value={editFatherName} onChange={(e) => setEditFatherName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">{t('dir.colClass')} *</label>
              <select value={editClassId} onChange={(e) => setEditClassId(e.target.value)} className="input" required>
                {sortedActiveClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
                {classArchived && studentClass && (
                  <option value={studentClass.id}>{studentClass.name} ({t('status.archived')})</option>
                )}
              </select>
            </div>
            <div>
              <label className="label">Roll #</label>
              <input value={editRollNumber} onChange={(e) => setEditRollNumber(e.target.value)} className="input ltr-num" />
            </div>
            {isSuperAdmin && (db.maktabs ?? []).length > 0 && (
              <div>
                <label className="label">{t('dir.colMaktab')}</label>
                <select value={editMaktabId} onChange={(e) => setEditMaktabId(e.target.value)} className="input">
                  {(db.maktabs ?? []).map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label className="label">{t('app.session')}</label>
              <select
                value={editSessionId}
                onChange={(e) => setEditSessionId(e.target.value)}
                className="input"
              >
                <option value="">{t('app.noSession')}</option>
                {studentScopedSessions.map((sess) => (
                  <option key={sess.id} value={sess.id}>
                    {sess.name}{sess.isCurrent ? ' (Active)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Admission Date</label>
              <input type="date" value={editAdmissionDate} onChange={(e) => setEditAdmissionDate(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Guardian Phone</label>
              <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="input ltr-num" placeholder="e.g. 9876543210" />
            </div>
            <div>
              <label className="label">Area / Address</label>
              <input dir="auto" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} className="input" placeholder="e.g. Khrew" />
            </div>
          </div>

          <div className="rounded-xl border border-cream-200 bg-[#FAF8F3] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="label mb-0">{t('dir.colStatus')}</label>
              <div className="inline-flex rounded-xl border border-cream-300 bg-white p-0.5">
                {(['active', 'suspended', 'archived'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setEditStatus(st)}
                    className={cn(
                      'rounded-lg px-3 py-1 text-xs font-bold transition',
                      editStatus === st
                        ? st === 'suspended'
                          ? 'bg-amber-500 text-white'
                          : st === 'archived'
                            ? 'bg-slate-600 text-white'
                            : 'bg-emerald-600 text-white'
                        : 'text-navy-600 hover:bg-cream-50'
                    )}
                  >
                    {t(`status.${st}` as 'status.active' | 'status.suspended' | 'status.archived')}
                  </button>
                ))}
              </div>
            </div>
            {editStatus === 'suspended' && (
              <div>
                <label className="label">{t('profile.reasonLabel')}</label>
                <input
                  dir="auto"
                  value={editSuspensionReason}
                  onChange={(e) => setEditSuspensionReason(e.target.value)}
                  placeholder={t('profile.reasonPlaceholder')}
                  className="input"
                />
              </div>
            )}
            {isEditRestoringActive &&
              editRestoreResolution &&
              !editRestoreResolution.canKeepOriginalRoll &&
              editRestoreResolution.conflictHolderName && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2">
                  <p className="font-medium">
                    {t('restore.conflictNotice')
                      .replace('{roll}', editRollNumber.trim() || student.rollNumber)
                      .replace('{name}', editRestoreResolution.conflictHolderName)
                      .replace('{nextFree}', editRestoreResolution.resolvedRollNumber)
                      .replace('{code}', student.studentCode)}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditRollNumber(editRestoreResolution.resolvedRollNumber);
                      setEditError('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E36] px-3 py-1.5 text-xs font-bold text-[#E5C158] hover:bg-navy-800"
                  >
                    {t('restore.restoreAsRollBtn').replace('{roll}', editRestoreResolution.resolvedRollNumber)}
                  </button>
                </div>
              )}
          </div>

          <div>
            <label className="label">Quran Progress</label>
            <input dir="auto" value={editQuranProgress} onChange={(e) => setEditQuranProgress(e.target.value)} className="input" placeholder="e.g. Para 2 Nazra" />
          </div>
          <div>
            <label className="label">Notes / Remarks</label>
            <textarea dir="auto" rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="input" placeholder="Optional notes..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditModalOpen(false)} className="btn-secondary">{t('common.cancel')}</button>
            <button type="submit" className="btn-primary">{t('profile.saveDetails')}</button>
          </div>
        </form>
      </Modal>

      {/* Single-Student Enter Exam Marks Modal */}
      <SingleStudentExamModal
        open={quickExamModalOpen}
        onClose={() => setQuickExamModalOpen(false)}
        student={student}
        className={result?.className || studentClass?.name || 'Unassigned'}
        initialExamType={quickExamSlot}
        studentExams={studentExams}
        template={activeTemplate}
        onSave={upsertExamResult}
      />

      <TransferClassModal
        open={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        student={student}
        classes={db.classes}
        sessions={db.sessions}
        students={db.students}
        onConfirmTransfer={transferStudent}
      />

      <DeleteStudentModal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        student={student}
        showStatusControls={deleteModalShowStatus}
        onDeleted={() => navigate('/students')}
      />

      {/* Quick Change / Assign Student Session Modal */}
      <Modal
        open={changeSessionModalOpen}
        onClose={() => {
          setChangeSessionModalOpen(false);
          setChangeSessionError('');
        }}
        title={t('sessions.changeSession')}
        subtitle={`${student.fullName} · ${t('dir.rollPrefix').trim()} ${student.rollNumber}`}
      >
        <form onSubmit={handleConfirmChangeSession} className="space-y-4">
          {changeSessionError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {changeSessionError}
            </div>
          )}
          <div>
            <label className="label">{t('app.session')}</label>
            <select
              value={nextSessionSelectId}
              onChange={(e) => {
                setNextSessionSelectId(e.target.value);
                setChangeSessionError('');
              }}
              className="input"
            >
              <option value="">{t('app.noSession')}</option>
              {studentScopedSessions.map((sess) => (
                <option key={sess.id} value={sess.id}>
                  {sess.name}
                  {sess.isCurrent ? ` (${t('status.active')})` : ''}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {t('sessions.detachNotice')}
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setChangeSessionModalOpen(false);
                setChangeSessionError('');
              }}
              className="btn-secondary"
            >
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn-primary">
              {nextSessionSelectId ? t('sessions.assignSession') : t('sessions.leaveNoSession')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
