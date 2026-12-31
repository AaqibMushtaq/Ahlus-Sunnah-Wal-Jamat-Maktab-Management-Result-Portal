import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  assignStudentsSessionSupabase,
  buildLocalToCloudPreview,
  dataUrlToFile,
  deleteAcademicSessionSupabase,
  deleteAcademicSessionWithDetachSupabase,
  deleteClassSupabase,
  deleteStudentSupabase,
  fetchServerMeritRankings,
  getStudentPhotoSignedUrl,
  insertAuditLogSupabase,
  insertFeePaymentSupabase,
  insertFeeWaiverSupabase,
  revokeFeeWaiverSupabase,
  saveStudentFeePlanSupabase,
  setActiveAcademicSessionSupabase,
  uploadStudentPhotoToSupabase,
  upsertAttendanceRecordSupabase,
  upsertExamFieldTemplateSupabase,
  upsertSavedExamResultRecordSupabase,
  upsertStudentMarkSupabase,
  upsertStudentSupabase,
  validatePhotoFile,
  verifyAuthorizedStaffProfile,
} from './supabaseService';
import { createInitialDatabase } from './seedData';

function makeMockClient(overrides: {
  maybeSingle?: () => Promise<{ data: unknown; error: { message: string } | null }>;
  selectResult?: { data: unknown; error: { message: string } | null };
  uploadError?: { message: string } | null;
  signedUrl?: string | null;
}) {
  const eqMock = vi.fn(() => ({
    maybeSingle: overrides.maybeSingle ?? vi.fn(async () => ({ data: null, error: null })),
    eq: vi.fn(async () => overrides.selectResult ?? { data: [], error: null }),
    then: (resolve: (v: unknown) => void) =>
      Promise.resolve(overrides.selectResult ?? { data: [], error: null }).then(resolve),
  }));

  return {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: eqMock,
      })),
    })),
    storage: {
      from: vi.fn(() => ({
        upload: vi.fn(async () => ({ error: overrides.uploadError ?? null })),
        createSignedUrl: vi.fn(async () => ({
          data: overrides.signedUrl ? { signedUrl: overrides.signedUrl } : null,
          error: overrides.signedUrl ? null : { message: 'Missing file' },
        })),
      })),
    },
  } as unknown as SupabaseClient;
}

describe('AuthGate Profile Authorization (Mocked Supabase)', () => {
  it('authorizes active super_admin profile', async () => {
    const client = makeMockClient({
      maybeSingle: async () => ({
        data: { id: 'u1', full_name: 'Admin', email: 'a@b.com', role: 'super_admin', is_active: true },
        error: null,
      }),
    });
    const res = await verifyAuthorizedStaffProfile(client, 'u1');
    expect(res.authorized).toBe(true);
    expect(res.profile?.role).toBe('super_admin');
  });

  it('blocks missing profile', async () => {
    const client = makeMockClient({
      maybeSingle: async () => ({ data: null, error: null }),
    });
    const res = await verifyAuthorizedStaffProfile(client, 'u2');
    expect(res.authorized).toBe(false);
    expect(res.error).toContain('No staff profile');
  });

  it('blocks inactive profile', async () => {
    const client = makeMockClient({
      maybeSingle: async () => ({
        data: { id: 'u3', full_name: 'Old Staff', email: 'o@b.com', role: 'admin', is_active: false },
        error: null,
      }),
    });
    const res = await verifyAuthorizedStaffProfile(client, 'u3');
    expect(res.authorized).toBe(false);
    expect(res.error).toContain('deactivated');
  });

  it('blocks unknown role', async () => {
    const client = makeMockClient({
      maybeSingle: async () => ({
        data: { id: 'u4', full_name: 'Guest', email: 'g@b.com', role: 'parent', is_active: true },
        error: null,
      }),
    });
    const res = await verifyAuthorizedStaffProfile(client, 'u4');
    expect(res.authorized).toBe(false);
    expect(res.error).toContain('Unauthorized role');
  });

  it('surfaces database errors without swallowing', async () => {
    const client = makeMockClient({
      maybeSingle: async () => ({ data: null, error: { message: 'RLS denied' } }),
    });
    const res = await verifyAuthorizedStaffProfile(client, 'u5');
    expect(res.authorized).toBe(false);
    expect(res.error).toContain('RLS denied');
  });
});

