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
  roleLabel: string;
  accountDisplayName: string;
  accountInitials: string;
  canSwitchMaktabs: boolean;
  canAccessSuperAdmin: boolean;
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
    roleLabel,
    accountDisplayName,
    accountInitials,
    canSwitchMaktabs: false,
    canAccessSuperAdmin: false,
  };
}

