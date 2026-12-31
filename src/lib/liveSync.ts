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
  SavedExamFieldTemplate,
  SavedExamResultRecord,
  Student,
  StudentClassHistory,
  StudentMark,
  Subject,
} from '@/types/database';
import {
  assignStudentsSessionSupabase,
  batchUpsertSavedExamResultsSupabase,
  dataUrlToFile,
  deleteAcademicSessionSupabase,
  deleteAcademicSessionWithDetachSupabase,
  deleteClassSupabase,
  deleteExamResultSupabase,
  deleteStudentSupabase,
  fetchMaktabFeeStateSupabase,
  fetchServerMeritRankings,
  insertAuditLogSupabase,
  insertFeePaymentSupabase,
  insertFeeWaiverSupabase,
  insertStudentClassHistorySupabase,
  permanentlyDeleteStudentCascadeSupabase,
  publishExamResultSupabase,
  reassignClassDependenciesSupabase,
  removeStudentPhotoStorageSupabase,
  revokeFeeWaiverSupabase,
  runIncomingAutoCollectionsSupabase,
  saveSettingsSupabase,
  saveStudentFeePlanSupabase,
  setActiveAcademicSessionSupabase,
  uploadStudentPhotoToSupabase,
  upsertAttendancePeriodSupabase,
  upsertAttendanceRecordSupabase,
  upsertClassSupabase,
  upsertExamFieldTemplateSupabase,
  upsertFeeAccountSupabase,
  upsertSavedExamResultRecordSupabase,
  upsertSessionSupabase,
  upsertStudentMarkSupabase,
  upsertStudentSupabase,
  upsertSubjectSupabase,
  type IncomingAutoCollectResponse,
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
    refreshRankingsSessionId?: string | null;
    refreshRankingsClassId?: string;
    client?: SupabaseClient;
    maktabId?: string | null;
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
      options.client,
      options.maktabId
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
      maktabId,
    }),

  upsertSession: (session: AcademicSession, action: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertSessionSupabase(session, client, maktabId), {
      audit: {
        action,
        entityType: 'academic_session',
        entityId: session.id,
        details: { name: session.name, status: session.status, isCurrent: session.isCurrent },
      },
      client,
      maktabId,
    }),

  setActiveSession: (sessionId: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => setActiveAcademicSessionSupabase(maktabId || '', sessionId, client), {
      refreshRankingsSessionId: sessionId,
      client,
      maktabId,
    }),

  deleteSession: (
    session: Pick<AcademicSession, 'id' | 'name'>,
    client?: SupabaseClient,
    maktabId?: string | null
  ) =>
    runWriteWithAudit(() => deleteAcademicSessionSupabase(session.id, maktabId || '', client), {
      audit: {
        action: 'DELETE_SESSION',
        entityType: 'academic_session',
        entityId: session.id,
        details: { name: session.name },
      },
      client,
      maktabId,
    }),

  deleteSessionWithDetach: async (
    session: Pick<AcademicSession, 'id' | 'name'>,
    maktabId: string,
    targetSessionId?: string | null,
    client?: SupabaseClient
  ): Promise<
    SyncResult<{
      detachedStudentsCount: number;
      nextActiveSessionId: string | null;
    }>
  > => {
    const res = await deleteAcademicSessionWithDetachSupabase(
      session.id,
      maktabId,
      targetSessionId ?? null,
      client
    );
    if (!res.ok) {
      return { ok: false, error: res.error || 'Could not delete academic session.' };
    }
    return {
      ok: true,
      data: {
        detachedStudentsCount: res.detachedStudentsCount ?? 0,
        nextActiveSessionId: res.nextActiveSessionId ?? null,
      },
    };
  },

  assignStudentsSession: (
    studentIds: readonly string[],
    maktabId: string,
    targetSessionId: string | null,
    action: 'STUDENT_SESSION_CHANGED' | 'BULK_ASSIGN_SESSION' = 'STUDENT_SESSION_CHANGED',
    client?: SupabaseClient
  ) =>
    runWriteWithAudit(
      () => assignStudentsSessionSupabase(studentIds, maktabId, targetSessionId, client),
      {
        audit: {
          action,
          entityType: 'student',
          entityId: studentIds.length === 1 ? studentIds[0] : maktabId,
          details: { count: studentIds.length, targetSessionId },
        },
        refreshRankingsSessionId: targetSessionId ?? undefined,
        client,
        maktabId,
      }
    ),

  upsertClass: (cls: MaktabClass, action: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertClassSupabase(cls, client, maktabId), {
      audit: { action, entityType: 'class', entityId: cls.id, details: { name: cls.name, code: cls.code, maktabId } },
      client,
      maktabId,
    }),

  deleteClass: async (
    cls: Pick<MaktabClass, 'id' | 'name' | 'code'>,
    client?: SupabaseClient,
    maktabId?: string | null,
    options?: {
      reassignToClassId?: string | null;
      reassignedStudents?: Student[];
      reassignedSubjects?: Subject[];
      reassignedExamResults?: SavedExamResultRecord[];
    }
  ): Promise<SyncResult> => {
    if (options?.reassignToClassId) {
      const rpcRes = await reassignClassDependenciesSupabase(
        cls.id,
        options.reassignToClassId,
        client,
        maktabId
      );
      if (!rpcRes.ok) {
        if (!rpcRes.missingRpc) {
          return { ok: false, error: rpcRes.error || 'Could not reassign linked class records.' };
        }
        // Fallback for unit-test mocks or DBs before migration 015 RPC
        for (const st of options.reassignedStudents ?? []) {
          const stRes = await upsertStudentSupabase(st, client, maktabId);
          if (!stRes.ok) {
            return { ok: false, error: `Could not reassign student "${st.fullName}": ${stRes.error}` };
          }
        }
        for (const sub of options.reassignedSubjects ?? []) {
          const subRes = await upsertSubjectSupabase(sub, client, maktabId);
          if (!subRes.ok) {
            return { ok: false, error: `Could not reassign subject "${sub.name}": ${subRes.error}` };
          }
        }
        for (const ex of options.reassignedExamResults ?? []) {
          const exRes = await upsertSavedExamResultRecordSupabase(ex, maktabId || '', client);
          if (!exRes.ok) {
            return { ok: false, error: `Could not reassign exam result: ${exRes.error}` };
          }
        }
      }
    }

    return runWriteWithAudit(() => deleteClassSupabase(cls.id, client, maktabId), {
      audit: {
        action: 'CLASS_DELETED',
        entityType: 'class',
        entityId: cls.id,
        details: {
          deletedClassName: cls.name,
          code: cls.code,
          reassignToClassId: options?.reassignToClassId ?? null,
          reassignedStudentsCount: (options?.reassignedStudents ?? []).length,
        },
      },
      client,
      maktabId,
    });
  },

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
      { name: student.fullName, code: student.studentCode, status: student.status },
      client,
      maktabId
    );
    let warning = auditRes.ok ? undefined : `Audit log failed: ${auditRes.error}`;
    if (
      (action === 'STUDENT_ARCHIVED' || action === 'STUDENT_RESTORED' || action === 'TRANSFER_STUDENT') &&
      student.sessionId
    ) {
      const rankRes = await fetchServerMeritRankings(student.sessionId, undefined, client);
      if (!rankRes.ok) {
        warning = warning
          ? `${warning}; Rankings refresh failed: ${rankRes.error}`
          : `Rankings refresh failed: ${rankRes.error}`;
      }
    }
    return {
      ok: true,
      data: { photoStoragePath },
      auditWarning: warning,
    };
  },

  transferStudent: async (
    updatedStudent: Student,
    historyEntry: StudentClassHistory,
    client?: SupabaseClient,
    maktabId?: string | null
  ): Promise<SyncResult> => {
    const targetMaktabId = maktabId ?? updatedStudent.maktabId ?? null;
    const histRes = await insertStudentClassHistorySupabase(historyEntry, client, targetMaktabId);
    if (!histRes.ok) {
      return { ok: false, error: histRes.error || 'Could not record class transfer history.' };
    }

    const stRes = await upsertStudentSupabase(updatedStudent, client, targetMaktabId);
    if (!stRes.ok) {
      return { ok: false, error: stRes.error || 'Could not update student class.' };
    }

    const auditRes = await insertAuditLogSupabase(
      'STUDENT_CLASS_TRANSFERRED',
      'student',
      updatedStudent.id,
      {
        studentName: updatedStudent.fullName,
        studentCode: updatedStudent.studentCode,
        fromClassId: historyEntry.fromClassId,
        fromClassName: historyEntry.fromClassName,
        toClassId: historyEntry.toClassId,
        toClassName: historyEntry.toClassName,
        sessionId: historyEntry.sessionId,
        toSessionId: historyEntry.toSessionId,
        previousRollNumber: historyEntry.previousRollNumber,
        newRollNumber: updatedStudent.rollNumber,
        transferDate: historyEntry.transferDate,
        transferType: historyEntry.transferType ?? 'promoted',
        reason: historyEntry.reason,
      },
      client,
      targetMaktabId
    );
    let warning = auditRes.ok ? undefined : `Audit log failed: ${auditRes.error}`;

    const sessionIds = Array.from(
      new Set([historyEntry.sessionId, updatedStudent.sessionId].filter((sid): sid is string => Boolean(sid)))
    );
    for (const sid of sessionIds) {
      const rankRes = await fetchServerMeritRankings(sid, undefined, client);
      if (!rankRes.ok && !warning) {
        warning = `Rankings refresh failed: ${rankRes.error}`;
      }
    }

    return { ok: true, auditWarning: warning };
  },

  deleteStudent: async (
    student: Pick<Student, 'id' | 'sessionId' | 'fullName' | 'studentCode' | 'photoStoragePath'>,
    client?: SupabaseClient,
    maktabId?: string | null,
    options?: { force?: boolean }
  ): Promise<SyncResult> => {
    if (options?.force) {
      await removeStudentPhotoStorageSupabase(student.photoStoragePath, client);
      const rpcRes = await permanentlyDeleteStudentCascadeSupabase(student.id, true, client);
      if (!rpcRes.ok) return { ok: false, error: rpcRes.error };

      let auditWarning: string | undefined;
      if (student.sessionId) {
        const rankRes = await fetchServerMeritRankings(student.sessionId, undefined, client);
        if (!rankRes.ok) {
          auditWarning = `Rankings refresh failed: ${rankRes.error}`;
        }
      }
      return { ok: true, auditWarning };
    }

    return runWriteWithAudit(() => deleteStudentSupabase(student.id, client, maktabId), {
      audit: {
        action: 'STUDENT_DELETED',
        entityType: 'student',
        entityId: student.id,
        details: { studentName: student.fullName, studentCode: student.studentCode },
      },
      refreshRankingsSessionId: student.sessionId,
      client,
      maktabId,
    });
  },

  upsertAttendancePeriod: (period: AttendancePeriod, action: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertAttendancePeriodSupabase(period, client, maktabId), {
      audit: { action, entityType: 'attendance_period', entityId: period.id, details: { label: period.label } },
      client,
      maktabId,
    }),

  upsertAttendanceRecord: (record: AttendanceRecord, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertAttendanceRecordSupabase(record, client, maktabId), {
      refreshRankingsSessionId: record.sessionId,
      client,
      maktabId,
    }),

  upsertSubject: (subject: Subject, action: string, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertSubjectSupabase(subject, client, maktabId), {
      audit: { action, entityType: 'subject', entityId: subject.id, details: { name: subject.name, maxMarks: subject.maxMarks } },
      client,
      maktabId,
    }),

  upsertStudentMark: (mark: StudentMark, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertStudentMarkSupabase(mark, client, maktabId), {
      refreshRankingsSessionId: mark.sessionId,
      client,
      maktabId,
    }),

  upsertFeeAccount: (account: FeeAccount, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => upsertFeeAccountSupabase(account, client, maktabId), {
      audit: { action: 'UPDATE_APPLICABLE_FEE', entityType: 'fee_account', entityId: account.studentId, details: { totalApplicableFee: account.totalApplicableFee } },
      refreshRankingsSessionId: account.sessionId,
      client,
      maktabId,
    }),

  saveStudentFeePlan: async (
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
    client?: SupabaseClient
  ): Promise<
    SyncResult<{
      autoResult: IncomingAutoCollectResponse | null;
      feeAccounts: FeeAccount[];
      feePayments: FeePayment[];
    }>
  > => {
    const saveRes = await saveStudentFeePlanSupabase(input, client);
    if (!saveRes.ok) {
      return { ok: false, error: saveRes.error || 'Could not save student fee plan.' };
    }

    const stateRes = await fetchMaktabFeeStateSupabase(input.maktabId, client);
    let warning = stateRes.ok ? undefined : `Balance refresh warning: ${stateRes.error}`;

    const rankRes = input.sessionId
      ? await fetchServerMeritRankings(input.sessionId, undefined, client)
      : null;
    if (rankRes && !rankRes.ok) {
      warning = warning
        ? `${warning}; Rankings refresh failed: ${rankRes.error}`
        : `Rankings refresh failed: ${rankRes.error}`;
    }

    return {
      ok: true,
      data: {
        autoResult: saveRes.autoResult ?? null,
        feeAccounts: stateRes.ok ? stateRes.feeAccounts : [],
        feePayments: stateRes.ok ? stateRes.feePayments : [],
      },
      rankings: rankRes?.ok ? rankRes.rows : undefined,
      auditWarning: warning,
    };
  },

  syncIncomingAutoCollections: async (
    maktabId: string,
    sessionId?: string | null,
    upToMonth?: string,
    client?: SupabaseClient
  ): Promise<
    SyncResult<{
      autoResult: IncomingAutoCollectResponse | null;
      feeAccounts: FeeAccount[];
      feePayments: FeePayment[];
    }>
  > => {
    const runRes = await runIncomingAutoCollectionsSupabase(maktabId, upToMonth, client);
    if (!runRes.ok) {
      return { ok: false, error: runRes.error || 'Auto-Collect sync failed.' };
    }

    const stateRes = await fetchMaktabFeeStateSupabase(maktabId, client);
    let warning = stateRes.ok ? undefined : `Fee ledger reload warning: ${stateRes.error}`;

    if (sessionId) {
      const rankRes = await fetchServerMeritRankings(sessionId, undefined, client);
      if (!rankRes.ok) {
        warning = warning
          ? `${warning}; Rankings refresh failed: ${rankRes.error}`
          : `Rankings refresh failed: ${rankRes.error}`;
      }
    }

    return {
      ok: true,
      data: {
        autoResult: runRes.result ?? null,
        feeAccounts: stateRes.ok ? stateRes.feeAccounts : [],
        feePayments: stateRes.ok ? stateRes.feePayments : [],
      },
      auditWarning: warning,
    };
  },

  /**
   * Append-only fee payment or reversal insert. Immediately re-fetches `v_class_merit_rankings`.
   */
  insertFeePayment: (payment: FeePayment, ensureAccount?: FeeAccount, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(
      async () => {
        if (ensureAccount) {
          const accRes = await upsertFeeAccountSupabase(ensureAccount, client, maktabId);
          if (!accRes.ok) return accRes;
        }
        return insertFeePaymentSupabase(payment, client, maktabId);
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
        maktabId,
      }
    ),

  insertFeeWaiver: (waiver: FeeWaiver, ensureAccount?: FeeAccount, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(
      async () => {
        if (ensureAccount) {
          const accRes = await upsertFeeAccountSupabase(ensureAccount, client, maktabId);
          if (!accRes.ok) return accRes;
        }
        return insertFeeWaiverSupabase(waiver, client, maktabId);
      },
      {
        audit: { action: 'APPROVE_FEE_WAIVER', entityType: 'fee_waiver', entityId: waiver.id, details: { studentId: waiver.studentId, amount: waiver.amount } },
        refreshRankingsSessionId: waiver.sessionId,
        client,
        maktabId,
      }
    ),

  revokeFeeWaiver: (waiverId: string, sessionId: string | null, client?: SupabaseClient, maktabId?: string | null) =>
    runWriteWithAudit(() => revokeFeeWaiverSupabase(waiverId, client), {
      audit: { action: 'REVOKE_FEE_WAIVER', entityType: 'fee_waiver', entityId: waiverId },
      refreshRankingsSessionId: sessionId,
      client,
      maktabId,
    }),

  upsertSavedExamResult: (
    record: SavedExamResultRecord,
    client?: SupabaseClient,
    maktabId?: string | null
  ) =>
    runWriteWithAudit(
      () => upsertSavedExamResultRecordSupabase(record, maktabId || '', client),
      {
        audit: {
          action: 'UPSERT_EXAM_RESULT',
          entityType: 'exam_result',
          entityId: record.id,
          details: {
            studentId: record.studentId,
            examType: record.examType,
            examStatus: record.examStatus,
            grandObtained: record.grandObtained,
          },
        },
        refreshRankingsSessionId: record.sessionId,
        refreshRankingsClassId: record.classId,
        client,
        maktabId,
      }
    ),

  batchUpsertSavedExamResults: async (
    items: ReadonlyArray<{ record: SavedExamResultRecord; maktabId: string }>,
    auditMaktabId?: string | null,
    client?: SupabaseClient
  ): Promise<SyncResult<{ savedCount: number }>> => {
    const res = await batchUpsertSavedExamResultsSupabase(items, client);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Batch exam save failed.' };
    }

    const firstMaktabId = auditMaktabId || items[0]?.maktabId || null;
    const firstClassId = items[0]?.record.classId || null;
    const firstExamType = items[0]?.record.examType || null;
    let auditWarning: string | undefined;

    const auditRes = await insertAuditLogSupabase(
      'BATCH_UPSERT_EXAM_RESULTS',
      'exam_result',
      firstClassId,
      { savedCount: res.savedCount, examType: firstExamType, classId: firstClassId },
      client,
      firstMaktabId
    );
    if (!auditRes.ok) {
      auditWarning = `Audit log failed: ${auditRes.error}`;
    }

    const uniqueSessions = Array.from(
      new Set(items.map((i) => i.record.sessionId).filter((sid): sid is string => Boolean(sid)))
    );
    for (const sid of uniqueSessions) {
      const rankRes = await fetchServerMeritRankings(sid, undefined, client);
      if (!rankRes.ok && !auditWarning) {
        auditWarning = `Rankings refresh failed: ${rankRes.error}`;
      }
    }

    return { ok: true, data: { savedCount: res.savedCount }, auditWarning };
  },

  publishExamResult: (
    examResultId: string,
    sessionId: string | null,
    client?: SupabaseClient,
    maktabId?: string | null
  ) =>
    runWriteWithAudit(() => publishExamResultSupabase(examResultId, client), {
      audit: { action: 'PUBLISH_EXAM_RESULT', entityType: 'exam_result', entityId: examResultId },
      refreshRankingsSessionId: sessionId,
      client,
      maktabId,
    }),

  deleteExamResult: (
    examResultId: string,
    sessionId: string | null,
    client?: SupabaseClient,
    maktabId?: string | null
  ) =>
    runWriteWithAudit(() => deleteExamResultSupabase(examResultId, client), {
      audit: { action: 'DELETE_EXAM_RESULT', entityType: 'exam_result', entityId: examResultId },
      refreshRankingsSessionId: sessionId,
      client,
      maktabId,
    }),

  upsertExamFieldTemplate: (
    template: SavedExamFieldTemplate,
    client?: SupabaseClient,
    maktabId?: string | null
  ) =>
    runWriteWithAudit(() => upsertExamFieldTemplateSupabase(template, maktabId || '', client), {
      audit: { action: 'UPDATE_EXAM_FIELDS', entityType: 'exam_field_template', entityId: 'default' },
      client,
      maktabId,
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
      const r = await upsertSessionSupabase(sess, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `academic_sessions(${sess.name})`, error: r.error || 'Failed' });
    }
    for (const cls of db.classes) {
      const r = await upsertClassSupabase(cls, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `classes(${cls.code})`, error: r.error || 'Failed' });
    }
    for (const st of db.students) {
      const r = await upsertStudentSupabase(st, client, maktabId);
      if (!r.ok) {
        tableFailures.push({ table: `students(${st.studentCode})`, error: r.error || 'Failed' });
        continue;
      }
      if (st.photoDataUrl && st.photoDataUrl.startsWith('data:image/')) {
        const file = dataUrlToFile(st.photoDataUrl, st.studentCode);
        if (file) {
          const up = await uploadStudentPhotoToSupabase(st.id, file, client, maktabId ?? undefined);
          if (up.ok) uploadedPhotos++;
          else photoFailures.push({ studentId: st.id, error: up.error || 'Upload failed' });
        }
      }
    }
    for (const hist of db.classHistory ?? []) {
      const r = await insertStudentClassHistorySupabase(hist, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `student_class_history(${hist.id})`, error: r.error || 'Failed' });
    }
    for (const p of db.attendancePeriods) {
      const r = await upsertAttendancePeriodSupabase(p, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `attendance_periods(${p.label})`, error: r.error || 'Failed' });
    }
    for (const ar of db.attendanceRecords) {
      const r = await upsertAttendanceRecordSupabase(ar, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `attendance_records(${ar.id})`, error: r.error || 'Failed' });
    }
    for (const sub of db.subjects) {
      const r = await upsertSubjectSupabase(sub, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `subjects(${sub.name})`, error: r.error || 'Failed' });
    }
    for (const mk of db.studentMarks) {
      const r = await upsertStudentMarkSupabase(mk, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `student_marks(${mk.id})`, error: r.error || 'Failed' });
    }
    for (const fa of db.feeAccounts) {
      const r = await upsertFeeAccountSupabase(fa, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `fee_accounts(${fa.id})`, error: r.error || 'Failed' });
    }
    for (const fp of db.feePayments) {
      const r = await insertFeePaymentSupabase(fp, client, maktabId);
      if (!r.ok) tableFailures.push({ table: `fee_payments(${fp.receiptNumber})`, error: r.error || 'Failed' });
    }
    for (const fw of db.feeWaivers) {
      const r = await insertFeeWaiverSupabase(fw, client, maktabId);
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
