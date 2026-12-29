import React from 'react';
import { Navigate } from 'react-router-dom';
import { usePortal } from '@/context/PortalContext';
import { evaluateProtectedRouteAccess } from '@/lib/routeGuards';
import { AccessRestricted } from '@/components/auth/AccessRestricted';

export interface ProtectedRouteProps {
  children: React.ReactNode;
  requireSuperAdmin?: boolean;
  fallbackMode?: 'redirect' | 'restricted';
  redirectTo?: string;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requireSuperAdmin = false,
  fallbackMode = 'redirect',
  redirectTo = '/',
}) => {
  const { isSuperAdmin, storageMode, activeMaktab, authProfile, signOut } = usePortal();

  const decision = evaluateProtectedRouteAccess({
    isSuperAdmin,
    requireSuperAdmin,
    fallbackMode,
    redirectTo,
  });

  if (!decision.allowed) {
    if (decision.action === 'redirect') {
      return <Navigate to={decision.to} replace />;
    }
    return (
      <AccessRestricted
        maktabName={activeMaktab?.name}
        staffName={authProfile?.full_name}
        staffEmail={authProfile?.email}
        onSignOut={storageMode === 'supabase' ? signOut : undefined}
      />
    );
  }

  return <>{children}</>;
};
