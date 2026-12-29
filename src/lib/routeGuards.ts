export const ACTIVE_MAKTAB_SESSION_KEY = 'ihya_active_maktab_id';

export function isSuperAdminPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const normalized = pathname.trim().toLowerCase();
  return normalized === '/super-admin' || normalized.startsWith('/super-admin/');
}

export function resolvePostLoginRoute(input: {
  role?: string | null;
  status?: string | null;
  isActive?: boolean | null;
  currentPath?: string | null;
  isFreshSignIn?: boolean;
}): string {
  const isActiveSuperAdmin =
    input.role === 'super_admin' &&
    input.status === 'active' &&
    (input.isActive === undefined || input.isActive === null || input.isActive === true);

  const rawPath = (input.currentPath || '/').trim() || '/';
  const normalizedPath = rawPath.toLowerCase();

  if (!isActiveSuperAdmin) {
    if (
      input.isFreshSignIn ||
      isSuperAdminPath(rawPath) ||
      normalizedPath === '/dashboard' ||
      normalizedPath.startsWith('/dashboard/')
    ) {
      return '/';
    }
    return rawPath;
  }

  if (normalizedPath === '/dashboard' || normalizedPath.startsWith('/dashboard/')) {
    return '/';
  }

  return rawPath;
}

export function resolveEffectiveActiveMaktabId(input: {
  isSupabaseConfigured: boolean;
  isSuperAdmin: boolean;
  assignedMaktabId: string | null;
  storedMaktabId: string | null;
}): string | null {
  if (input.isSupabaseConfigured && !input.isSuperAdmin) {
    return input.assignedMaktabId ?? null;
  }
  return input.storedMaktabId ?? null;
}

export type ProtectedRouteDecision =
  | { allowed: true }
  | { allowed: false; action: 'redirect'; to: string }
  | { allowed: false; action: 'restricted' };

export function evaluateProtectedRouteAccess(input: {
  isSuperAdmin: boolean;
  requireSuperAdmin?: boolean;
  fallbackMode?: 'redirect' | 'restricted';
  redirectTo?: string;
}): ProtectedRouteDecision {
  if (input.requireSuperAdmin && !input.isSuperAdmin) {
    if (input.fallbackMode === 'restricted') {
      return { allowed: false, action: 'restricted' };
    }
    return { allowed: false, action: 'redirect', to: input.redirectTo || '/' };
  }
  return { allowed: true };
}

export interface PortalPresentationInput {
  isSuperAdmin: boolean;
  storageMode: 'supabase' | 'local';
  activeMaktabName?: string | null;
  organizationName?: string | null;
  umbrellaName: string;
  profileFullName?: string | null;
  profileEmail?: string | null;
  profileRole?: string | null;
  activeSessionName?: string | null;
  activeSessionIsCurrent?: boolean;
}

export interface PortalPresentation {
  brandTitle: string;
  headerTitle: string;
  heroTitle: string;
  heroSubtitle: string;
  scopeLabel: string;
  scopeSubtitle: string;
  sessionPillText: string;
  showSessionSelector: boolean;
  roleLabel: string;
  accountDisplayName: string;
  accountInitials: string;
  canSwitchMaktabs: boolean;
  canAccessSuperAdmin: boolean;
}

/**
 * Determines whether the top-header Session Selector may be visible.
 * Hidden completely in Umbrella / All Maktabs mode or on Super Admin panel.
 */
export function shouldShowHeaderSessionSelector(params: {
  isSuperAdmin: boolean;
  activeMaktabId: string | null | undefined;
  pathname?: string | null;
}): boolean {
  const { isSuperAdmin, activeMaktabId, pathname } = params;
  if (isSuperAdmin && isSuperAdminPath(pathname)) {
    return false;
  }
  const cleanId = activeMaktabId?.trim() || null;
  if (!cleanId || cleanId === 'all') {
    return false;
  }
  return true;
}

/**
 * Returns only academic sessions belonging strictly to activeMaktabId.
 * Returns [] in Umbrella / All Maktabs mode so zero single-Maktab session leaks.
 */
export function resolveScopedSessionsForMaktab<
  T extends { id: string; maktabId?: string | null; isCurrent?: boolean }
