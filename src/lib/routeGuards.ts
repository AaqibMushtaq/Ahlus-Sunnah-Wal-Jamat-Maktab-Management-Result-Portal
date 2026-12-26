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
