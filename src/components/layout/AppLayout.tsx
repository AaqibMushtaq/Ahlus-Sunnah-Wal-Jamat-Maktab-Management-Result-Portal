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
import { useLanguage } from '@/context/LanguageContext';
import type { TranslationKey } from '@/i18n/translations';
import { resolvePortalPresentation } from '@/lib/routeGuards';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME } from '@/lib/seedData';
import { cn } from '@/lib/utils';
import { ToastContainer } from '@/components/ui/StatCard';

const navItems: Array<{ to: string; labelKey: TranslationKey; icon: React.ComponentType<{ className?: string }>; end?: boolean }> = [
  { to: '/super-admin', labelKey: 'nav.superAdmin', icon: Building2 },
  { to: '/', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true },
  { to: '/classes', labelKey: 'nav.classes', icon: BookOpen },
  { to: '/students', labelKey: 'nav.students', icon: Users },
  { to: '/attendance', labelKey: 'nav.attendance', icon: CalendarCheck },
  { to: '/subjects', labelKey: 'nav.subjects', icon: GraduationCap },
  { to: '/fees', labelKey: 'nav.fees', icon: Wallet },
  { to: '/expenses', labelKey: 'nav.expenses', icon: Receipt },
  { to: '/results', labelKey: 'nav.results', icon: Award },
  { to: '/merit-list', labelKey: 'nav.meritList', icon: ShieldCheck },
  { to: '/reports', labelKey: 'nav.reports', icon: FileBarChart2 },
  { to: '/settings', labelKey: 'nav.settings', icon: Settings },
];

