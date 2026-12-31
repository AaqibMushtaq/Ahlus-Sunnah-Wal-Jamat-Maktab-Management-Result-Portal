export type UserRole = 'super_admin' | 'maktab_admin' | 'admin' | 'staff' | 'teacher' | 'accountant';
export type MaktabStatus = 'pending' | 'active' | 'suspended';
export type ProfileStatus = 'pending' | 'active' | 'suspended';
export type SessionStatus = 'active' | 'upcoming' | 'archived';

export interface Maktab {
  id: string;
  name: string;
  slug: string;
  area?: string | null;
  contactPhone?: string | null;
  headName?: string | null;
  status: MaktabStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PendingSignupRequest {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: ProfileStatus;
  maktabId: string | null;
  requestedMaktabName?: string | null;
  requestedMaktabId?: string | null;
  createdAt: string;
}
export type StudentStatus = 'active' | 'inactive' | 'archived' | 'transferred' | 'suspended';
export type TransferType = 'promoted' | 'demoted';
export type FeeStatus = 'CLEARED' | 'PARTIALLY_PAID' | 'DUE' | 'WAIVED';
export type PaymentMethod = 'cash' | 'bank_transfer' | 'upi' | 'cheque' | 'other';
export type PaymentEntryType = 'payment' | 'correction' | 'reversal';
export type TieStrategy = 'competition' | 'dense' | 'ordinal';
export type RankingBasis = 'grand_total' | 'exam_total' | 'percentage';

export interface GradeBoundary {
  grade: string;
  minPercentage: number;
  remarks: string;
}

export interface ApplicationSettings {
  id: string;
  organizationName: string;
  appName: string;
  logoUrl?: string | null;
  address: string;
  contactPhone: string;
  contactEmail: string;
  timezone: string;
  defaultExamMaxMarks: number;
  defaultAttendanceMaxMarks: number;
  defaultPassingPercentage: number;
  defaultWeeklyOffDays: number[]; // 0=Sun..6=Sat
  rankingTieStrategy: TieStrategy;
  rankingBasis: RankingBasis;
  gradeBoundaries: GradeBoundary[];
  lastBackupAt?: string | null;
  updatedAt: string;
}

export interface AcademicSession {
  id: string;
  maktabId?: string | null;
  name: string;
  startDate: string;
  endDate: string;
  examStartDate?: string | null;
  examEndDate?: string | null;
  attendanceStartDate?: string | null;
  attendanceEndDate?: string | null;
  examMaxMarks: number;
  attendanceMaxMarks: number;
  passingPercentage: number;
  defaultAnnualFee: number;
  status: SessionStatus;
  isCurrent: boolean;
  resultsPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MaktabClass {
  id: string;
  maktabId?: string | null;
  name: string;
  code: string;
  description: string;
  defaultFee: number;
  displayOrder: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  maktabId?: string | null;
  studentCode: string;
  rollNumber: string;
  fullName: string;
  fatherName: string;
  classId: string;
  sessionId: string | null;
  admissionDate: string;
  quranProgress: string;
  contactPhone?: string;
  guardianAddress?: string;
  notes?: string;
  suspensionReason?: string | null;
  status: StudentStatus;
  archived?: boolean;
  isArchived?: boolean;
  archivedAt?: string | null;
  deletedAt?: string | null;
  photoDataUrl?: string | null; // Used in local mode or signed URL cache
  photoStoragePath?: string | null;
  // Fee plan fields (Migration 005/006)
  feePaymentMode?: 'monthly' | 'auto';
  monthlyFeeAmount?: number | null;
  autoStartMonth?: string | null;
  autoDeductDay?: number;
  feePendingFromDate?: string | null;
  feePendingTillDate?: string | null;
  legacyArrearsAmount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttendancePeriod {
  id: string;
  sessionId: string;
  label: string;
  year: number;
  month: number; // 1..12
  calendarDays: number;
  weeklyOffDays: number[];
  weeklyOffCount: number;
  holidayCount: number;
  calculatedWorkingDays: number;
  manualWorkingDays: number | null;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface Holiday {
  id: string;
  sessionId: string;
  attendancePeriodId?: string | null;
  holidayDate: string; // YYYY-MM-DD
  name: string;
  notes?: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  attendancePeriodId: string;
  studentId: string;
  presentDays: number | null; // null = missing entry; 0 = confirmed zero
  remarks?: string;
  updatedAt: string;
}

export interface ExaminationGroup {
  id: string;
  sessionId: string;
  classId?: string | null; // null = all classes
  name: string;
  description?: string;
  configuredMaxMarks: number;
  displayOrder: number;
  createdAt: string;
}

export interface Subject {
  id: string;
  sessionId: string;
  classId?: string | null; // null = all classes
  groupId?: string | null;
  name: string;
  code?: string;
  maxMarks: number;
  passMarks?: number | null;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StudentMark {
  id: string;
  sessionId: string;
  studentId: string;
  subjectId: string;
  obtainedMarks: number | null; // null = missing entry
  isAbsent: boolean;
  remarks?: string;
  updatedAt: string;
}

export interface FeeAccount {
  id: string;
  sessionId: string | null;
  studentId: string;
  totalApplicableFee: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeePayment {
  id: string;
  feeAccountId: string;
  sessionId: string | null;
  studentId: string;
  receiptNumber: string;
  amount: number; // positive payment, negative correction/reversal
  paymentDate: string;
  paymentMethod: PaymentMethod;
  entryType: PaymentEntryType;
  entrySource?: 'manual' | 'auto_deduct' | 'advance_topup' | 'reversal';
  feeMonth?: string | null;
  coveredFromDate?: string | null;
  coveredTillDate?: string | null;
  correctsPaymentId?: string | null;
  notes?: string;
  createdAt: string;
}

export interface FeeWaiver {
  id: string;
  feeAccountId: string;
  sessionId: string | null;
  studentId: string;
  amount: number;
  reason: string;
  approvedDate: string;
  status: 'approved' | 'revoked';
  notes?: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface FeeSummary {
  feeAccountId?: string;
  totalApplicableFee: number;
  totalPaid: number;
  totalWaived: number;
  outstandingFee: number;
  status: FeeStatus;
  paymentCount: number;
}

export interface PeriodAttendanceBreakdown {
  periodId: string;
  label: string;
  year: number;
  month: number;
  workingDays: number;
  presentDays: number | null;
  absentDays: number | null;
}

export interface AttendanceSummary {
  totalWorkingDays: number;
  totalPresentDays: number;
  totalAbsentDays: number;
  attendancePercentage: number;
  attendanceMarks: number;
  attendanceMaxMarks: number;
  enteredPeriodsCount: number;
  totalPeriodsCount: number;
  hasMissingEntries: boolean;
  breakdown: PeriodAttendanceBreakdown[];
}

export interface SubjectMarkBreakdown {
  subjectId: string;
  subjectName: string;
  groupId?: string | null;
  maxMarks: number;
  obtainedMarks: number | null;
  isAbsent: boolean;
  remarks?: string;
  passMarks?: number | null;
}

export interface ExamSummary {
  examObtained: number;
  examMaxMarks: number;
  configuredExamMaxMarks: number;
  examPercentage: number;
  hasMaxMarksMismatch: boolean;
  enteredSubjectsCount: number;
  totalSubjectsCount: number;
  hasMissingMarks: boolean;
  breakdown: SubjectMarkBreakdown[];
}

export interface ComputedStudentResult {
  student: Student;
  className: string;
  attendance: AttendanceSummary;
  exam: ExamSummary;
  fee: FeeSummary;
  grandTotal: number;
  grandMaxMarks: number;
  percentage: number;
  grade: string;
  gradeRemarks: string;
  isComplete: boolean;
  isPass: boolean;
  isRankingEligible: boolean;
  ineligibilityReason: string | null;
  officialRank: number | null;
  savedExam?: SavedExamResultRecord;
}

export interface SavedExamResultRecord {
  id: string;
  sessionId: string | null;
  classId: string;
  studentId: string;
  examType: 'monthly' | 'six_month' | 'yearly' | 'semester' | 'annual';
  examDate: string; // YYYY-MM-DD
  examStatus: 'draft' | 'published' | 'pending';
  periodFromDate?: string | null;
  periodTillDate?: string | null;
  quranAdayegi: number;
  quranRawanee: number;
  quranLehja: number;
  quranObtained: number;
  quranMax: number;
  deeniyaatObtained: number;
  deeniyaatMax: number;
  attendanceObtained: number;
  attendanceMax: number;
  attendancePresentDays?: number | null;
  attendanceWorkingDays?: number | null;
  attendanceSundaysCount?: number | null;
  attendanceMonths?: { monthKey: string; workingDays: number; presentDays: number }[];
  grandObtained: number;
  grandMax: number;
  percentage: number;
  quranSyllabusCovered?: string;
  deeniyaatSyllabusCovered?: string;
  remarks?: string;
  subjectRemarks?: Record<string, string>;
  customScoresByFieldId?: Record<string, number>;
  fieldSchemaSnapshot?: SavedExamFieldTemplate;
  classNameSnapshot?: string;
  sessionNameSnapshot?: string;
  updatedAt: string;
}

export interface StudentClassHistory {
  id: string;
  maktabId?: string | null;
  studentId: string;
  fromClassId: string;
  fromClassName: string;
  toClassId: string;
  toClassName: string;
  sessionId: string | null;
  sessionName: string;
  toSessionId?: string | null;
  toSessionName?: string | null;
  previousRollNumber: string;
  newRollNumber?: string | null;
  transferDate: string; // YYYY-MM-DD
  transferType?: TransferType;
  reason?: string | null;
  marksSummary?: {
    examCount: number;
    combinedObtained: number;
    combinedMax: number;
    combinedPercentage: number;
  };
  createdAt: string;
}

export interface SavedExamFieldTemplate {
  firstAssessmentLabel?: string;
  firstAssessmentTotalLabel?: string;
  secondAssessmentLabel?: string;
  quranFields: { id: string; key: string; group: 'quran' | 'deeniyaat' | 'attendance'; label: string; maxMarks: number; order: number }[];
  deeniyaatFields: { id: string; key: string; group: 'quran' | 'deeniyaat' | 'attendance'; label: string; maxMarks: number; order: number }[];
  attendanceLabel: string;
  attendanceMaxMarks: number;
  updatedAt: string;
}

export interface PortalDatabase {
  maktabs?: Maktab[];
  pendingRequests?: PendingSignupRequest[];
  examResults?: SavedExamResultRecord[];
  examFieldTemplate?: SavedExamFieldTemplate;
  classHistory?: StudentClassHistory[];
  settings: ApplicationSettings;
  sessions: AcademicSession[];
  classes: MaktabClass[];
  students: Student[];
  attendancePeriods: AttendancePeriod[];
  holidays: Holiday[];
  attendanceRecords: AttendanceRecord[];
  examinationGroups: ExaminationGroup[];
  subjects: Subject[];
  studentMarks: StudentMark[];
  feeAccounts: FeeAccount[];
  feePayments: FeePayment[];
  feeWaivers: FeeWaiver[];
  auditLogs: AuditLog[];
}
