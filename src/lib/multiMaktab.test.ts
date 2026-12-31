import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME, createInitialDatabase } from './seedData';
import { buildBackupBundle } from './backup';
import { canSwitchActiveMaktab, computeSuperAdminRollup } from './maktabModel';
import {
  approveSignupRequestSupabase,
  createMaktabSupabase,
  evaluateProfileAccess,
  formatPostgresConflictError,
  listActiveMaktabsForSignup,
  saveSettingsSupabase,
  updateMaktabStatusSupabase,
  uploadStudentPhotoToSupabase,
  upsertClassSupabase,
} from './supabaseService';
import { generateUniqueStudentCode } from './utils';

describe('Ihya-ul-Makatib Khrew Multi-Maktab Platform', () => {
  it('seeds the exact 3 Khrew Maktabs under the umbrella brand', () => {
    expect(UMBRELLA_NAME).toBe('Ihya-ul-Makatib Khrew');
    expect(DEFAULT_KHREW_MAKTABS).toHaveLength(3);
    expect(DEFAULT_KHREW_MAKTABS.map((m) => m.name)).toEqual([
      'Ahlus Sunnat Wal Jamat Lone Masjid',
      'Ahlus Sunnat Wal Jamat Sabir Shah Masjid',
      'Maktab e Bilal (RA)',
    ]);
    expect(DEFAULT_KHREW_MAKTABS.every((m) => m.status === 'active')).toBe(true);

    const db = createInitialDatabase();
    expect(db.maktabs).toHaveLength(3);
  });

  it('strictly blocks pending and suspended profiles from passing AuthGate', () => {
    expect(
      evaluateProfileAccess({
        id: 'u-pending',
        full_name: 'New Applicant',
        email: 'new@example.com',
        role: 'maktab_admin',
        status: 'pending',
        is_active: false,
      }).decision
    ).toBe('pending');

    expect(
      evaluateProfileAccess({
        id: 'u-susp',
        full_name: 'Suspended Admin',
        email: 'susp@example.com',
        role: 'maktab_admin',
        status: 'suspended',
        is_active: true,
      }).decision
    ).toBe('suspended');

    expect(
      evaluateProfileAccess({
        id: 'u-super',
        full_name: 'Owner',
        email: 'owner@example.com',
        role: 'super_admin',
        status: 'active',
        is_active: true,
        maktab_id: null,
      }).decision
    ).toBe('allow');
  });

  it('fetches ONLY active Maktabs via safe list_active_maktabs_for_signup RPC', async () => {
    const rpc = vi.fn(async () => ({
      data: DEFAULT_KHREW_MAKTABS.map((m) => ({ id: m.id, name: m.name, slug: m.slug })),
      error: null,
    }));
    const client = { rpc } as unknown as SupabaseClient;
    const res = await listActiveMaktabsForSignup(client);
    expect(res.ok).toBe(true);
    expect(res.maktabs).toHaveLength(3);
    expect(rpc).toHaveBeenCalledWith('list_active_maktabs_for_signup');
  });

  it('scopes uploaded student photos strictly to {maktabId}/{studentId}/...', async () => {
    const upload = vi.fn(async () => ({ error: null }));
    const client = { storage: { from: vi.fn(() => ({ upload })) } } as unknown as SupabaseClient;
    const file = new File(['img'], 'photo.jpg', { type: 'image/jpeg' });

    const res = await uploadStudentPhotoToSupabase('st-123', file, client, 'maktab-lone-masjid');
    expect(res.ok).toBe(true);
    expect(res.storagePath?.startsWith('maktab-lone-masjid/st-123/')).toBe(true);
  });

  it('invokes atomic approve_signup_request RPC and surfaces errors on rejection', async () => {
    const okRpc = vi.fn(async () => ({ error: null }));
    const okClient = { rpc: okRpc } as unknown as SupabaseClient;
    const okRes = await approveSignupRequestSupabase('prof-1', 'maktab-bilal-ra', 'maktab_admin', okClient);
    expect(okRes.ok).toBe(true);
    expect(okRpc).toHaveBeenCalledWith('approve_signup_request', {
      p_profile_id: 'prof-1',
      p_maktab_id: 'maktab-bilal-ra',
      p_role: 'maktab_admin',
    });

    const errClient = { rpc: vi.fn(async () => ({ error: { message: 'Unauthorized' } })) } as unknown as SupabaseClient;
    const errRes = await approveSignupRequestSupabase('prof-1', 'maktab-bilal-ra', 'maktab_admin', errClient);
    expect(errRes.ok).toBe(false);
    expect(errRes.error).toContain('Unauthorized');
  });

  it('supports Super Admin create and status updates on maktabs table', async () => {
    const insert = vi.fn(async () => ({ error: null }));
    const update = vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) }));
    const client = { from: vi.fn(() => ({ insert, update })) } as unknown as SupabaseClient;

    const created = await createMaktabSupabase({ name: 'Maktab e Noor', slug: 'maktab-e-noor' }, client);
    expect(created.ok).toBe(true);
    expect(insert).toHaveBeenCalled();

    const updated = await updateMaktabStatusSupabase('maktab-1', 'suspended', client);
    expect(updated.ok).toBe(true);
    expect(update).toHaveBeenCalledWith({ status: 'suspended' });
  });

  it('tags single-Maktab vs all-Maktabs backup bundles with scope and maktabId', () => {
    const db = createInitialDatabase();
    const single = buildBackupBundle(db, '2026-12-24T12:00:00Z', {
      scope: 'single_maktab',
      maktabId: 'maktab-lone-masjid',
    });
    expect(single.manifest.scope).toBe('single_maktab');
    expect(single.manifest.maktabId).toBe('maktab-lone-masjid');

    const all = buildBackupBundle(db, '2026-12-24T12:00:00Z');
    expect(all.manifest.scope).toBe('all_maktabs');
    expect(all.manifest.maktabId).toBeNull();
  });

  it('computes Super Admin combined rollup across all 3 Khrew Maktabs and handles empty state', () => {
    const rollup = computeSuperAdminRollup({
      maktabs: DEFAULT_KHREW_MAKTABS,
      pendingRequests: [{ status: 'pending' }, { status: 'approved' }],
      overviewStats: [
        {
          maktab_id: DEFAULT_KHREW_MAKTABS[0].id,
          student_count: 10,
          class_count: 3,
          fee_collected: 5000,
          fee_collected_manual: 3000,
          fee_collected_auto: 2000,
          pending_dues: 1200,
        },
        {
          maktab_id: DEFAULT_KHREW_MAKTABS[1].id,
          student_count: 8,
          class_count: 2,
          fee_collected: 4000,
          fee_collected_manual: 4000,
          fee_collected_auto: 0,
          pending_dues: 500,
        },
        {
          maktab_id: DEFAULT_KHREW_MAKTABS[2].id,
          student_count: 5,
          class_count: 2,
          fee_collected: 2500,
          fee_collected_manual: 1500,
          fee_collected_auto: 1000,
          pending_dues: 300,
        },
      ],
    });

    expect(rollup.totalMaktabs).toBe(3);
    expect(rollup.activeMaktabs).toBe(3);
    expect(rollup.pendingUsers).toBe(1);
    expect(rollup.totalStudents).toBe(23);
    expect(rollup.totalClasses).toBe(7);
    expect(rollup.totalCollected).toBe(11500);
    expect(rollup.manualCollected).toBe(8500);
    expect(rollup.autoCollected).toBe(3000);
    expect(rollup.totalDues).toBe(2000);
    expect(rollup.byMaktabId[DEFAULT_KHREW_MAKTABS[0].id].studentCount).toBe(10);

    const empty = computeSuperAdminRollup({ maktabs: [] });
    expect(empty.totalMaktabs).toBe(0);
    expect(empty.totalStudents).toBe(0);
    expect(empty.totalCollected).toBe(0);
  });

  it('allows only super_admin to switch active Maktab; locks regular staff to assigned Maktab', () => {
    expect(canSwitchActiveMaktab('super_admin', null, null)).toBe(true);
    expect(canSwitchActiveMaktab('super_admin', 'maktab-lone', null)).toBe(true);
    expect(canSwitchActiveMaktab('maktab_admin', 'maktab-lone', 'maktab-lone')).toBe(true);
    expect(canSwitchActiveMaktab('maktab_admin', 'maktab-bilal', 'maktab-lone')).toBe(false);
    expect(canSwitchActiveMaktab('staff', null, 'maktab-lone')).toBe(false);
  });

  it('requires a valid UUID maktab_id on upsertClassSupabase and passes it in payload', async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const client = { from: vi.fn(() => ({ upsert })) } as unknown as SupabaseClient;
    const cls = {
      id: 'cls-1',
      name: 'Class 1 - Qaida',
      code: 'CLS-1',
      description: '',
      defaultFee: 200,
      displayOrder: 1,
      isArchived: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    const missing = await upsertClassSupabase(cls, client, null);
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('valid Maktab');
    expect(upsert).not.toHaveBeenCalled();

    const slug = await upsertClassSupabase(cls, client, 'maktab-lone-masjid');
    expect(slug.ok).toBe(false);
    expect(upsert).not.toHaveBeenCalled();

    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    const ok = await upsertClassSupabase(cls, client, validUuid);
    expect(ok.ok).toBe(true);
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ maktab_id: validUuid, code: 'CLS-1' }));
  });

  it('maps Postgres 409 / 23505 / 23503 errors clearly and generates unique scoped student codes', () => {
    expect(
      formatPostgresConflictError({ code: '23505', message: 'duplicate key value violates unique constraint "students_student_code_key"' })
    ).toContain('Student ID/code already exists');

    expect(
      formatPostgresConflictError({ code: '23505', message: 'duplicate key value violates unique constraint "uq_student_roll_class_session"' })
    ).toContain('roll number is already assigned');

    expect(
      formatPostgresConflictError({ code: '23503', message: 'insert or update violates foreign key constraint "students_session_id_fkey"' })
    ).toContain('session does not exist');

    // Entity-aware 23503 delete errors: student/session NEVER emit "Cannot delete class"
    const studentDeleteFk = formatPostgresConflictError(
      {
        code: '23503',
        message:
          'update or delete on table "students" violates foreign key constraint "fee_accounts_student_id_fkey" on table "fee_accounts"',
        details: 'Key (id)=(stu-1) is still referenced from table "fee_accounts".',
      },
      { entity: 'student' }
    );
    expect(studentDeleteFk).not.toMatch(/Cannot delete class/i);
    expect(studentDeleteFk).toContain('Archive the student instead');

    // Even generic caller with table "students" FK details avoids class wording
    const autoDetectedStudentFk = formatPostgresConflictError({
      code: '23503',
      message:
        'update or delete on table "students" violates foreign key constraint "student_marks_student_id_fkey" on table "student_marks"',
      details: 'Key (id)=(stu-1) is still referenced from table "student_marks".',
    });
    expect(autoDetectedStudentFk).not.toMatch(/Cannot delete class/i);
    expect(autoDetectedStudentFk).toContain('Archive the student instead');

    const classDeleteFk = formatPostgresConflictError(
      {
        code: '23503',
        message:
          'update or delete on table "classes" violates foreign key constraint "students_class_id_fkey" on table "students"',
      },
      { entity: 'class' }
    );
    expect(classDeleteFk).toContain('Cannot delete class');

    const sessionDeleteFk = formatPostgresConflictError(
      {
        code: '23503',
        message:
          'update or delete on table "academic_sessions" violates foreign key constraint "fee_payments_session_id_fkey"',
      },
      { entity: 'session' }
    );
    expect(sessionDeleteFk).not.toMatch(/Cannot delete class/i);
    expect(sessionDeleteFk).toContain('academic session');

    const next = generateUniqueStudentCode(2026, ['ASWJ-550E-2026-0001', 'ASWJ-550E-2026-0002'], '550E');
    expect(next).toBe('ASWJ-550E-2026-0003');
  });

  it('omits non-UUID settings.id and uses onConflict: maktab_id in saveSettingsSupabase', async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    const client = { from: vi.fn(() => ({ upsert })) } as unknown as SupabaseClient;
    const db = createInitialDatabase();
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';

    const res = await saveSettingsSupabase(
      { ...db.settings, id: 'settings-default', organizationName: 'Maktab e Bilal (RA)' },
      client,
      maktabUuid
    );
    expect(res.ok).toBe(true);
    const [payload, opts] = upsert.mock.calls[0] as unknown as [Record<string, unknown>, { onConflict?: string }];
    expect(payload.id).toBeUndefined();
    expect(payload.maktab_id).toBe(maktabUuid);
    expect(payload.organization_name).toBe('Maktab e Bilal (RA)');
    expect(opts).toEqual({ onConflict: 'maktab_id' });
  });
});