>(params: {
  sessions: readonly T[];
  activeMaktabId: string | null | undefined;
  isSuperAdmin: boolean;
  isSupabaseConfigured?: boolean;
  pathname?: string | null;
  defaultDemoMaktabId?: string;
}): T[] {
  const {
    sessions,
    activeMaktabId,
    isSuperAdmin,
    isSupabaseConfigured = false,
    pathname,
    defaultDemoMaktabId = 'maktab-lone-masjid',
  } = params;

  if (!shouldShowHeaderSessionSelector({ isSuperAdmin, activeMaktabId, pathname })) {
    return [];
  }

  const targetId = activeMaktabId?.trim();
  if (!targetId || targetId === 'all') return [];

  return sessions.filter((s) => {
    if (s.maktabId) return s.maktabId === targetId;
    // In Local Demo Mode without explicit session maktabId, bind legacy starter session only to the first demo Maktab.
    return !isSupabaseConfigured && targetId === defaultDemoMaktabId;
  });
}

/**
 * Selects the current or first session ID within an already-scoped Maktab session list.
 */
export function pickDefaultSessionIdForMaktab<
  T extends { id: string; isCurrent?: boolean }
>(scopedSessions: readonly T[]): string {
  return scopedSessions.find((s) => s.isCurrent)?.id ?? scopedSessions[0]?.id ?? '';
}

export function resolvePortalPresentation(input: PortalPresentationInput): PortalPresentation {
  const scopedMaktab = input.activeMaktabName?.trim() || null;
  const orgName = input.organizationName?.trim() || null;
  const roleLabel =
    input.storageMode === 'supabase'
      ? input.isSuperAdmin
        ? 'Super Admin'
        : 'Maktab Admin'
      : 'Demo Admin';

  const accountDisplayName =
    input.storageMode === 'supabase'
      ? input.profileFullName?.trim() || input.profileEmail?.trim() || roleLabel
      : roleLabel;

  const accountInitials = input.isSuperAdmin ? 'SA' : 'MA';

  if (input.isSuperAdmin) {
    const isScoped = Boolean(scopedMaktab);
    const brandTitle = scopedMaktab || input.umbrellaName;
    const heroTitle = scopedMaktab ? scopedMaktab : `${input.umbrellaName} — All Khrew Maktabs`;
    const heroSubtitle = isScoped
      ? `Isolated operational workspace for ${scopedMaktab}.`
      : 'Combined umbrella overview across all Maktabs.';
    const scopeLabel = scopedMaktab || 'All Maktabs (Combined)';
    const scopeSubtitle = scopedMaktab || 'All Khrew Maktabs';

    const sessionPillText = input.activeSessionName?.trim()
      ? `Session: ${input.activeSessionName.trim()}${input.activeSessionIsCurrent ? ' · Active' : ''}`
      : 'Session: Not set';

    return {
      brandTitle,
      headerTitle: brandTitle,
      heroTitle,
      heroSubtitle,
      scopeLabel,
      scopeSubtitle,
      sessionPillText,
      showSessionSelector: isScoped,
      roleLabel,
      accountDisplayName,
      accountInitials,
      canSwitchMaktabs: true,
      canAccessSuperAdmin: true,
    };
  }

  // Strictly scoped Maktab Admin (never mixes umbrella "All Khrew Maktabs" labels)
  const resolvedMaktabTitle = scopedMaktab || (orgName && orgName !== input.umbrellaName ? orgName : input.umbrellaName);
  const scopeLabel = scopedMaktab || 'Assigned Maktab';
  const scopeSubtitle = scopedMaktab || 'Assigned Maktab Scope';
  const sessionPillText = input.activeSessionName?.trim()
    ? `Session: ${input.activeSessionName.trim()}${input.activeSessionIsCurrent ? ' · Active' : ''}`
    : 'Session: Not set';

  return {
    brandTitle: resolvedMaktabTitle,
    headerTitle: resolvedMaktabTitle,
    heroTitle: resolvedMaktabTitle,
    heroSubtitle: scopedMaktab
      ? `Isolated operational dashboard for ${scopedMaktab}.`
      : 'Isolated Maktab management and academic portal.',
    scopeLabel,
    scopeSubtitle,
    sessionPillText,
    showSessionSelector: true,
    roleLabel,
    accountDisplayName,
    accountInitials,
    canSwitchMaktabs: false,
    canAccessSuperAdmin: false,
  };
}

