import { describe, expect, it } from 'vitest';
import { evaluateSupabaseEnv, isValidUuid } from './supabase';

describe('Supabase Env Configuration & Safety Guard', () => {
  it('returns clean Local Demo Mode when neither URL nor key is set', () => {
    const res = evaluateSupabaseEnv({});
    expect(res.isConfigured).toBe(false);
    expect(res.configError).toBeNull();
    expect(res.keySource).toBeNull();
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