describe('Server Merit Rankings & Private Photo Storage (Mocked Supabase)', () => {
  it('fetches server-enforced merit rows from v_class_merit_rankings', async () => {
    const client = makeMockClient({
      selectResult: {
        data: [
          {
            session_id: 's1',
            class_id: 'c1',
            student_id: 'st1',
            roll_number: '1',
            full_name: 'Umar',
            grand_total: 290,
            fee_status: 'CLEARED',
            is_ranking_eligible: true,
            official_rank: 1,
          },
        ],
        error: null,
      },
    });
    const res = await fetchServerMeritRankings('s1', 'c1', client);
    expect(res.ok).toBe(true);
    expect(res.rows[0].official_rank).toBe(1);
    expect(client.from).toHaveBeenCalledWith('v_class_merit_rankings');
  });

  it('surfaces error when ranking view query fails', async () => {
    const client = makeMockClient({
      selectResult: { data: null, error: { message: 'permission denied' } },
    });
    const res = await fetchServerMeritRankings('s1', 'c1', client);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('permission denied');
  });

  it('validates photo file type and size before upload', () => {
    const badFile = new File(['x'], 'doc.pdf', { type: 'application/pdf' });
    expect(validatePhotoFile(badFile)).toContain('Only JPG, PNG, or WebP');
    const goodFile = new File(['x'], 'pic.png', { type: 'image/png' });
    expect(validatePhotoFile(goodFile)).toBeNull();
  });

  it('uploads student photo to private bucket and fetches short-lived signed URL', async () => {
    const client = makeMockClient({ signedUrl: 'https://example.supabase.co/signed-token' });
    const file = new File(['img'], 'photo.jpg', { type: 'image/jpeg' });
    const up = await uploadStudentPhotoToSupabase('st-1', file, client);
    expect(up.ok).toBe(true);
    expect(up.storagePath).toContain('students/st-1/profile-');

    const url = await getStudentPhotoSignedUrl(up.storagePath!, 3600, client);
    expect(url).toBe('https://example.supabase.co/signed-token');
  });
});

describe('Local-to-Cloud Migration Duplicate Detection', () => {
  it('flags duplicate sessions, classes, and student codes and counts photos', () => {
    const db = createInitialDatabase();
    db.students.push({
      id: 'st-1',
      studentCode: 'ASWJ-2026-0001',
      rollNumber: '1',
      fullName: 'Test Student',
      fatherName: 'Father',
      classId: db.classes[0].id,
      sessionId: db.sessions[0].id,
      admissionDate: '2026-09-01',
      quranProgress: 'Qaida',
      status: 'active',
      photoDataUrl: 'data:image/png;base64,AAAA',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    });

    const preview = buildLocalToCloudPreview(db, {
      sessionNames: [db.sessions[0].name],
      classCodes: ['CLS-1'],
      studentCodes: ['ASWJ-2026-0001'],
    });

    expect(preview.sourceCounts.students).toBe(1);
    expect(preview.sourceCounts.photos).toBe(1);
    expect(preview.duplicateSessionNames).toEqual([db.sessions[0].name]);
    expect(preview.duplicateClassCodes).toEqual(['CLS-1']);
    expect(preview.duplicateStudentCodes).toEqual(['ASWJ-2026-0001']);
  });
});

