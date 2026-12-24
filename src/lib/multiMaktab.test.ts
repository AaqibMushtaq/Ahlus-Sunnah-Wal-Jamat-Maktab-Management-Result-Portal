import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME, createInitialDatabase } from './seedData';
import { evaluateProfileAccess, listActiveMaktabsForSignup } from './supabaseService';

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
});
