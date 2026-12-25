import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AcademicSession,
  ApplicationSettings,
  AttendancePeriod,
  AttendanceRecord,
  FeeAccount,
  FeePayment,
  FeeWaiver,
  MaktabClass,
  PortalDatabase,
  Student,
  StudentMark,
  Subject,
} from '@/types/database';
import {
  dataUrlToFile,
  fetchServerMeritRankings,
  insertAuditLogSupabase,
  insertFeePaymentSupabase,
  insertFeeWaiverSupabase,
  revokeFeeWaiverSupabase,
  saveSettingsSupabase,
  uploadStudentPhotoToSupabase,
  upsertAttendancePeriodSupabase,
  upsertAttendanceRecordSupabase,
  upsertClassSupabase,
  upsertFeeAccountSupabase,
  upsertSessionSupabase,
  upsertStudentMarkSupabase,
  upsertStudentSupabase,
  upsertSubjectSupabase,
  type ServerMeritRow,
} from '@/lib/supabaseService';

export interface SyncResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
  auditWarning?: string;
  rankings?: ServerMeritRow[];
}

export interface RestoreLiveReport {
  ok: boolean;
  error?: string;
  photoFailures: { studentId: string; error: string }[];
  tableFailures: { table: string; error: string }[];
  uploadedPhotos: number;
}

/**
 * Helper: runs a Supabase write, logs an audit entry on success (surfacing any audit warning),
 * and optionally re-fetches server-enforced merit rankings from `v_class_merit_rankings`.
 * Never swallows DB errors and never writes to localStorage.
 */
async function runWriteWithAudit(
  writeFn: () => Promise<{ ok: boolean; error?: string }>,
  options: {
    audit?: { action: string; entityType: string; entityId?: string | null; details?: Record<string, unknown> };
    refreshRankingsSessionId?: string;
    refreshRankingsClassId?: string;
    client?: SupabaseClient;
  } = {}
): Promise<SyncResult> {
  const res = await writeFn();
  if (!res.ok) {
    return { ok: false, error: res.error || 'Supabase write failed.' };
  }

  let auditWarning: string | undefined;
  if (options.audit) {
    const auditRes = await insertAuditLogSupabase(
      options.audit.action,
      options.audit.entityType,
      options.audit.entityId,
      options.audit.details,
      options.client
    );
    if (!auditRes.ok) {
      auditWarning = `Audit log failed: ${auditRes.error}`;
    }
  }

  let rankings: ServerMeritRow[] | undefined;
  if (options.refreshRankingsSessionId) {
    const rankRes = await fetchServerMeritRankings(
      options.refreshRankingsSessionId,
      options.refreshRankingsClassId,
      options.client
    );
    if (rankRes.ok) {
      rankings = rankRes.rows;
    } else {
      auditWarning = auditWarning
        ? `${auditWarning}; Rankings refresh failed: ${rankRes.error}`
        : `Rankings refresh failed: ${rankRes.error}`;
    }
  }

  return { ok: true, auditWarning, rankings };
}

