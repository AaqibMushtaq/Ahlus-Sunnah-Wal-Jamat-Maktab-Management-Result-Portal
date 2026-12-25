import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  changeOwnPasswordSupabase,
  computeMaktabAccountKpis,
  invokeManageMaktabAccountSupabase,
  listMaktabAccountsSupabase,
} from './supabaseService';

describe('Maktab Account & Credential Management (No Plaintext Passwords)', () => {
  it('computes KPI totals across active, pending, suspended, and password reset counts', () => {
    const kpis = computeMaktabAccountKpis([
      {
        id: 'p-1',
        fullName: 'Lone Admin',
        email: 'lone@example.org',
        maktabId: 'm-1',
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        passwordResetCount: 2,
      },
      {
        id: 'p-2',
        fullName: 'Sabir Admin',
        email: 'sabir@example.org',
        maktabId: 'm-2',
        role: 'maktab_admin',
        status: 'suspended',
        isActive: false,
        passwordResetCount: 1,
      },
      {
        id: 'p-3',
        fullName: 'Bilal Admin',
        email: 'bilal@example.org',
        maktabId: 'm-3',
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        passwordResetCount: 0,
      },
    ]);

    expect(kpis.totalAccounts).toBe(3);
    expect(kpis.activeLogins).toBe(2);
    expect(kpis.suspended).toBe(1);
    expect(kpis.passwordResets).toBe(3);
  });

  it('lists strictly non-secret columns from public.profiles (never password)', async () => {
    const select = vi.fn(() => ({
      order: vi.fn(async () => ({
        data: [
          {
            id: 'p-1',
            full_name: 'Lone Admin',
            email: 'lone@example.org',
            role: 'maktab_admin',
            status: 'active',
            is_active: true,
            maktab_id: 'm-1',
            password_reset_count: 1,
            must_change_password: false,
          },
        ],
        error: null,
      })),
    }));
    const client = { from: vi.fn(() => ({ select })) } as unknown as SupabaseClient;

    const res = await listMaktabAccountsSupabase(client);
    expect(res.ok).toBe(true);
    expect(res.accounts).toHaveLength(1);
    const selectCols = (select.mock.calls[0] as unknown as [string])[0];
    expect(selectCols.toLowerCase()).not.toContain('password_hash');
    expect(selectCols).not.toMatch(/\bpassword\b/);
  });

  it('invokes manage-maktab-account Edge Function and surfaces clear error if not deployed', async () => {
    const invokeErr = vi.fn(async () => ({ data: null, error: { message: 'FunctionsFetchError: Failed to send a request' } }));
    const errClient = { functions: { invoke: invokeErr } } as unknown as SupabaseClient;

    const res = await invokeManageMaktabAccountSupabase(
      { action: 'set_status', profileId: 'p-1', status: 'suspended' },
      errClient
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('manage-maktab-account');
  });

  it('extracts real HTTP status and JSON error body from Edge Function non-2xx responses', async () => {
    const fakeResponse = new Response(
      JSON.stringify({
        error: 'Unauthorized: only a super_admin may change role, status, active state, or maktab assignment.',
        code: 'P0001',
        step: 'update_profile',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
    const invokeErr = vi.fn(async () => ({
      data: null,
      error: { message: 'Edge Function returned a non-2xx status code', context: fakeResponse },
    }));
    const client = { functions: { invoke: invokeErr } } as unknown as SupabaseClient;

    const res = await invokeManageMaktabAccountSupabase(
      { action: 'update', profileId: 'p-1', fullName: 'Updated', maktabId: 'm-1' },
      client
    );
    expect(res.ok).toBe(false);
    expect(res.error).toContain('HTTP 400:');
    expect(res.error).toContain('step=update_profile');
    expect(res.error).toContain('code=P0001');
  });

  it('refreshes expired session, aborts cleanly on failed refresh, and forwards explicit Bearer token', async () => {
    const invoke = vi.fn(async () => ({ data: { ok: true }, error: null }));
    const expiredClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        refreshSession: vi.fn(async () => ({ data: { session: null }, error: { message: 'Invalid Refresh Token' } })),
      },
      functions: { invoke },
    } as unknown as SupabaseClient;

    const expiredRes = await invokeManageMaktabAccountSupabase(
      { action: 'set_status', profileId: 'p-1', status: 'suspended' },
      expiredClient
    );
    expect(expiredRes.ok).toBe(false);
    expect(expiredRes.error).toContain('session has expired');
    expect(invoke).not.toHaveBeenCalled();

    const validClient = {
      auth: {
        getSession: vi.fn(async () => ({
          data: { session: { access_token: 'fresh-jwt-123', expires_at: Math.floor(Date.now() / 1000) + 3600 } },
          error: null,
        })),
        refreshSession: vi.fn(),
      },
      functions: { invoke },
    } as unknown as SupabaseClient;

    const okRes = await invokeManageMaktabAccountSupabase(
      { action: 'set_status', profileId: 'p-1', status: 'active' },
      validClient
    );
    expect(okRes.ok).toBe(true);
    expect(invoke).toHaveBeenCalledWith('manage-maktab-account', {
      body: { action: 'set_status', profileId: 'p-1', status: 'active' },
      headers: { Authorization: 'Bearer fresh-jwt-123' },
    });
  });

  it('validates minimum 8-character password before calling auth.updateUser', async () => {
    const updateUser = vi.fn(async () => ({ error: null }));
    const client = { auth: { updateUser } } as unknown as SupabaseClient;

    const shortRes = await changeOwnPasswordSupabase('1234', client);
    expect(shortRes.ok).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();

    const okRes = await changeOwnPasswordSupabase('StrongPass123!', client);
    expect(okRes.ok).toBe(true);
    expect(updateUser).toHaveBeenCalledWith({ password: 'StrongPass123!' });
  });
});
