import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient, isValidUuid } from '@/lib/supabase';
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
  Maktab,
  MaktabClass,
  PortalDatabase,
  SavedExamFieldTemplate,
  SavedExamResultRecord,
  Student,
  StudentClassHistory,
  StudentMark,
  Subject,
  TransferType,
  UserRole,
} from '@/types/database';
import { splitQuranMarksIntoBuckets } from '@/lib/examEntry';
import { formatExamBasisLabel, normalizeExamBasis, type ExamStatus, type ExamType } from '@/lib/maktabModel';
import { UMBRELLA_NAME, createInitialDatabase } from '@/lib/seedData';

export const STUDENT_PHOTOS_BUCKET = 'student-photos';
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB (matches storage bucket limit)
const AUTHORIZED_ROLES = new Set<UserRole>(['super_admin', 'maktab_admin', 'admin', 'staff', 'teacher', 'accountant']);

export interface StaffProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  status?: 'pending' | 'active' | 'suspended';
  is_active: boolean;
  maktab_id?: string | null;
  requested_maktab_name?: string | null;
  requested_maktab_id?: string | null;
}

export interface SignupMaktabOption {
  id: string;
  name: string;
  slug: string;
}

/**
 * Pure helper evaluating whether a profile row is allowed past AuthGate.
 * Strictly blocks `pending`, `suspended`, inactive, missing, or unknown-role profiles.
 */
export function evaluateProfileAccess(profile: StaffProfile | null): {
  decision: 'allow' | 'pending' | 'suspended' | 'deny';
  reason?: string;
} {
  if (!profile) {
    return { decision: 'deny', reason: 'No staff profile exists for this account.' };
  }
  if (profile.status === 'pending') {
    return {
      decision: 'pending',
      reason: 'Your account and Maktab request are awaiting Ihya-ul-Makatib Khrew Super Admin approval.',
    };
  }
  if (profile.status === 'suspended') {
    return {
      decision: 'suspended',
      reason: 'Your account has been suspended by the Super Admin.',
    };
  }
  if (!profile.is_active) {
    return { decision: 'deny', reason: 'This staff profile has been deactivated.' };
  }
  if (!AUTHORIZED_ROLES.has(profile.role as UserRole)) {
    return { decision: 'deny', reason: `Unauthorized role: "${profile.role}".` };
  }
  return { decision: 'allow' };
}

/**
 * Safe anon-callable RPC listing ONLY active Maktab IDs, names & slugs for the Sign-Up dropdown.
 */
export async function listActiveMaktabsForSignup(
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; maktabs: SignupMaktabOption[]; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, maktabs: [], error: 'Supabase is not configured.' };
  const { data, error } = await client.rpc('list_active_maktabs_for_signup');
  if (error) return { ok: false, maktabs: [], error: error.message };
  return { ok: true, maktabs: (data ?? []) as SignupMaktabOption[] };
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
): Promise<{ authorized: boolean; decision?: 'allow' | 'pending' | 'suspended' | 'deny'; profile?: StaffProfile; error?: string }> {
  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, email, role, status, is_active, maktab_id, requested_maktab_name, requested_maktab_id')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return { authorized: false, decision: 'deny', error: `Could not verify staff profile: ${error.message}` };
  }
  const profile = (data as StaffProfile | null) ?? null;
  const check = evaluateProfileAccess(profile);
  if (check.decision !== 'allow' || !profile) {
    return { authorized: false, decision: check.decision, profile: profile ?? undefined, error: check.reason };
  }
  return { authorized: true, decision: 'allow', profile };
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
 * Uploads a student photo to the PRIVATE `student-photos` bucket using
 * folder isolation `{maktabId}/{studentId}/profile-<ts>.<ext>` matching RLS.
 * Never generates a public URL — callers must request a short-lived signed URL.
 */