export const AppLayout: React.FC = () => {
  const { locale, isRtl, setLocale, t } = useLanguage();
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
    <div className="h-dvh overflow-hidden overflow-x-hidden flex bg-[#FAF8F3] text-[#0F1E36] print:h-auto print:overflow-visible">
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-navy-950/60 backdrop-blur-sm lg:hidden no-print"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Compact Deep Navy Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 start-0 z-50 w-64 bg-[#0F1E36] text-cream-100 flex flex-col shadow-sidebar transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 no-print',
          sidebarOpen ? 'translate-x-0' : isRtl ? 'translate-x-full' : '-translate-x-full'
        )}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-navy-700/70 px-4 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-800 border border-[#C59B27]/50 text-[#C59B27]">
              {db.settings.logoUrl ? (
                <img src={db.settings.logoUrl} alt="Logo" className="h-7 w-7 rounded-lg object-contain" />
              ) : (
                <Award className="h-4.5 w-4.5" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-extrabold tracking-tight text-white">
                {locale === 'ur' && !activeMaktab ? t('app.umbrella') : presentation.brandTitle}
              </p>
              <p className="truncate text-[10px] font-medium text-[#C59B27]">
                {t('app.subtitle')}
              </p>
            </div>
          </div>
          <button
            className="lg:hidden rounded-lg p-1.5 text-navy-300 hover:bg-navy-800 hover:text-white"
            onClick={() => setSidebarOpen(false)}
            aria-label={t('app.closeSidebar')}
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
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
                      'flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition',
                      isActive
                        ? 'bg-[#C59B27] text-[#0F1E36] font-bold shadow-sm'
                        : 'text-cream-200/80 hover:bg-navy-800 hover:text-white'
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t(item.labelKey)}</span>
                </NavLink>
              );
            })}
        </nav>

        {/* Clean Identity & Sign Out Footer (no raw emails / diagnostics badges) */}
        <div className="border-t border-navy-700/70 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] space-y-2.5 shrink-0">
          {presentation.canSwitchMaktabs && (
            <div className="sm:hidden">
              <select
                value={activeMaktabId || 'all'}
                onChange={(e) => {
                  const next = e.target.value === 'all' ? null : e.target.value;
                  setActiveMaktabId(next);
                  setSidebarOpen(false);
                }}
                className="w-full rounded-xl border border-navy-600 bg-navy-800 px-3 py-1.5 text-xs font-bold text-[#C59B27] focus:outline-none"
                aria-label="Mobile Scope Selector"
              >
                <option value="all">{t('app.allMaktabsCombined')}</option>
                {maktabOptions.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-2.5 rounded-xl bg-navy-800/80 border border-navy-700 p-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0F1E36] border border-[#C59B27]/50 text-xs font-bold text-[#C59B27] ltr-num">
              {presentation.accountInitials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-white">
                {storageMode === 'supabase'
                  ? isSuperAdmin
                    ? t('role.superAdmin')
                    : t('role.maktabAdmin')
                  : t('role.demoAdmin')}
              </p>
              <p className="truncate text-[11px] font-medium text-[#C59B27]">
                {activeMaktab?.name || (isSuperAdmin ? t('app.allKhrewMaktabs') : t('app.assignedMaktab'))}
              </p>
            </div>
          </div>
          {storageMode === 'supabase' && (
            <button
              type="button"
              onClick={() => {
                setSidebarOpen(false);
                void signOut();
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-navy-600 bg-navy-800 px-3 py-2 text-xs font-bold text-[#C59B27] hover:bg-navy-700 hover:text-white transition"
            >
              <LogOut className="h-3.5 w-3.5" /> {t('app.signOut')}
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-x-hidden print:h-auto print:overflow-visible">
        {/* Slim Top Header */}
        <header className="sticky top-0 z-30 shrink-0 flex items-center justify-between gap-2 sm:gap-3 border-b border-navy-800 bg-[#0F1E36] text-white sm:border-cream-300 sm:bg-white/95 sm:text-[#0F1E36] backdrop-blur px-3 sm:px-5 py-2 sm:py-2.5 no-print">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <button
              className="lg:hidden shrink-0 rounded-xl border border-navy-700 bg-navy-800 p-1.5 text-[#C59B27] hover:bg-navy-700"
              onClick={() => setSidebarOpen(true)}
              aria-label={t('app.openMenu')}
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="sm:hidden min-w-0 flex-1">
              <p className="truncate text-sm font-extrabold text-white">
                {locale === 'ur' && !activeMaktab ? t('app.allKhrewMaktabs') : presentation.headerTitle}
              </p>
            </div>
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <h1 className="truncate text-sm font-extrabold text-[#0F1E36]">
                {locale === 'ur' && !activeMaktab ? t('app.allKhrewMaktabs') : presentation.headerTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 min-w-0">
            {/* Search */}
            <form onSubmit={handleGlobalSearch} className="hidden xl:flex items-center relative">
              <Search className="absolute start-3 h-3.5 w-3.5 text-navy-400" />
              <input
                type="text"
                dir="auto"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('common.searchPlaceholder')}
                className="w-40 rounded-xl border border-cream-300 bg-cream-50 ps-8 pe-3 py-1.5 text-xs text-navy-900 placeholder:text-navy-400 focus:border-[#C59B27] focus:bg-white focus:outline-none focus:ring-2 focus:ring-gold-200"
              />
            </form>

            {/* 1. Scope Selector / Active Maktab Pill */}
            {presentation.canSwitchMaktabs ? (
              <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-gold-300 bg-gold-50/80 px-2.5 py-1 min-w-0 max-w-[175px]">
                <Building2 className="h-3.5 w-3.5 text-gold-700 shrink-0" />
                <select
                  value={activeMaktabId || 'all'}
                  onChange={(e) => {
                    const next = e.target.value === 'all' ? null : e.target.value;
                    setActiveMaktabId(next);
                  }}
                  className="bg-transparent text-xs font-bold text-[#0F1E36] focus:outline-none cursor-pointer truncate w-full"
                  aria-label="Select Maktab"
                >
                  <option value="all">{t('app.allMaktabsCombined')}</option>
                  {maktabOptions.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 text-xs font-bold text-emerald-900 max-w-[175px]">
                <Building2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                <span className="truncate">{presentation.scopeLabel}</span>
              </div>
            )}

            {/* 2. Session Pill */}
            <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-cream-300 bg-cream-50 px-2.5 py-1 min-w-0 max-w-[205px]">
              <CalendarDays className="h-3.5 w-3.5 text-[#C59B27] shrink-0" />
              <select
                value={activeSessionId || currentSession?.id || ''}
                onChange={(e) => setActiveSessionId(e.target.value)}
                className="bg-transparent text-xs font-bold text-[#0F1E36] focus:outline-none cursor-pointer truncate w-full ltr-num"
                aria-label="Select Academic Session"
              >
                {db.sessions.length === 0 ? (
                  <option value="">No session configured</option>
                ) : (
                  db.sessions.map((s) => {
                    const maktabTag =
                      presentation.canSwitchMaktabs && !activeMaktab && s.maktabId
                        ? maktabNameById.get(s.maktabId)
                        : null;
                    const suffix = s.isCurrent ? ' · Active' : s.status === 'archived' ? ' · Archived' : '';
                    return (
                      <option key={s.id} value={s.id}>
                        {s.name}{maktabTag ? ` (${maktabTag})` : ''}{suffix}
                      </option>
                    );
                  })
                )}
              </select>
            </div>

            {/* 3. Language Switcher (EN | اردو) */}
            <div
              role="group"
              aria-label="Language switcher"
              className="inline-flex items-center rounded-xl border border-navy-700 bg-navy-800 sm:border-cream-300 sm:bg-cream-100 p-0.5 shrink-0 ltr-num"
            >
              <button
                type="button"
                onClick={() => setLocale('en')}
                aria-pressed={locale === 'en'}
                className={cn(
                  'rounded-lg px-2 py-1 text-[11px] font-bold transition',
                  locale === 'en'
                    ? 'bg-[#C59B27] text-[#0F1E36] shadow-sm'
                    : 'text-cream-200 hover:text-white sm:text-navy-600 sm:hover:text-[#0F1E36]'
                )}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLocale('ur')}
                aria-pressed={locale === 'ur'}
                className={cn(
                  'rounded-lg px-2 py-1 text-[11px] font-bold transition',
                  locale === 'ur'
                    ? 'bg-[#C59B27] text-[#0F1E36] shadow-sm'
                    : 'text-cream-200 hover:text-white sm:text-navy-600 sm:hover:text-[#0F1E36]'
                )}
              >
                اردو
              </button>
            </div>

            {/* 4. Role Avatar + Sign Out */}
            <div className="hidden sm:flex items-center gap-2 ps-2 border-s border-cream-300 shrink-0">
              <div
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0F1E36] text-[11px] font-bold text-[#C59B27] ltr-num"
                title={isSuperAdmin ? t('role.superAdmin') : t('role.maktabAdmin')}
              >
                {presentation.accountInitials}
              </div>
              {storageMode === 'supabase' && (
                <button
                  type="button"
                  onClick={signOut}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition whitespace-nowrap shrink-0"
                  title={t('app.signOut')}
                >
                  <LogOut className="h-3.5 w-3.5 text-slate-500" />
                  <span className="hidden md:inline">{t('app.signOut')}</span>
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Active Maktab Context Banner (Super Admin) */}
        {isSuperAdmin && activeMaktab && (
          <div className="shrink-0 bg-[#0F1E36] text-white px-4 sm:px-6 lg:px-8 py-1.5 border-b border-[#C59B27]/40 flex flex-wrap items-center justify-between gap-2 text-xs no-print">
            <div className="flex items-center gap-2">
              <Building2 className="h-3.5 w-3.5 text-[#C59B27]" />
              <span>
                <strong className="text-[#C59B27]">{activeMaktab.name}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveMaktabId(null);
                navigate('/super-admin');
              }}
              className="rounded-lg bg-navy-800 border border-[#C59B27]/40 px-2.5 py-0.5 font-bold text-[#C59B27] hover:bg-navy-700 transition"
            >
              {t('app.allMaktabs')}
            </button>
          </div>
        )}

        {/* Page Body */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto overflow-x-hidden bg-[#FAF8F3] p-3 sm:p-5 lg:p-6 max-w-[1440px] w-full mx-auto print:bg-white print:overflow-visible">
          <Outlet />
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
};
