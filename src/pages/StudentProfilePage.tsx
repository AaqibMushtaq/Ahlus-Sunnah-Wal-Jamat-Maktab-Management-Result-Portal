import React, { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Award,
  BookOpen,
  CalendarCheck,
  Camera,
  CheckCircle2,
  Edit3,
  Eye,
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
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { SingleStudentExamModal } from '@/components/exams/SingleStudentExamModal';
import {
  getMaktabBadgeMeta,
  getStudentInitials,
  resolveStudentMaktab,
} from '@/lib/studentDirectory';
import {
  DEFAULT_DEENIYAAT_FIELDS,
  DEFAULT_QURAN_FIELDS,
  calculateCombinedExamsSummary,
  calculateDynamicExamTotals,
  calculateMultiMonthAttendance,
  enumerateExamMonths,
  formatExamBasisLabel,
  formatMonthShortLabel,
  getMonthDateBounds,
  getNextMonthKey,
  getStudentDeleteGuard,
  isArchivedStudent,
  isClassArchived,
  sortClassesNaturally,
  type ExamAttendanceMonth,
  type ExamStatus,
  type ExamType,
} from '@/lib/maktabModel';
import {
  calculateMonthlyPendingPreview,
  enumerateMonthsInclusive,
  formatMonthLabel,
  getCurrentKolkataMonthKey,
  type FeePaymentMode,
} from '@/lib/feeMode';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatCurrency, formatDate, formatNumber, generateId, ordinalSuffix } from '@/lib/utils';
import type { SavedExamResultRecord } from '@/types/database';

type ProfileTab = 'overview' | 'exams' | 'attendance' | 'fees';

const MAX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function normalizeNumInput(raw: string): string {
  if (raw === '') return '';
  if (/^0+\d/.test(raw)) return raw.replace(/^0+/, '');
  return raw;
}

