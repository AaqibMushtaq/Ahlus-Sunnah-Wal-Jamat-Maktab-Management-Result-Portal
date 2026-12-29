import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it } from 'vitest';
import { AccessRestricted } from '@/components/auth/AccessRestricted';
import { ToastContainer } from '@/components/ui/StatCard';
import {
  evaluateProtectedRouteAccess,
  isSuperAdminPath,
  pickDefaultSessionIdForMaktab,
  resolveEffectiveActiveMaktabId,
  resolvePortalPresentation,
  resolvePostLoginRoute,
  resolveScopedSessionsForMaktab,
  shouldShowHeaderSessionSelector,
} from './routeGuards';

describe('Maktab Admin Landing Redirect & Protected Route Guards', () => {
  it('identifies /super-admin routes accurately', () => {
    expect(isSuperAdminPath('/super-admin')).toBe(true);
    expect(isSuperAdminPath('/super-admin/accounts')).toBe(true);
    expect(isSuperAdminPath('/SUPER-ADMIN')).toBe(true);
    expect(isSuperAdminPath('/')).toBe(false);
    expect(isSuperAdminPath('/dashboard')).toBe(false);
    expect(isSuperAdminPath('/students')).toBe(false);
  });

  it('always lands maktab_admin on / when signing in from /super-admin or any stale route', () => {
    expect(
      resolvePostLoginRoute({
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        currentPath: '/super-admin',
        isFreshSignIn: true,
      })
    ).toBe('/');

    expect(
      resolvePostLoginRoute({
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        currentPath: '/students/stale-lone-student-id',
        isFreshSignIn: true,
      })
    ).toBe('/');

    expect(
      resolvePostLoginRoute({
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        currentPath: '/dashboard',
        isFreshSignIn: false,
      })
    ).toBe('/');

    // Direct refresh or link to /super-admin while already logged in also redirects to /
    expect(
      resolvePostLoginRoute({
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        currentPath: '/super-admin',
        isFreshSignIn: false,
      })
    ).toBe('/');

    // Non-restricted Maktab routes stay intact on session revalidation
    expect(
      resolvePostLoginRoute({
        role: 'maktab_admin',
        status: 'active',
        isActive: true,
        currentPath: '/fees',
        isFreshSignIn: false,
      })
    ).toBe('/fees');
  });

  it('preserves /super-admin for active super_admin and normalizes /dashboard to /', () => {
    expect(
      resolvePostLoginRoute({
        role: 'super_admin',
        status: 'active',
        isActive: true,
        currentPath: '/super-admin',
        isFreshSignIn: true,
      })
    ).toBe('/super-admin');

    expect(
      resolvePostLoginRoute({
        role: 'super_admin',
        status: 'active',
        isActive: true,
        currentPath: '/dashboard',
        isFreshSignIn: true,
      })
    ).toBe('/');

    // Inactive super_admin cannot stay on /super-admin
    expect(
      resolvePostLoginRoute({
        role: 'super_admin',
        status: 'suspended',
        isActive: false,
        currentPath: '/super-admin',
        isFreshSignIn: true,
      })
    ).toBe('/');
  });

  it('hard-locks maktab_admin activeMaktabId to assignedMaktabId even when stale sessionStorage exists', () => {
    expect(
      resolveEffectiveActiveMaktabId({
        isSupabaseConfigured: true,
        isSuperAdmin: false,
        assignedMaktabId: 'bilal-maktab-uuid',
        storedMaktabId: 'lone-maktab-uuid',
      })
    ).toBe('bilal-maktab-uuid');

    expect(
      resolveEffectiveActiveMaktabId({
        isSupabaseConfigured: true,
        isSuperAdmin: true,
        assignedMaktabId: null,
        storedMaktabId: 'sabir-maktab-uuid',
      })
    ).toBe('sabir-maktab-uuid');

    expect(
      resolveEffectiveActiveMaktabId({
        isSupabaseConfigured: false,
        isSuperAdmin: false,
        assignedMaktabId: null,
        storedMaktabId: 'maktab-bilal-ra',
      })
    ).toBe('maktab-bilal-ra');
  });

  it('evaluates ProtectedRoute redirects vs restricted fallback cleanly', () => {
    expect(
      evaluateProtectedRouteAccess({
        isSuperAdmin: false,
        requireSuperAdmin: true,
      })
    ).toEqual({ allowed: false, action: 'redirect', to: '/' });

    expect(
      evaluateProtectedRouteAccess({
        isSuperAdmin: false,
        requireSuperAdmin: true,
        fallbackMode: 'restricted',
      })
    ).toEqual({ allowed: false, action: 'restricted' });

    expect(
      evaluateProtectedRouteAccess({
        isSuperAdmin: true,
        requireSuperAdmin: true,
      })
    ).toEqual({ allowed: true });
  });

  it('renders responsive zero-scroll AccessRestricted card with Maktab metadata and inline actions', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        StaticRouter,
        { location: '/super-admin' },
        React.createElement(AccessRestricted, {
          maktabName: 'Maktab e Bilal (RA)',
          staffName: 'Bilal Admin',
          staffEmail: 'bilal@example.org',
          standalone: true,
          onSignOut: () => {},
        })
      )
    );

    expect(html).toContain('Access Restricted');
    expect(html).toContain('Super Admin Only');
    expect(html).toContain('Maktab e Bilal (RA)');
    expect(html).toContain('Bilal Admin');
    expect(html).toContain('Return to Dashboard');
    expect(html).toContain('href="/"');
    expect(html).toContain('Sign Out');
    expect(html).toContain('min-h-dvh');
    expect(html).toContain('h-dvh');
    expect(html).toContain('overflow-hidden');
    expect(html).toContain('overflow-x-hidden');
    expect(html).not.toContain('bottom-4 left-4');
  });

  it('positions ToastContainer at top on mobile below drawer z-index so Sign Out is never overlapped', () => {
    const html = renderToStaticMarkup(
      React.createElement(ToastContainer, {
        toasts: [
          {
            id: 't-1',
            type: 'warning',
            title: 'Student enrolled',
            description: 'Non-overlapping mobile toast test',
          },
        ],
        onDismiss: () => {},
      })
    );

    expect(html).toContain('top-16 left-3 right-3');
    expect(html).toContain('z-40');
    expect(html).not.toContain('z-[60]');
  });

  it('never mixes a single Maktab name with All Khrew Maktabs in header or hero labels', () => {
    // 1. super_admin viewing All Maktabs (even if stale settings organizationName holds a single Maktab)
    const umbrellaView = resolvePortalPresentation({
      isSuperAdmin: true,
      storageMode: 'supabase',
      activeMaktabName: null,
      organizationName: 'Maktab e Bilal (RA)',
      umbrellaName: 'Ihya-ul-Makatib Khrew',
      profileFullName: 'Owner Admin',
      profileEmail: 'owner@example.org',
      profileRole: 'super_admin',
      activeSessionName: '2026-2027 Term 1',
      activeSessionIsCurrent: true,
    });
    expect(umbrellaView.brandTitle).toBe('Ihya-ul-Makatib Khrew');
    expect(umbrellaView.headerTitle).toBe('Ihya-ul-Makatib Khrew');
    expect(umbrellaView.heroTitle).toBe('Ihya-ul-Makatib Khrew — All Khrew Maktabs');
    expect(umbrellaView.heroTitle).not.toContain('Maktab e Bilal (RA)');
    expect(umbrellaView.scopeLabel).toBe('All Maktabs (Combined)');
    expect(umbrellaView.sessionPillText).toBe('Session: 2026-2027 Term 1 · Active');
    expect(umbrellaView.roleLabel).toBe('Super Admin');
    expect(umbrellaView.accountInitials).toBe('SA');
    expect(umbrellaView.scopeSubtitle).toBe('All Khrew Maktabs');
    expect(umbrellaView.canSwitchMaktabs).toBe(true);
    expect(umbrellaView.canAccessSuperAdmin).toBe(true);
    expect(umbrellaView.showSessionSelector).toBe(false);

    // 2. super_admin scoped to Maktab e Bilal (RA)
    const scopedSuper = resolvePortalPresentation({
      isSuperAdmin: true,
      storageMode: 'supabase',
      activeMaktabName: 'Maktab e Bilal (RA)',
      organizationName: 'Maktab e Bilal (RA)',
      umbrellaName: 'Ihya-ul-Makatib Khrew',
      profileFullName: 'Owner Admin',
      activeSessionName: 'test 2 bilal ra',
      activeSessionIsCurrent: true,
    });
    expect(scopedSuper.heroTitle).toBe('Maktab e Bilal (RA)');
    expect(scopedSuper.heroTitle).not.toContain('All Khrew Maktabs');
    expect(scopedSuper.scopeSubtitle).toBe('Maktab e Bilal (RA)');
    expect(scopedSuper.roleLabel).toBe('Super Admin');
    expect(scopedSuper.showSessionSelector).toBe(true);

    // 3. maktab_admin strictly locked to assigned Maktab
    const maktabAdmin = resolvePortalPresentation({
      isSuperAdmin: false,
      storageMode: 'supabase',
      activeMaktabName: 'Maktab e Bilal (RA)',
      organizationName: 'Ahlus Sunnat Wal Jamat Lone Masjid',
      umbrellaName: 'Ihya-ul-Makatib Khrew',
      profileFullName: 'Bilal Admin',
      activeSessionName: 'test 2 bilal ra',
      activeSessionIsCurrent: true,
    });
    expect(maktabAdmin.brandTitle).toBe('Maktab e Bilal (RA)');
    expect(maktabAdmin.headerTitle).toBe('Maktab e Bilal (RA)');
    expect(maktabAdmin.heroTitle).toBe('Maktab e Bilal (RA)');
    expect(maktabAdmin.heroTitle).not.toContain('All Khrew Maktabs');
    expect(maktabAdmin.roleLabel).toBe('Maktab Admin');
    expect(maktabAdmin.accountInitials).toBe('MA');
    expect(maktabAdmin.scopeSubtitle).toBe('Maktab e Bilal (RA)');
    expect(maktabAdmin.canSwitchMaktabs).toBe(false);
    expect(maktabAdmin.canAccessSuperAdmin).toBe(false);
    expect(maktabAdmin.showSessionSelector).toBe(true);
    expect(maktabAdmin.sessionPillText).toBe('Session: test 2 bilal ra · Active');
  });

  it('hides header session selector in Umbrella / Super Admin mode and shows it when scoped to a Maktab', () => {
    expect(
      shouldShowHeaderSessionSelector({
        isSuperAdmin: true,
        activeMaktabId: null,
        pathname: '/',
      })
    ).toBe(false);

    expect(
      shouldShowHeaderSessionSelector({
        isSuperAdmin: true,
        activeMaktabId: 'maktab-bilal',
        pathname: '/super-admin',
      })
    ).toBe(false);

    expect(
      shouldShowHeaderSessionSelector({
        isSuperAdmin: true,
        activeMaktabId: 'maktab-bilal',
        pathname: '/',
      })
    ).toBe(true);

    expect(
      shouldShowHeaderSessionSelector({
        isSuperAdmin: false,
        activeMaktabId: 'maktab-bilal',
        pathname: '/',
      })
    ).toBe(true);
  });

  it('strictly filters sessions per activeMaktabId with zero cross-Maktab leakage and defaults empty cleanly', () => {
    const sampleSessions = [
      { id: 's-lone', maktabId: 'maktab-lone-masjid', name: '2026-2027 Term 1', isCurrent: true },
      { id: 's-bilal-old', maktabId: 'maktab-bilal', name: 'bilal old', isCurrent: false },
      { id: 's-bilal-cur', maktabId: 'maktab-bilal', name: 'test 2 bilal ra', isCurrent: true },
      { id: 's-legacy', name: 'Legacy Demo Session', isCurrent: false },
    ];

    // Umbrella mode -> always empty
    expect(
      resolveScopedSessionsForMaktab({
        sessions: sampleSessions,
        activeMaktabId: null,
        isSuperAdmin: true,
        isSupabaseConfigured: true,
        pathname: '/',
      })
    ).toEqual([]);

    // Super Admin viewing /super-admin even with previous maktab selected -> empty
    expect(
      resolveScopedSessionsForMaktab({
        sessions: sampleSessions,
        activeMaktabId: 'maktab-bilal',
        isSuperAdmin: true,
        isSupabaseConfigured: true,
        pathname: '/super-admin',
      })
    ).toEqual([]);

    // Scoped to Lone Masjid in Supabase Live Mode -> only Lone Masjid sessions (never Bilal or legacy)
    const loneScoped = resolveScopedSessionsForMaktab({
      sessions: sampleSessions,
      activeMaktabId: 'maktab-lone-masjid',
      isSuperAdmin: true,
      isSupabaseConfigured: true,
      pathname: '/',
    });
    expect(loneScoped.map((s) => s.id)).toEqual(['s-lone']);
    expect(pickDefaultSessionIdForMaktab(loneScoped)).toBe('s-lone');

    // Scoped to Sabir Shah Masjid -> empty (does NOT leak Lone Masjid or Bilal sessions!)
    const sabirScoped = resolveScopedSessionsForMaktab({
      sessions: sampleSessions,
      activeMaktabId: 'maktab-sabir-shah',
      isSuperAdmin: true,
      isSupabaseConfigured: true,
      pathname: '/students',
    });
    expect(sabirScoped).toEqual([]);
    expect(pickDefaultSessionIdForMaktab(sabirScoped)).toBe('');

    // Scoped to Bilal -> strictly Bilal sessions, selecting Bilal active session
    const bilalScoped = resolveScopedSessionsForMaktab({
      sessions: sampleSessions,
      activeMaktabId: 'maktab-bilal',
      isSuperAdmin: false,
      isSupabaseConfigured: true,
      pathname: '/',
    });
    expect(bilalScoped.map((s) => s.id)).toEqual(['s-bilal-old', 's-bilal-cur']);
    expect(pickDefaultSessionIdForMaktab(bilalScoped)).toBe('s-bilal-cur');
  });
});
