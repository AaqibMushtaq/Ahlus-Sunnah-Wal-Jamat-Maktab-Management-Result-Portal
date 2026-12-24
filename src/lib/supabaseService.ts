import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase';
import type {
  AcademicSession,
  ApplicationSettings,
  AttendancePeriod,
  AttendanceRecord,
  AuditLog,
  ExaminationGroup,
  FeeAccount,
  FeePayment,
  FeeWaiver,
  Holiday,
  MaktabClass,
  PortalDatabase,
  Student,
  StudentMark,
  Subject,
  UserRole,
} from '@/types/database';
import { createInitialDatabase } from '@/lib/seedData';

export const STUDENT_PHOTOS_BUCKET = 'student-photos';
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB (matches storage bucket limit)
const AUTHORIZED_ROLES = new Set<UserRole>(['super_admin', 'admin', 'teacher', 'accountant']);

export interface StaffProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
}

export interface ServerMeritRow {
  session_id: string;
  class_id: string;
  student_id: string;
  roll_number: string;
  full_name: string;
  total_working_days: number;
  total_present_days: number;
  attendance_marks: number;
  attendance_max_marks: number;
  exam_obtained: number;
  exam_max_marks: number;
  grand_total: number;
  grand_max_marks: number;
  percentage: number;
  fee_status: 'CLEARED' | 'PARTIALLY_PAID' | 'DUE' | 'WAIVED';
  outstanding_fee: number;
  is_complete: boolean;
  is_ranking_eligible: boolean;
  ineligibility_reason: string | null;
  official_rank: number | null;
}

/**
 * Verifies the authenticated Supabase user has an active authorized row in `public.profiles`.
 * Returns `authorized: false` if missing, inactive, or holding an unknown role.
 */
export async function verifyAuthorizedStaffProfile(
  client: SupabaseClient,
  userId: string
): Promise<{ authorized: boolean; profile?: StaffProfile; error?: string }> {
  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, email, role, is_active')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return { authorized: false, error: `Could not verify staff profile: ${error.message}` };
  }
  if (!data) {
    return { authorized: false, error: 'No staff profile exists for this account.' };
  }
  if (!data.is_active) {
    return { authorized: false, error: 'This staff profile has been deactivated.' };
  }
  if (!AUTHORIZED_ROLES.has(data.role as UserRole)) {
    return { authorized: false, error: `Unauthorized role: "${data.role}".` };
  }
  return { authorized: true, profile: data as StaffProfile };
}

export function validatePhotoFile(file: File): string | null {
  if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
    return 'Only JPG, PNG, or WebP student photographs are allowed.';
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return 'Photograph size must not exceed 5 MB.';
  }
  return null;
}

/**
 * Uploads a student photo to the PRIVATE `student-photos` bucket.
 * Never generates a public URL — callers must request a short-lived signed URL.
 */
