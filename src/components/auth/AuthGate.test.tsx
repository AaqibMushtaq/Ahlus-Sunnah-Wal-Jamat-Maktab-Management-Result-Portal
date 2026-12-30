import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ACTIVE_MAKTAB_SESSION_KEY } from '@/lib/routeGuards';

function decodeHtml(html: string): string {
  return html
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function makeMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('Strict Login-First AuthGate ("Fail Closed")', () => {
  const origWindow = (globalThis as { window?: unknown }).window;

  afterEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = origWindow;
  });

  it('renders ONLY the empty Login screen (no sidebar, no Maktab/student data, no demo credentials) for unauthenticated visitors across protected routes', async () => {
    vi.resetModules();

    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        signOut: vi.fn(async () => ({ error: null })),
      },
    };

    vi.doMock('@/lib/supabase', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/lib/supabase')>();
      return {
        ...actual,
        isProductionBuild: true,
        isSupabaseConfigured: true,
        canUseLocalDemoMode: false,
        supabaseConfigError: null,
        getSupabaseClient: () => mockClient,
      };
    });

    const { AuthGate } = await import('./AuthGate');
    const { App } = await import('@/App');

    // Note: useState(isSupabaseConfigured) initializes loading = true synchronously on mount until
    // effect completes (browser shows verifying spinner before login form), OR once resolved with
    // session=null renders ONLY the login gate. Verify <App /> across all deep links exposes zero portal UI,
    // AND when loading resolves with session=null renders ONLY the clean login form across all routes!
    const protectedPaths = ['/', '/super-admin', '/students', '/results/st-1'];
    for (const pathname of protectedPaths) {
      const replaceState = vi.fn();
      (globalThis as { window?: unknown }).window = {
        location: { pathname },
        history: { replaceState },
        localStorage: makeMemoryStorage(),
        sessionStorage: makeMemoryStorage(),
      };

      const appHtml = decodeHtml(renderToStaticMarkup(<App />));
      expect(appHtml).toContain('Verifying session');
      expect(appHtml).not.toContain('Dashboard');
      expect(appHtml).not.toContain('Super Admin');
      expect(appHtml).not.toContain('Maktab e Bilal');
      expect(appHtml).not.toContain('ASWJ-2026-0001');
    }

    // Verify exact !session login screen DOM when loading completes as false
    const internals = (
      React as unknown as {
        __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: {
          ReactCurrentDispatcher: { current: unknown };
        };
      }
    ).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    const prevDispatcher = internals.ReactCurrentDispatcher.current;

    const stateSlots: unknown[] = [];
    let stateIdx = 0;
    const renderLoginElement = () => {
      stateIdx = 0;
      const dispatcher = {
        useState: (init: unknown) => {
          const i = stateIdx++;
          if (!(i in stateSlots)) {
            const val = typeof init === 'function' ? (init as () => unknown)() : init;
            // Index 4 is `loading` boolean (`useState(isSupabaseConfigured)`): set false to represent resolved null session
            stateSlots[i] = i === 4 ? false : val;
          }
          return [stateSlots[i], vi.fn((next: unknown) => { stateSlots[i] = next; })];
        },
        useRef: (init: unknown) => {
          const i = stateIdx++;
          if (!(i in stateSlots)) stateSlots[i] = { current: init };
          return stateSlots[i];
        },
        useCallback: (fn: unknown) => fn,
        useEffect: () => {},
        useMemo: (fn: () => unknown) => fn(),
        useContext: () => ({}),
      };
      internals.ReactCurrentDispatcher.current = dispatcher;
      return AuthGate({
        children: (
          <>
            <aside>Sidebar Nav</aside>
            <main>Maktab e Bilal (RA) Student Roster ASWJ-2026-0001</main>
          </>
        ),
      }) as React.ReactElement;
    };

    try {
      const loginEl = renderLoginElement();
      const loginHtml = decodeHtml(renderToStaticMarkup(loginEl));

      expect(loginHtml).toContain('Ihya-ul-Makatib Khrew');
      expect(loginHtml).toContain('Sign In to Portal');
      expect(loginHtml).toContain('Keep me signed in on this device');

      // Empty inputs, safe autocomplete, zero pre-filled credentials or demo shortcuts
      expect(loginHtml).toMatch(
        /<input(?=[^>]*id="auth-email")(?=[^>]*autocomplete="username")(?=[^>]*value="")[^>]*>/i
      );
      expect(loginHtml).toMatch(
        /<input(?=[^>]*id="auth-password")(?=[^>]*autocomplete="current-password")(?=[^>]*value="")[^>]*>/i
      );
      expect(loginHtml).not.toContain('Quick Login');
      expect(loginHtml).not.toContain('Continue as Demo');
      expect(loginHtml).not.toContain('Sidebar Nav');
      expect(loginHtml).not.toContain('Maktab e Bilal (RA)');
      expect(loginHtml).not.toContain('ASWJ-2026-0001');
      expect(loginHtml).not.toContain('Super Admin');
    } finally {
      internals.ReactCurrentDispatcher.current = prevDispatcher;
    }
  }, 45000);

  it('FAILS CLOSED in production builds when Supabase env vars are missing (never falls back to Local Demo Mode)', async () => {
    vi.resetModules();

    vi.doMock('@/lib/supabase', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/lib/supabase')>();
      return {
        ...actual,
        isProductionBuild: true,
        isSupabaseConfigured: false,
        canUseLocalDemoMode: false,
        supabaseConfigError: actual.PROD_UNAVAILABLE_MESSAGE,
        getSupabaseClient: () => null,
      };
    });

    const { App } = await import('@/App');

    const html = decodeHtml(renderToStaticMarkup(<App />));

    expect(html).toContain('Ihya-ul-Makatib Khrew');
    expect(html).toContain('Portal authentication is temporarily unavailable. Please contact the administrator.');
    // Never leaks env var names, dev instructions, or Local Demo UI
    expect(html).not.toMatch(/VITE_SUPABASE|\.env|npm run dev/i);
    expect(html).not.toContain('Dashboard');
    expect(html).not.toContain('Super Admin');
    expect(html).not.toContain('Local Demo Mode');
    expect(html).not.toContain('ASWJ-2026-0001');
  }, 20000);

  it('clears auth session, active Maktab scope, and local portal cache cleanly on Sign Out and returns to empty Login', async () => {
    vi.resetModules();

    const signOutSpy = vi.fn(async () => ({ error: null }));
    const mockClient = {
      auth: {
        getSession: vi.fn(async () => ({ data: { session: null }, error: null })),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        signOut: signOutSpy,
      },
    };

    const localStore = makeMemoryStorage({
      'sb-proj-auth-token': '{"access_token":"tok"}',
      aswj_maktab_portal_db_v1: '{"students":[{"id":"s1"}]}',
    });
    const sessionStore = makeMemoryStorage({
      'sb-proj-auth-token': '{"access_token":"tok"}',
      [ACTIVE_MAKTAB_SESSION_KEY]: 'maktab-uuid-123',
    });
    const replaceState = vi.fn();

    (globalThis as { window?: unknown }).window = {
      location: { pathname: '/super-admin' },
      history: { replaceState },
      localStorage: localStore,
      sessionStorage: sessionStore,
    };

    vi.doMock('@/lib/supabase', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/lib/supabase')>();
      return {
        ...actual,
        isProductionBuild: true,
        isSupabaseConfigured: true,
        canUseLocalDemoMode: false,
        supabaseConfigError: null,
        getSupabaseClient: () => mockClient,
      };
    });

    const { AuthGate } = await import('./AuthGate');

    // Simulate an authenticated active session state, capture signOut from AuthSessionContext.Provider,
    // invoke signOut(), and confirm re-render returns ONLY the empty Login screen with all caches cleared.
    const internals = (
      React as unknown as {
        __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: {
          ReactCurrentDispatcher: { current: unknown };
        };
      }
    ).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;
    const prevDispatcher = internals.ReactCurrentDispatcher.current;

    const slots: unknown[] = [
      { user: { id: 'u1', email: 'staff@example.com' } }, // 0: session
      { id: 'u1', role: 'maktab_admin', status: 'active', is_active: true, maktab_id: 'm1' }, // 1: profile
      'allow', // 2: decision
      null, // 3: authError
      false, // 4: loading
      false, // 5: checkingProfile
      { current: 'u1' }, // 6: previousUserIdRef
      'signin', // 7: mode
      'staff@example.com', // 8: email
      'secretpass', // 9: password
      '', // 10: confirmPassword
      '', // 11: fullName
      'new', // 12: maktabChoice
      '', // 13: requestedMaktabName
      '', // 14: requestedMaktabId
      [], // 15: activeMaktabs
      null, // 16: signupSuccess
      null, // 17: error
      false, // 18: submitting
      false, // 19: keepSignedIn
    ];

    const renderWithMockState = () => {
      let ptr = 0;
      internals.ReactCurrentDispatcher.current = {
        useState: (init: unknown) => {
          const idx = ptr++;
          if (!(idx in slots)) {
            slots[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
          }
          return [
            slots[idx],
            (updater: unknown) => {
              slots[idx] =
                typeof updater === 'function' ? (updater as (p: unknown) => unknown)(slots[idx]) : updater;
            },
          ];
        },
        useRef: (init: unknown) => {
          const idx = ptr++;
          if (!(idx in slots)) slots[idx] = { current: init };
          return slots[idx];
        },
        useCallback: (fn: unknown) => fn,
        useEffect: () => {},
        useMemo: (fn: () => unknown) => fn(),
        useContext: () => ({}),
      };
      return AuthGate({
        children: <main>Authenticated Portal Workspace</main>,
      }) as React.ReactElement;
    };

    try {
      const authedTree = renderWithMockState();
      const ctxVal = (authedTree.props as { value: { signOut: () => Promise<void> } }).value;
      expect(typeof ctxVal.signOut).toBe('function');

      await ctxVal.signOut();

      expect(signOutSpy).toHaveBeenCalledTimes(1);
      expect(replaceState).toHaveBeenCalledWith(null, '', '/');
      expect(localStore.getItem('sb-proj-auth-token')).toBeNull();
      expect(localStore.getItem('aswj_maktab_portal_db_v1')).toBeNull();
      expect(sessionStore.getItem('sb-proj-auth-token')).toBeNull();
      expect(sessionStore.getItem(ACTIVE_MAKTAB_SESSION_KEY)).toBeNull();

      const loggedOutTree = renderWithMockState();
      const loggedOutHtml = decodeHtml(renderToStaticMarkup(loggedOutTree));
      expect(loggedOutHtml).toContain('Sign In to Portal');
      expect(loggedOutHtml).not.toContain('Authenticated Portal Workspace');
      expect(loggedOutHtml).not.toContain('staff@example.com');
    } finally {
      internals.ReactCurrentDispatcher.current = prevDispatcher;
    }
  });
});
