import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  FileBarChart2,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { resolvePortalPresentation } from '@/lib/routeGuards';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME } from '@/lib/seedData';
import { cn } from '@/lib/utils';
import { ToastContainer } from '@/components/ui/StatCard';

const navItems = [
  { to: '/super-admin', label: 'Super Admin Panel', icon: Building2 },
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/classes', label: 'Classes', icon: BookOpen },
  { to: '/students', label: 'Students', icon: Users },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck },
  { to: '/subjects', label: 'Subjects & Exams', icon: GraduationCap },
  { to: '/fees', label: 'Fee Management', icon: Wallet },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/results', label: 'Results', icon: Award },
  { to: '/merit-list', label: 'Merit List', icon: ShieldCheck },
  { to: '/reports', label: 'Reports', icon: FileBarChart2 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export const AppLayout: React.FC = () => {
  const {
    db,
    currentSession,
    activeSessionId,
    setActiveSessionId,
    isSuperAdmin,
    authProfile,
    signOut,
    activeMaktabId,
    activeMaktab,
    setActiveMaktabId,
    storageMode,
    toasts,
    dismissToast,
  } = usePortal();
  const maktabOptions = db.maktabs ?? DEFAULT_KHREW_MAKTABS;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();

  const presentation = resolvePortalPresentation({
    isSuperAdmin,
    storageMode,
    activeMaktabName: activeMaktab?.name,
    organizationName: db.settings.organizationName,
    umbrellaName: UMBRELLA_NAME,
    profileFullName: authProfile?.full_name,
    profileEmail: authProfile?.email,
    profileRole: authProfile?.role,
    activeSessionName: currentSession?.name,
    activeSessionIsCurrent: currentSession?.isCurrent,
  });

  const maktabNameById = new Map(maktabOptions.map((m) => [m.id, m.name]));

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    navigate(`/students?q=${encodeURIComponent(searchQuery.trim())}`);
    setSearchQuery('');
  };

  return (
    <div className="h-dvh overflow-hidden overflow-x-hidden flex bg-cream-100 text-navy-900 print:h-auto print:overflow-visible">
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-navy-950/60 backdrop-blur-sm lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-72 bg-navy-900 text-cream-100 flex flex-col shadow-sidebar transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 no-print',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-navy-700/70 px-5 py-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-800 border border-gold-500/50 text-gold-400">
              {db.settings.logoUrl ? (
                <img src={db.settings.logoUrl} alt="Logo" className="h-8 w-8 rounded-lg object-contain" />
              ) : (
                <Award className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold tracking-tight text-white">
                {presentation.brandTitle}
              </p>
              <p className="truncate text-[11px] font-medium text-gold-400">
                Maktab Result Portal
              </p>
            </div>
          </div>
          <button
            className="lg:hidden rounded-lg p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {navItems
            .filter((item) => (item.to === '/super-admin' ? isSuperAdmin : true))
            .map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition',
                    isActive
                      ? 'bg-gold-500 text-navy-950 font-bold shadow-sm'
                      : 'text-cream-200/80 hover:bg-navy-800 hover:text-white'
                  )
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Account Identity & Sign Out Footer */}
        <div className="border-t border-navy-700/70 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2.5 shrink-0">
          {presentation.canSwitchMaktabs && (
            <div className="sm:hidden">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-navy-300 mb-1">
                Active Scope
              </label>
              <select
                value={activeMaktabId || 'all'}
                onChange={(e) => {
                  const next = e.target.value === 'all' ? null : e.target.value;
                  setActiveMaktabId(next);
                  setSidebarOpen(false);
                }}
                className="w-full rounded-xl border border-navy-600 bg-navy-800 px-3 py-2 text-xs font-bold text-gold-300 focus:outline-none"
                aria-label="Mobile Scope Selector"
              >
                <option value="all">All Maktabs (Combined)</option>
                {maktabOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-xl bg-navy-800/80 border border-navy-700 p-3">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">{presentation.roleLabel}</span>
            </div>
            <p className="mt-1 text-xs font-semibold text-gold-300 truncate">{presentation.scopeSubtitle}</p>
            {authProfile?.email && (
              <p className="mt-0.5 text-[11px] text-navy-300 truncate">{authProfile.email}</p>
            )}
          </div>
          {storageMode === 'supabase' && (
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                void signOut();
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-navy-600 bg-navy-800 px-3 py-2.5 text-xs font-bold text-gold-300 hover:bg-navy-700 hover:text-white transition"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-x-hidden print:h-auto print:overflow-visible">
        {/* Top Header */}
        <header className="sticky top-0 z-30 shrink-0 flex items-center justify-between gap-2 sm:gap-4 border-b border-navy-800 bg-navy-900 text-white sm:border-cream-300 sm:bg-white/95 sm:text-navy-900 backdrop-blur px-3 sm:px-6 py-2.5 sm:py-3.5 no-print">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              className="lg:hidden shrink-0 rounded-xl border border-navy-700 bg-navy-800 p-2 text-gold-300 hover:bg-navy-700 sm:border-cream-300 sm:bg-transparent sm:text-navy-700 sm:hover:bg-cream-50"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="sm:hidden min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold text-white">
                {presentation.headerTitle}
              </p>
            </div>
            <div className="hidden sm:block min-w-0">
              <h1 className="truncate text-base font-extrabold text-navy-900">
                {presentation.headerTitle}
              </h1>
              <p className="truncate text-xs text-navy-500">{db.settings.appName}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
            {/* Search */}
            <form onSubmit={handleGlobalSearch} className="hidden xl:flex items-center relative">
              <Search className="absolute left-3 h-4 w-4 text-navy-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search students..."
                className="w-44 rounded-xl border border-cream-300 bg-cream-50 pl-9 pr-3 py-1.5 text-xs text-navy-900 placeholder:text-navy-400 focus:border-gold-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold-200"
              />
            </form>

            {/* 1. Scope Selector / Active Maktab Pill */}
            {presentation.canSwitchMaktabs ? (
              <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-gold-300 bg-gold-50/80 px-2.5 py-1.5 min-w-0 max-w-[185px]">
                <Building2 className="h-3.5 w-3.5 text-gold-700 shrink-0" />
                <select
                  value={activeMaktabId || 'all'}
                  onChange={(e) => {
                    const next = e.target.value === 'all' ? null : e.target.value;
                    setActiveMaktabId(next);
                  }}
                  className="bg-transparent text-xs font-bold text-navy-900 focus:outline-none cursor-pointer truncate w-full"
                  aria-label="Select Maktab"
                >
                  <option value="all">All Maktabs (Combined)</option>
                  {maktabOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-xs font-bold text-emerald-900 max-w-[175px]">
                <Building2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                <span className="truncate">{presentation.scopeLabel}</span>
              </div>
            )}

            {/* 2. Session Pill */}
            <div className="flex items-center gap-1.5 rounded-xl border border-navy-700 bg-navy-800 sm:border-cream-300 sm:bg-cream-50 px-2.5 py-1.5 min-w-0 max-w-[145px] sm:max-w-[235px]">
              <CalendarDays className="h-3.5 w-3.5 text-gold-400 sm:text-gold-600 shrink-0" />
              <span className="hidden md:inline text-[11px] font-semibold text-navy-500 shrink-0">Session:</span>
              <select
                value={activeSessionId || currentSession?.id || ''}
                onChange={(e) => setActiveSessionId(e.target.value)}
                className="bg-transparent text-[11px] sm:text-xs font-bold text-white sm:text-navy-800 focus:outline-none cursor-pointer truncate w-full"
                aria-label="Select Academic Session"
              >
                {db.sessions.length === 0 ? (
                  <option value="" className="bg-white text-navy-900">No session configured</option>
                ) : (
                  db.sessions.map((s) => {
                    const maktabTag =
                      presentation.canSwitchMaktabs && !activeMaktab && s.maktabId
                        ? maktabNameById.get(s.maktabId)
                        : null;
                    const suffix = s.isCurrent ? ' · Active' : s.status === 'archived' ? ' · Archived' : '';
                    return (
                      <option key={s.id} value={s.id} className="bg-white text-navy-900">
                        {s.name}{maktabTag ? ` (${maktabTag})` : ''}{suffix}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            {/* 3. Account/Role Chip + Compact Sign Out */}
            <div
              className="hidden sm:flex items-center gap-2 pl-2 border-l border-cream-300 shrink-0"
              title={
                authProfile?.email
                  ? `${presentation.accountDisplayName} (${authProfile.email}) — ${presentation.roleLabel}`
                  : presentation.roleLabel
              }
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-gold-300">
                {presentation.accountInitials}
              </div>
              <div className="text-left leading-tight max-w-[140px]">
                <p className="truncate text-xs font-bold text-navy-900">{presentation.roleLabel}</p>
                <p className="truncate text-[10px] text-navy-500">{presentation.scopeSubtitle}</p>
              </div>
              {storageMode === 'supabase' && (
                <button
                  type="button"
                  onClick={signOut}
                  className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition whitespace-nowrap shrink-0"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden md:inline">Sign Out</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Active Maktab Context Banner (Super Admin) */}
        {isSuperAdmin && activeMaktab && (
          <div className="shrink-0 bg-navy-900 text-white px-4 sm:px-6 lg:px-8 py-2 border-b border-gold-500/40 flex flex-wrap items-center justify-between gap-2 text-xs no-print">
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 text-gold-400" />
              <span>
                Viewing Maktab: <strong className="text-gold-300">{activeMaktab.name}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveMaktabId(null);
                navigate('/super-admin');
              }}
              className="rounded-lg bg-navy-800 border border-gold-500/40 px-2.5 py-1 font-bold text-gold-300 hover:bg-navy-700 transition"
            >
              All Maktabs (Super Admin)
            </button>
          </div>
        )}

        {/* Page Body */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto overflow-x-hidden p-3 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto print:overflow-visible">
          <Outlet />
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