export async function uploadStudentPhotoToSupabase(
  studentId: string,
  file: File,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; storagePath?: string; error?: string }> {
  const validationError = validatePhotoFile(file);
  if (validationError) return { ok: false, error: validationError };

  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const storagePath = `students/${studentId}/profile-${Date.now()}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type,
    });

  if (uploadError) {
    return { ok: false, error: `Photo upload failed: ${uploadError.message}` };
  }

  return { ok: true, storagePath };
}

/**
 * Returns a short-lived signed URL (default 1 hour) for a private student photograph.
 */
export async function getStudentPhotoSignedUrl(
  storagePath: string,
  expiresInSeconds = 3600,
  clientOverride?: SupabaseClient
): Promise<string | null> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client || !storagePath) return null;

  const { data, error } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

/**
 * Reads server-enforced merit rankings from Postgres view `v_class_merit_rankings`.
 * Never trusts client-submitted rank positions.
 */
export async function fetchServerMeritRankings(
  sessionId: string,
  classId?: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; rows: ServerMeritRow[]; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, rows: [], error: 'Supabase is not configured.' };

  let query = client
    .from('v_class_merit_rankings')
    .select('*')
    .eq('session_id', sessionId);

  if (classId) {
    query = query.eq('class_id', classId);
  }

  const { data, error } = await query;
  if (error) {
    return { ok: false, rows: [], error: `Failed to fetch server rankings: ${error.message}` };
  }
  return { ok: true, rows: (data ?? []) as ServerMeritRow[] };
}

/**
 * Loads the complete portal state directly from Supabase PostgreSQL (never localStorage).
 */
export async function loadPortalDatabaseFromSupabase(
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; data?: PortalDatabase; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const fallback = createInitialDatabase();

  const [
    settingsRes,
    sessionsRes,
    classesRes,
    studentsRes,
    photosRes,
    periodsRes,
    holidaysRes,
    attendanceRes,
    groupsRes,
    subjectsRes,
    marksRes,
    feeAccountsRes,
    feePaymentsRes,
    feeWaiversRes,
    auditRes,
  ] = await Promise.all([
    client.from('application_settings').select('*').order('updated_at', { ascending: false }).limit(1),
    client.from('academic_sessions').select('*').order('start_date', { ascending: false }),
    client.from('classes').select('*').order('display_order', { ascending: true }),
    client.from('students').select('*').order('roll_number', { ascending: true }),
    client.from('student_photos').select('*').eq('is_current', true),
    client.from('attendance_periods').select('*').order('display_order', { ascending: true }),
    client.from('holidays').select('*').order('holiday_date', { ascending: true }),
    client.from('attendance_records').select('*'),
    client.from('examination_groups').select('*').order('display_order', { ascending: true }),
    client.from('subjects').select('*').order('display_order', { ascending: true }),
    client.from('student_marks').select('*'),
    client.from('fee_accounts').select('*'),
    client.from('fee_payments').select('*').order('created_at', { ascending: false }),
    client.from('fee_waivers').select('*').order('created_at', { ascending: false }),
    client.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
  ]);

  const firstErr =
    settingsRes.error ||
    sessionsRes.error ||
    classesRes.error ||
    studentsRes.error ||
    photosRes.error ||
    periodsRes.error ||
    holidaysRes.error ||
    attendanceRes.error ||
    groupsRes.error ||
    subjectsRes.error ||
    marksRes.error ||
    feeAccountsRes.error ||
    feePaymentsRes.error ||
    feeWaiversRes.error ||
    auditRes.error;

  if (firstErr) {
    return { ok: false, error: `Supabase load failed: ${firstErr.message}` };
  }

  const sRow = settingsRes.data?.[0];
  const settings: ApplicationSettings = sRow
    ? {
        id: sRow.id,
        organizationName: sRow.organization_name,
        appName: sRow.app_name,
        logoUrl: sRow.logo_url,
        address: sRow.address || '',
        contactPhone: sRow.contact_phone || '',
        contactEmail: sRow.contact_email || '',
        timezone: sRow.timezone || 'Asia/Kolkata',
        defaultExamMaxMarks: Number(sRow.default_exam_max_marks),
        defaultAttendanceMaxMarks: Number(sRow.default_attendance_max_marks),
        defaultPassingPercentage: Number(sRow.default_passing_percentage),
        defaultWeeklyOffDays: sRow.default_weekly_off_days ?? [0],
        rankingTieStrategy: sRow.ranking_tie_strategy,
        rankingBasis: sRow.ranking_basis,
        gradeBoundaries: sRow.grade_boundaries ?? fallback.settings.gradeBoundaries,
        lastBackupAt: sRow.last_backup_at,
        updatedAt: sRow.updated_at,
      }
    : fallback.settings;

  const photoPathMap = new Map<string, string>();
  (photosRes.data ?? []).forEach((p: { student_id: string; storage_path: string }) => {
    photoPathMap.set(p.student_id, p.storage_path);
  });

  const sessions: AcademicSession[] = (sessionsRes.data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    startDate: r.start_date,
    endDate: r.end_date,
    examStartDate: r.exam_start_date,
    examEndDate: r.exam_end_date,
    attendanceStartDate: r.attendance_start_date,
    attendanceEndDate: r.attendance_end_date,
    examMaxMarks: Number(r.exam_max_marks),
    attendanceMaxMarks: Number(r.attendance_max_marks),
    passingPercentage: Number(r.passing_percentage),
    defaultAnnualFee: Number(r.default_annual_fee),
    status: r.status,
    isCurrent: Boolean(r.is_current),
    resultsPublished: Boolean(r.results_published),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const classes: MaktabClass[] = (classesRes.data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    description: r.description || '',
    defaultFee: Number(r.default_fee),
    displayOrder: Number(r.display_order),
    isArchived: Boolean(r.is_archived),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const students: Student[] = await Promise.all(
    (studentsRes.data ?? []).map(async (r) => {
      const storagePath = photoPathMap.get(r.id) ?? null;
      const signedUrl = storagePath
        ? await getStudentPhotoSignedUrl(storagePath, 3600, client)
        : null;
      return {
        id: r.id,
        studentCode: r.student_code,
        rollNumber: r.roll_number,
        fullName: r.full_name,
        fatherName: r.father_name,
        classId: r.class_id,
        sessionId: r.session_id,
        admissionDate: r.admission_date,
        quranProgress: r.quran_progress || '',
        contactPhone: r.contact_phone || undefined,
        guardianAddress: r.guardian_address || undefined,
        notes: r.notes || undefined,
        status: r.status,
        photoStoragePath: storagePath,
        photoDataUrl: signedUrl,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    })
  );

  const attendancePeriods: AttendancePeriod[] = (periodsRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    label: r.label,
    year: Number(r.year),
    month: Number(r.month),
    calendarDays: Number(r.calendar_days),
    weeklyOffDays: r.weekly_off_days ?? [0],
    weeklyOffCount: Number(r.weekly_off_count),
    holidayCount: Number(r.holiday_count),
    calculatedWorkingDays: Number(r.calculated_working_days),
    manualWorkingDays: r.manual_working_days !== null ? Number(r.manual_working_days) : null,
    displayOrder: Number(r.display_order),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const holidays: Holiday[] = (holidaysRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    attendancePeriodId: r.attendance_period_id,
    holidayDate: r.holiday_date,
    name: r.name,
    notes: r.notes || undefined,
    createdAt: r.created_at,
  }));

  const attendanceRecords: AttendanceRecord[] = (attendanceRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    attendancePeriodId: r.attendance_period_id,
    studentId: r.student_id,
    presentDays: r.present_days !== null ? Number(r.present_days) : null,
    remarks: r.remarks || undefined,
    updatedAt: r.updated_at,
  }));

  const examinationGroups: ExaminationGroup[] = (groupsRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    classId: r.class_id,
    name: r.name,
    description: r.description || undefined,
    configuredMaxMarks: Number(r.configured_max_marks),
    displayOrder: Number(r.display_order),
    createdAt: r.created_at,
  }));

  const subjects: Subject[] = (subjectsRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    classId: r.class_id,
    groupId: r.group_id,
    name: r.name,
    code: r.code || undefined,
    maxMarks: Number(r.max_marks),
    passMarks: r.pass_marks !== null ? Number(r.pass_marks) : null,
    displayOrder: Number(r.display_order),
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const studentMarks: StudentMark[] = (marksRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    studentId: r.student_id,
    subjectId: r.subject_id,
    obtainedMarks: r.obtained_marks !== null ? Number(r.obtained_marks) : null,
    isAbsent: Boolean(r.is_absent),
    remarks: r.remarks || undefined,
    updatedAt: r.updated_at,
  }));

  const feeAccounts: FeeAccount[] = (feeAccountsRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    studentId: r.student_id,
    totalApplicableFee: Number(r.total_applicable_fee),
    notes: r.notes || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const feePayments: FeePayment[] = (feePaymentsRes.data ?? []).map((r) => ({
    id: r.id,
    feeAccountId: r.fee_account_id,
    sessionId: r.session_id,
    studentId: r.student_id,
    receiptNumber: r.receipt_number,
    amount: Number(r.amount),
    paymentDate: r.payment_date,
    paymentMethod: r.payment_method,
    entryType: r.entry_type,
    correctsPaymentId: r.corrects_payment_id,
    notes: r.notes || undefined,
    createdAt: r.created_at,
  }));

  const feeWaivers: FeeWaiver[] = (feeWaiversRes.data ?? []).map((r) => ({
    id: r.id,
    feeAccountId: r.fee_account_id,
    sessionId: r.session_id,
    studentId: r.student_id,
    amount: Number(r.amount),
    reason: r.reason,
    approvedDate: r.approved_date,
    status: r.status,
    notes: r.notes || undefined,
    createdAt: r.created_at,
  }));

  const auditLogs: AuditLog[] = (auditRes.data ?? []).map((r) => ({
    id: r.id,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    details: r.details || undefined,
    createdAt: r.created_at,
  }));

  return {
    ok: true,
    data: {
      settings,
      sessions,
      classes,
      students,
      attendancePeriods,
      holidays,
      attendanceRecords,
      examinationGroups,
      subjects,
      studentMarks,
      feeAccounts,
      feePayments,
      feeWaivers,
      auditLogs,
    },
  };
}

/**
 * Helper to insert an immutable audit log entry in Supabase.
 */
export async function insertAuditLogSupabase(
  action: string,
  entityType: string,
  entityId?: string | null,
  details?: Record<string, unknown>,
  clientOverride?: SupabaseClient
): Promise<void> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return;
  await client.from('audit_logs').insert({
    action,
    entity_type: entityType,
    entity_id: entityId ?? null,
    details: details ?? null,
  });
}

export interface MigrationPreview {
  sourceCounts: {
    sessions: number;
    classes: number;
    students: number;
    photos: number;
    attendancePeriods: number;
    holidays: number;
    attendanceRecords: number;
    subjects: number;
    studentMarks: number;
    feeAccounts: number;
    feePayments: number;
    feeWaivers: number;
  };
  duplicateStudentCodes: string[];
  duplicateClassCodes: string[];
  duplicateSessionNames: string[];
}

/**
 * Analyzes local browser data against existing cloud records to preview counts
 * and flag potential duplicates BEFORE any migration write occurs.
 */
export function buildLocalToCloudPreview(
  localDb: PortalDatabase,
  existingCloud: {
    sessionNames: string[];
    classCodes: string[];
    studentCodes: string[];
  }
): MigrationPreview {
  const cloudSessions = new Set(existingCloud.sessionNames.map((n) => n.toLowerCase()));
  const cloudClasses = new Set(existingCloud.classCodes.map((c) => c.toUpperCase()));
  const cloudStudents = new Set(existingCloud.studentCodes.map((c) => c.toUpperCase()));

  return {
    sourceCounts: {
      sessions: localDb.sessions.length,
      classes: localDb.classes.length,
      students: localDb.students.length,
      photos: localDb.students.filter((s: Student) => Boolean(s.photoDataUrl)).length,
      attendancePeriods: localDb.attendancePeriods.length,
      holidays: localDb.holidays.length,
      attendanceRecords: localDb.attendanceRecords.length,
      subjects: localDb.subjects.length,
      studentMarks: localDb.studentMarks.length,
      feeAccounts: localDb.feeAccounts.length,
      feePayments: localDb.feePayments.length,
      feeWaivers: localDb.feeWaivers.length,
    },
    duplicateSessionNames: localDb.sessions
      .filter((s) => cloudSessions.has(s.name.toLowerCase()))
      .map((s) => s.name),
    duplicateClassCodes: localDb.classes
      .filter((c) => cloudClasses.has(c.code.toUpperCase()))
      .map((c) => c.code),
    duplicateStudentCodes: localDb.students
      .filter((s) => cloudStudents.has(s.studentCode.toUpperCase()))
      .map((s) => s.studentCode),
  };
}