describe('Supabase Write Mutations (Mocked)', () => {
  function makeWriteMock(error: { message: string } | null = null) {
    const insert = vi.fn(async () => ({ error }));
    const upsert = vi.fn(async () => ({ error }));
    const update = vi.fn(() => ({ eq: vi.fn(async () => ({ error })) }));
    const from = vi.fn(() => ({ insert, upsert, update }));
    return { client: { from } as unknown as SupabaseClient, from, insert, upsert, update };
  }

  it('persists student, attendance, marks, append-only fee payment, waiver & audit log', async () => {
    const m = makeWriteMock(null);

    const sRes = await upsertStudentSupabase(
      {
        id: 'st-1',
        studentCode: 'ASWJ-2026-0001',
        rollNumber: '1',
        fullName: 'Ahmad',
        fatherName: 'Ali',
        classId: 'cls-1',
        sessionId: 'sess-1',
        admissionDate: '2026-09-01',
        quranProgress: 'Para 2',
        status: 'active',
        createdAt: '2026-09-01T00:00:00Z',
        updatedAt: '2026-09-01T00:00:00Z',
      },
      m.client
    );
    expect(sRes.ok).toBe(true);

    const aRes = await upsertAttendanceRecordSupabase(
      {
        id: 'att-1',
        sessionId: 'sess-1',
        attendancePeriodId: 'p-1',
        studentId: 'st-1',
        presentDays: 24,
        updatedAt: '2026-09-30T00:00:00Z',
      },
      m.client
    );
    expect(aRes.ok).toBe(true);

    const mkRes = await upsertStudentMarkSupabase(
      {
        id: 'mk-1',
        sessionId: 'sess-1',
        studentId: 'st-1',
        subjectId: 'sub-1',
        obtainedMarks: 48,
        isAbsent: false,
        updatedAt: '2026-12-01T00:00:00Z',
      },
      m.client
    );
    expect(mkRes.ok).toBe(true);

    const pRes = await insertFeePaymentSupabase(
      {
        id: 'fp-1',
        feeAccountId: 'fa-1',
        sessionId: 'sess-1',
        studentId: 'st-1',
        receiptNumber: 'RCPT-2026-00001',
        amount: 1500,
        paymentDate: '2026-12-10',
        paymentMethod: 'cash',
        entryType: 'payment',
        createdAt: '2026-12-10T00:00:00Z',
      },
      m.client
    );
    expect(pRes.ok).toBe(true);
    expect(m.insert).toHaveBeenCalled();

    const wRes = await insertFeeWaiverSupabase(
      {
        id: 'fw-1',
        feeAccountId: 'fa-1',
        sessionId: 'sess-1',
        studentId: 'st-1',
        amount: 500,
        reason: 'Scholarship',
        approvedDate: '2026-12-11',
        status: 'approved',
        createdAt: '2026-12-11T00:00:00Z',
      },
      m.client
    );
    expect(wRes.ok).toBe(true);

    const revRes = await revokeFeeWaiverSupabase('fw-1', m.client);
    expect(revRes.ok).toBe(true);

    const audRes = await insertAuditLogSupabase('RECORD_FEE_PAYMENT', 'fee_payment', 'fp-1', { amount: 1500 }, m.client);
    expect(audRes.ok).toBe(true);
  });

  it('surfaces error and returns ok:false when a Supabase write rejects', async () => {
    const m = makeWriteMock({ message: 'RLS policy violation' });
    const res = await insertFeePaymentSupabase(
      {
        id: 'fp-bad',
        feeAccountId: 'fa-1',
        sessionId: 'sess-1',
        studentId: 'st-1',
        receiptNumber: 'RCPT-BAD',
        amount: 100,
        paymentDate: '2026-12-10',
        paymentMethod: 'cash',
        entryType: 'payment',
        createdAt: '2026-12-10T00:00:00Z',
      },
      m.client
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('RLS policy violation');
  });

  it('converts a base64 photo dataUrl to a File for Storage restore', () => {
    const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const file = dataUrlToFile(dataUrl, 'student-1');
    expect(file).not.toBeNull();
    expect(file?.type).toBe('image/png');
    expect(file?.name).toBe('student-1.png');
  });

  it('attaches valid Maktab UUID to audit_logs inserts and omits non-UUID slugs', async () => {
    const payloads: Record<string, unknown>[] = [];
    const client = {
      from: vi.fn(() => ({
        insert: vi.fn(async (p: Record<string, unknown>) => {
          payloads.push(p);
          return { error: null };
        }),
      })),
    } as unknown as SupabaseClient;

    const validUuid = '770e8400-e29b-41d4-a716-446655440000';
    const r1 = await insertAuditLogSupabase('CREATE_STUDENT', 'student', 's1', { code: 'A1' }, client, validUuid);
    const r2 = await insertAuditLogSupabase('CREATE_STUDENT', 'student', 's2', undefined, client, 'not-a-uuid');

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(payloads[0].maktab_id).toBe(validUuid);
    expect(payloads[1].maktab_id).toBeUndefined();
  });

  it('deleteClassSupabase chains .select(id) and fails loudly when 0 rows deleted or FK blocks', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';

    // 1. Silent 0-row deletion (missing DELETE RLS policy) -> MUST return ok: false!
    const zeroRowClient = {
      from: vi.fn(() => ({
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(async () => ({ data: [], error: null })),
            })),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    const zeroRes = await deleteClassSupabase('cls-1', zeroRowClient, maktabUuid);
    expect(zeroRes.ok).toBe(false);
    expect(zeroRes.error).toContain('0 rows affected');

    // 2. Real row deletion returns [{ id }] -> ok: true
    const okSelect = vi.fn(async () => ({ data: [{ id: 'cls-1' }], error: null }));
    const okClient = {
      from: vi.fn(() => ({
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({ select: okSelect })),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    const okRes = await deleteClassSupabase('cls-1', okClient, maktabUuid);
    expect(okRes.ok).toBe(true);
    expect(okSelect).toHaveBeenCalledWith('id');

    // 3. FK restriction (23503) surfaces clear reassign/archive guidance
    const fkClient = {
      from: vi.fn(() => ({
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(async () => ({
                data: null,
                error: {
                  code: '23503',
                  message: 'update or delete on table "classes" violates foreign key constraint "exam_results_class_id_fkey" on table "exam_results"',
                },
              })),
            })),
          })),
        })),
      })),
    } as unknown as SupabaseClient;

    const fkRes = await deleteClassSupabase('cls-1', fkClient, maktabUuid);
    expect(fkRes.ok).toBe(false);
    expect(fkRes.error).toContain('archive the class');
  });

  it('persists 006 student fee plan fields and entry_source/fee_month in Supabase writes and fallback save', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sessionUuid = '660e8400-e29b-41d4-a716-446655440000';
    const studentUuid = '770e8400-e29b-41d4-a716-446655440000';
    const upserts: Record<string, Record<string, unknown>> = {};
    const inserts: Record<string, unknown>[] = [];

    const client = {
      rpc: vi.fn(async (fn: string) => {
        if (fn === 'save_student_fee_plan') {
          return { data: null, error: { code: 'PGRST202', message: 'save_student_fee_plan not found' } };
        }
        return {
          data: { payments_posted: 1, amount_posted: 500, skipped_existing: 0 },
          error: null,
        };
      }),
      from: vi.fn((table: string) => ({
        upsert: vi.fn(async (payload: Record<string, unknown>) => {
          upserts[table] = payload;
          return { error: null };
        }),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(async () => ({ error: null })),
          })),
        })),
        insert: vi.fn(async (payload: Record<string, unknown>) => {
          inserts.push(payload);
          return { error: null };
        }),
      })),
    } as unknown as SupabaseClient;

    const stRes = await upsertStudentSupabase(
      {
        id: studentUuid,
        maktabId: maktabUuid,
        studentCode: 'ASWJ-2026-0001',
        rollNumber: '1',
        fullName: 'Ikhlas Riyaz',
        fatherName: 'Riyaz Ahmad',
        classId: 'cls-1',
        sessionId: sessionUuid,
        admissionDate: '2026-09-01',
        quranProgress: 'Nazra',
        status: 'active',
        feePaymentMode: 'auto',
        monthlyFeeAmount: 500,
        autoStartMonth: '2026-12',
        autoDeductDay: 5,
        legacyArrearsAmount: 200,
        createdAt: '2026-09-01T00:00:00Z',
        updatedAt: '2026-12-29T00:00:00Z',
      },
      client,
      maktabUuid
    );
    expect(stRes.ok).toBe(true);
    expect(upserts.students).toMatchObject({
      fee_payment_mode: 'auto',
      monthly_fee_amount: 500,
      auto_start_month: '2026-12',
      auto_deduct_day: 5,
      legacy_arrears_amount: 200,
    });

    const payRes = await insertFeePaymentSupabase(
      {
        id: 'fp-1',
        feeAccountId: 'fa-1',
        sessionId: sessionUuid,
        studentId: studentUuid,
        receiptNumber: 'AUTO-202612-ASWJ-2026-0001',
        amount: 500,
        paymentDate: '2026-12-05',
        paymentMethod: 'other',
        entryType: 'payment',
        entrySource: 'auto_deduct',
        feeMonth: '2026-12',
        coveredFromDate: '2026-12-01',
        coveredTillDate: '2026-12-31',
        createdAt: '2026-12-05T00:00:00Z',
      },
      client,
      maktabUuid
    );
    expect(payRes.ok).toBe(true);
    expect(inserts[0]).toMatchObject({
      entry_source: 'auto_deduct',
      fee_month: '2026-12',
      covered_from_date: '2026-12-01',
      covered_till_date: '2026-12-31',
    });

    const planRes = await saveStudentFeePlanSupabase(
      {
        studentId: studentUuid,
        maktabId: maktabUuid,
        sessionId: sessionUuid,
        isActiveStudent: true,
        feePaymentMode: 'auto',
        monthlyFeeAmount: 500,
        applicableFeeTotal: 500,
        autoStartMonth: '2026-12',
        autoDeductDay: 5,
        legacyArrearsAmount: 200,
      },
      client
    );
    expect(planRes.ok).toBe(true);
    expect(upserts.fee_accounts).toMatchObject({
      session_id: sessionUuid,
      student_id: studentUuid,
      total_applicable_fee: 500,
      maktab_id: maktabUuid,
    });
    expect(planRes.autoResult?.payments_posted).toBe(1);

    const actErr = await setActiveAcademicSessionSupabase('invalid-slug', sessionUuid, client);
    expect(actErr.ok).toBe(false);
    const delErr = await deleteAcademicSessionSupabase(sessionUuid, 'invalid-slug', client);
    expect(delErr.ok).toBe(false);
  });

  it('deletes session cleanly via atomic detach RPC, surfaces 0-row RLS failure on fallback, and reassigns student sessions', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sessionUuid = '660e8400-e29b-41d4-a716-446655440000';
    const targetSessionUuid = '770e8400-e29b-41d4-a716-446655440000';
    const studentUuid = '880e8400-e29b-41d4-a716-446655440000';

    // 1. Atomic RPC delete with detach / move
    const rpc = vi.fn(async () => ({
      data: { ok: true, detachedStudentsCount: 3, nextActiveSessionId: targetSessionUuid },
      error: null,
    }));
    const clientRpc = { rpc } as unknown as SupabaseClient;
    const resRpc = await deleteAcademicSessionWithDetachSupabase(
      sessionUuid,
      maktabUuid,
      targetSessionUuid,
      clientRpc
    );
    expect(resRpc.ok).toBe(true);
    expect(resRpc.detachedStudentsCount).toBe(3);
    expect(resRpc.nextActiveSessionId).toBe(targetSessionUuid);
    expect(rpc).toHaveBeenCalledWith('delete_academic_session_with_detach', {
      p_maktab_id: maktabUuid,
      p_session_id: sessionUuid,
      p_target_session_id: targetSessionUuid,
    });

    // 2. Fallback when RPC isn't installed yet: detaches students then strictly rejects silent 0-row RLS delete
    const updateEq2 = vi.fn(async () => ({ error: null }));
    const updateEq1 = vi.fn(() => ({ eq: updateEq2 }));
    const studentUpdate = vi.fn(() => ({ eq: updateEq1 }));
    const fallbackClient = {
      rpc: vi.fn(async () => ({ data: null, error: { code: '42883', message: 'function missing' } })),
      from: vi.fn((table: string) => {
        if (table === 'students') {
          return { update: studentUpdate };
        }
        return {
          delete: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(async () => ({ data: [], error: null })),
              })),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const zeroRowRes = await deleteAcademicSessionWithDetachSupabase(sessionUuid, maktabUuid, null, fallbackClient);
    expect(studentUpdate).toHaveBeenCalledWith({ session_id: null });
    expect(zeroRowRes.ok).toBe(false);
    expect(zeroRowRes.error).toContain('0 rows affected');

    // 3. Reassign single or bulk student sessions (validates UUID & allows null -> No Session)
    const selectMock = vi.fn(async () => ({ data: [{ id: studentUuid }], error: null }));
    const eqMock = vi.fn(() => ({ select: selectMock }));
    const inMock = vi.fn(() => ({ eq: eqMock }));
    const assignUpdate = vi.fn(() => ({ in: inMock }));
    const assignClient = {
      from: vi.fn(() => ({ update: assignUpdate })),
    } as unknown as SupabaseClient;

    const moveRes = await assignStudentsSessionSupabase([studentUuid], maktabUuid, targetSessionUuid, assignClient);
    expect(moveRes.ok).toBe(true);
    expect(moveRes.updatedCount).toBe(1);
    expect(assignUpdate).toHaveBeenCalledWith({ session_id: targetSessionUuid });

    const detachRes = await assignStudentsSessionSupabase([studentUuid], maktabUuid, null, assignClient);
    expect(detachRes.ok).toBe(true);
    expect(assignUpdate).toHaveBeenCalledWith({ session_id: null });

    const badMaktab = await assignStudentsSessionSupabase([studentUuid], 'not-a-uuid', targetSessionUuid, assignClient);
    expect(badMaktab.ok).toBe(false);
  });

  it('handles student permanent delete via RPC cleanup, safe empty fee_account fallback, and entity-aware 23503 blocking without "Cannot delete class"', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const studentUuid = '880e8400-e29b-41d4-a716-446655440000';

    // 1. Atomic cascade RPC (confirmForce=false) succeeds cleanly when student only has empty auto fee_accounts
    const rpcOk = vi.fn(async () => ({ error: null }));
    const rpcClient = { rpc: rpcOk } as unknown as SupabaseClient;
    const rpcRes = await deleteStudentSupabase(studentUuid, rpcClient, maktabUuid);
    expect(rpcRes.ok).toBe(true);
    expect(rpcOk).toHaveBeenCalledWith('permanently_delete_student_cascade', {
      p_student_id: studentUuid,
      p_confirm_force: false,
    });

    // 2. Real FK 23503 error returns student-specific guidance (NEVER "Cannot delete class")
    const fkRpcErr = {
      rpc: vi.fn(async () => ({
        error: {
          code: '23503',
          message:
            'update or delete on table "students" violates foreign key constraint "exam_results_student_id_fkey" on table "exam_results"',
          details: 'still referenced from table "exam_results"',
        },
      })),
    } as unknown as SupabaseClient;
    const blockedRes = await deleteStudentSupabase(studentUuid, fkRpcErr, maktabUuid);
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.error).not.toMatch(/Cannot delete class/i);
    expect(blockedRes.error).toContain('Archive the student instead');

    // 3. Fallback (42883 RPC missing): cleans unreferenced empty fee_accounts row & retries delete cleanly
    let studentDeleteAttempts = 0;
    const fallbackDeleteClient = {
      rpc: vi.fn(async () => ({ error: { code: '42883', message: 'function not found' } })),
      from: vi.fn((table: string) => {
        if (table === 'fee_payments' || table === 'fee_waivers') {
          return {
            select: vi.fn(() => ({
              eq: vi.fn(() => ({
                limit: vi.fn(async () => ({ data: [], error: null })),
              })),
            })),
          };
        }
        if (table === 'fee_accounts') {
          return {
            delete: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(async () => ({ error: null })),
              })),
            })),
          };
        }
        return {
          delete: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(async () => {
                studentDeleteAttempts += 1;
                if (studentDeleteAttempts === 1) {
                  return {
                    error: {
                      code: '23503',
                      message:
                        'update or delete on table "students" violates foreign key constraint "fee_accounts_student_id_fkey"',
                      details: 'still referenced from table "fee_accounts"',
                    },
                  };
                }
                return { error: null };
              }),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const cleanFallbackRes = await deleteStudentSupabase(studentUuid, fallbackDeleteClient, maktabUuid);
    expect(cleanFallbackRes.ok).toBe(true);
    expect(studentDeleteAttempts).toBe(2);
  });

  it('persists exam_field_templates with 018 group headers and falls back gracefully if 018 columns are pending', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const upsertPayloads: Record<string, unknown>[] = [];
    let attempt = 0;

    const mockClient = {
      from: vi.fn((table: string) => {
        if (table !== 'exam_field_templates') return {};
        return {
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            attempt += 1;
            upsertPayloads.push(payload);
            if (attempt === 1) {
              return { error: { message: 'column "first_assessment_label" of relation "exam_field_templates" does not exist' } };
            }
            return { error: null };
          }),
        };
      }),
    } as unknown as SupabaseClient;

    const res = await upsertExamFieldTemplateSupabase(
      {
        firstAssessmentLabel: 'Oral Eval',
        firstAssessmentTotalLabel: 'Oral Subtotal',
        secondAssessmentLabel: 'Written Test',
        quranFields: [
          { id: 'qf-adayegi', key: 'adayigi', group: 'quran', label: 'Adayigi', maxMarks: 50, order: 0 },
          { id: 'qf-rawanee', key: 'rawani', group: 'quran', label: 'Rawani', maxMarks: 30, order: 1 },
          { id: 'qf-lehja', key: 'tajweed_qawaid', group: 'quran', label: 'Tajweed & Qawaid', maxMarks: 20, order: 2 },
        ],
        deeniyaatFields: [
          { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat', label: 'Deeniyat', maxMarks: 100, order: 0 },
        ],
        attendanceLabel: 'Hazri',
        attendanceMaxMarks: 100,
        updatedAt: '2026-12-30T10:00:00Z',
      },
      maktabUuid,
      mockClient
    );

    expect(res.ok).toBe(true);
    expect(attempt).toBe(2);
    expect(upsertPayloads[0].first_assessment_label).toBe('Oral Eval');
    expect(upsertPayloads[0].first_assessment_total_label).toBe('Oral Subtotal');
    expect(upsertPayloads[0].second_assessment_label).toBe('Written Test');
    expect(upsertPayloads[1].first_assessment_label).toBeUndefined();
    expect(upsertPayloads[1].attendance_label).toBe('Hazri');
  });

  it('safely clamps legacy 005 exam_results scalar columns while storing custom max totals > 100', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const examUuid = '660e8400-e29b-41d4-a716-446655440001';
    const studentUuid = '770e8400-e29b-41d4-a716-446655440002';
    const classUuid = '880e8400-e29b-41d4-a716-446655440003';
    const sessionUuid = '990e8400-e29b-41d4-a716-446655440004';
    const payloads: Record<string, unknown>[] = [];

    const client = {
      from: vi.fn(() => ({
        upsert: vi.fn(async (payload: Record<string, unknown>) => {
          payloads.push(payload);
          return { error: null };
        }),
      })),
    } as unknown as SupabaseClient;

    const saveRes = await upsertSavedExamResultRecordSupabase(
      {
        id: 'er-custom-big',
        sessionId: sessionUuid,
        classId: classUuid,
        studentId: studentUuid,
        examType: 'yearly',
        examDate: '2026-12-30',
        examStatus: 'published',
        quranAdayegi: 75,
        quranRawanee: 45,
        quranLehja: 30,
        quranObtained: 140,
        quranMax: 150,
        deeniyaatObtained: 115,
        deeniyaatMax: 120,
        attendanceObtained: 108,
        attendanceMax: 120,
        grandObtained: 363,
        grandMax: 390,
        percentage: 93.08,
        updatedAt: '2026-12-30T10:00:00Z',
      },
      maktabUuid,
      client,
      examUuid
    );

    expect(saveRes.ok).toBe(true);
    expect(Number(payloads[0].quran_adayegi)).toBeLessThanOrEqual(50);
    expect(Number(payloads[0].quran_rawanee)).toBeLessThanOrEqual(30);
    expect(Number(payloads[0].quran_lehja)).toBeLessThanOrEqual(20);
    expect(Number(payloads[0].deeniyaat_marks)).toBeLessThanOrEqual(100);
    expect(Number(payloads[0].attendance_marks)).toBeLessThanOrEqual(100);
    expect(payloads[0].custom_quran_total).toBe(140);
    expect(payloads[0].custom_deeniyaat_total).toBe(115);
    expect(payloads[0].custom_grand_total).toBe(363);
    expect(payloads[0].overall_max_total).toBe(390);
  });
});
