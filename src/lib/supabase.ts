import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ACTIVE_MAKTAB_SESSION_KEY } from '@/lib/routeGuards';

export type SupabaseKeySource = 'VITE_SUPABASE_ANON_KEY' | 'VITE_SUPABASE_PUBLISHABLE_KEY' | null;

export const REMEMBER_DEVICE_KEY = 'ihya_keep_signed_in_v1';
export const PORTAL_LOCAL_STORAGE_KEY = 'aswj_maktab_portal_db_v1';
export const PROD_UNAVAILABLE_MESSAGE =
  'Portal authentication is temporarily unavailable. Please contact the administrator.';

export interface SupabaseEnvStatus {
  url: string;
  key: string;
  keySource: SupabaseKeySource;
  hasUrl: boolean;
  hasAnonKeyVar: boolean;
  hasPublishableKeyVar: boolean;
  isConfigured: boolean;
  isDemoModeAllowed: boolean;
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
 * Fail-closed in production builds: missing or invalid env NEVER permits Local Demo Mode.
 */
export function evaluateSupabaseEnv(
  env: Record<string, string | boolean | undefined>,
  options?: { isProd?: boolean }
): SupabaseEnvStatus {
  const isProd = Boolean(options?.isProd ?? (env.PROD === true || env.PROD === 'true'));
  const rawUrl = (typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL : '').trim();
  const rawAnon = (typeof env.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY : '').trim();
  const rawPub = (
    typeof env.VITE_SUPABASE_PUBLISHABLE_KEY === 'string' ? env.VITE_SUPABASE_PUBLISHABLE_KEY : ''
  ).trim();

  const hasUrl = Boolean(rawUrl);
  const hasAnonKeyVar = Boolean(rawAnon);
  const hasPublishableKeyVar = Boolean(rawPub);

  const key = rawAnon || rawPub;
  const keySource: SupabaseKeySource = rawAnon
    ? 'VITE_SUPABASE_ANON_KEY'
    : rawPub
      ? 'VITE_SUPABASE_PUBLISHABLE_KEY'
      : null;

  // Neither URL nor key provided -> clean Local Demo Mode ONLY in non-production dev builds
  if (!hasUrl && !key) {
    return {
      url: '',
      key: '',
      keySource: null,
      hasUrl: false,
      hasAnonKeyVar: false,
      hasPublishableKeyVar: false,
      isConfigured: false,
      isDemoModeAllowed: !isProd,
      configError: isProd ? PROD_UNAVAILABLE_MESSAGE : null,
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
      isDemoModeAllowed: false,
      configError: isProd
        ? PROD_UNAVAILABLE_MESSAGE
        : 'VITE_SUPABASE_URL is missing or still contains a placeholder value.',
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
      isDemoModeAllowed: false,
      configError: isProd
        ? PROD_UNAVAILABLE_MESSAGE
        : 'VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY) is missing or still contains a placeholder value.',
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
      isDemoModeAllowed: false,
      configError: isProd
        ? PROD_UNAVAILABLE_MESSAGE
        : 'Unsafe secret/service_role key detected in frontend env. Use the public anon/publishable key only.',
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
      isDemoModeAllowed: false,
      configError: isProd ? PROD_UNAVAILABLE_MESSAGE : 'VITE_SUPABASE_URL is not a valid HTTP(S) URL.',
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
    isDemoModeAllowed: false,
    configError: null,
  };
}

export const isProductionBuild = Boolean(import.meta.env.PROD);

export const supabaseEnvStatus = evaluateSupabaseEnv({
  PROD: Boolean(import.meta.env.PROD),
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined,
});

export const isSupabaseConfigured = supabaseEnvStatus.isConfigured;
export const canUseLocalDemoMode = supabaseEnvStatus.isDemoModeAllowed;
export const supabaseConfigError = supabaseEnvStatus.configError;
export const supabaseKeySource = supabaseEnvStatus.keySource;

export function getRememberDevicePreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(REMEMBER_DEVICE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setRememberDevicePreference(keepSignedIn: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REMEMBER_DEVICE_KEY, keepSignedIn ? 'true' : 'false');
  } catch {
    // Ignore storage errors gracefully
  }
}

/**
 * Clears Supabase session tokens and portal UI scope/cache keys across browser storage.
 */
export function clearSupabaseBrowserStorage(): void {
  if (typeof window === 'undefined') return;
  const clearKeysFrom = (storage: Storage) => {
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (!k) continue;
        if (k.startsWith('sb-') || k === ACTIVE_MAKTAB_SESSION_KEY || k === PORTAL_LOCAL_STORAGE_KEY) {
          keysToDelete.push(k);
        }
      }
      keysToDelete.forEach((k) => storage.removeItem(k));
    } catch {
      // Ignore storage access restrictions gracefully
    }
  };

  clearKeysFrom(window.sessionStorage);
  clearKeysFrom(window.localStorage);
  try {
    window.localStorage.removeItem(REMEMBER_DEVICE_KEY);
  } catch {
    // Ignore storage access restrictions gracefully
  }
}

const authStorageAdapter = {
  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    try {
      if (getRememberDevicePreference()) {
        return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
      }
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    try {
      if (getRememberDevicePreference()) {
        window.localStorage.setItem(key, value);
        window.sessionStorage.removeItem(key);
      } else {
        window.sessionStorage.setItem(key, value);
        window.localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  },
  removeItem(key: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.removeItem(key);
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage access restrictions
    }
  },
};

let clientInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!supabaseEnvStatus.isConfigured || !supabaseEnvStatus.url || !supabaseEnvStatus.key) {
    return null;
  }
  if (!clientInstance) {
    clientInstance = createClient(supabaseEnvStatus.url, supabaseEnvStatus.key, {
      auth: {
        storage: authStorageAdapter,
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