export async function uploadStudentPhotoToSupabase(
  studentId: string,
  file: File,
  clientOverride?: SupabaseClient,
  maktabId?: string
): Promise<{ ok: boolean; storagePath?: string; error?: string }> {
  const validationError = validatePhotoFile(file);
  if (validationError) return { ok: false, error: validationError };

  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const prefix = maktabId ? `${maktabId}/${studentId}` : `students/${studentId}`;
  const storagePath = `${prefix}/profile-${Date.now()}.${ext}`;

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
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; data?: PortalDatabase; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const fallback = createInitialDatabase();

  // Always load real maktabs rows from Postgres so UI uses real UUIDs (never seed slugs).
  const maktabsRes = await client.from('maktabs').select('*').order('name', { ascending: true });
  const maktabs: Maktab[] = maktabsRes.error
    ? []
    : (maktabsRes.data ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        area: r.area || 'Khrew',
        headName: r.head_name || null,
        contactPhone: r.contact_phone || null,
        status: r.status,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));

  // Resolve non-UUID slug safely before sending .eq('maktab_id', ...) to PostgREST.
  let resolvedMaktabId: string | null = maktabId ?? null;
  if (resolvedMaktabId && !isValidUuid(resolvedMaktabId)) {
    const normalized = resolvedMaktabId.trim().toLowerCase();
    const matched = maktabs.find(
      (m) => m.slug.toLowerCase() === normalized || `maktab-${m.slug.toLowerCase()}` === normalized
    );
    if (matched && isValidUuid(matched.id)) {
      resolvedMaktabId = matched.id;
    } else {
      return {
        ok: false,
        error: `Invalid Maktab ID "${resolvedMaktabId}" (expected a UUID). Select a Maktab loaded from Supabase.`,
      };
    }
  }

  const selectScoped = (table: string) =>
    resolvedMaktabId
      ? client.from(table).select('*').eq('maktab_id', resolvedMaktabId)
      : client.from(table).select('*');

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
    examsRes,
    examResultsRes,
    examTemplatesRes,
    classHistoryRes,
    auditRes,
  ] = await Promise.all([
    selectScoped('application_settings').order('updated_at', { ascending: false }).limit(1),
    selectScoped('academic_sessions').order('start_date', { ascending: false }),
    selectScoped('classes').order('display_order', { ascending: true }),
    selectScoped('students').order('roll_number', { ascending: true }),
    client.from('student_photos').select('*').eq('is_current', true),
    selectScoped('attendance_periods').order('display_order', { ascending: true }),
    selectScoped('holidays').order('holiday_date', { ascending: true }),
    selectScoped('attendance_records'),
    selectScoped('examination_groups').order('display_order', { ascending: true }),
    selectScoped('subjects').order('display_order', { ascending: true }),
    selectScoped('student_marks'),
    selectScoped('fee_accounts'),
    selectScoped('fee_payments').order('created_at', { ascending: false }),
    selectScoped('fee_waivers').order('created_at', { ascending: false }),
    selectScoped('exams'),
    selectScoped('exam_results').order('updated_at', { ascending: false }),
    selectScoped('exam_field_templates').eq('scope_key', 'default').order('updated_at', { ascending: false }).limit(1),
    selectScoped('student_class_history')
      .order('transfer_date', { ascending: false })
      .order('created_at', { ascending: false }),
    selectScoped('audit_logs').order('created_at', { ascending: false }).limit(200),
  ]);

  const isOptionalMissingTable = (err: { code?: string; message?: string } | null | undefined) =>
    Boolean(
      err &&
        (err.code === '42P01' ||
          err.code === 'PGRST205' ||
          err.message?.includes('does not exist') ||
          err.message?.includes('Could not find the table'))
    );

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
    (isOptionalMissingTable(examsRes.error) ? null : examsRes.error) ||
    (isOptionalMissingTable(examResultsRes.error) ? null : examResultsRes.error) ||
    (isOptionalMissingTable(examTemplatesRes.error) ? null : examTemplatesRes.error) ||
    (isOptionalMissingTable(classHistoryRes.error) ? null : classHistoryRes.error) ||
    auditRes.error;

  if (firstErr) {
    return { ok: false, error: `Supabase load failed: ${firstErr.message}` };
  }

  const sRow = settingsRes.data?.[0];
  const matchedMaktab = resolvedMaktabId
    ? maktabs.find((m) => m.id === resolvedMaktabId) ?? null
    : null;
  const scopedOrganizationName = resolvedMaktabId
    ? (sRow?.organization_name || matchedMaktab?.name || UMBRELLA_NAME)
    : UMBRELLA_NAME;
  const settings: ApplicationSettings = sRow
    ? {
        id: sRow.id,
        organizationName: scopedOrganizationName,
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
    : {
        ...fallback.settings,
        organizationName: scopedOrganizationName,
      };

  const photoPathMap = new Map<string, string>();
  (photosRes.data ?? []).forEach((p: { student_id: string; storage_path: string }) => {
    photoPathMap.set(p.student_id, p.storage_path);
  });

  const sessions: AcademicSession[] = (sessionsRes.data ?? []).map((r) => ({
    id: r.id,
    maktabId: r.maktab_id ?? null,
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
    maktabId: r.maktab_id ?? null,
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
        maktabId: r.maktab_id ?? null,
        studentCode: r.student_code,
        rollNumber: r.roll_number,
        fullName: r.full_name,
        fatherName: r.father_name,
        classId: r.class_id,
        sessionId: r.session_id ?? null,
        admissionDate: r.admission_date,
        quranProgress: r.quran_progress || '',
        contactPhone: r.contact_phone || undefined,
        guardianAddress: r.guardian_address || undefined,
        notes: r.notes || undefined,
        suspensionReason: r.suspension_reason ?? null,
        status: r.status,
        photoStoragePath: storagePath,
        photoDataUrl: signedUrl,
        feePaymentMode:
          r.fee_payment_mode === 'auto' ? 'auto' : r.auto_deduct_fee ? 'auto' : 'monthly',
        monthlyFeeAmount:
          r.monthly_fee_amount !== null && r.monthly_fee_amount !== undefined
            ? Number(r.monthly_fee_amount)
            : null,
        autoStartMonth: r.auto_start_month ?? null,
        autoDeductDay:
          r.auto_deduct_day !== null && r.auto_deduct_day !== undefined
            ? Number(r.auto_deduct_day)
            : 1,
        feePendingFromDate: r.fee_pending_from_date ?? null,
        feePendingTillDate: r.fee_pending_till_date ?? null,
        legacyArrearsAmount:
          r.legacy_arrears_amount !== null && r.legacy_arrears_amount !== undefined
            ? Number(r.legacy_arrears_amount)
            : 0,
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
    sessionId: r.session_id ?? null,
    studentId: r.student_id,
    totalApplicableFee: Number(r.total_applicable_fee),
    notes: r.notes || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const feePayments: FeePayment[] = (feePaymentsRes.data ?? []).map((r) => ({
    id: r.id,
    feeAccountId: r.fee_account_id,
    sessionId: r.session_id ?? null,
    studentId: r.student_id,
    receiptNumber: r.receipt_number,
    amount: Number(r.amount),
    paymentDate: r.payment_date,
    paymentMethod: r.payment_method,
    entryType: r.entry_type,
    entrySource: (r.entry_source === 'auto_deduct' ? 'auto_deduct' : 'manual') as 'manual' | 'auto_deduct',
    feeMonth: r.fee_month ?? null,
    coveredFromDate: r.covered_from_date ?? null,
    coveredTillDate: r.covered_till_date ?? null,
    correctsPaymentId: r.corrects_payment_id,
    notes: r.notes || undefined,
    createdAt: r.created_at,
  }));

  const feeWaivers: FeeWaiver[] = (feeWaiversRes.data ?? []).map((r) => ({
    id: r.id,
    feeAccountId: r.fee_account_id,
    sessionId: r.session_id ?? null,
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

  const examsById = new Map<string, Record<string, unknown>>();
  (examsRes.data ?? []).forEach((ex: Record<string, unknown>) => {
    if (typeof ex.id === 'string') examsById.set(ex.id, ex);
  });

  const examResults: SavedExamResultRecord[] = (examResultsRes.data ?? []).map(
    (r: Record<string, unknown>) => {
      const parent = typeof r.exam_id === 'string' ? examsById.get(r.exam_id) : undefined;
      const qAdayegi = Number(r.quran_adayegi ?? 0);
      const qRawanee = Number(r.quran_rawanee ?? 0);
      const qLehja = Number(r.quran_lehja ?? 0);
      const qMax = Number(r.quran_max_total ?? 100) || 100;
      const dMax = Number(r.deeniyaat_max_total ?? 100) || 100;
      const aMax = Number(r.attendance_max_total ?? 100) || 100;
      const qObtained = Number(
        r.custom_quran_total ?? r.quran_total ?? Math.round((qAdayegi + qRawanee + qLehja) * 100) / 100
      );
      const dObtained = Number(r.custom_deeniyaat_total ?? r.deeniyaat_marks ?? 0);
      const grandMax = Number(r.overall_max_total ?? qMax + dMax + aMax) || 300;
      const hasUncappedGrand =
        r.custom_grand_total !== null && r.custom_grand_total !== undefined;
      const grandObtained = Number(
        r.custom_grand_total ??
          r.grand_total ??
          Math.round((qObtained + dObtained + Number(r.attendance_marks ?? 0)) * 100) / 100
      );
      const aObtained =
        aMax !== 100 && hasUncappedGrand
          ? Math.max(0, Math.round((grandObtained - qObtained - dObtained) * 100) / 100)
          : Math.round((Number(r.attendance_marks ?? 0) + Number.EPSILON) * 100) / 100;
      const percentage =
        grandMax > 0 ? Math.round((grandObtained / grandMax) * 10000) / 100 : 0;

      const rawSnapshot = Array.isArray(r.field_schema_snapshot)
        ? (r.field_schema_snapshot as SavedExamResultRecord['fieldSchemaSnapshot'][])
        : null;
      const rawCustomScores =
        r.custom_scores && typeof r.custom_scores === 'object' && !Array.isArray(r.custom_scores)
          ? (r.custom_scores as Record<string, number>)
          : undefined;

      return {
        id: String(r.id),
        sessionId: r.session_id ? String(r.session_id) : null,
        classId: String(r.class_id),
        studentId: String(r.student_id),
        examType: ((parent?.exam_type as ExamType) || 'monthly'),
        examDate: String(
          r.exam_date ||
            parent?.exam_date ||
            (typeof r.updated_at === 'string' ? r.updated_at.slice(0, 10) : new Date().toISOString().slice(0, 10))
        ),
        examStatus: ((r.exam_status as ExamStatus) ||
          (parent?.exam_status as ExamStatus) ||
          (parent?.is_published ? 'published' : 'draft')),
        periodFromDate: (r.period_from_date as string | null | undefined) ?? null,
        periodTillDate: (r.period_till_date as string | null | undefined) ?? null,
        quranAdayegi: qAdayegi,
        quranRawanee: qRawanee,
        quranLehja: qLehja,
        quranObtained: qObtained,
        quranMax: qMax,
        deeniyaatObtained: dObtained,
        deeniyaatMax: dMax,
        attendanceObtained: aObtained,
        attendanceMax: aMax,
        attendancePresentDays:
          r.attendance_present_days !== null && r.attendance_present_days !== undefined
            ? Math.round((Number(r.attendance_present_days) + Number.EPSILON) * 100) / 100
            : null,
        attendanceWorkingDays:
          r.attendance_working_days !== null && r.attendance_working_days !== undefined
            ? Math.round((Number(r.attendance_working_days) + Number.EPSILON) * 100) / 100
            : null,
        attendanceSundaysCount:
          r.attendance_sundays_count !== null && r.attendance_sundays_count !== undefined
            ? Number(r.attendance_sundays_count)
            : null,
        attendanceMonths: Array.isArray(r.attendance_months_breakdown)
          ? (r.attendance_months_breakdown as SavedExamResultRecord['attendanceMonths'])
          : [],
        grandObtained,
        grandMax,
        percentage,
        quranSyllabusCovered: String(r.quran_syllabus_covered ?? ''),
        deeniyaatSyllabusCovered: String(r.deeniyaat_syllabus_covered ?? ''),
        remarks: r.remarks ? String(r.remarks) : '',
        subjectRemarks:
          r.subject_remarks && typeof r.subject_remarks === 'object' && !Array.isArray(r.subject_remarks)
            ? (r.subject_remarks as Record<string, string>)
            : {},
        customScoresByFieldId: rawCustomScores,
        fieldSchemaSnapshot: rawSnapshot?.[0],
        classNameSnapshot: r.class_name_snapshot ? String(r.class_name_snapshot) : undefined,
        updatedAt: String(r.updated_at || new Date().toISOString()),
      };
    }
  );

  const classHistory: StudentClassHistory[] = (classHistoryRes.data ?? []).map(
    (r: Record<string, unknown>) => {
      const rawSummary =
        r.marks_summary && typeof r.marks_summary === 'object' && !Array.isArray(r.marks_summary)
          ? (r.marks_summary as Record<string, unknown>)
          : null;
      return {
        id: String(r.id),
        maktabId: (r.maktab_id as string | null | undefined) ?? null,
        studentId: String(r.student_id),
        fromClassId: String(r.from_class_id),
        fromClassName: String(r.from_class_name || ''),
        toClassId: String(r.to_class_id),
        toClassName: String(r.to_class_name || ''),
        sessionId: r.session_id ? String(r.session_id) : null,
        sessionName: String(r.session_name || ''),
        toSessionId: (r.to_session_id as string | null | undefined) ?? null,
        toSessionName: (r.to_session_name as string | null | undefined) ?? null,
        previousRollNumber: String(r.previous_roll_number || ''),
        newRollNumber: (r.new_roll_number as string | null | undefined) ?? null,
        transferDate: String(r.transfer_date || ''),
        transferType: (r.transfer_type === 'demoted' ? 'demoted' : 'promoted') as TransferType,
        reason: (r.reason as string | null | undefined) ?? null,
        marksSummary: rawSummary
          ? {
              examCount: Number(rawSummary.examCount ?? 0) || 0,
              combinedObtained: Number(rawSummary.combinedObtained ?? 0) || 0,
              combinedMax: Number(rawSummary.combinedMax ?? 0) || 0,
              combinedPercentage: Number(rawSummary.combinedPercentage ?? 0) || 0,
            }
          : undefined,
        createdAt: String(r.created_at || new Date().toISOString()),
      };
    }
  );

  const tplRow = (examTemplatesRes.data ?? [])[0] as Record<string, unknown> | undefined;
  const examFieldTemplate: SavedExamFieldTemplate | undefined = tplRow
    ? {
        firstAssessmentLabel:
          typeof tplRow.first_assessment_label === 'string' &&
          tplRow.first_assessment_label.trim()
            ? tplRow.first_assessment_label.trim()
            : undefined,
        firstAssessmentTotalLabel:
          typeof tplRow.first_assessment_total_label === 'string' &&
          tplRow.first_assessment_total_label.trim()
            ? tplRow.first_assessment_total_label.trim()
            : undefined,
        secondAssessmentLabel:
          typeof tplRow.second_assessment_label === 'string' &&
          tplRow.second_assessment_label.trim()
            ? tplRow.second_assessment_label.trim()
            : undefined,
        quranFields: Array.isArray(tplRow.quran_fields)
          ? (tplRow.quran_fields as SavedExamFieldTemplate['quranFields'])
          : [],
        deeniyaatFields: Array.isArray(tplRow.deeniyaat_fields)
          ? (tplRow.deeniyaat_fields as SavedExamFieldTemplate['deeniyaatFields'])
          : [],
        attendanceLabel: String(tplRow.attendance_label || 'Attendance'),
        attendanceMaxMarks: Number(tplRow.attendance_max_marks || 100),
        updatedAt: String(tplRow.updated_at || new Date().toISOString()),
      }
    : undefined;

  return {
    ok: true,
    data: {
      maktabs: maktabs.length > 0 ? maktabs : undefined,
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
      examResults,
      classHistory,
      ...(examFieldTemplate &&
      examFieldTemplate.quranFields.length > 0 &&
      examFieldTemplate.deeniyaatFields.length > 0
        ? { examFieldTemplate }
        : {}),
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
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    action,
    entity_type: entityType,
    entity_id: entityId ?? null,
    details: details ?? null,
  };
  const cleanMaktabId = maktabId?.trim() || null;
  if (cleanMaktabId && isValidUuid(cleanMaktabId)) {
    payload.maktab_id = cleanMaktabId;
  }
  const { error } = await client.from('audit_logs').insert(payload);
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Converts a base64 image data URL into a File object for Storage upload/restore.
 */
export function dataUrlToFile(dataUrl: string, filenameBase: string): File | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1];
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], `${filenameBase}.${ext}`, { type: mimeType });
}

// -----------------------------------------------------------------------------
// TYPED WRITE MUTATIONS (strictly mapped to 001/002/003 PostgreSQL schema)
// Note: fee_payments is strictly APPEND-ONLY — no update/delete helpers exist.
// -----------------------------------------------------------------------------

export async function saveSettingsSupabase(
  settings: ApplicationSettings,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    organization_name: settings.organizationName,
    app_name: settings.appName,
    logo_url: settings.logoUrl ?? null,
    address: settings.address || null,
    contact_phone: settings.contactPhone || null,
    contact_email: settings.contactEmail || null,
    timezone: settings.timezone,
    default_exam_max_marks: settings.defaultExamMaxMarks,
    default_attendance_max_marks: settings.defaultAttendanceMaxMarks,
    default_passing_percentage: settings.defaultPassingPercentage,
    default_weekly_off_days: settings.defaultWeeklyOffDays,
    ranking_tie_strategy: settings.rankingTieStrategy,
    ranking_basis: settings.rankingBasis,
    grade_boundaries: settings.gradeBoundaries,
    last_backup_at: settings.lastBackupAt ?? null,
  };
  // Only include `id` when it is a valid UUID (never send seed string like 'settings-default' -> HTTP 400).
  if (isValidUuid(settings.id)) {
    payload.id = settings.id;
  }
  let onConflict: string | undefined;
  if (maktabId !== undefined) {
    const clean = maktabId?.trim() || null;
    if (!clean || !isValidUuid(clean)) {
      return { ok: false, error: 'A valid Maktab must be selected before saving settings.' };
    }
    payload.maktab_id = clean;
    onConflict = 'maktab_id';
  }
  const { error } = await client
    .from('application_settings')
    .upsert(payload, onConflict ? { onConflict } : undefined);
  return error ? { ok: false, error: formatPostgresConflictError(error, { entity: 'generic' }) } : { ok: true };
}

export type ConflictErrorEntity = 'student' | 'class' | 'session' | 'exam' | 'fee' | 'generic';

export function formatPostgresConflictError(
  error: {
    code?: string;
    message?: string;
    details?: string;
  },
  context?: { entity?: ConflictErrorEntity }
): string {
  const msg = error.message || 'Database error';
  const details = error.details || '';
  const combined = `${msg} ${details}`.toLowerCase();
  const entity: ConflictErrorEntity = context?.entity ?? 'generic';

  if (error.code === '23505' || combined.includes('duplicate key') || combined.includes('409')) {
    if (combined.includes('student_code')) {
      return 'Student ID/code already exists. Please retry enrolling to generate a unique code.';
    }
    if (
      combined.includes('roll_number') ||
      combined.includes('uq_student_roll_class_session') ||
      combined.includes('idx_students_active_roll_unique')
    ) {
      return 'That roll number is already assigned to another active student in this class and session. Apply the active-only roll index migration in Supabase SQL Editor if an archived student holds that roll number.';
    }
    if (combined.includes('academic_sessions') || combined.includes('name')) {
      return 'A record with this name already exists in the selected Maktab.';
    }
    return `Duplicate record conflict: ${msg}`;
  }
  if (error.code === '23503' || combined.includes('foreign key')) {
    const isDeleteOrUpdateChildRef =
      combined.includes('still referenced from table') ||
      combined.includes('update or delete on table');

    if (
      isDeleteOrUpdateChildRef &&
      (entity === 'student' ||
        combined.includes('update or delete on table "students"') ||
        (combined.includes('on table "students"') && combined.includes('fee_accounts_student_id_fkey')))
    ) {
      return 'Cannot permanently delete this student because linked exam, attendance, fee, or class-history records still reference them. Archive the student instead to preserve records.';
    }
    if (entity === 'student' && !combined.includes('insert or update')) {
      return 'Cannot permanently delete this student because linked exam, attendance, fee, or class-history records still reference them. Archive the student instead to preserve records.';
    }
    if (
      isDeleteOrUpdateChildRef &&
      (entity === 'class' || combined.includes('update or delete on table "classes"'))
    ) {
      return 'Cannot delete class because linked students, exams, or history records still reference it. Reassign students or archive the class instead.';
    }
    if (
      isDeleteOrUpdateChildRef &&
      (entity === 'session' || combined.includes('update or delete on table "academic_sessions"'))
    ) {
      return 'Cannot delete this academic session because linked student, exam, fee, or attendance records still reference it. Archive the session or detach its students instead.';
    }
    if (isDeleteOrUpdateChildRef && entity === 'exam') {
      return 'Cannot permanently delete this exam record because dependent entries still reference it.';
    }
    if (isDeleteOrUpdateChildRef && entity === 'fee') {
      return 'Cannot permanently delete this fee record because linked ledger entries still reference it.';
    }
    if (combined.includes('session_id')) {
      return 'Selected academic session does not exist in Supabase yet. Save/create the session first.';
    }
    if (combined.includes('class_id')) {
      return 'Selected class does not exist in Supabase yet. Save/create the class first.';
    }
    if (combined.includes('maktab_id')) {
      return 'Selected Maktab does not exist in Supabase.';
    }
    if (entity === 'class') {
      return 'Cannot delete class because linked students, exams, or history records still reference it. Reassign students or archive the class instead.';
    }
    if (entity === 'session') {
      return 'Cannot delete this academic session because linked student, exam, fee, or attendance records still reference it. Archive the session or detach its students instead.';
    }
    return `Cannot complete operation because linked records still reference this item: ${msg}`;
  }
  return msg;
}

export async function upsertSessionSupabase(
  session: AcademicSession,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = (session.maktabId || maktabId || '').trim() || null;
  if (maktabId !== undefined && (!cleanMaktab || !isValidUuid(cleanMaktab))) {
    return { ok: false, error: 'A valid Maktab must be selected before saving an academic session.' };
  }

  // Prefer atomic RPC (migration 016) so changing is_current never hits 23505
  if (cleanMaktab && isValidUuid(cleanMaktab) && typeof client.rpc === 'function') {
    const { error: rpcErr } = await client.rpc('save_academic_session', {
      p_id: session.id,
      p_maktab_id: cleanMaktab,
      p_name: session.name.trim(),
      p_start_date: session.startDate,
      p_end_date: session.endDate,
      p_exam_max_marks: session.examMaxMarks,
      p_attendance_max_marks: session.attendanceMaxMarks,
      p_passing_percentage: session.passingPercentage,
      p_default_annual_fee: session.defaultAnnualFee,
      p_status: session.status,
      p_is_current: Boolean(session.isCurrent),
    });
    if (!rpcErr) return { ok: true };
    if (
      rpcErr.code !== '42883' &&
      rpcErr.code !== 'PGRST202' &&
      !/save_academic_session/i.test(rpcErr.message)
    ) {
      return { ok: false, error: formatPostgresConflictError(rpcErr, { entity: 'session' }) };
    }
  }

  // Fallback for pre-016 DB or mock client: clear existing active session in this Maktab first
  const sessTable = client.from('academic_sessions');
  if (
    session.isCurrent &&
    cleanMaktab &&
    isValidUuid(cleanMaktab) &&
    typeof sessTable?.update === 'function'
  ) {
    type ChainResult = { error?: { message?: string; code?: string } | null };
    type ClearChain = {
      eq?: (col: string, val: unknown) => ClearChain & PromiseLike<ChainResult>;
      neq?: (col: string, val: unknown) => PromiseLike<ChainResult>;
    };
    const firstStep = (sessTable.update({ is_current: false }) as unknown as ClearChain).eq?.(
      'maktab_id',
      cleanMaktab
    );
    if (firstStep && typeof firstStep.eq === 'function') {
      const secondStep = firstStep.eq('is_current', true);
      const res =
        secondStep && typeof secondStep.neq === 'function'
          ? await secondStep.neq('id', session.id)
          : await secondStep;
      if (res?.error) {
        return {
          ok: false,
          error: formatPostgresConflictError(
            {
              message: res.error.message || 'Could not switch active session.',
              code: res.error.code,
            },
            { entity: 'session' }
          ),
        };
      }
    }
  }

  const payload: Record<string, unknown> = {
    id: session.id,
    name: session.name.trim(),
    start_date: session.startDate,
    end_date: session.endDate,
    exam_start_date: session.examStartDate ?? null,
    exam_end_date: session.examEndDate ?? null,
    attendance_start_date: session.attendanceStartDate ?? null,
    attendance_end_date: session.attendanceEndDate ?? null,
    exam_max_marks: session.examMaxMarks,
    attendance_max_marks: session.attendanceMaxMarks,
    passing_percentage: session.passingPercentage,
    default_annual_fee: session.defaultAnnualFee,
    status: session.status,
    is_current: session.isCurrent,
    results_published: session.resultsPublished,
  };
  if (cleanMaktab) payload.maktab_id = cleanMaktab;
  const { error } = await client.from('academic_sessions').upsert(payload);
  return error ? { ok: false, error: formatPostgresConflictError(error, { entity: 'session' }) } : { ok: true };
}

export async function setActiveAcademicSessionSupabase(
  maktabId: string,
  sessionId: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = maktabId.trim();
  if (!isValidUuid(cleanMaktab)) {
    return { ok: false, error: 'A valid Maktab UUID is required to activate an academic session.' };
  }

  if (typeof client.rpc === 'function') {
    const { error: rpcErr } = await client.rpc('set_active_academic_session', {
      p_maktab_id: cleanMaktab,
      p_session_id: sessionId,
    });
    if (!rpcErr) return { ok: true };
    if (
      rpcErr.code !== '42883' &&
      rpcErr.code !== 'PGRST202' &&
      !/set_active_academic_session/i.test(rpcErr.message)
    ) {
      return { ok: false, error: formatPostgresConflictError(rpcErr, { entity: 'session' }) };
    }
  }

  const { error: clearErr } = await client
    .from('academic_sessions')
    .update({ is_current: false })
    .eq('maktab_id', cleanMaktab)
    .eq('is_current', true)
    .neq('id', sessionId);
  if (clearErr) return { ok: false, error: formatPostgresConflictError(clearErr, { entity: 'session' }) };

  const { error: actErr } = await client
    .from('academic_sessions')
    .update({ is_current: true, status: 'active' })
    .eq('id', sessionId)
    .eq('maktab_id', cleanMaktab);
  return actErr ? { ok: false, error: formatPostgresConflictError(actErr, { entity: 'session' }) } : { ok: true };
}

export async function deleteAcademicSessionSupabase(
  sessionId: string,
  maktabId: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = maktabId.trim();
  if (!isValidUuid(cleanMaktab)) {
    return { ok: false, error: 'A valid Maktab UUID is required to delete an academic session.' };
  }
  const { data, error } = await client
    .from('academic_sessions')
    .delete()
    .eq('id', sessionId)
    .eq('maktab_id', cleanMaktab)
    .select('id');
  if (error) return { ok: false, error: formatPostgresConflictError(error, { entity: 'session' }) };
  if (!data || data.length === 0) {
    return {
      ok: false,
      error:
        'Academic session could not be deleted (0 rows affected). Delete permission is not enabled in the database yet or session is already removed.',
    };
  }
  return { ok: true };
}

export async function deleteAcademicSessionWithDetachSupabase(
  sessionId: string,
  maktabId: string,
  targetSessionId?: string | null,
  clientOverride?: SupabaseClient
): Promise<{
  ok: boolean;
  detachedStudentsCount?: number;
  nextActiveSessionId?: string | null;
  error?: string;
}> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = maktabId.trim();
  if (!isValidUuid(cleanMaktab)) {
    return { ok: false, error: 'A valid Maktab UUID is required to delete an academic session.' };
  }
  const cleanTarget = targetSessionId?.trim() || null;

  if (typeof client.rpc === 'function') {
    const { data, error } = await client.rpc('delete_academic_session_with_detach', {
      p_maktab_id: cleanMaktab,
      p_session_id: sessionId,
      p_target_session_id: cleanTarget,
    });
    if (!error) {
      const payload = (data ?? {}) as {
        detachedStudentsCount?: number;
        nextActiveSessionId?: string | null;
      };
      return {
        ok: true,
        detachedStudentsCount: Number(payload.detachedStudentsCount ?? 0),
        nextActiveSessionId: payload.nextActiveSessionId ?? null,
      };
    }
    if (
      error.code !== '42883' &&
      error.code !== 'PGRST202' &&
      !/delete_academic_session_with_detach/i.test(error.message)
    ) {
      return { ok: false, error: formatPostgresConflictError(error, { entity: 'session' }) };
    }
  }

  // Fallback for pre-017/mock clients: detach/move students first, then strictly enforce .select('id') delete
  const stTable = client.from('students');
  if (typeof stTable?.update === 'function') {
    const { error: moveErr } = await stTable
      .update({ session_id: cleanTarget })
      .eq('maktab_id', cleanMaktab)
      .eq('session_id', sessionId);
    if (moveErr) return { ok: false, error: formatPostgresConflictError(moveErr, { entity: 'session' }) };
  }

  const delRes = await deleteAcademicSessionSupabase(sessionId, cleanMaktab, client);
  if (!delRes.ok) return { ok: false, error: delRes.error };
  return { ok: true, detachedStudentsCount: 0, nextActiveSessionId: null };
}

export async function assignStudentsSessionSupabase(
  studentIds: readonly string[],
  maktabId: string,
  targetSessionId: string | null,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; updatedCount?: number; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = maktabId.trim();
  if (!isValidUuid(cleanMaktab)) {
    return { ok: false, error: 'A valid Maktab UUID is required before reassigning student sessions.' };
  }
  if (studentIds.length === 0) return { ok: true, updatedCount: 0 };
  const cleanTarget = targetSessionId?.trim() || null;
  if (cleanTarget && !isValidUuid(cleanTarget)) {
    return { ok: false, error: 'Selected academic session ID is invalid.' };
  }

  const { data, error } = await client
    .from('students')
    .update({ session_id: cleanTarget })
    .in('id', [...studentIds])
    .eq('maktab_id', cleanMaktab)
    .select('id');

  if (error) return { ok: false, error: formatPostgresConflictError(error, { entity: 'student' }) };
  return { ok: true, updatedCount: data?.length ?? studentIds.length };
}

export async function upsertClassSupabase(
  cls: MaktabClass,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const resolvedMaktabId = maktabId?.trim() || null;
  if (!resolvedMaktabId || !isValidUuid(resolvedMaktabId)) {
    return {
      ok: false,
      error: 'A valid Maktab must be selected before creating or updating a class.',
    };
  }
  const { error } = await client.from('classes').upsert({
    id: cls.id,
    maktab_id: resolvedMaktabId,
    name: cls.name,
    code: cls.code,
    description: cls.description || null,
    default_fee: cls.defaultFee,
    display_order: cls.displayOrder,
    is_archived: cls.isArchived,
  });
  return error ? { ok: false, error: formatPostgresConflictError(error, { entity: 'class' }) } : { ok: true };
}

export async function deleteClassSupabase(
  classId: string,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  let query = client.from('classes').delete().eq('id', classId);
  const cleanMaktab = maktabId?.trim() || null;
  if (cleanMaktab && isValidUuid(cleanMaktab)) {
    query = query.eq('maktab_id', cleanMaktab);
  }
  const { data, error } = await query.select('id');
  if (error) {
    return { ok: false, error: formatPostgresConflictError(error, { entity: 'class' }) };
  }
  if (!data || data.length === 0) {
    return {
      ok: false,
      error:
        'Class could not be deleted (0 rows affected). Delete permission is not enabled in the database yet. Apply the class-delete migration in Supabase SQL Editor or use Archive Class.',
    };
  }
  return { ok: true };
}

export async function reassignClassDependenciesSupabase(
  fromClassId: string,
  toClassId: string,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; missingRpc?: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = maktabId?.trim() || null;
  if (!cleanMaktab || !isValidUuid(cleanMaktab)) {
    return { ok: false, error: 'A valid Maktab must be selected before reassigning class records.' };
  }
  if (typeof client.rpc !== 'function') {
    return { ok: false, missingRpc: true, error: 'RPC client unavailable.' };
  }
  const { error } = await client.rpc('reassign_class_dependencies', {
    p_maktab_id: cleanMaktab,
    p_from_class_id: fromClassId,
    p_to_class_id: toClassId,
  });
  if (error) {
    if (error.code === '42883' || error.code === 'PGRST202' || /reassign_class_dependencies/i.test(error.message)) {
      return { ok: false, missingRpc: true, error: error.message };
    }
    return { ok: false, error: formatPostgresConflictError(error, { entity: 'class' }) };
  }
  return { ok: true };
}

export async function upsertStudentSupabase(
  student: Student,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: student.id,
    student_code: student.studentCode,
    roll_number: student.rollNumber,
    full_name: student.fullName,
    father_name: student.fatherName,
    class_id: student.classId,
    session_id: student.sessionId || null,
    admission_date: student.admissionDate,
    quran_progress: student.quranProgress || '',
    contact_phone: student.contactPhone || null,
    guardian_address: student.guardianAddress || null,
    notes: student.notes || null,
    status: student.status,
    fee_payment_mode: student.feePaymentMode ?? 'monthly',
    auto_deduct_fee: (student.feePaymentMode ?? 'monthly') === 'auto',
    monthly_fee_amount: student.monthlyFeeAmount ?? null,
    auto_start_month: student.autoStartMonth ?? null,
    auto_deduct_day: student.autoDeductDay ?? 1,
    fee_pending_from_date: student.feePendingFromDate ?? null,
    fee_pending_till_date: student.feePendingTillDate ?? null,
    legacy_arrears_amount: student.legacyArrearsAmount ?? 0,
  };
  if (student.suspensionReason !== undefined) {
    payload.suspension_reason = student.suspensionReason || null;
  }
  if (maktabId !== undefined) {
    const clean = maktabId?.trim() || null;
    if (!clean || !isValidUuid(clean)) {
      return { ok: false, error: 'A valid Maktab must be selected before saving a student.' };
    }
    payload.maktab_id = clean;
  }
  let { error } = await client.from('students').upsert(payload);
  // Tolerant fallback if migration 006/011 columns are not yet applied in older schemas
  if (
    error &&
    /suspension_reason|fee_payment_mode|auto_deduct_fee|monthly_fee_amount|auto_start_month|fee_pending_|legacy_arrears_amount/i.test(
      error.message
    )
  ) {
    delete payload.suspension_reason;
    delete payload.fee_payment_mode;
    delete payload.auto_deduct_fee;
    delete payload.monthly_fee_amount;
    delete payload.auto_start_month;
    delete payload.auto_deduct_day;
    delete payload.fee_pending_from_date;
    delete payload.fee_pending_till_date;
    delete payload.legacy_arrears_amount;
    const retry = await client.from('students').upsert(payload);
    error = retry.error;
  }
  if (error && student.status === 'suspended' && /check constraint/i.test(error.message)) {
    return {
      ok: false,
      error: "Database constraint missing 'suspended' status. Run supabase/migrations/011_suspended_students_and_subject_remarks.sql in Supabase SQL Editor.",
    };
  }
  return error ? { ok: false, error: formatPostgresConflictError(error, { entity: 'student' }) } : { ok: true };
}

export async function deleteStudentSupabase(
  studentId: string,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  if (typeof client.rpc === 'function') {
    const { error: rpcErr } = await client.rpc('permanently_delete_student_cascade', {
      p_student_id: studentId,
      p_confirm_force: false,
    });
    if (!rpcErr) return { ok: true };
    if (
      rpcErr.code !== '42883' &&
      rpcErr.code !== 'PGRST202' &&
      !/permanently_delete_student_cascade/i.test(rpcErr.message)
    ) {
      return { ok: false, error: formatPostgresConflictError(rpcErr, { entity: 'student' }) };
    }
  }

  const runStudentDelete = () => {
    let query = client.from('students').delete().eq('id', studentId);
    const cleanMaktab = maktabId?.trim() || null;
    if (cleanMaktab && isValidUuid(cleanMaktab)) {
      query = query.eq('maktab_id', cleanMaktab);
    }
    return query;
  };

  let { error } = await runStudentDelete();

  if (
    error &&
    (error.code === '23503' || /foreign key|still referenced/i.test(error.message || '')) &&
    /fee_accounts/i.test(`${error.message || ''} ${error.details || ''}`)
  ) {
    try {
      const feeAccountsTable = client.from('fee_accounts');
      const payTable = client.from('fee_payments');
      const waiverTable = client.from('fee_waivers');
      if (
        typeof payTable?.select === 'function' &&
        typeof waiverTable?.select === 'function' &&
        typeof feeAccountsTable?.delete === 'function'
      ) {
        const [payRes, waiverRes] = await Promise.all([
          payTable.select('id').eq('student_id', studentId).limit(1),
          waiverTable.select('id').eq('student_id', studentId).limit(1),
        ]);
        const hasFinancialEntries =
          Boolean(payRes.error || waiverRes.error) ||
          (payRes.data?.length ?? 0) > 0 ||
          (waiverRes.data?.length ?? 0) > 0;
        if (!hasFinancialEntries) {
          const cleanMaktab = maktabId?.trim() || null;
          let delAccQ = feeAccountsTable.delete().eq('student_id', studentId);
          if (cleanMaktab && isValidUuid(cleanMaktab)) {
            delAccQ = delAccQ.eq('maktab_id', cleanMaktab);
          }
          const { error: accErr } = await delAccQ;
          if (!accErr) {
            const retry = await runStudentDelete();
            error = retry.error;
          }
        }
      }
    } catch {
      // Fall through cleanly to entity-aware student FK formatting
    }
  }

  return error ? { ok: false, error: formatPostgresConflictError(error, { entity: 'student' }) } : { ok: true };
}

export async function removeStudentPhotoStorageSupabase(
  storagePath: string | null | undefined,
  clientOverride?: SupabaseClient
): Promise<void> {
  if (!storagePath) return;
  const client = clientOverride ?? getSupabaseClient();
  if (!client?.storage) return;
  try {
    await client.storage.from(STUDENT_PHOTOS_BUCKET).remove([storagePath]);
  } catch {
    // Ignore cleanup errors if object already removed
  }
}

export async function permanentlyDeleteStudentCascadeSupabase(
  studentId: string,
  confirmForce: boolean,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.rpc('permanently_delete_student_cascade', {
    p_student_id: studentId,
    p_confirm_force: confirmForce,
  });
  if (error) {
    if (error.code === '42883' || error.code === 'PGRST202' || /permanently_delete_student_cascade/i.test(error.message)) {
      return {
        ok: false,
        error:
          'Permanent student delete RPC missing. Run supabase/migrations/012_student_class_history_and_delete_support.sql in Supabase SQL Editor.',
      };
    }
    return { ok: false, error: formatPostgresConflictError(error, { entity: 'student' }) };
  }
  return { ok: true };
}

export async function insertStudentClassHistorySupabase(
  entry: StudentClassHistory,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const cleanMaktab = (entry.maktabId || maktabId || '').trim() || null;
  if (!cleanMaktab || !isValidUuid(cleanMaktab)) {
    return { ok: false, error: 'A valid Maktab UUID is required before saving class transfer history.' };
  }
  const payload: Record<string, unknown> = {
    id: entry.id,
    maktab_id: cleanMaktab,
    student_id: entry.studentId,
    from_class_id: entry.fromClassId,
    from_class_name: entry.fromClassName,
    to_class_id: entry.toClassId,
    to_class_name: entry.toClassName,
    session_id: entry.sessionId,
    session_name: entry.sessionName,
    to_session_id: entry.toSessionId ?? entry.sessionId,
    to_session_name: entry.toSessionName ?? entry.sessionName,
    previous_roll_number: entry.previousRollNumber,
    new_roll_number: entry.newRollNumber ?? null,
    transfer_date: entry.transferDate,
    transfer_type: entry.transferType ?? 'promoted',
    reason: entry.reason ?? null,
    marks_summary: entry.marksSummary ?? {},
  };
  let { error } = await client.from('student_class_history').upsert(payload);
  // Tolerant fallback if migration 015 transfer_type column is not yet deployed
  if (error && /transfer_type/i.test(error.message)) {
    delete payload.transfer_type;
    const retry = await client.from('student_class_history').upsert(payload);
    error = retry.error;
  }
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /student_class_history/i.test(error.message)) {
      return {
        ok: false,
        error:
          'Table "student_class_history" is missing. Run supabase/migrations/012_student_class_history_and_delete_support.sql in Supabase SQL Editor.',
      };
    }
    return { ok: false, error: formatPostgresConflictError(error, { entity: 'student' }) };
  }
  return { ok: true };
}