export const StudentProfilePage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const {
    db,
    currentSession,
    activeMaktab,
    assignedMaktabId,
    getClassResults,
    updateStudent,
    archiveStudent,
    deleteStudent,
    updateApplicableFee,
    upsertExamResult,
    publishExamResult,
    deleteExamResult,
    notify,
  } = usePortal();

  const student = db.students.find((s) => s.id === studentId);
  const fromClass = searchParams.get('from') === 'class';

  const initialTab = ((): ProfileTab => {
    const t = searchParams.get('tab');
    if (t === 'exams' || t === 'attendance' || t === 'fees' || t === 'overview') return t;
    return 'overview';
  })();
  const [tab, setTab] = useState<ProfileTab>(initialTab);

  const switchTab = (nextTab: ProfileTab) => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  // Active exam field template (synced 1:1 with ResultsPage Customize Exam Fields)
  const activeTemplate = useMemo(
    () =>
      db.examFieldTemplate ?? {
        quranFields: DEFAULT_QURAN_FIELDS,
        deeniyaatFields: DEFAULT_DEENIYAAT_FIELDS,
        attendanceLabel: 'Attendance',
        attendanceMaxMarks: 100,
        updatedAt: new Date().toISOString(),
      },
    [db.examFieldTemplate]
  );

  // Exam form state (Exams & Marks tab)
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [examType, setExamType] = useState<ExamType>('monthly');
  const [examDate, setExamDate] = useState(new Date().toISOString().slice(0, 10));
  const [examStatus, setExamStatus] = useState<ExamStatus>('draft');
  const [periodFrom, setPeriodFrom] = useState('2026-10-01');
  const [periodTill, setPeriodTill] = useState('2026-12-31');
  const [scoresByFieldId, setScoresByFieldId] = useState<Record<string, string>>({});
  const [quranSyllabus, setQuranSyllabus] = useState('');
  const [deeniyaatSyllabus, setDeeniyaatSyllabus] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [attMonths, setAttMonths] = useState<ExamAttendanceMonth[]>([
    { monthKey: '2026-10', workingDays: getMonthDateBounds('2026-10').daysInMonth, presentDays: 0 },
    { monthKey: '2026-11', workingDays: getMonthDateBounds('2026-11').daysInMonth, presentDays: 0 },
    { monthKey: '2026-12', workingDays: getMonthDateBounds('2026-12').daysInMonth, presentDays: 0 },
  ]);

  // 006 Fee Plan state
  const [feeMode, setFeeMode] = useState<FeePaymentMode>(student?.feePaymentMode === 'auto' ? 'auto' : 'monthly');
  const [monthlyFee, setMonthlyFee] = useState(String(student?.monthlyFeeAmount ?? 500));
  const [autoStartMonth, setAutoStartMonth] = useState(student?.autoStartMonth || getCurrentKolkataMonthKey());
  const [deductDay, setDeductDay] = useState(String(student?.autoDeductDay ?? 1));
  const [pendingFrom, setPendingFrom] = useState(student?.feePendingFromDate || '');
  const [pendingTill, setPendingTill] = useState(student?.feePendingTillDate || '');
  const [legacyArrears, setLegacyArrears] = useState(String(student?.legacyArrearsAmount ?? 0));
  const [showMonthsList, setShowMonthsList] = useState(false);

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
  const [editStatus, setEditStatus] = useState<'active' | 'archived'>('active');
  const [editError, setEditError] = useState('');

  // Safe Archive / Delete Modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const sortedActiveClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );

  const studentExams = useMemo(() => {
    if (!student || !currentSession) return [];
    return (db.examResults ?? [])
      .filter((er) => er.studentId === student.id && er.sessionId === student.sessionId)
      .sort((a, b) => {
        const byDate = b.examDate.localeCompare(a.examDate);
        if (byDate !== 0) return byDate;
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [db.examResults, student, currentSession]);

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

  const deleteGuard = useMemo(() => {
    if (!student) {
      return {
        canHardDelete: false,
        feePaymentCount: 0,
        examResultCount: 0,
        legacyMarkCount: 0,
        attendanceCount: 0,
        totalLinked: 0,
        reason: null,
      };
    }
    return getStudentDeleteGuard({
      studentId: student.id,
      feePayments: db.feePayments,
      examResults: db.examResults ?? [],
      studentMarks: db.studentMarks,
      attendanceRecords: db.attendanceRecords,
    });
  }, [student, db.feePayments, db.examResults, db.studentMarks, db.attendanceRecords]);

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
  const classResults = getClassResults(student.classId, student.sessionId);
  const result = classResults.find((r) => r.student.id === student.id);
  const sessionObj = db.sessions.find((s) => s.id === student.sessionId) ?? currentSession;

  // Dynamic exam form calculations
  const formTemplate = activeTemplate;
  const attCalc = calculateMultiMonthAttendance(attMonths);
  const periodInvalid = Boolean(periodFrom && periodTill && periodTill < periodFrom);
  const numericScores: Record<string, number> = {};
  for (const f of [...formTemplate.quranFields, ...formTemplate.deeniyaatFields]) {
    numericScores[f.id] = Number(scoresByFieldId[f.id] ?? 0) || 0;
  }
  const scaledAttendanceObtained =
    formTemplate.attendanceMaxMarks === 100
      ? attCalc.attendanceMarks
      : Math.round(((attCalc.attendanceMarks / 100) * formTemplate.attendanceMaxMarks) * 100) / 100;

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
    setExamType(presetType);
    setExamDate(new Date().toISOString().slice(0, 10));
    setExamStatus('draft');
    setPeriodFrom('2026-10-01');
    setPeriodTill('2026-12-31');
    setScoresByFieldId({});
    setQuranSyllabus('');
    setDeeniyaatSyllabus('');
    setFormErrors([]);
    setAttMonths([
      { monthKey: '2026-10', workingDays: getMonthDateBounds('2026-10').daysInMonth, presentDays: 0 },
      { monthKey: '2026-11', workingDays: getMonthDateBounds('2026-11').daysInMonth, presentDays: 0 },
      { monthKey: '2026-12', workingDays: getMonthDateBounds('2026-12').daysInMonth, presentDays: 0 },
    ]);
  };

  const loadExamIntoForm = (ex: SavedExamResultRecord) => {
    setEditingExamId(ex.id);
    setExamType(ex.examType);
    setExamDate(ex.examDate);
    setExamStatus(ex.examStatus);
    setPeriodFrom(ex.periodFromDate || '');
    setPeriodTill(ex.periodTillDate || '');
    setQuranSyllabus(ex.quranSyllabusCovered || '');
    setDeeniyaatSyllabus(ex.deeniyaatSyllabusCovered || '');
    setFormErrors([]);

    // Pre-fill custom scores if stored, otherwise map legacy 50/30/20 + Deeniyaat cleanly
    if (ex.customScoresByFieldId && Object.keys(ex.customScoresByFieldId).length > 0) {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(ex.customScoresByFieldId)) {
        next[k] = String(v);
      }
      setScoresByFieldId(next);
    } else {
      const mapped: Record<string, string> = {};
      for (const f of formTemplate.quranFields) {
        const key = f.key.toLowerCase();
        if (key.includes('adayegi')) mapped[f.id] = String(Math.min(f.maxMarks, ex.quranAdayegi ?? 0));
        else if (key.includes('rawanee')) mapped[f.id] = String(Math.min(f.maxMarks, ex.quranRawanee ?? 0));
        else if (key.includes('lehja')) mapped[f.id] = String(Math.min(f.maxMarks, ex.quranLehja ?? 0));
      }
      const firstDeen = formTemplate.deeniyaatFields[0];
      if (firstDeen) mapped[firstDeen.id] = String(Math.min(firstDeen.maxMarks, ex.deeniyaatObtained ?? 0));
      setScoresByFieldId(mapped);
    }

    if (ex.attendanceMonths && ex.attendanceMonths.length > 0) {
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

    // Preserve legacy Adayegi/Rawanee/Lehja fields for backwards compatibility
    let qAdayegi = 0;
    let qRawanee = 0;
    let qLehja = 0;
    for (const f of formTemplate.quranFields) {
      const val = numericScores[f.id] ?? 0;
      const key = f.key.toLowerCase();
      if (key.includes('adayegi')) qAdayegi += val;
      else if (key.includes('rawanee')) qRawanee += val;
      else if (key.includes('lehja')) qLehja += val;
    }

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
      quranAdayegi: qAdayegi,
      quranRawanee: qRawanee,
      quranLehja: qLehja,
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
      customScoresByFieldId: { ...numericScores },
      fieldSchemaSnapshot: formTemplate,
      updatedAt: new Date().toISOString(),
    });
    setEditingExamId(null);
  };

  const handlePhotoUpload = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
      notify('error', 'Unsupported photo format', 'Please choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      notify('error', 'Photo too large', 'Please upload an image under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const res = updateStudent(student.id, { photoDataUrl: reader.result });
        if (!res.ok) notify('error', 'Photo update failed', res.error);
      }
    };
    reader.onerror = () => notify('error', 'Could not read image file');
    reader.readAsDataURL(file);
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
    setEditStatus(isArchivedStudent(student) ? 'archived' : 'active');
    setEditError('');
    setEditModalOpen(true);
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
      status: editStatus,
    });
    if (!res.ok) {
      setEditError(res.error || 'Could not update student details.');
      return;
    }
    setEditModalOpen(false);
  };

  const handleConfirmDelete = () => {
    const res = deleteStudent(student.id);
    if (!res.ok) {
      setDeleteError(res.error || 'Could not delete student.');
      return;
    }
    setDeleteModalOpen(false);
    navigate('/students');
  };

  // Derived data for Overview cards
  const latestSavedExam = studentExams[0];
  const latestAttExam = studentExams.find((ex) => ex.attendanceMonths && ex.attendanceMonths.length > 0) ?? latestSavedExam;
  const standardSlots: { type: ExamType; label: string; exam?: SavedExamResultRecord }[] = [
    { type: 'monthly', label: 'Monthly Exam', exam: studentExams.find((e) => e.examType === 'monthly') },
    { type: 'six_month', label: '6-Month Exam', exam: studentExams.find((e) => e.examType === 'six_month') },
    { type: 'yearly', label: 'Yearly Exam', exam: studentExams.find((e) => e.examType === 'yearly') },
  ];
  const extraMonthlyExams = studentExams.filter(
    (e) => e.examType === 'monthly' && e.id !== standardSlots[0].exam?.id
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
    st === 'published' ? 'Recorded' : st === 'draft' ? 'Draft' : 'Pending';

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

  const openQuickExamModal = (slotType: ExamType) => {
    setQuickExamSlot(slotType);
    setQuickExamModalOpen(true);
  };

  return (
    <div className="space-y-4 sm:space-y-5 max-w-6xl mx-auto bg-[#FAF8F3] overflow-x-hidden">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print">
        <Link
          to={fromClass ? `/classes/${student.classId}` : '/students'}
          className="btn-secondary px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs"
          title={fromClass ? 'Back to Class' : 'Back to Students'}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </Link>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={openEditModal}
            className="btn-secondary px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs"
          >
            <Edit3 className="h-3.5 w-3.5" /> Edit Details
          </button>
          <button
            type="button"
            onClick={() => {
              setDeleteError('');
              setDeleteModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-red-700 hover:bg-red-100 transition"
          >
            {isArchivedStudent(student) ? <RotateCcw className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            {isArchivedStudent(student) ? 'Restore' : 'Archive'}
          </button>
          <Link
            to={
              result?.savedExam
                ? `/results/${student.id}?examId=${encodeURIComponent(result.savedExam.id)}`
                : `/results/${student.id}`
            }
            className="btn-gold px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs"
          >
            <Award className="h-3.5 w-3.5" /> Result Card
          </Link>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs"
          >
            <Printer className="h-3.5 w-3.5" /> Print Profile
          </button>
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden print-only text-center border-b-2 border-navy-800 pb-3">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-gold-700">{UMBRELLA_NAME}</p>
        <h1 className="text-xl font-extrabold text-navy-900">{db.settings.organizationName}</h1>
        <p className="text-xs text-navy-600">
          360° Student Profile • {student.fullName} ({student.studentCode}) • {sessionObj?.name}
        </p>
      </div>

      {/* Compact Student Hero Card */}
      <div className="card p-4 sm:p-5 flex flex-col sm:flex-row gap-4 items-center sm:items-start">
        <div className="relative h-20 w-[72px] sm:h-24 sm:w-20 shrink-0">
          <div className="h-full w-full rounded-2xl border-2 border-[#C59B27]/70 bg-cream-50 overflow-hidden flex items-center justify-center">
            {student.photoDataUrl ? (
              <img src={student.photoDataUrl} alt={student.fullName} className="h-full w-full object-contain" />
            ) : (
              <span className="text-lg sm:text-xl font-extrabold text-[#0F1E36]/60">
                {getStudentInitials(student.fullName)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="no-print absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-[#0F1E36] text-[#C59B27] border-2 border-white shadow hover:bg-navy-900"
            title="Upload student photo (JPG/PNG/WebP, max 2 MB)"
          >
            <Camera className="h-3 w-3" />
          </button>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              handlePhotoUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex-1 min-w-0 text-center sm:text-left">
          <h2 className="text-lg sm:text-xl font-extrabold text-[#0F1E36] truncate">{student.fullName}</h2>
          <p className="text-xs sm:text-sm text-navy-600 mt-0.5 break-words">
            S/O <strong>{student.fatherName}</strong> •{' '}
            <Link to={`/classes/${student.classId}`} className="font-semibold text-navy-800 hover:text-gold-700 underline-offset-2 hover:underline">
              {result?.className || studentClass?.name || 'Unassigned'}
            </Link>
            {classArchived && (
              <span className="ml-1 inline-flex rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                Archived
              </span>
            )}{' '}
            • Roll #{student.rollNumber} • <span className="font-mono text-xs">{student.studentCode}</span>
          </p>
          <div className="mt-2.5 flex flex-wrap justify-center sm:justify-start gap-1.5">
            <Badge variant={isArchivedStudent(student) ? 'slate' : student.status === 'active' ? 'green' : 'gold'}>
              {isArchivedStudent(student) ? 'archived' : student.status}
            </Badge>
            <Badge variant={maktabBadge.variant}>
              <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${maktabBadge.dotClass}`} />
              <span className="truncate max-w-[160px]">{maktabBadge.shortLabel}</span>
            </Badge>
            {result && <FeeStatusBadge status={result.fee.status} />}
            <Badge variant="navy">{sessionObj?.name}</Badge>
            <Badge variant={student.feePaymentMode === 'auto' ? 'green' : 'gold'}>
              {student.feePaymentMode === 'auto' ? 'Auto-Collect' : 'Monthly Base'}
            </Badge>
          </div>
          {isArchivedStudent(student) && (
            <div className="mt-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              This student is <strong>archived</strong> and excluded from active rosters, fee KPIs, attendance sheets, and merit rankings. Use <strong>Restore</strong> to reactivate them.
            </div>
          )}
        </div>
      </div>

      {/* 4-Tab Navigation Bar */}
      <div className="flex flex-wrap gap-1.5 sm:gap-2 border-b border-cream-300 pb-2.5 no-print">
        {(
          [
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            { id: 'exams', label: `Exams & Marks (${studentExams.length})`, icon: Award },
            { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
            { id: 'fees', label: 'Fees & Auto-Collect', icon: Wallet },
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
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">Latest Result</p>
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
                      ? `${latestAttExam.attendancePresentDays ?? 0} / ${latestAttExam.attendanceWorkingDays} days (incl. ${latestAttExam.attendanceSundaysCount ?? 0} Sun)`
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
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">Fee Status</p>
              <div className="mt-1 flex items-center gap-2">
                {result ? <FeeStatusBadge status={result.fee.status} /> : <Badge variant="slate">—</Badge>}
              </div>
              <p className="mt-2 text-xs font-semibold text-navy-600">
                {formatCurrency(result?.fee.totalPaid ?? 0)} Paid •{' '}
                <span className={(result?.fee.outstandingFee ?? 0) > 0 ? 'text-red-600' : 'text-emerald-700'}>
                  {formatCurrency(result?.fee.outstandingFee ?? 0)} Due
                </span>
              </p>
            </div>

            <div className="card p-3.5 sm:p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-navy-400">Exams Recorded</p>
              <p className="mt-1 text-2xl font-extrabold text-navy-900">
                {combinedExams.recordedCount} of {combinedExams.totalSlots}
              </p>
              <p className="mt-1 text-xs text-navy-600">
                {combinedExams.recordedTypes.length > 0
                  ? `${combinedExams.recordedTypes.map((t) => (t === 'six_month' ? '6-Month' : t.charAt(0).toUpperCase() + t.slice(1))).join(', ')}`
                  : 'None recorded'}
                {combinedExams.missingTypes.length > 0
                  ? ` • ${combinedExams.missingTypes.map((t) => (t === 'six_month' ? '6-Month' : t.charAt(0).toUpperCase() + t.slice(1))).join(', ')} Pending`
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
                    <h3 className="text-sm font-extrabold text-navy-900">Personal &amp; Guardian Details</h3>
                  </div>
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="no-print text-xs font-bold text-gold-700 hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <dl className="divide-y divide-cream-200 text-xs">
                  {[
                    ['Full Name', student.fullName],
                    ['Father Name', student.fatherName],
                    ['Class', result?.className || studentClass?.name || 'Unassigned'],
                    ['Roll & Code', `Roll #${student.rollNumber} • ${student.studentCode}`],
                    ['Maktab', db.settings.organizationName],
                    ['Session', sessionObj?.name || '—'],
                    ['Admission Date', student.admissionDate ? formatDate(student.admissionDate) : 'Not added'],
                    ['Fee Mode', effectiveFeeLabel],
                    ['Area / Address', student.guardianAddress || 'Not added'],
                    ['Guardian Phone', student.contactPhone || 'Not added'],
                    ['Notes / Remarks', student.notes || 'Not added'],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-3 px-5 py-2.5">
                      <dt className="font-semibold text-navy-500 shrink-0">{k}</dt>
                      <dd className="text-right font-bold text-navy-900 break-words">{v}</dd>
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
                    <p className="font-bold uppercase tracking-wide text-navy-400">Deeniyaat Covered</p>
                    <p className="mt-1 font-semibold text-navy-900">
                      {latestSavedExam?.deeniyaatSyllabusCovered || 'Not recorded yet'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column (~64% -> 8/12) */}
            <div className="lg:col-span-8 space-y-6">
              {/* All Exams Summary Card */}
              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-cream-200">
                  <h3 className="text-sm font-extrabold text-navy-900">
                    All Exams Summary ({sessionObj?.name})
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
                        <th className="px-3 py-2.5 text-left">Exam</th>
                        <th className="px-3 py-2.5 text-center">Date</th>
                        <th className="px-3 py-2.5 text-center">Quran</th>
                        <th className="px-3 py-2.5 text-center">Deeniyaat</th>
                        <th className="px-3 py-2.5 text-center">Attend.</th>
                        <th className="px-3 py-2.5 text-center">Total</th>
                        <th className="px-3 py-2.5 text-center">Status</th>
                        <th className="px-3 py-2.5 text-right no-print">Action</th>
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
                            <td className="px-3 py-2.5 text-right no-print whitespace-nowrap space-x-2">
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
                          <td className="px-3 py-2.5 font-bold text-navy-900 whitespace-nowrap">Monthly Exam (Extra)</td>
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
                          <td className="px-3 py-2.5 text-right no-print whitespace-nowrap space-x-2">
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
                      <p className="text-base font-extrabold text-navy-900">{formatCurrency(result?.fee.totalApplicableFee ?? 0)}</p>
                    </div>
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-emerald-700">Paid</p>
                      <p className="text-base font-extrabold text-emerald-800">{formatCurrency(result?.fee.totalPaid ?? 0)}</p>
                      {(feePaidManual > 0 || feePaidAuto > 0) && (
                        <p className="text-[10px] text-emerald-700/80 mt-0.5">
                          Manual {formatCurrency(feePaidManual)} • Auto {formatCurrency(feePaidAuto)}
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                      <p className="text-[10px] font-bold uppercase text-red-700">Outstanding</p>
                      <p className="text-base font-extrabold text-red-700">{formatCurrency(result?.fee.outstandingFee ?? 0)}</p>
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
                      <th className="px-4 py-2.5 text-left">Basis</th>
                      <th className="px-3 py-2.5 text-center">Date</th>
                      <th className="px-3 py-2.5 text-center">Quran</th>
                      <th className="px-3 py-2.5 text-center">Deeniyaat</th>
                      <th className="px-3 py-2.5 text-center">Attendance</th>
                      <th className="px-3 py-2.5 text-center">Total</th>
                      <th className="px-3 py-2.5 text-center">Status</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {studentExams.map((ex) => (
                      <tr key={ex.id} className={editingExamId === ex.id ? 'bg-gold-50/60' : 'hover:bg-cream-50/70'}>
                        <td className="px-4 py-2.5 font-bold text-navy-900 whitespace-nowrap">{formatExamBasisLabel(ex.examType)}</td>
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
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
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
          <form onSubmit={handleSaveExam} className="card p-6 space-y-5">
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
                <label className="label">Exam Basis</label>
                <select value={examType} onChange={(e) => setExamType(e.target.value as ExamType)} className="input py-2">
                  <option value="monthly">Monthly Exam</option>
                  <option value="six_month">6-Month Exam</option>
                  <option value="yearly">Yearly Exam</option>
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

            {/* Dynamic Quran & Qaida Fields */}
            <div className="rounded-xl bg-cream-50 border border-cream-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wide text-navy-800">
                  Quran &amp; Qaida ({dynTotals.quranMax} Marks)
                </p>
                <Badge variant="gold">Quran Total: {dynTotals.quranObtained} / {dynTotals.quranMax}</Badge>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {formTemplate.quranFields.map((f) => (
                  <div key={f.id}>
                    <label className="label">{f.label} (0–{f.maxMarks})</label>
                    <input
                      type="number"
                      min="0"
                      max={f.maxMarks}
                      step="0.5"
                      value={scoresByFieldId[f.id] ?? ''}
                      onChange={(e) =>
                        setScoresByFieldId((prev) => ({
                          ...prev,
                          [f.id]: normalizeNumInput(e.target.value),
                        }))
                      }
                      placeholder="0"
                      className="input"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Dynamic Deeniyaat + Syllabus */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {formTemplate.deeniyaatFields.map((f) => (
                <div key={f.id}>
                  <label className="label">{f.label} (0–{f.maxMarks})</label>
                  <input
                    type="number"
                    min="0"
                    max={f.maxMarks}
                    step="0.5"
                    value={scoresByFieldId[f.id] ?? ''}
                    onChange={(e) =>
                      setScoresByFieldId((prev) => ({
                        ...prev,
                        [f.id]: normalizeNumInput(e.target.value),
                      }))
                    }
                    placeholder="0"
                    className="input"
                  />
                </div>
              ))}
              <div>
                <label className="label">Quran / Qaida Syllabus Covered</label>
                <input value={quranSyllabus} onChange={(e) => setQuranSyllabus(e.target.value)} className="input" placeholder="e.g. Para 1 completed" />
              </div>
              <div>
                <label className="label">Deeniyaat Syllabus Covered</label>
                <input value={deeniyaatSyllabus} onChange={(e) => setDeeniyaatSyllabus(e.target.value)} className="input" placeholder="e.g. 5 Kalmas & Duas" />
              </div>
            </div>

            {/* Multi-Month Attendance Calculator */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-emerald-200 bg-emerald-50">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-navy-900">
                    Attendance Calculator (Out of {formTemplate.attendanceMaxMarks} • Incl. Sundays)
                  </p>
                  <Badge variant="green">
                    Attendance Marks: {dynTotals.attendanceObtained.toFixed(2)} / {formTemplate.attendanceMaxMarks}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const keys = enumerateExamMonths(periodFrom, periodTill);
                      if (keys.length === 0) return;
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
                      setAttMonths((prev) => [...prev, { monthKey: nextKey, workingDays: getMonthDateBounds(nextKey).daysInMonth, presentDays: 0 }]);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-white px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Month
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-white border-b border-emerald-200 text-navy-600 font-bold uppercase">
                    <tr>
                      <th className="px-3 py-2 text-left">Month</th>
                      <th className="px-3 py-2 text-left">Date Range</th>
                      <th className="px-3 py-2 text-center">Working Days (Incl. Sun)</th>
                      <th className="px-3 py-2 text-center">Present Days</th>
                      <th className="px-3 py-2 text-center">Month %</th>
                      <th className="px-3 py-2 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100 bg-white">
                    {attCalc.rows.map((row, idx) => (
                      <tr key={`${row.monthKey}-${idx}`}>
                        <td className="px-3 py-2">
                          <input
                            type="month"
                            value={row.monthKey}
                            onChange={(e) => {
                              const nextKey = e.target.value;
                              if (!nextKey) return;
                              setAttMonths((prev) =>
                                prev.map((m, i) =>
                                  i === idx ? { ...m, monthKey: nextKey, workingDays: getMonthDateBounds(nextKey).daysInMonth } : m
                                )
                              );
                            }}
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
                            value={row.workingDays}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setAttMonths((prev) =>
                                prev.map((m, i) => (i === idx ? { ...m, workingDays: Number.isFinite(val) ? val : 0 } : m))
                              );
                            }}
                            className="input py-1 px-2 text-xs text-center w-20 mx-auto"
                          />
                        </td>
                        <td className="px-3 py-2 text-center">
                          <input
                            type="number"
                            min="0"
                            max={row.workingDays}
                            value={row.presentDays}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setAttMonths((prev) =>
                                prev.map((m, i) => (i === idx ? { ...m, presentDays: Number.isFinite(val) ? val : 0 } : m))
                              );
                            }}
                            className={`input py-1 px-2 text-xs text-center w-20 mx-auto ${row.error ? 'border-red-500 bg-red-50' : ''}`}
                          />
                          {row.error && <p className="text-[10px] text-red-600 mt-0.5">{row.error}</p>}
                        </td>
                        <td className="px-3 py-2 text-center font-bold text-navy-800">{row.monthPercent.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => setAttMonths((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-navy-400 hover:text-red-600 p-1"
                            title="Remove month"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-4 py-3 border-t border-emerald-200 bg-emerald-50/70 text-xs font-bold text-navy-900 flex flex-wrap justify-between gap-2">
                <span>
                  Total Present: {attCalc.totalPresentDays} / {attCalc.totalWorkingDays} days (incl. {attCalc.totalSundays} Sundays)
                </span>
                <span className="text-emerald-800">
                  {attCalc.totalPresentDays} ÷ {attCalc.totalWorkingDays || 1} × {formTemplate.attendanceMaxMarks} ={' '}
                  {dynTotals.attendanceObtained.toFixed(2)} / {formTemplate.attendanceMaxMarks}
                </span>
              </div>
            </div>

            {/* Live Grand Total Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-navy-900 text-white px-5 py-4">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-gold-400 font-bold">Live Grand Total</p>
                <p className="text-2xl font-extrabold">
                  {dynTotals.grandObtained.toFixed(2)} / {dynTotals.grandMax} ({dynTotals.percentage.toFixed(2)}%)
                </p>
                <p className="text-xs text-cream-200/80 mt-0.5">
                  Quran {dynTotals.quranObtained} • Deeniyaat {dynTotals.deeniyaatObtained} • Attendance {dynTotals.attendanceObtained.toFixed(2)}
                </p>
              </div>
              <button type="submit" disabled={hasAnyExamError} className="btn-gold">
                <Save className="h-4 w-4" /> {editingExamId ? 'Update Exam Marks' : 'Save Exam Marks'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: ATTENDANCE */}
      {tab === 'attendance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-navy-400">Working Days</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900">{result?.attendance.totalWorkingDays ?? 0}</p>
            </div>
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-emerald-700">Present Days</p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700">{result?.attendance.totalPresentDays ?? 0}</p>
            </div>
            <div className="card p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase text-red-700">Absent Days</p>
              <p className="mt-1 text-xl font-extrabold text-red-600">{result?.attendance.totalAbsentDays ?? 0}</p>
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
                      {formatExamBasisLabel(ex.examType)} — {formatDate(ex.examDate)}
                    </span>
                    <Badge variant="gold">
                      {formatNumber(ex.attendanceObtained)} / {ex.attendanceMax} Marks
                    </Badge>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-cream-100 text-navy-700 uppercase font-bold">
                        <tr>
                          <th className="px-4 py-2.5 text-left">Month</th>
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
                          const absent = Math.max(0, m.workingDays - m.presentDays);
                          const pct = m.workingDays > 0 ? ((m.presentDays / m.workingDays) * 100).toFixed(1) : '0.0';
                          return (
                            <tr key={m.monthKey}>
                              <td className="px-4 py-2.5 font-bold text-navy-900">{formatMonthShortLabel(m.monthKey)}</td>
                              <td className="px-3 py-2.5 text-center text-navy-600">{formatDate(bounds.fromDate)} → {formatDate(bounds.tillDate)}</td>
                              <td className="px-3 py-2.5 text-center">{m.workingDays}</td>
                              <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{m.presentDays}</td>
                              <td className="px-3 py-2.5 text-center text-red-600">{absent}</td>
                              <td className="px-4 py-2.5 text-center font-bold">{pct}%</td>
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
          {result && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-cream-50 border border-cream-200 p-3">
                <p className="text-[11px] font-bold uppercase text-navy-400">Applicable</p>
                <p className="text-lg font-extrabold text-navy-900">{formatCurrency(result.fee.totalApplicableFee)}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <p className="text-[11px] font-bold uppercase text-emerald-700">Paid</p>
                <p className="text-lg font-extrabold text-emerald-800">{formatCurrency(result.fee.totalPaid)}</p>
              </div>
              <div className="rounded-xl bg-gold-50 border border-gold-200 p-3">
                <p className="text-[11px] font-bold uppercase text-gold-800">Waived</p>
                <p className="text-lg font-extrabold text-gold-800">{formatCurrency(result.fee.totalWaived)}</p>
              </div>
              <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                <p className="text-[11px] font-bold uppercase text-red-700">Outstanding</p>
                <p className="text-lg font-extrabold text-red-700">{formatCurrency(result.fee.outstandingFee)}</p>
              </div>
            </div>
          )}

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

            {/* Unsaved Changes Notice */}
            {(() => {
              const savedMode = student.feePaymentMode === 'auto' ? 'auto' : 'monthly';
              const savedFee = String(student.monthlyFeeAmount ?? 500);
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
              if (!dirty) return null;
              return (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
                  Unsaved changes — click <strong>Save Fee Plan</strong> to update KPI cards, Fee Management &amp; Dashboard.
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
              onClick={() => {
                if (feeMode === 'monthly' && pendingFrom && pendingTill && pendingTill < pendingFrom) {
                  notify('error', 'Invalid date range', 'Pending Till date cannot be earlier than Pending From date.');
                  return;
                }
                const feeVal = monthlyFee.trim() === '' ? null : Number(monthlyFee);
                updateStudent(student.id, {
                  feePaymentMode: feeMode,
                  monthlyFeeAmount: feeVal,
                  autoStartMonth: feeMode === 'auto' ? autoStartMonth : null,
                  autoDeductDay: Math.max(1, Math.min(28, Number(deductDay) || 1)),
                  feePendingFromDate: feeMode === 'monthly' && pendingFrom ? pendingFrom : null,
                  feePendingTillDate: feeMode === 'monthly' && pendingTill ? pendingTill : null,
                  legacyArrearsAmount: feeMode === 'auto' ? Math.max(0, Number(legacyArrears) || 0) : 0,
                });
                if (feeMode === 'monthly' && feeVal !== null && pendingFrom && pendingTill) {
                  const preview = calculateMonthlyPendingPreview(feeVal, pendingFrom, pendingTill);
                  if (preview.totalDue > 0) {
                    updateApplicableFee(
                      student.id,
                      preview.totalDue,
                      `Pending period ${pendingFrom} → ${pendingTill} (${preview.months} months × ₹${feeVal})`
                    );
                  }
                }
              }}
              className="btn-gold py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" /> Save Fee Plan
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase text-navy-500">Complete Payment History</p>
            {studentPayments.length === 0 ? (
              <p className="text-xs text-navy-400">No payments recorded yet.</p>
            ) : (
              studentPayments.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-xl border border-cream-200 bg-white px-4 py-2 text-xs">
                  <div>
                    <span className="font-mono font-bold text-navy-800">{p.receiptNumber}</span>
                    <span className="ml-2 text-navy-500">{formatDate(p.paymentDate)}</span>
                    <Badge variant={p.entrySource === 'auto_deduct' ? 'green' : 'gold'} className="ml-2">
                      {p.entrySource === 'auto_deduct' ? 'Auto' : 'Manual'}
                    </Badge>
                  </div>
                  <span className={`font-extrabold ${p.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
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
              <label className="label">Full Name *</label>
              <input value={editFullName} onChange={(e) => setEditFullName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Father's Name *</label>
              <input value={editFatherName} onChange={(e) => setEditFatherName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Class *</label>
              <select value={editClassId} onChange={(e) => setEditClassId(e.target.value)} className="input" required>
                {sortedActiveClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
                {classArchived && studentClass && (
                  <option value={studentClass.id}>{studentClass.name} (Archived)</option>
                )}
              </select>
            </div>
            <div>
              <label className="label">Roll Number</label>
              <input value={editRollNumber} onChange={(e) => setEditRollNumber(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Admission Date</label>
              <input type="date" value={editAdmissionDate} onChange={(e) => setEditAdmissionDate(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Status</label>
              <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as 'active' | 'archived')} className="input">
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div>
              <label className="label">Guardian Phone</label>
              <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="input" placeholder="e.g. 9876543210" />
            </div>
            <div>
              <label className="label">Area / Address</label>
              <input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} className="input" placeholder="e.g. Khrew" />
            </div>
          </div>
          <div>
            <label className="label">Quran Progress</label>
            <input value={editQuranProgress} onChange={(e) => setEditQuranProgress(e.target.value)} className="input" placeholder="e.g. Para 2 Nazra" />
          </div>
          <div>
            <label className="label">Notes / Remarks</label>
            <textarea rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="input" placeholder="Optional notes..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Details</button>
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

      {/* Safe Archive / Delete Modal */}
      <Modal
        open={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title={`Manage "${student.fullName}"`}
        subtitle={
          deleteGuard.canHardDelete
            ? 'No linked exam, fee, or attendance records exist.'
            : 'Linked historical records protect this student from permanent deletion.'
        }
      >
        <div className="space-y-4">
          {deleteError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {deleteError}
            </div>
          )}

          {!deleteGuard.canHardDelete ? (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
              <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Hard delete is blocked to preserve financial &amp; academic history.</p>
                <p>
                  Linked records: <strong>{deleteGuard.examResultCount}</strong> exam result(s) •{' '}
                  <strong>{deleteGuard.feePaymentCount}</strong> fee payment(s) •{' '}
                  <strong>{deleteGuard.legacyMarkCount}</strong> subject mark(s) •{' '}
                  <strong>{deleteGuard.attendanceCount}</strong> attendance record(s).
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
              <p>This student has zero linked records and may be safely archived or deleted permanently.</p>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDeleteModalOpen(false)} className="btn-secondary">Cancel</button>
            <button
              type="button"
              onClick={() => {
                archiveStudent(student.id);
                setDeleteModalOpen(false);
              }}
              className="btn-primary"
            >
              {isArchivedStudent(student) ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              {isArchivedStudent(student) ? 'Restore Student' : 'Archive Student'}
            </button>
            {deleteGuard.canHardDelete && (
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
              >
                <Trash2 className="h-4 w-4" /> Delete Permanently
              </button>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};
