import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type SupabaseKeySource = 'VITE_SUPABASE_ANON_KEY' | 'VITE_SUPABASE_PUBLISHABLE_KEY' | null;

export interface SupabaseEnvStatus {
  url: string;
  key: string;
  keySource: SupabaseKeySource;
  hasUrl: boolean;
  hasAnonKeyVar: boolean;
  hasPublishableKeyVar: boolean;
  isConfigured: boolean;
  configError: string | null;
}

const PLACEHOLDER_PATTERNS = [
  'YOUR_PROJECT_REF',
  'YOUR_SUPABASE_',
  'your_public_anon',
  'paste_your_',
  '<your-',
];

function isPlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return lower === 'undefined' || lower === 'null' || PLACEHOLDER_PATTERNS.some((p) => lower.includes(p.toLowerCase()));
}

/**
 * Evaluates Supabase Vite env vars strictly.
 * Accepts VITE_SUPABASE_ANON_KEY (primary) or VITE_SUPABASE_PUBLISHABLE_KEY (newer Supabase dashboard name).
 * Explicitly rejects secret/service_role keys and placeholder strings.
 */
export function evaluateSupabaseEnv(env: Record<string, string | undefined>): SupabaseEnvStatus {
  const rawUrl = (env.VITE_SUPABASE_URL ?? '').trim();
  const rawAnon = (env.VITE_SUPABASE_ANON_KEY ?? '').trim();
  const rawPub = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

  const hasUrl = Boolean(rawUrl);
  const hasAnonKeyVar = Boolean(rawAnon);
  const hasPublishableKeyVar = Boolean(rawPub);

  const key = rawAnon || rawPub;
  const keySource: SupabaseKeySource = rawAnon
    ? 'VITE_SUPABASE_ANON_KEY'
    : rawPub
      ? 'VITE_SUPABASE_PUBLISHABLE_KEY'
      : null;

  // Neither URL nor key provided -> clean Local Demo Mode
  if (!hasUrl && !key) {
    return {
      url: '',
      key: '',
      keySource: null,
      hasUrl: false,
      hasAnonKeyVar: false,
      hasPublishableKeyVar: false,
      isConfigured: false,
      configError: null,
    };
  }

  // Missing one of the pair
  if (!hasUrl || isPlaceholder(rawUrl)) {
    return {
      url: rawUrl,
      key,
      keySource,
      hasUrl,
      hasAnonKeyVar,
      hasPublishableKeyVar,
      isConfigured: false,
      configError: 'VITE_SUPABASE_URL is missing or still contains a placeholder value.',
    };
  }

  if (!key || isPlaceholder(key)) {
    return {
      url: rawUrl,
      key,
      keySource,
      hasUrl,
      hasAnonKeyVar,
      hasPublishableKeyVar,
      isConfigured: false,
      configError: 'VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY) is missing or still contains a placeholder value.',
    };
  }

  // Block secret/service_role keys in browser bundles
  if (key.startsWith('sb_secret_') || key.toLowerCase().includes('service_role')) {
    return {
      url: rawUrl,
      key: '',
      keySource,
      hasUrl,
      hasAnonKeyVar,
      hasPublishableKeyVar,
      isConfigured: false,
      configError: 'Unsafe secret/service_role key detected in frontend env. Use the public anon/publishable key only.',
    };
  }

  // Validate URL format
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Invalid protocol');
    }
  } catch {
    return {
      url: rawUrl,
      key,
      keySource,
      hasUrl,
      hasAnonKeyVar,
      hasPublishableKeyVar,
      isConfigured: false,
      configError: 'VITE_SUPABASE_URL is not a valid HTTP(S) URL.',
    };
  }

  return {
    url: rawUrl,
    key,
    keySource,
    hasUrl: true,
    hasAnonKeyVar,
    hasPublishableKeyVar,
    isConfigured: true,
    configError: null,
  };
}

export const supabaseEnvStatus = evaluateSupabaseEnv({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
});

export const isSupabaseConfigured = supabaseEnvStatus.isConfigured;
export const supabaseConfigError = supabaseEnvStatus.configError;
export const supabaseKeySource = supabaseEnvStatus.keySource;

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!supabaseEnvStatus.isConfigured || !supabaseEnvStatus.url || !supabaseEnvStatus.key) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(supabaseEnvStatus.url, supabaseEnvStatus.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return clientInstance;
}

export const supabase = isSupabaseConfigured ? getSupabaseClient() : null;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): boolean {
  if (!value) return false;
  return UUID_REGEX.test(value.trim());
}