export const liveSync = {
  saveSettings: (settings: ApplicationSettings, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => saveSettingsSupabase(settings, client, maktabId), {
      audit: { action: 'UPDATE_SETTINGS', entityType: 'settings', entityId: settings.id },
      client,
    }),

  upsertSession: (session: AcademicSession, action: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertSessionSupabase(session, client, maktabId), {
      audit: { action, entityType: 'academic_session', entityId: session.id, details: { name: session.name } },
      client,
    }),

  upsertClass: (cls: MaktabClass, action: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertClassSupabase(cls, client, maktabId), {
      audit: { action, entityType: 'class', entityId: cls.id, details: { name: cls.name, code: cls.code, maktabId } },
      client,
    }),

  upsertStudent: async (
    student: Student,
    action: string,
    feeAccount?: FeeAccount,
    client?: SupabaseClient,
    maktabId?: string | null
  ): Promise<SyncResult<{ photoStoragePath?: string }>> => {
    const res = await upsertStudentSupabase(student, client, maktabId);
    if (!res.ok) return { ok: false, error: res.error };

    let photoStoragePath: string | undefined;
    if (student.photoDataUrl && student.photoDataUrl.startsWith('data:image/')) {
      const file = dataUrlToFile(student.photoDataUrl, student.studentCode);
      if (file) {
        const up = await uploadStudentPhotoToSupabase(student.id, file, client, maktabId ?? undefined);
        if (!up.ok) {
          return { ok: false, error: `Student saved, but photo upload failed: ${up.error}` };
        }
        photoStoragePath = up.storagePath;
      }
    }

    if (feeAccount) {
      const feeRes = await upsertFeeAccountSupabase(feeAccount, client, maktabId);
      if (!feeRes.ok) return { ok: false, error: `Student saved, but fee account failed: ${feeRes.error}` };
    }

    const auditRes = await insertAuditLogSupabase(
      action,
      'student',
      student.id,
      { name: student.fullName, code: student.studentCode },
      client
    );
    return {
      ok: true,
      data: { photoStoragePath },
      auditWarning: auditRes.ok ? undefined : `Audit log failed: ${auditRes.error}`,
    };
  },

  upsertAttendancePeriod: (period: AttendancePeriod, action: string, client?: SupabaseClient) =>
    runWriteWithAudit(() => upsertAttendancePeriodSupabase(period, client), {
      audit: { action, entityType: 'attendance_period', entityId: period.id, details: { label: period.label } },
      client,
    }),

  upsertAttendanceRecord: (record: AttendanceRecord, client?: SupabaseClient) =>
    runWriteWithAudit(() => upsertAttendanceRecordSupabase(record, client), {
      refreshRankingsSessionId: record.sessionId,
      client,
    }),

  upsertSubject: (subject: Subject, action: string, client?: SupabaseClient) =>
    runWriteWithAudit(() => upsertSubjectSupabase(subject, client), {
      audit: { action, entityType: 'subject', entityId: subject.id, details: { name: subject.name, maxMarks: subject.maxMarks } },
      client,
    }),

  upsertStudentMark: (mark: StudentMark, client?: SupabaseClient) =>
    runWriteWithAudit(() => upsertStudentMarkSupabase(mark, client), {
      refreshRankingsSessionId: mark.sessionId,
      client,
    }),

  upsertFeeAccount: (account: FeeAccount, client?: SupabaseClient) =>
    runWriteWithAudit(() => upsertFeeAccountSupabase(account, client), {
      audit: { action: 'UPDATE_APPLICABLE_FEE', entityType: 'fee_account', entityId: account.studentId, details: { totalApplicableFee: account.totalApplicableFee } },
      refreshRankingsSessionId: account.sessionId,
      client,
    }),

  /**
   * Append-only fee payment or reversal insert. Immediately re-fetches `v_class_merit_rankings`.
   */
  insertFeePayment: (payment: FeePayment, ensureAccount?: FeeAccount, client?: SupabaseClient) =>
    runWriteWithAudit(
      async () => {
        if (ensureAccount) {
          const accRes = await upsertFeeAccountSupabase(ensureAccount, client);
          if (!accRes.ok) return accRes;
        }
        return insertFeePaymentSupabase(payment, client);
      },
      {
        audit: {
          action: payment.entryType === 'reversal' ? 'REVERSE_FEE_PAYMENT' : 'RECORD_FEE_PAYMENT',
          entityType: 'fee_payment',
          entityId: payment.id,
          details: { receiptNumber: payment.receiptNumber, studentId: payment.studentId, amount: payment.amount },
        },
        refreshRankingsSessionId: payment.sessionId,
        client,
      }
    ),

  insertFeeWaiver: (waiver: FeeWaiver, ensureAccount?: FeeAccount, client?: SupabaseClient) =>
    runWriteWithAudit(
      async () => {
        if (ensureAccount) {
          const accRes = await upsertFeeAccountSupabase(ensureAccount, client);
          if (!accRes.ok) return accRes;
        }
        return insertFeeWaiverSupabase(waiver, client);
      },
      {
        audit: { action: 'APPROVE_FEE_WAIVER', entityType: 'fee_waiver', entityId: waiver.id, details: { studentId: waiver.studentId, amount: waiver.amount } },
        refreshRankingsSessionId: waiver.sessionId,
        client,
      }
    ),

  revokeFeeWaiver: (waiverId: string, sessionId: string, client?: SupabaseClient) =>
    runWriteWithAudit(() => revokeFeeWaiverSupabase(waiverId, client), {
      audit: { action: 'REVOKE_FEE_WAIVER', entityType: 'fee_waiver', entityId: waiverId },
      refreshRankingsSessionId: sessionId,
      client,
    }),

  /**
   * Restores a validated backup bundle into Supabase in FK dependency order,
   * re-uploading photos from `photoDataUrl` / `photoManifest` to the private `student-photos` bucket
   * and collecting explicit per-photo and per-table failures.
   */
  restoreDatabaseToSupabase: async (
    db: PortalDatabase,
    client?: SupabaseClient,
    maktabId?: string | null
  ): Promise<RestoreLiveReport> => {
    const tableFailures: { table: string; error: string }[] = [];
    const photoFailures: { studentId: string; error: string }[] = [];
    let uploadedPhotos = 0;

    const sRes = await saveSettingsSupabase(db.settings, client, maktabId);
    if (!sRes.ok) tableFailures.push({ table: 'application_settings', error: sRes.error || 'Failed' });

    for (const sess of db.sessions) {
      const r = await upsertSessionSupabase(sess, client);
      if (!r.ok) tableFailures.push({ table: `academic_sessions(${sess.name})`, error: r.error || 'Failed' });
    }
    for (const cls of db.classes) {
      const r = await upsertClassSupabase(cls, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `classes(${cls.code})`, error: r.error || 'Failed' });
    }
    for (const st of db.students) {
      const r = await upsertStudentSupabase(st, client);
      if (!r.ok) {
        tableFailures.push({ table: `students(${st.studentCode})`, error: r.error || 'Failed' });
        continue;
      }
      if (st.photoDataUrl && st.photoDataUrl.startsWith('data:image/')) {
        const file = dataUrlToFile(st.photoDataUrl, st.studentCode);
        if (file) {
          const up = await uploadStudentPhotoToSupabase(st.id, file, client);
          if (up.ok) uploadedPhotos++;
          else photoFailures.push({ studentId: st.id, error: up.error || 'Upload failed' });
        }
      }
    }
    for (const p of db.attendancePeriods) {
      const r = await upsertAttendancePeriodSupabase(p, client);
      if (!r.ok) tableFailures.push({ table: `attendance_periods(${p.label})`, error: r.error || 'Failed' });
    }
    for (const ar of db.attendanceRecords) {
      const r = await upsertAttendanceRecordSupabase(ar, client);
      if (!r.ok) tableFailures.push({ table: `attendance_records(${ar.id})`, error: r.error || 'Failed' });
    }
    for (const sub of db.subjects) {
      const r = await upsertSubjectSupabase(sub, client);
      if (!r.ok) tableFailures.push({ table: `subjects(${sub.name})`, error: r.error || 'Failed' });
    }
    for (const mk of db.studentMarks) {
      const r = await upsertStudentMarkSupabase(mk, client);
      if (!r.ok) tableFailures.push({ table: `student_marks(${mk.id})`, error: r.error || 'Failed' });
    }
    for (const fa of db.feeAccounts) {
      const r = await upsertFeeAccountSupabase(fa, client);
      if (!r.ok) tableFailures.push({ table: `fee_accounts(${fa.id})`, error: r.error || 'Failed' });
    }
    for (const fp of db.feePayments) {
      const r = await insertFeePaymentSupabase(fp, client);
      if (!r.ok) tableFailures.push({ table: `fee_payments(${fp.receiptNumber})`, error: r.error || 'Failed' });
    }
    for (const fw of db.feeWaivers) {
      const r = await insertFeeWaiverSupabase(fw, client);
      if (!r.ok) tableFailures.push({ table: `fee_waivers(${fw.id})`, error: r.error || 'Failed' });
    }

    return {
      ok: tableFailures.length === 0 && photoFailures.length === 0,
      error:
        tableFailures.length > 0
          ? `${tableFailures.length} table write(s) failed during restore.`
          : photoFailures.length > 0
            ? `${photoFailures.length} photo upload(s) failed during restore.`
            : undefined,
      tableFailures,
      photoFailures,
      uploadedPhotos,
    };
  },
};
