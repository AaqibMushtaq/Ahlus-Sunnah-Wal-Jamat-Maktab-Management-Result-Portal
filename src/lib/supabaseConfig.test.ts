import { describe, expect, it } from 'vitest';
import {
  clearSupabaseBrowserStorage,
  evaluateSupabaseEnv,
  getRememberDevicePreference,
  isValidUuid,
  PORTAL_LOCAL_STORAGE_KEY,
  PROD_UNAVAILABLE_MESSAGE,
  REMEMBER_DEVICE_KEY,
  setRememberDevicePreference,
} from './supabase';
import { ACTIVE_MAKTAB_SESSION_KEY } from './routeGuards';

describe('Supabase Env Configuration & Safety Guard', () => {
  it('returns clean Local Demo Mode only in non-production builds when neither URL nor key is set', () => {
    const res = evaluateSupabaseEnv({});
    expect(res.isConfigured).toBe(false);
    expect(res.isDemoModeAllowed).toBe(true);
    expect(res.configError).toBeNull();
    expect(res.keySource).toBeNull();
  });

  it('FAILS CLOSED in production builds when Supabase env vars are missing (never unlocks Local Demo Mode)', () => {
    const res1 = evaluateSupabaseEnv({ PROD: true });
    expect(res1.isConfigured).toBe(false);
    expect(res1.isDemoModeAllowed).toBe(false);
    expect(res1.configError).toBe(PROD_UNAVAILABLE_MESSAGE);
    expect(res1.configError).not.toMatch(/VITE_|SUPABASE|\.env|npm run/i);

    const res2 = evaluateSupabaseEnv({ VITE_SUPABASE_URL: 'https://demo-ref.supabase.co' }, { isProd: true });
    expect(res2.isConfigured).toBe(false);
    expect(res2.isDemoModeAllowed).toBe(false);
    expect(res2.configError).toBe(PROD_UNAVAILABLE_MESSAGE);
  });

  it('clears Supabase tokens, active Maktab session keys, and demo DB cache on sign-out cleanup', () => {
    const makeStore = (init: Record<string, string> = {}) => {
      const map = new Map<string, string>(Object.entries(init));
      return {
        get length() {
          return map.size;
        },
        key: (i: number) => Array.from(map.keys())[i] ?? null,
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => {
          map.set(k, v);
        },
        removeItem: (k: string) => {
          map.delete(k);
        },
      } as unknown as Storage;
    };

    const prevWindow = (globalThis as { window?: unknown }).window;
    try {
      const localStore = makeStore({
        'sb-demo-auth-token': '{"access_token":"secret"}',
        [PORTAL_LOCAL_STORAGE_KEY]: '{"students":[]}',
        ihya_portal_locale_v1: 'en',
      });
      const sessionStore = makeStore({
        'sb-demo-auth-token': '{"access_token":"secret"}',
        [ACTIVE_MAKTAB_SESSION_KEY]: 'maktab-uuid',
      });
      (globalThis as { window?: unknown }).window = {
        localStorage: localStore,
        sessionStorage: sessionStore,
      };

      setRememberDevicePreference(true);
      expect(getRememberDevicePreference()).toBe(true);

      clearSupabaseBrowserStorage();

      expect(localStore.getItem('sb-demo-auth-token')).toBeNull();
      expect(localStore.getItem(PORTAL_LOCAL_STORAGE_KEY)).toBeNull();
      expect(localStore.getItem(REMEMBER_DEVICE_KEY)).toBeNull();
      expect(localStore.getItem('ihya_portal_locale_v1')).toBe('en');
      expect(sessionStore.getItem('sb-demo-auth-token')).toBeNull();
      expect(sessionStore.getItem(ACTIVE_MAKTAB_SESSION_KEY)).toBeNull();
      expect(getRememberDevicePreference()).toBe(false);
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
    }
  });

  it('accepts VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY as primary Live Mode config', () => {
    const res = evaluateSupabaseEnv({
      VITE_SUPABASE_URL: 'https://demo-ref.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test',
    });
    expect(res.isConfigured).toBe(true);
    expect(res.configError).toBeNull();
    expect(res.keySource).toBe('VITE_SUPABASE_ANON_KEY');
  });

  it('accepts VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY as compatible fallback', () => {
    const res = evaluateSupabaseEnv({
      VITE_SUPABASE_URL: 'https://demo-ref.supabase.co',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_pub_demo_key_123',
    });
    expect(res.isConfigured).toBe(true);
    expect(res.configError).toBeNull();
    expect(res.keySource).toBe('VITE_SUPABASE_PUBLISHABLE_KEY');
  });

  it('rejects placeholder values with a clear error', () => {
    const res = evaluateSupabaseEnv({
      VITE_SUPABASE_URL: 'https://YOUR_PROJECT_REF.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'YOUR_SUPABASE_ANON_KEY',
    });
    expect(res.isConfigured).toBe(false);
    expect(res.configError).toContain('placeholder');
  });

  it('rejects secret/service_role keys in frontend env vars', () => {
    const res = evaluateSupabaseEnv({
      VITE_SUPABASE_URL: 'https://demo-ref.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_secret_never_use_in_browser',
    });
    expect(res.isConfigured).toBe(false);
    expect(res.configError).toContain('secret');
  });

  it('reports missing key when URL is set without key', () => {
    const res = evaluateSupabaseEnv({
      VITE_SUPABASE_URL: 'https://demo-ref.supabase.co',
    });
    expect(res.isConfigured).toBe(false);
    expect(res.configError).toContain('missing');
  });

  it('rejects malformed URLs', () => {
    const res = evaluateSupabaseEnv({
      VITE_SUPABASE_URL: 'not-a-url',
      VITE_SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test',
    });
    expect(res.isConfigured).toBe(false);
    expect(res.configError).toContain('valid HTTP(S) URL');
  });
});

describe('UUID Validation Guard (isValidUuid)', () => {
  it('accepts valid UUIDs and rejects seed slugs like maktab-sabir-shah', () => {
    expect(isValidUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isValidUuid('123e4567-e89b-42d3-a456-426614174000')).toBe(true);
    expect(isValidUuid('maktab-sabir-shah')).toBe(false);
    expect(isValidUuid('maktab-lone-masjid')).toBe(false);
    expect(isValidUuid('')).toBe(false);
    expect(isValidUuid(null)).toBe(false);
    expect(isValidUuid(undefined)).toBe(false);
  });
});
