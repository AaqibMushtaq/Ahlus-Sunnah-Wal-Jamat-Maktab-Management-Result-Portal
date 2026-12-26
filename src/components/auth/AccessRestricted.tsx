import React from 'react';
import { Link } from 'react-router-dom';
import { Building2, LayoutDashboard, LogOut, ShieldAlert } from 'lucide-react';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { cn } from '@/lib/utils';

export interface AccessRestrictedProps {
  maktabName?: string | null;
  staffName?: string | null;
  staffEmail?: string | null;
  onSignOut?: () => void | Promise<void>;
  standalone?: boolean;
}

export const AccessRestricted: React.FC<AccessRestrictedProps> = ({
  maktabName,
  staffName,
  staffEmail,
  onSignOut,
  standalone = false,
}) => {
  return (
    <section
      aria-labelledby="access-restricted-heading"
      className={cn(
        'w-full flex items-center justify-center overflow-hidden overflow-x-hidden',
        standalone
          ? 'min-h-dvh h-dvh bg-slate-50 px-4'
          : 'flex-1 min-h-0 py-2'
      )}
      style={
        standalone
          ? {
              paddingTop: 'max(1rem, env(safe-area-inset-top))',
              paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
              paddingLeft: 'max(1rem, env(safe-area-inset-left))',
              paddingRight: 'max(1rem, env(safe-area-inset-right))',
            }
          : {
              paddingLeft: 'env(safe-area-inset-left)',
              paddingRight: 'env(safe-area-inset-right)',
              paddingBottom: 'env(safe-area-inset-bottom)',
            }
      }
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white shadow-card overflow-hidden">
        <div className="border-b border-slate-100 bg-gradient-to-br from-slate-900 via-navy-900 to-emerald-950 px-5 py-5 sm:px-6 sm:py-6 text-center text-white">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300 shadow-sm">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <span className="inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-200">
            {UMBRELLA_NAME}
          </span>
          <h2
            id="access-restricted-heading"
            className="mt-2.5 text-lg sm:text-xl font-extrabold tracking-tight text-white"
          >
            Access Restricted — Super Admin Only
          </h2>
        </div>

        <div className="p-5 sm:p-6 space-y-4 text-center">
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Your account is scoped strictly to your assigned Maktab and cannot access umbrella administration or other Maktabs&apos; credentials.
          </p>

          {(maktabName || staffName || staffEmail) && (
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3.5 py-2.5 text-left space-y-1">
              {maktabName && (
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span className="truncate">{maktabName}</span>
                </div>
              )}
              {(staffName || staffEmail) && (
                <p className="text-[11px] font-medium text-slate-600 truncate">
                  Signed in as <span className="font-semibold text-slate-800">{staffName || staffEmail}</span>
                  {staffName && staffEmail ? ` (${staffEmail})` : ''} · Maktab Admin
                </p>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
            <Link to="/" className="btn-primary flex-1 justify-center">
              <LayoutDashboard className="h-4 w-4" />
              Return to Dashboard
            </Link>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                <LogOut className="h-4 w-4 text-slate-500" />
                Sign Out
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
