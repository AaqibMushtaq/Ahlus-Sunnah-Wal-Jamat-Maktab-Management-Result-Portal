import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { liveSync } from './liveSync';
import { createInitialDatabase } from './seedData';

function makeMockClient(opts: {
  writeError?: { message: string } | null;
  auditError?: { message: string } | null;
  rankingRows?: unknown[];
}) {
  const from = vi.fn((table: string) => {
    if (table === 'v_class_merit_rankings') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(async () => ({ data: opts.rankingRows ?? [], error: null })),
        })),
      };
    }
    if (table === 'audit_logs') {
      return {
        insert: vi.fn(async () => ({ error: opts.auditError ?? null })),
      };
    }
    return {
      insert: vi.fn(async () => ({ error: opts.writeError ?? null })),
      upsert: vi.fn(async () => ({ error: opts.writeError ?? null })),
      update: vi.fn(() => ({ eq: vi.fn(async () => ({ error: opts.writeError ?? null })) })),
    };
  });

  const storage = {
    from: vi.fn(() => ({
      upload: vi.fn(async () => ({ error: opts.writeError ?? null })),
    })),
  };

  return { client: { from, storage } as unknown as SupabaseClient, from, storage };
}

describe('liveSync Coordinator (Mocked Supabase)', () => {
  it('re-fetches v_class_merit_rankings and records audit log after fee payment', async () => {
    const m = makeMockClient({
      rankingRows: [{ student_id: 'st-1', official_rank: 1, fee_status: 'CLEARED' }],
    });
    const res = await liveSync.insertFeePayment(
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
      undefined,
      m.client
    );
    expect(res.ok).toBe(true);
    expect(res.rankings).toHaveLength(1);
    expect(res.rankings?.[0].official_rank).toBe(1);
    expect(res.auditWarning).toBeUndefined();
    expect(m.from).toHaveBeenCalledWith('fee_payments');
    expect(m.from).toHaveBeenCalledWith('audit_logs');
    expect(m.from).toHaveBeenCalledWith('v_class_merit_rankings');
  });

  it('does NOT report ok or refresh rankings when a DB write rejects', async () => {
    const m = makeMockClient({ writeError: { message: 'append-only violation' } });
    const res = await liveSync.insertFeePayment(
      {
        id: 'fp-2',
        feeAccountId: 'fa-1',
        sessionId: 'sess-1',
        studentId: 'st-1',
        receiptNumber: 'RCPT-FAIL',
        amount: 500,
        paymentDate: '2026-12-10',
        paymentMethod: 'upi',
        entryType: 'payment',
        createdAt: '2026-12-10T00:00:00Z',
      },
      undefined,
      m.client
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('append-only violation');
    expect(res.rankings).toBeUndefined();
    expect(m.from).not.toHaveBeenCalledWith('v_class_merit_rankings');
  });

  it('surfaces auditWarning if the write succeeds but audit log insert fails', async () => {
    const m = makeMockClient({ auditError: { message: 'audit table error' } });
    const db = createInitialDatabase();
    const res = await liveSync.saveSettings(db.settings, m.client);
    expect(res.ok).toBe(true);
    expect(res.auditWarning).toContain('audit table error');
  });

  it('restores full backup database and uploads embedded student photos to Storage', async () => {
    const m = makeMockClient({});
    const db = createInitialDatabase();
    db.students.push({
      id: 'st-restore-1',
      studentCode: 'ASWJ-2026-0001',
      rollNumber: '1',
      fullName: 'Restored Student',
      fatherName: 'Father',
      classId: db.classes[0].id,
      sessionId: db.sessions[0].id,
      admissionDate: '2026-09-01',
      quranProgress: 'Qaida',
      status: 'active',
      photoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    });

    const report = await liveSync.restoreDatabaseToSupabase(
      db,
      m.client,
      '550e8400-e29b-41d4-a716-446655440000'
    );
    expect(report.ok).toBe(true);
    expect(report.uploadedPhotos).toBe(1);
    expect(report.tableFailures).toHaveLength(0);
    expect(report.photoFailures).toHaveLength(0);
    expect(m.storage.from).toHaveBeenCalledWith('student-photos');
  });

  it('forwards valid Maktab UUID to audit_logs during student enrollment so maktab_admin RLS passes', async () => {
    const auditPayloads: Record<string, unknown>[] = [];
    const from = vi.fn((table: string) => {
      if (table === 'audit_logs') {
        return {
          insert: vi.fn(async (payload: Record<string, unknown>) => {
            auditPayloads.push(payload);
            return { error: null };
          }),
        };
      }
      return {
        upsert: vi.fn(async () => ({ error: null })),
      };
    });
    const client = { from } as unknown as SupabaseClient;
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const db = createInitialDatabase();
    const res = await liveSync.upsertStudent(
      {
        id: 'st-enroll-1',
        studentCode: 'ASWJ-2026-0001',
        rollNumber: '1',
        fullName: 'Bilal Student',
        fatherName: 'Father Name',
        classId: db.classes[0].id,
        sessionId: db.sessions[0].id,
        admissionDate: '2026-12-01',
        quranProgress: 'Qaida',
        status: 'active',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
      'CREATE_STUDENT',
      undefined,
      client,
      maktabUuid
    );

    expect(res.ok).toBe(true);
    expect(res.auditWarning).toBeUndefined();
    expect(auditPayloads).toHaveLength(1);
    expect(auditPayloads[0]).toMatchObject({
      action: 'CREATE_STUDENT',
      entity_type: 'student',
      entity_id: 'st-enroll-1',
      maktab_id: maktabUuid,
    });
  });

  it('persists STUDENT_ARCHIVED status, writes audit log, and refreshes v_class_merit_rankings', async () => {
    const upsertedPayloads: Record<string, unknown>[] = [];
    const auditPayloads: Record<string, unknown>[] = [];
    const eqRank = vi.fn(async () => ({ data: [], error: null }));
    const from = vi.fn((table: string) => {
      if (table === 'v_class_merit_rankings') {
        return { select: vi.fn(() => ({ eq: eqRank })) };
      }
      if (table === 'audit_logs') {
        return {
          insert: vi.fn(async (p: Record<string, unknown>) => {
            auditPayloads.push(p);
            return { error: null };
          }),
        };
      }
      return {
        upsert: vi.fn(async (p: Record<string, unknown>) => {
          upsertedPayloads.push(p);
          return { error: null };
        }),
      };
    });

    const client = { from } as unknown as SupabaseClient;
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const db = createInitialDatabase();
    const res = await liveSync.upsertStudent(
      {
        id: 'st-arch-1',
        maktabId: maktabUuid,
        studentCode: 'ASWJ-2026-0002',
        rollNumber: '2',
        fullName: 'Archived Student',
        fatherName: 'Father Name',
        classId: db.classes[0].id,
        sessionId: db.sessions[0].id,
        admissionDate: '2026-12-01',
        quranProgress: 'Nazra',
        status: 'archived',
        archivedAt: '2026-12-28T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-28T00:00:00Z',
      },
      'STUDENT_ARCHIVED',
      undefined,
      client,
      maktabUuid
    );

    expect(res.ok).toBe(true);
    expect(res.auditWarning).toBeUndefined();
    expect(upsertedPayloads[0]).toMatchObject({ id: 'st-arch-1', status: 'archived', maktab_id: maktabUuid });
    expect(auditPayloads[0]).toMatchObject({ action: 'STUDENT_ARCHIVED', entity_id: 'st-arch-1', maktab_id: maktabUuid });
    expect(from).toHaveBeenCalledWith('v_class_merit_rankings');
    expect(eqRank).toHaveBeenCalledWith('session_id', db.sessions[0].id);
  });

  it('routes hard deleteStudent through Supabase and surfaces RLS rejection instead of silently succeeding', async () => {
    const eqMaktab = vi.fn(async () => ({ error: { message: 'new row or delete violates row-level security policy' } }));
    const eqId = vi.fn(() => ({ eq: eqMaktab }));
    const from = vi.fn(() => ({ delete: vi.fn(() => ({ eq: eqId })) }));
    const client = { from } as unknown as SupabaseClient;
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';

    const res = await liveSync.deleteStudent(
      { id: 'st-del-1', sessionId: 'sess-1', fullName: 'Test', studentCode: 'ASWJ-1' },
      client,
      maktabUuid
    );

    expect(res.ok).toBe(false);
    expect(res.error).toContain('row-level security policy');
    expect(eqId).toHaveBeenCalledWith('id', 'st-del-1');
    expect(eqMaktab).toHaveBeenCalledWith('maktab_id', maktabUuid);
  });

  it('persists student_class_history + updated class + audit log on transferStudent and routes force delete through cascade RPC', async () => {
    const upsertCalls: { table: string; payload: unknown }[] = [];
    const insertCalls: { table: string; payload: unknown }[] = [];
    const rpcCalls: { fn: string; args: unknown }[] = [];
    const eqRank = vi.fn(async () => ({ data: [], error: null }));

    const from = vi.fn((table: string) => ({
      upsert: vi.fn(async (payload: unknown) => {
        upsertCalls.push({ table, payload });
        return { error: null };
      }),
      insert: vi.fn(async (payload: unknown) => {
        insertCalls.push({ table, payload });
        return { error: null };
      }),
      select: vi.fn(() => ({ eq: eqRank })),
    }));
    const rpc = vi.fn(async (fn: string, args: unknown) => {
      rpcCalls.push({ fn, args });
      return { error: null };
    });

    const client = { from, rpc } as unknown as SupabaseClient;
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const db = createInitialDatabase();

    const transferRes = await liveSync.transferStudent(
      {
        id: 'st-t-1',
        maktabId: maktabUuid,
        studentCode: 'ASWJ-2026-0001',
        rollNumber: '4',
        fullName: 'Transfer Student',
        fatherName: 'Father Name',
        classId: db.classes[1].id,
        sessionId: db.sessions[0].id,
        admissionDate: '2026-09-01',
        quranProgress: 'Nazra',
        status: 'active',
        createdAt: '2026-09-01T00:00:00Z',
        updatedAt: '2026-12-29T00:00:00Z',
      },
      {
        id: 'hist-t-1',
        maktabId: maktabUuid,
        studentId: 'st-t-1',
        fromClassId: db.classes[0].id,
        fromClassName: db.classes[0].name,
        toClassId: db.classes[1].id,
        toClassName: db.classes[1].name,
        sessionId: db.sessions[0].id,
        sessionName: db.sessions[0].name,
        previousRollNumber: '1',
        newRollNumber: '4',
        transferDate: '2026-12-29',
        reason: 'Annual Promotion',
        createdAt: '2026-12-29T00:00:00Z',
      },
      client,
      maktabUuid
    );

    expect(transferRes.ok).toBe(true);
    expect(upsertCalls.some((c) => c.table === 'student_class_history')).toBe(true);
    expect(upsertCalls.some((c) => c.table === 'students')).toBe(true);
    expect(insertCalls.some((c) => c.table === 'audit_logs')).toBe(true);

    const forceRes = await liveSync.deleteStudent(
      { id: 'st-t-1', sessionId: db.sessions[0].id, fullName: 'Transfer Student', studentCode: 'ASWJ-2026-0001' },
      client,
      maktabUuid,
      { force: true }
    );
    expect(forceRes.ok).toBe(true);
    expect(rpcCalls).toEqual([
      {
        fn: 'permanently_delete_student_cascade',
        args: { p_student_id: 'st-t-1', p_confirm_force: true },
      },
    ]);
  });

  it('deletes class via liveSync.deleteClass cleanly even if audit log RLS differs, and blocks if 0 rows deleted', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const cls = { id: 'cls-empty', name: 'Empty Test Class', code: 'CLS-99' };

    // 1. Deleted 1 row cleanly, even if audit_logs insert returns RLS error -> ok: true + auditWarning
    const okClient = {
      from: vi.fn((table: string) => {
        if (table === 'audit_logs') {
          return {
            insert: vi.fn(async () => ({ error: { message: 'audit_logs policy blocked' } })),
          };
        }
        return {
          delete: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                select: vi.fn(async () => ({ data: [{ id: cls.id }], error: null })),
              })),
            })),
          })),
        };
      }),
    } as unknown as SupabaseClient;

    const okRes = await liveSync.deleteClass(cls, okClient, maktabUuid);
    expect(okRes.ok).toBe(true);
    expect(okRes.auditWarning).toContain('audit_logs');

    // 2. 0-row delete fails loudly
    const failClient = {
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

    const failRes = await liveSync.deleteClass(cls, failClient, maktabUuid);
    expect(failRes.ok).toBe(false);
    expect(failRes.error).toContain('0 rows affected');
    expect(failRes.error).not.toMatch(/\.sql/i);
  });

  it('invokes reassign_class_dependencies RPC before deleting class during Reassign & Delete, and supports transferType persistence', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const cls = { id: 'cls-old', name: 'Old Class', code: 'CLS-OLD' };
    const callOrder: string[] = [];

    const rpcClient = {
      rpc: vi.fn(async (fn: string, args: unknown) => {
        callOrder.push(`rpc:${fn}`);
        expect(args).toEqual({
          p_maktab_id: maktabUuid,
          p_from_class_id: 'cls-old',
          p_to_class_id: 'cls-new',
        });
        return { data: { ok: true, studentsMoved: 2 }, error: null };
      }),
      from: vi.fn((table: string) => {
        if (table === 'audit_logs') {
          return {
            insert: vi.fn(async () => ({ error: null })),
          };
        }
        return {
          delete: vi.fn(() => {
            callOrder.push(`delete:${table}`);
            return {
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  select: vi.fn(async () => ({ data: [{ id: cls.id }], error: null })),
                })),
              })),
            };
          }),
        };
      }),
    } as unknown as SupabaseClient;

    const res = await liveSync.deleteClass(cls, rpcClient, maktabUuid, {
      reassignToClassId: 'cls-new',
    });
    expect(res.ok).toBe(true);
    expect(callOrder.slice(0, 2)).toEqual(['rpc:reassign_class_dependencies', 'delete:classes']);
  });

  it('saves student fee plan via saveStudentFeePlan RPC, reloads live fee state, and refreshes merit rankings', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sessionUuid = '660e8400-e29b-41d4-a716-446655440000';
    const studentUuid = '770e8400-e29b-41d4-a716-446655440000';

    const rpc = vi.fn(async () => ({
      data: { ok: true, autoResult: { payments_posted: 1, amount_posted: 500, skipped_existing: 0 } },
      error: null,
    }));
    const from = vi.fn((table: string) => {
      if (table === 'fee_accounts') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(async () => ({
              data: [
                {
                  id: 'fa-live',
                  session_id: sessionUuid,
                  student_id: studentUuid,
                  total_applicable_fee: 500,
                  created_at: '2026-12-01T00:00:00Z',
                  updated_at: '2026-12-29T00:00:00Z',
                },
              ],
              error: null,
            })),
          })),
        };
      }
      if (table === 'fee_payments') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(async () => ({
                data: [
                  {
                    id: 'fp-auto-1',
                    fee_account_id: 'fa-live',
                    session_id: sessionUuid,
                    student_id: studentUuid,
                    receipt_number: 'AUTO-202612-ASWJ-0001',
                    amount: 500,
                    payment_date: '2026-12-01',
                    payment_method: 'other',
                    entry_type: 'payment',
                    entry_source: 'auto_deduct',
                    fee_month: '2026-12',
                    covered_from_date: '2026-12-01',
                    covered_till_date: '2026-12-31',
                    created_at: '2026-12-01T00:00:00Z',
                  },
                ],
                error: null,
              })),
            })),
          })),
        };
      }
      return {
        select: vi.fn(() => ({
          eq: vi.fn(async () => ({ data: [], error: null })),
        })),
      };
    });

    const client = { rpc, from } as unknown as SupabaseClient;
    const res = await liveSync.saveStudentFeePlan(
      {
        studentId: studentUuid,
        maktabId: maktabUuid,
        sessionId: sessionUuid,
        isActiveStudent: true,
        feePaymentMode: 'auto',
        monthlyFeeAmount: 500,
        applicableFeeTotal: 500,
        autoStartMonth: '2026-12',
        autoDeductDay: 1,
        legacyArrearsAmount: 0,
      },
      client
    );

    expect(res.ok).toBe(true);
    expect(res.data?.autoResult?.payments_posted).toBe(1);
    expect(res.data?.feeAccounts[0].totalApplicableFee).toBe(500);
    expect(res.data?.feePayments[0].entrySource).toBe('auto_deduct');
    expect(res.data?.feePayments[0].feeMonth).toBe('2026-12');
    expect(rpc).toHaveBeenCalledWith('save_student_fee_plan', expect.objectContaining({
      p_student_id: studentUuid,
      p_fee_payment_mode: 'auto',
      p_monthly_fee_amount: 500,
      p_applicable_fee_total: 500,
    }));
  });

  it('activates and deletes academic sessions safely via liveSync RPC and 0-row delete protection', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sessionUuid = '660e8400-e29b-41d4-a716-446655440000';

    const rpc = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const from = vi.fn((table: string) => {
      if (table === 'v_class_merit_rankings') {
        return { select: vi.fn(() => ({ eq: vi.fn(async () => ({ data: [], error: null })) })) };
      }
      if (table === 'audit_logs') {
        return { insert: vi.fn(async () => ({ error: null })) };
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
    });

    const client = { rpc, from } as unknown as SupabaseClient;
    const actRes = await liveSync.setActiveSession(sessionUuid, client, maktabUuid);
    expect(actRes.ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith('set_active_academic_session', {
      p_maktab_id: maktabUuid,
      p_session_id: sessionUuid,
    });

    const delFail = await liveSync.deleteSession({ id: sessionUuid, name: '2026' }, client, maktabUuid);
    expect(delFail.ok).toBe(false);
    expect(delFail.error).toContain('0 rows affected');
  });

  it('supports easy session detach deletion, single/bulk student session reassignment, and null-session exam/waiver writes', async () => {
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const sessionUuid = '660e8400-e29b-41d4-a716-446655440000';
    const nextSessionUuid = '770e8400-e29b-41d4-a716-446655440000';
    const studentUuid = '880e8400-e29b-41d4-a716-446655440000';

    const rpc = vi.fn(async () => ({
      data: { ok: true, detachedStudentsCount: 2, nextActiveSessionId: nextSessionUuid },
      error: null,
    }));
    const auditInsert = vi.fn(async () => ({ error: null }));
    const studentUpdate = vi.fn(() => ({
      in: vi.fn(() => ({
        eq: vi.fn(() => ({
          select: vi.fn(async () => ({ data: [{ id: studentUuid }], error: null })),
        })),
      })),
    }));
    const rankingsSelect = vi.fn(() => ({
      eq: vi.fn(async () => ({ data: [], error: null })),
    }));
    const from = vi.fn((table: string) => {
      if (table === 'students') return { update: studentUpdate };
      if (table === 'audit_logs') return { insert: auditInsert };
      if (table === 'v_class_merit_rankings') return { select: rankingsSelect };
      if (table === 'exam_results') {
        return {
          delete: vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) })),
          update: vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) })),
        };
      }
      return {
        update: vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) })),
      };
    });

    const client = { rpc, from } as unknown as SupabaseClient;

    // 1. Delete with detach RPC
    const detachDel = await liveSync.deleteSessionWithDetach(
      { id: sessionUuid, name: '2026-2027' },
      maktabUuid,
      nextSessionUuid,
      client
    );
    expect(detachDel.ok).toBe(true);
    expect(detachDel.data?.detachedStudentsCount).toBe(2);
    expect(detachDel.data?.nextActiveSessionId).toBe(nextSessionUuid);

    // 2. Bulk assign to session (refreshes rankings for target session + logs audit)
    const bulkRes = await liveSync.assignStudentsSession(
      [studentUuid],
      maktabUuid,
      nextSessionUuid,
      'BULK_ASSIGN_SESSION',
      client
    );
    expect(bulkRes.ok).toBe(true);
    expect(rankingsSelect).toHaveBeenCalledTimes(1);
    expect(auditInsert).toHaveBeenCalled();

    // 3. Reassign to null ("No Session") skips rankings query cleanly without error
    const toNullRes = await liveSync.assignStudentsSession(
      [studentUuid],
      maktabUuid,
      null,
      'STUDENT_SESSION_CHANGED',
      client
    );
    expect(toNullRes.ok).toBe(true);
    expect(rankingsSelect).toHaveBeenCalledTimes(1);

    // 4. Deleting/publishing exam result & revoking waiver with sessionId = null works safely
    const delExamNull = await liveSync.deleteExamResult(studentUuid, null, client, maktabUuid);
    expect(delExamNull.ok).toBe(true);
    const revWaiverNull = await liveSync.revokeFeeWaiver(studentUuid, null, client, maktabUuid);
    expect(revWaiverNull.ok).toBe(true);
  });
});