export async function upsertAttendancePeriodSupabase(
  period: AttendancePeriod,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: period.id,
    session_id: period.sessionId,
    label: period.label,
    year: period.year,
    month: period.month,
    calendar_days: period.calendarDays,
    weekly_off_days: period.weeklyOffDays,
    weekly_off_count: period.weeklyOffCount,
    holiday_count: period.holidayCount,
    calculated_working_days: period.calculatedWorkingDays,
    manual_working_days: period.manualWorkingDays,
    display_order: period.displayOrder,
  };
  if (maktabId && isValidUuid(maktabId.trim())) payload.maktab_id = maktabId.trim();
  const { error } = await client.from('attendance_periods').upsert(payload);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertAttendanceRecordSupabase(
  record: AttendanceRecord,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: record.id,
    session_id: record.sessionId,
    attendance_period_id: record.attendancePeriodId,
    student_id: record.studentId,
    present_days: record.presentDays,
    remarks: record.remarks || null,
  };
  if (maktabId && isValidUuid(maktabId.trim())) payload.maktab_id = maktabId.trim();
  const { error } = await client.from('attendance_records').upsert(payload, {
    onConflict: 'attendance_period_id,student_id',
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertSubjectSupabase(
  subject: Subject,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: subject.id,
    session_id: subject.sessionId,
    class_id: subject.classId ?? null,
    group_id: subject.groupId ?? null,
    name: subject.name,
    code: subject.code ?? null,
    max_marks: subject.maxMarks,
    pass_marks: subject.passMarks ?? null,
    display_order: subject.displayOrder,
    is_active: subject.isActive,
  };
  if (maktabId && isValidUuid(maktabId.trim())) payload.maktab_id = maktabId.trim();
  const { error } = await client.from('subjects').upsert(payload);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertStudentMarkSupabase(
  mark: StudentMark,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: mark.id,
    session_id: mark.sessionId,
    student_id: mark.studentId,
    subject_id: mark.subjectId,
    obtained_marks: mark.obtainedMarks,
    is_absent: mark.isAbsent,
    remarks: mark.remarks ?? null,
  };
  if (maktabId && isValidUuid(maktabId.trim())) payload.maktab_id = maktabId.trim();
  const { error } = await client.from('student_marks').upsert(payload, {
    onConflict: 'session_id,student_id,subject_id',
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertFeeAccountSupabase(
  account: FeeAccount,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: account.id,
    session_id: account.sessionId,
    student_id: account.studentId,
    total_applicable_fee: account.totalApplicableFee,
    notes: account.notes ?? null,
  };
  if (maktabId !== undefined) {
    const clean = maktabId?.trim() || null;
    if (!clean || !isValidUuid(clean)) {
      return { ok: false, error: 'A valid Maktab must be selected before saving a fee account.' };
    }
    payload.maktab_id = clean;
  }
  if (account.sessionId === null) {
    let existingQ = client
      .from('fee_accounts')
      .select('id')
      .eq('student_id', account.studentId)
      .is('session_id', null);
    if (typeof payload.maktab_id === 'string') {
      existingQ = existingQ.eq('maktab_id', payload.maktab_id);
    }
    const { data: existingRow, error: findErr } = await existingQ.limit(1).maybeSingle();
    if (findErr) return { ok: false, error: findErr.message };
    if (existingRow?.id) {
      const { error: updErr } = await client
        .from('fee_accounts')
        .update({ total_applicable_fee: account.totalApplicableFee, notes: account.notes ?? null })
        .eq('id', existingRow.id);
      return updErr ? { ok: false, error: updErr.message } : { ok: true };
    }
    const { error: insErr } = await client.from('fee_accounts').insert(payload);
    return insErr ? { ok: false, error: insErr.message } : { ok: true };
  }
  const { error } = await client.from('fee_accounts').upsert(payload, {
    onConflict: 'session_id,student_id',
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * STRICTLY APPEND-ONLY: inserts a payment or reversal row into `fee_payments`.
 * No update/delete functions are permitted for `fee_payments`.
 */
export async function insertFeePaymentSupabase(
  payment: FeePayment,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: payment.id,
    fee_account_id: payment.feeAccountId,
    session_id: payment.sessionId,
    student_id: payment.studentId,
    receipt_number: payment.receiptNumber,
    amount: payment.amount,
    payment_date: payment.paymentDate,
    payment_method: payment.paymentMethod,
    entry_type: payment.entryType,
    entry_source: payment.entrySource ?? 'manual',
    fee_month: payment.feeMonth ?? null,
    covered_from_date: payment.coveredFromDate ?? null,
    covered_till_date: payment.coveredTillDate ?? null,
    corrects_payment_id: payment.correctsPaymentId ?? null,
    notes: payment.notes ?? null,
  };
  if (maktabId && isValidUuid(maktabId.trim())) payload.maktab_id = maktabId.trim();
  const { error } = await client.from('fee_payments').insert(payload);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function insertFeeWaiverSupabase(
  waiver: FeeWaiver,
  clientOverride?: SupabaseClient,
  maktabId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const payload: Record<string, unknown> = {
    id: waiver.id,
    fee_account_id: waiver.feeAccountId,
    session_id: waiver.sessionId,
    student_id: waiver.studentId,
    amount: waiver.amount,
    reason: waiver.reason,
    approved_date: waiver.approvedDate,
    status: waiver.status,
    notes: waiver.notes ?? null,
  };
  if (maktabId && isValidUuid(maktabId.trim())) payload.maktab_id = maktabId.trim();
  const { error } = await client.from('fee_waivers').insert(payload);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function revokeFeeWaiverSupabase(
  waiverId: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client
    .from('fee_waivers')
    .update({ status: 'revoked' })
    .eq('id', waiverId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

// -----------------------------------------------------------------------------
// SUPER ADMIN MULTI-MAKTAB HELPERS (Ihya-ul-Makatib Khrew)
// -----------------------------------------------------------------------------

export async function approveSignupRequestSupabase(
  profileId: string,
  maktabId: string,
  role: 'maktab_admin' | 'staff' = 'maktab_admin',
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.rpc('approve_signup_request', {
    p_profile_id: profileId,
    p_maktab_id: maktabId,
    p_role: role,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function createMaktabSupabase(
  input: { name: string; slug: string; area?: string; headName?: string; contactPhone?: string },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.from('maktabs').insert({
    name: input.name.trim(),
    slug: input.slug.trim().toLowerCase(),
    area: input.area?.trim() || 'Khrew',
    head_name: input.headName?.trim() || null,
    contact_phone: input.contactPhone?.trim() || null,
    status: 'active',
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function updateMaktabStatusSupabase(
  maktabId: string,
  status: 'pending' | 'active' | 'suspended',
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.from('maktabs').update({ status }).eq('id', maktabId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function fetchMaktabOverviewStatsSupabase(
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; rows: Record<string, unknown>[]; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, rows: [], error: 'Supabase is not configured.' };
  const { data, error } = await client.from('v_maktab_overview_stats').select('*');
  if (error) return { ok: false, rows: [], error: error.message };
  return { ok: true, rows: (data ?? []) as Record<string, unknown>[] };
}

// -----------------------------------------------------------------------------
// MIGRATION 005 HELPERS: SYLLABUS, 300-MARK EXAMS, AUTO-DEDUCT & EXPENSES
// -----------------------------------------------------------------------------

export async function upsertClassSyllabusSupabase(
  input: {
    id?: string;
    maktabId: string;
    classId: string;
    sessionId: string;
    scopeType: 'monthly' | 'yearly';
    monthKey: string;
    quranQaidaSyllabus: string;
    deeniyaatSyllabus: string;
    notes?: string;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.from('class_syllabi').upsert(
    {
      ...(input.id ? { id: input.id } : {}),
      maktab_id: input.maktabId,
      class_id: input.classId,
      session_id: input.sessionId,
      scope_type: input.scopeType,
      month_key: input.monthKey,
      quran_qaida_syllabus: input.quranQaidaSyllabus,
      deeniyaat_syllabus: input.deeniyaatSyllabus,
      notes: input.notes ?? null,
    },
    { onConflict: 'maktab_id,class_id,session_id,scope_type,month_key' }
  );
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertExamSupabase(
  input: {
    id?: string;
    maktabId: string;
    sessionId: string;
    classId: string;
    examType: 'monthly' | 'six_month' | 'yearly' | 'semester' | 'annual';
    title: string;
    examMonth: string;
    examDate?: string | null;
    defaultQuranSyllabus?: string;
    defaultDeeniyaatSyllabus?: string;
    isPublished?: boolean;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const dbExamType = normalizeExamBasis(input.examType);
  const { error } = await client.from('exams').upsert(
    {
      ...(input.id ? { id: input.id } : {}),
      maktab_id: input.maktabId,
      session_id: input.sessionId,
      class_id: input.classId,
      exam_type: dbExamType,
      title: input.title,
      exam_month: input.examMonth,
      exam_date: input.examDate ?? null,
      default_quran_syllabus: input.defaultQuranSyllabus ?? '',
      default_deeniyaat_syllabus: input.defaultDeeniyaatSyllabus ?? '',
      is_published: input.isPublished ?? true,
    },
    { onConflict: 'maktab_id,session_id,class_id,exam_type,exam_month' }
  );
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertExamResultSupabase(
  input: {
    maktabId: string;
    examId: string;
    sessionId: string;
    classId: string;
    studentId: string;
    quranAdayegi: number;
    quranRawanee: number;
    quranLehja: number;
    deeniyaatMarks: number;
    attendanceMarks: number;
    quranSyllabusCovered?: string;
    deeniyaatSyllabusCovered?: string;
    remarks?: string;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.from('exam_results').upsert(
    {
      maktab_id: input.maktabId,
      exam_id: input.examId,
      session_id: input.sessionId,
      class_id: input.classId,
      student_id: input.studentId,
      quran_adayegi: input.quranAdayegi,
      quran_rawanee: input.quranRawanee,
      quran_lehja: input.quranLehja,
      deeniyaat_marks: input.deeniyaatMarks,
      attendance_marks: input.attendanceMarks,
      quran_syllabus_covered: input.quranSyllabusCovered ?? '',
      deeniyaat_syllabus_covered: input.deeniyaatSyllabusCovered ?? '',
      remarks: input.remarks ?? null,
    },
    { onConflict: 'maktab_id,exam_id,student_id' }
  );
  return error ? { ok: false, error: error.message } : { ok: true };
}

function resolveExamMonthKey(record: Pick<SavedExamResultRecord, 'examType' | 'examDate'>): string {
  const basis = normalizeExamBasis(record.examType);
  if (basis === 'yearly') return 'ANNUAL';
  if (basis === 'six_month') return 'H1';
  return record.examDate?.slice(0, 7) || new Date().toISOString().slice(0, 7);
}

async function ensureParentExamIdSupabase(
  record: SavedExamResultRecord,
  maktabId: string,
  client: SupabaseClient
): Promise<{ ok: boolean; examId?: string; error?: string }> {
  const examMonth = resolveExamMonthKey(record);
  const dbExamType = normalizeExamBasis(record.examType);
  const examPayload = {
    maktab_id: maktabId,
    session_id: record.sessionId ?? null,
    class_id: record.classId,
    exam_type: dbExamType,
    title: `${formatExamBasisLabel(record.examType)} (${examMonth})`,
    exam_month: examMonth,
    exam_date: record.examDate || null,
    exam_status: record.examStatus,
    period_from_date: record.periodFromDate ?? null,
    period_till_date: record.periodTillDate ?? null,
    is_published: record.examStatus === 'published',
  };
  if (!record.sessionId) {
    const { data: existingExam } = await client
      .from('exams')
      .select('id')
      .eq('maktab_id', maktabId)
      .is('session_id', null)
      .eq('class_id', record.classId)
      .eq('exam_type', dbExamType)
      .eq('exam_month', examMonth)
      .limit(1)
      .maybeSingle();
    if (existingExam?.id) {
      const { error: updErr } = await client
        .from('exams')
        .update(examPayload)
        .eq('id', existingExam.id);
      if (updErr) return { ok: false, error: updErr.message };
      return { ok: true, examId: String(existingExam.id) };
    }
    const { data: insertedExam, error: insErr } = await client
      .from('exams')
      .insert(examPayload)
      .select('id')
      .single();
    if (insErr || !insertedExam?.id) {
      return { ok: false, error: insErr?.message || 'Could not resolve exam definition row.' };
    }
    return { ok: true, examId: String(insertedExam.id) };
  }
  const { data, error } = await client
    .from('exams')
    .upsert(
      examPayload,
      { onConflict: 'maktab_id,session_id,class_id,exam_type,exam_month' }
    )
    .select('id')
    .single();

  if (error || !data?.id) {
    return { ok: false, error: error?.message || 'Could not resolve exam definition row.' };
  }
  return { ok: true, examId: String(data.id) };
}

export async function upsertSavedExamResultRecordSupabase(
  record: SavedExamResultRecord,
  maktabId: string,
  clientOverride?: SupabaseClient,
  cachedExamId?: string
): Promise<{ ok: boolean; id?: string; examId?: string; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  if (!maktabId || !isValidUuid(maktabId)) {
    return { ok: false, error: 'A valid Maktab UUID is required to persist exam results.' };
  }

  let examId = cachedExamId;
  if (!examId) {
    const parent = await ensureParentExamIdSupabase(record, maktabId, client);
    if (!parent.ok || !parent.examId) return { ok: false, error: parent.error };
    examId = parent.examId;
  }

  const clampedQuran = Math.max(0, Math.min(100, Number(record.quranObtained) || 0));
  const clampedDeen = Math.max(0, Math.min(100, Number(record.deeniyaatObtained) || 0));
  const clampedAtt = Math.max(0, Math.min(100, Number(record.attendanceObtained) || 0));

  const legacySum = record.quranAdayegi + record.quranRawanee + record.quranLehja;
  const legacyInvalid =
    record.quranAdayegi < 0 ||
    record.quranAdayegi > 50 ||
    record.quranRawanee < 0 ||
    record.quranRawanee > 30 ||
    record.quranLehja < 0 ||
    record.quranLehja > 20 ||
    Math.abs(legacySum - clampedQuran) > 0.05;
  const legacyBuckets = legacyInvalid
    ? splitQuranMarksIntoBuckets(clampedQuran)
    : {
        quranAdayegi: record.quranAdayegi,
        quranRawanee: record.quranRawanee,
        quranLehja: record.quranLehja,
      };

  const payload = {
    maktab_id: maktabId,
    exam_id: examId,
    session_id: record.sessionId,
    class_id: record.classId,
    student_id: record.studentId,
    quran_adayegi: legacyBuckets.quranAdayegi,
    quran_rawanee: legacyBuckets.quranRawanee,
    quran_lehja: legacyBuckets.quranLehja,
    deeniyaat_marks: Math.min(100, clampedDeen),
    attendance_marks: Math.min(100, clampedAtt),
    exam_date: record.examDate || null,
    exam_status: record.examStatus,
    period_from_date: record.periodFromDate ?? null,
    period_till_date: record.periodTillDate ?? null,
    attendance_present_days: record.attendancePresentDays ?? null,
    attendance_working_days: record.attendanceWorkingDays ?? null,
    attendance_sundays_count: record.attendanceSundaysCount ?? null,
    attendance_months_breakdown: record.attendanceMonths ?? [],
    custom_scores: record.customScoresByFieldId ?? {},
    field_schema_snapshot: record.fieldSchemaSnapshot ? [record.fieldSchemaSnapshot] : [],
    quran_max_total: record.quranMax || 100,
    deeniyaat_max_total: record.deeniyaatMax || 100,
    attendance_max_total: record.attendanceMax || 100,
    overall_max_total: record.grandMax || 300,
    custom_quran_total: record.quranObtained,
    custom_deeniyaat_total: record.deeniyaatObtained,
    custom_grand_total: record.grandObtained,
    quran_syllabus_covered: record.quranSyllabusCovered ?? '',
    deeniyaat_syllabus_covered: record.deeniyaatSyllabusCovered ?? '',
    remarks: record.remarks ?? null,
    subject_remarks: record.subjectRemarks ?? {},
    ...(record.classNameSnapshot ? { class_name_snapshot: record.classNameSnapshot } : {}),
  };

  let { error } = await client
    .from('exam_results')
    .upsert(payload, { onConflict: 'maktab_id,exam_id,student_id' });

  // Tolerant fallback if migration 011/012 snapshot columns are not yet deployed
  if (error && /subject_remarks|class_name_snapshot/i.test(error.message)) {
    const fallbackPayload: Record<string, unknown> = { ...payload };
    if (/subject_remarks/i.test(error.message)) delete fallbackPayload.subject_remarks;
    if (/class_name_snapshot/i.test(error.message)) delete fallbackPayload.class_name_snapshot;
    const retry = await client
      .from('exam_results')
      .upsert(fallbackPayload, { onConflict: 'maktab_id,exam_id,student_id' });
    error = retry.error;
  }

  return error ? { ok: false, error: error.message } : { ok: true, id: record.id, examId };
}

export async function batchUpsertSavedExamResultsSupabase(
  items: ReadonlyArray<{ record: SavedExamResultRecord; maktabId: string }>,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; savedCount: number; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, savedCount: 0, error: 'Supabase is not configured.' };
  if (items.length === 0) return { ok: true, savedCount: 0 };

  const examIdCache = new Map<string, string>();
  let savedCount = 0;

  for (const item of items) {
    const { record, maktabId } = item;
    if (!maktabId || !isValidUuid(maktabId)) {
      return {
        ok: false,
        savedCount,
        error: 'Each student must belong to a valid Maktab UUID before saving batch exam marks.',
      };
    }

    const cacheKey = `${maktabId}:${record.sessionId}:${record.classId}:${record.examType}:${resolveExamMonthKey(record)}`;
    let examId = examIdCache.get(cacheKey);
    if (!examId) {
      const parent = await ensureParentExamIdSupabase(record, maktabId, client);
      if (!parent.ok || !parent.examId) {
        return { ok: false, savedCount, error: parent.error };
      }
      examId = parent.examId;
      examIdCache.set(cacheKey, examId);
    }

    const res = await upsertSavedExamResultRecordSupabase(record, maktabId, client, examId);
    if (!res.ok) {
      return { ok: false, savedCount, error: res.error };
    }
    savedCount += 1;
  }

  return { ok: true, savedCount };
}

export async function publishExamResultSupabase(
  examResultId: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  if (!isValidUuid(examResultId)) return { ok: true };
  const { error } = await client
    .from('exam_results')
    .update({ exam_status: 'published' })
    .eq('id', examResultId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deleteExamResultSupabase(
  examResultId: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  if (!isValidUuid(examResultId)) return { ok: true };
  const { error } = await client.from('exam_results').delete().eq('id', examResultId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function upsertExamFieldTemplateSupabase(
  template: SavedExamFieldTemplate,
  maktabId: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  if (!maktabId || !isValidUuid(maktabId)) {
    return { ok: false, error: 'Select a specific Maktab before saving custom exam fields.' };
  }
  const basePayload = {
    maktab_id: maktabId,
    scope_key: 'default',
    quran_fields: template.quranFields,
    deeniyaat_fields: template.deeniyaatFields,
    attendance_label: template.attendanceLabel,
    attendance_max_marks: template.attendanceMaxMarks,
  };
  const extendedPayload = {
    ...basePayload,
    first_assessment_label: template.firstAssessmentLabel || 'First Assessment',
    first_assessment_total_label: template.firstAssessmentTotalLabel || 'First Assessment Total',
    second_assessment_label: template.secondAssessmentLabel || 'Second Assessment',
  };

  let { error } = await client
    .from('exam_field_templates')
    .upsert(extendedPayload, { onConflict: 'maktab_id,scope_key' });

  // Tolerant fallback if migration 018 group-label columns are not yet applied in SQL Editor
  if (
    error &&
    /first_assessment_label|first_assessment_total_label|second_assessment_label/i.test(
      error.message
    )
  ) {
    const retry = await client
      .from('exam_field_templates')
      .upsert(basePayload, { onConflict: 'maktab_id,scope_key' });
    error = retry.error;
  }

  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function runMonthlyAutoDeductSupabase(
  maktabId: string,
  monthKey: string,
  clientOverride?: SupabaseClient
): Promise<{
  ok: boolean;
  result?: { month_key: string; processed: number; skipped: number; insufficient_advance: number };
  error?: string;
}> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await client.rpc('run_monthly_auto_deduct', {
    p_maktab_id: maktabId,
    p_month_key: monthKey,
  });
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    result: data as { month_key: string; processed: number; skipped: number; insufficient_advance: number },
  };
}

export async function insertExpenseSupabase(
  input: {
    id?: string;
    maktabId: string;
    sessionId?: string | null;
    expenseDate: string;
    monthKey: string;
    category: string;
    title: string;
    amount: number;
    paidTo?: string;
    referenceNo?: string;
    notes?: string;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.from('expenses').insert({
    ...(input.id ? { id: input.id } : {}),
    maktab_id: input.maktabId,
    session_id: input.sessionId ?? null,
    expense_date: input.expenseDate,
    month_key: input.monthKey,
    category: input.category,
    title: input.title,
    amount: input.amount,
    paid_to: input.paidTo ?? null,
    reference_no: input.referenceNo ?? null,
    notes: input.notes ?? null,
    status: 'active',
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function voidExpenseSupabase(
  expenseId: string,
  voidReason: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  if (!voidReason.trim()) return { ok: false, error: 'A void reason is required.' };
  const { error } = await client
    .from('expenses')
    .update({ status: 'voided', void_reason: voidReason.trim() })
    .eq('id', expenseId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export interface MonthlyFinanceRow {
  maktab_id: string;
  month_key: string;
  fee_collected_manual: number;
  fee_collected_auto: number;
  fee_collected_total: number;
  expense_total: number;
  net_balance: number;
}

export async function fetchMonthlyFinanceSummarySupabase(
  maktabId?: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; rows: MonthlyFinanceRow[]; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, rows: [], error: 'Supabase is not configured.' };
  const baseQuery = client.from('v_monthly_finance_summary').select('*');
  const { data, error } = maktabId ? await baseQuery.eq('maktab_id', maktabId) : await baseQuery;
  if (error) return { ok: false, rows: [], error: error.message };
  return { ok: true, rows: (data ?? []) as MonthlyFinanceRow[] };
}

// -----------------------------------------------------------------------------
// MIGRATION 006 HELPERS: FEE PAYMENT MODE (monthly vs auto) & INCOMING SYNC
// -----------------------------------------------------------------------------

export async function updateStudentFeePlanSupabase(
  input: {
    studentId: string;
    feePaymentMode: 'monthly' | 'auto';
    monthlyFeeAmount: number | null;
    autoStartMonth?: string | null;
    autoDeductDay?: number;
    feePendingFromDate?: string | null;
    feePendingTillDate?: string | null;
    legacyArrearsAmount?: number;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client
    .from('students')
    .update({
      fee_payment_mode: input.feePaymentMode,
      auto_deduct_fee: input.feePaymentMode === 'auto',
      monthly_fee_amount: input.monthlyFeeAmount,
      auto_start_month: input.autoStartMonth ?? null,
      auto_deduct_day: input.autoDeductDay ?? 1,
      fee_pending_from_date: input.feePendingFromDate ?? null,
      fee_pending_till_date: input.feePendingTillDate ?? null,
      legacy_arrears_amount: input.legacyArrearsAmount ?? 0,
    })
    .eq('id', input.studentId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export interface IncomingAutoCollectResponse {
  up_to_month: string;
  current_ist_month: string;
  months_checked: number;
  payments_posted: number;
  amount_posted: number;
  skipped_existing: number;
  missing_fee_amount: number;
}

export async function runIncomingAutoCollectionsSupabase(
  maktabId: string,
  upToMonth?: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; result?: IncomingAutoCollectResponse; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { data, error } = await client.rpc('run_incoming_auto_collections', {
    p_maktab_id: maktabId,
    p_up_to_month: upToMonth ?? null,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, result: data as IncomingAutoCollectResponse };
}

export async function saveStudentFeePlanSupabase(
  input: {
    studentId: string;
    maktabId: string;
    sessionId: string | null;
    isActiveStudent: boolean;
    feePaymentMode: 'monthly' | 'auto';
    monthlyFeeAmount: number | null;
    applicableFeeTotal: number;
    autoStartMonth?: string | null;
    autoDeductDay?: number;
    feePendingFromDate?: string | null;
    feePendingTillDate?: string | null;
    legacyArrearsAmount?: number;
    feeAccountId?: string;
  },
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; autoResult?: IncomingAutoCollectResponse | null; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  if (typeof client.rpc === 'function') {
    const { data, error } = await client.rpc('save_student_fee_plan', {
      p_student_id: input.studentId,
      p_fee_payment_mode: input.feePaymentMode,
      p_monthly_fee_amount: input.monthlyFeeAmount,
      p_auto_start_month: input.feePaymentMode === 'auto' ? (input.autoStartMonth ?? null) : null,
      p_auto_deduct_day: Math.max(1, Math.min(28, input.autoDeductDay ?? 1)),
      p_fee_pending_from_date:
        input.feePaymentMode === 'monthly' ? (input.feePendingFromDate ?? null) : null,
      p_fee_pending_till_date:
        input.feePaymentMode === 'monthly' ? (input.feePendingTillDate ?? null) : null,
      p_legacy_arrears_amount:
        input.feePaymentMode === 'auto' ? Math.max(0, input.legacyArrearsAmount ?? 0) : 0,
      p_applicable_fee_total: input.applicableFeeTotal,
    });
    if (!error) {
      const payload = (data ?? {}) as { autoResult?: IncomingAutoCollectResponse | null };
      return { ok: true, autoResult: payload.autoResult ?? null };
    }
    if (error.code !== '42883' && error.code !== 'PGRST202' && !/save_student_fee_plan/i.test(error.message)) {
      return { ok: false, error: formatPostgresConflictError(error, { entity: 'fee' }) };
    }
  }

  // Fallback for pre-016 DB or mock client: update student + fee_accounts + auto collection RPC
  const stRes = await updateStudentFeePlanSupabase(input, client);
  if (!stRes.ok) return { ok: false, error: stRes.error };

  const accRes = await upsertFeeAccountSupabase(
    {
      id: input.feeAccountId || crypto.randomUUID(),
      sessionId: input.sessionId,
      studentId: input.studentId,
      totalApplicableFee: input.applicableFeeTotal,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    client,
    input.maktabId
  );
  if (!accRes.ok) return { ok: false, error: accRes.error };

  let autoResult: IncomingAutoCollectResponse | null = null;
  if (input.feePaymentMode === 'auto' && input.isActiveStudent) {
    const autoRes = await runIncomingAutoCollectionsSupabase(input.maktabId, undefined, client);
    if (!autoRes.ok) return { ok: false, error: autoRes.error };
    autoResult = autoRes.result ?? null;
  }

  return { ok: true, autoResult };
}

export async function fetchMaktabFeeStateSupabase(
  maktabId?: string | null,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; feeAccounts: FeeAccount[]; feePayments: FeePayment[]; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, feeAccounts: [], feePayments: [], error: 'Supabase is not configured.' };
  const cleanMaktab = maktabId?.trim() || null;

  const accQ = cleanMaktab && isValidUuid(cleanMaktab)
    ? client.from('fee_accounts').select('*').eq('maktab_id', cleanMaktab)
    : client.from('fee_accounts').select('*');
  const payQ = cleanMaktab && isValidUuid(cleanMaktab)
    ? client.from('fee_payments').select('*').eq('maktab_id', cleanMaktab).order('created_at', { ascending: false })
    : client.from('fee_payments').select('*').order('created_at', { ascending: false });

  const [accRes, payRes] = await Promise.all([accQ, payQ]);
  const err = accRes.error || payRes.error;
  if (err) return { ok: false, feeAccounts: [], feePayments: [], error: err.message };

  const feeAccounts: FeeAccount[] = (accRes.data ?? []).map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    studentId: r.student_id,
    totalApplicableFee: Number(r.total_applicable_fee),
    notes: r.notes || undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  const feePayments: FeePayment[] = (payRes.data ?? []).map((r) => ({
    id: r.id,
    feeAccountId: r.fee_account_id,
    sessionId: r.session_id,
    studentId: r.student_id,
    receiptNumber: r.receipt_number,
    amount: Number(r.amount),
    paymentDate: r.payment_date,
    paymentMethod: r.payment_method,
    entryType: r.entry_type,
    entrySource: (r.entry_source === 'auto_deduct' ? 'auto_deduct' : 'manual') as 'manual' | 'auto_deduct',
    feeMonth: r.fee_month ?? null,
    coveredFromDate: r.covered_from_date ?? null,
    coveredTillDate: r.covered_till_date ?? null,
    correctsPaymentId: r.corrects_payment_id,
    notes: r.notes || undefined,
    createdAt: r.created_at,
  }));

  return { ok: true, feeAccounts, feePayments };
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

// -----------------------------------------------------------------------------
// MAKTAB ACCOUNT & CREDENTIAL MANAGEMENT (Super Admin Edge Function + Self-Service)
// SECURITY: ZERO plaintext passwords stored in Postgres, localStorage, or frontend state.
// -----------------------------------------------------------------------------

export interface MaktabAccountRow {
  id: string;
  fullName: string;
  email: string;
  maktabId: string | null;
  role: 'super_admin' | 'maktab_admin' | 'staff' | string;
  status: 'active' | 'pending' | 'suspended' | string;
  isActive: boolean;
  mustChangePassword?: boolean;
  lastPasswordResetAt?: string | null;
  passwordResetCount: number;
}

export function computeMaktabAccountKpis(accounts: readonly MaktabAccountRow[]): {
  totalAccounts: number;
  activeLogins: number;
  suspended: number;
  passwordResets: number;
} {
  return {
    totalAccounts: accounts.length,
    activeLogins: accounts.filter((a) => a.status === 'active' && a.isActive).length,
    suspended: accounts.filter((a) => a.status === 'suspended' || !a.isActive).length,
    passwordResets: accounts.reduce((sum, a) => sum + (Number(a.passwordResetCount) || 0), 0),
  };
}

export async function listMaktabAccountsSupabase(
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; accounts: MaktabAccountRow[]; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, accounts: [], error: 'Supabase is not configured.' };

  const { data, error } = await client
    .from('profiles')
    .select(
      'id, full_name, email, role, status, is_active, maktab_id, must_change_password, last_password_reset_at, password_reset_count'
    )
    .order('full_name', { ascending: true });

  if (error) return { ok: false, accounts: [], error: error.message };

  const accounts: MaktabAccountRow[] = (data ?? []).map((r) => ({
    id: r.id,
    fullName: r.full_name || '—',
    email: r.email || '—',
    maktabId: r.maktab_id ?? null,
    role: r.role || 'maktab_admin',
    status: r.status || 'pending',
    isActive: Boolean(r.is_active),
    mustChangePassword: Boolean(r.must_change_password),
    lastPasswordResetAt: r.last_password_reset_at ?? null,
    passwordResetCount: Number(r.password_reset_count ?? 0),
  }));
  return { ok: true, accounts };
}

export interface ManageMaktabAccountPayload {
  action: 'create' | 'update' | 'reset_password' | 'set_status';
  profileId?: string;
  maktabId?: string;
  fullName?: string;
  email?: string;
  password?: string;
  status?: 'active' | 'suspended';
  mustChangePassword?: boolean;
}

export async function invokeManageMaktabAccountSupabase(
  payload: ManageMaktabAccountPayload,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; id?: string; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  // Ensure a fresh access_token before calling the Edge Function (prevents stale/revoked JWT 401s).
  let accessToken: string | undefined;
  if (typeof client.auth?.getSession === 'function') {
    const { data: sessionData, error: sessionErr } = await client.auth.getSession();
    let session = sessionErr ? null : sessionData?.session ?? null;
    const nowSec = Math.floor(Date.now() / 1000);
    const isNearExpiry = Boolean(session?.expires_at && session.expires_at <= nowSec + 60);

    if ((!session?.access_token || isNearExpiry) && typeof client.auth?.refreshSession === 'function') {
      const { data: refreshed, error: refreshErr } = await client.auth.refreshSession();
      if (refreshErr || !refreshed?.session?.access_token) {
        return {
          ok: false,
          error: 'Your session has expired. Please sign out and sign in again to continue.',
        };
      }
      session = refreshed.session;
    }

    accessToken = session?.access_token;
    if (!accessToken) {
      return {
        ok: false,
        error: 'Your session has expired. Please sign out and sign in again to continue.',
      };
    }
  }

  const { data, error } = await client.functions.invoke('manage-maktab-account', {
    body: payload,
    ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
  });

  if (error) {
    // @supabase/supabase-js v2 exposes the real HTTP Response on error.context for non-2xx responses.
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.status === 'number') {
      const status = ctx.status;
      let detail = '';
      try {
        const clone = typeof ctx.clone === 'function' ? ctx.clone() : ctx;
        const body = (await clone.json()) as {
          error?: string;
          message?: string;
          code?: string | null;
          hint?: string | null;
          step?: string | null;
        } | null;
        const base = body?.error || body?.message || '';
        const metaParts = [
          body?.step ? `step=${body.step}` : null,
          body?.code ? `code=${body.code}` : null,
          body?.hint ? `hint=${body.hint}` : null,
        ].filter(Boolean);
        detail = metaParts.length > 0 && base ? `${base} (${metaParts.join(', ')})` : base;
      } catch {
        try {
          const clone = typeof ctx.clone === 'function' ? ctx.clone() : ctx;
          detail = (await clone.text()).trim();
        } catch {
          detail = '';
        }
      }
      if (status === 404) {
        return {
          ok: false,
          error: `Edge Function "manage-maktab-account" not found (HTTP 404). Deploy supabase/functions/manage-maktab-account first.`,
        };
      }
      if (detail) {
        return { ok: false, error: `HTTP ${status}: ${detail}` };
      }
      return { ok: false, error: `HTTP ${status}: ${error.message}` };
    }
    return {
      ok: false,
      error: `Edge Function "manage-maktab-account" unavailable (${error.message}). Deploy supabase/functions/manage-maktab-account or use recovery email.`,
    };
  }
  const resp = data as { ok?: boolean; id?: string; error?: string } | null;
  if (resp?.error) return { ok: false, error: resp.error };
  return { ok: true, id: resp?.id };
}

export async function sendPasswordResetEmailSupabase(
  email: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const clean = email.trim();
  if (!clean) return { ok: false, error: 'Email address is required.' };
  const { error } = await client.auth.resetPasswordForEmail(clean);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function changeOwnPasswordSupabase(
  newPassword: string,
  clientOverride?: SupabaseClient
): Promise<{ ok: boolean; error?: string }> {
  if (!newPassword || newPassword.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await client.auth.updateUser({ password: newPassword });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/**
 * Loads all students + class names across ALL Maktabs for Super Admin oversight,
 * unaffected by the currently selected activeMaktabId in PortalContext.
 */
export async function listAllStudentsForSuperAdminSupabase(
  clientOverride?: SupabaseClient
): Promise<{
  ok: boolean;
  students: Student[];
  classNamesById: Record<string, string>;
  error?: string;
}> {
  const client = clientOverride ?? getSupabaseClient();
  if (!client) return { ok: false, students: [], classNamesById: {}, error: 'Supabase is not configured.' };

  const [studentsRes, classesRes] = await Promise.all([
    client.from('students').select('*').order('created_at', { ascending: false }),
    client.from('classes').select('id, name'),
  ]);

  if (studentsRes.error) {
    return { ok: false, students: [], classNamesById: {}, error: studentsRes.error.message };
  }
  const classNamesById: Record<string, string> = {};
  (classesRes.data ?? []).forEach((c: { id: string; name: string }) => {
    classNamesById[c.id] = c.name;
  });

  const students: Student[] = (studentsRes.data ?? []).map((r) => ({
    id: r.id,
    maktabId: r.maktab_id ?? null,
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
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  return { ok: true, students, classNamesById };
}
