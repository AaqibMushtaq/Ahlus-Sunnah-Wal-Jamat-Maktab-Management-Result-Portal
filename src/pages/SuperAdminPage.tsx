import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { AccessRestricted } from '@/components/auth/AccessRestricted';
import {
  computeSuperAdminRollup,
  isActiveRosterStudent,
  isArchivedStudent,
  isSuspendedStudent,
} from '@/lib/maktabModel';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  computeMaktabAccountKpis,
  fetchMaktabOverviewStatsSupabase,
  invokeManageMaktabAccountSupabase,
  listAllStudentsForSuperAdminSupabase,
  listMaktabAccountsSupabase,
  sendPasswordResetEmailSupabase,
  type MaktabAccountRow,
} from '@/lib/supabaseService';
import type { Student } from '@/types/database';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME } from '@/lib/seedData';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { useLanguage } from '@/context/LanguageContext';
import { getMaktabBadgeMeta } from '@/lib/studentDirectory';
import { cn, formatCurrency, generateId } from '@/lib/utils';
import type { Maktab, MaktabStatus } from '@/types/database';

export const SuperAdminPage: React.FC = () => {
  const { db, isSuperAdmin, storageMode, activeMaktab, authProfile, signOut, getAllSessionResults, openMaktab, notify } = usePortal();
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialTab = (() => {
    const tabParam = searchParams.get('tab');
    if (tabParam === 'accounts' || tabParam === 'students' || tabParam === 'approvals' || tabParam === 'audit' || tabParam === 'maktabs') {
      return tabParam;
    }
    return 'maktabs';
  })();
  const [tab, setTab] = useState<'maktabs' | 'accounts' | 'students' | 'approvals' | 'audit'>(initialTab);
  const [maktabs, setMaktabs] = useState<Maktab[]>(() => db.maktabs ?? DEFAULT_KHREW_MAKTABS);
  const [overviewStats, setOverviewStats] = useState<Record<string, unknown>[]>([]);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [globalStudents, setGlobalStudents] = useState<Student[] | null>(null);
  const [globalClassNames, setGlobalClassNames] = useState<Record<string, string>>({});

  // Maktab Accounts & Credentials state (ZERO plaintext passwords stored!)
  const [accounts, setAccounts] = useState<MaktabAccountRow[]>(() =>
    isSupabaseConfigured
      ? []
      : (db.maktabs ?? DEFAULT_KHREW_MAKTABS).map((m, idx) => ({
          id: `demo-acc-${idx + 1}`,
          fullName: m.headName || `${m.name.split(' ').slice(-2).join(' ')} Admin`,
          email: `admin-${m.slug}@demo.local`,
          maktabId: m.id,
          role: 'maktab_admin',
          status: m.status === 'active' ? 'active' : 'pending',
          isActive: m.status === 'active',
          passwordResetCount: 0,
        }))
  );
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<MaktabAccountRow | null>(null);
  const [accMaktabId, setAccMaktabId] = useState('');
  const [accName, setAccName] = useState('');
  const [accEmail, setAccEmail] = useState('');
  const [accTempPassword, setAccTempPassword] = useState('');
  const [accMustChange, setAccMustChange] = useState(false);
  const [accError, setAccError] = useState('');
  const [accSubmitting, setAccSubmitting] = useState(false);

  // Reset Password modal state
  const [resetTarget, setResetTarget] = useState<MaktabAccountRow | null>(null);
  const [resetMode, setResetMode] = useState<'email' | 'temp'>('email');
  const [resetTempPassword, setResetTempPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    if (db.maktabs && db.maktabs.length > 0) {
      setMaktabs(db.maktabs);
    }
  }, [db.maktabs]);

  // Students across Maktabs filter
  const [studentSearch, setStudentSearch] = useState('');
  const [studentMaktabFilter, setStudentMaktabFilter] = useState('all');
  const [includeArchivedStudents, setIncludeArchivedStudents] = useState(false);

  // Add Maktab modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArea, setNewArea] = useState('Khrew');
  const [newHead, setNewHead] = useState('');
  const [newPhone, setNewPhone] = useState('');

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    fetchMaktabOverviewStatsSupabase().then((res) => {
      if (!active) return;
      if (!res.ok) {
        setStatsError(res.error || 'Could not load Maktab overview stats.');
        return;
      }
      setStatsError(null);
      setOverviewStats(res.rows);
    });
    listMaktabAccountsSupabase().then((res) => {
      if (!active) return;
      if (!res.ok) {
        setAccountsError(res.error || 'Could not load Maktab accounts.');
        return;
      }
      setAccountsError(null);
      setAccounts(res.accounts);
    });
    listAllStudentsForSuperAdminSupabase().then((res) => {
      if (!active) return;
      if (res.ok) {
        setGlobalStudents(res.students);
        setGlobalClassNames(res.classNamesById);
      }
    });
    return () => {
      active = false;
    };
  }, [db.students]);

  const accountKpis = useMemo(() => computeMaktabAccountKpis(accounts), [accounts]);

  const openCreateAccount = () => {
    setEditingAccount(null);
    setAccMaktabId(maktabs[0]?.id || '');
    setAccName('');
    setAccEmail('');
    setAccTempPassword('');
    setAccMustChange(false);
    setAccError('');
    setAccountModalOpen(true);
  };

  const openEditAccount = (acc: MaktabAccountRow) => {
    setEditingAccount(acc);
    setAccMaktabId(acc.role === 'super_admin' ? '' : acc.maktabId || maktabs[0]?.id || '');
    setAccName(acc.fullName);
    setAccEmail(acc.email);
    setAccTempPassword('');
    setAccMustChange(Boolean(acc.mustChangePassword));
    setAccError('');
    setAccountModalOpen(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const isSuperTarget = editingAccount?.role === 'super_admin';
    if (!accName.trim() || !accEmail.trim() || (!isSuperTarget && !accMaktabId)) {
      setAccError('Maktab, admin name, and login email are required.');
      return;
    }
    if (!editingAccount && accTempPassword.length < 8) {
      setAccError('Initial password must be at least 8 characters.');
      return;
    }
    setAccSubmitting(true);
    setAccError('');

    if (isSupabaseConfigured) {
      const res = await invokeManageMaktabAccountSupabase(
        editingAccount
          ? {
              action: 'update',
              profileId: editingAccount.id,
              maktabId: isSuperTarget ? undefined : accMaktabId,
              fullName: accName.trim(),
              email: accEmail.trim().toLowerCase(),
            }
          : {
              action: 'create',
              maktabId: accMaktabId,
              fullName: accName.trim(),
              email: accEmail.trim().toLowerCase(),
              password: accTempPassword,
              mustChangePassword: accMustChange,
            }
      );
      setAccSubmitting(false);
      if (!res.ok) {
        setAccError(res.error || 'Could not save account.');
        return;
      }
      const refreshed = await listMaktabAccountsSupabase();
      if (refreshed.ok) setAccounts(refreshed.accounts);
      notify('success', editingAccount ? 'Account updated' : 'Maktab account created');
      setAccTempPassword('');
      setAccountModalOpen(false);
      return;
    }

    // Local Demo Mode (never stores plaintext password!)
    const nowId = editingAccount?.id ?? generateId();
    const row: MaktabAccountRow = {
      id: nowId,
      fullName: accName.trim(),
      email: accEmail.trim().toLowerCase(),
      maktabId: accMaktabId,
      role: 'maktab_admin',
      status: editingAccount?.status || 'active',
      isActive: editingAccount ? editingAccount.isActive : true,
      mustChangePassword: accMustChange,
      passwordResetCount: editingAccount?.passwordResetCount ?? 0,
    };
    setAccounts((prev) =>
      editingAccount ? prev.map((a) => (a.id === nowId ? row : a)) : [...prev, row]
    );
    setAccTempPassword('');
    setAccSubmitting(false);
    setAccountModalOpen(false);
    notify('success', editingAccount ? 'Demo account updated' : 'Demo account added (no password stored)');
  };

  const handleToggleAccountStatus = async (acc: MaktabAccountRow) => {
    const nextStatus: 'active' | 'suspended' = acc.status === 'active' ? 'suspended' : 'active';
    if (isSupabaseConfigured) {
      const res = await invokeManageMaktabAccountSupabase({
        action: 'set_status',
        profileId: acc.id,
        status: nextStatus,
      });
      if (!res.ok) {
        notify('error', 'Status update failed', res.error);
        return;
      }
    }
    setAccounts((prev) =>
      prev.map((a) => (a.id === acc.id ? { ...a, status: nextStatus, isActive: nextStatus === 'active' } : a))
    );
    notify('info', `Account ${nextStatus === 'active' ? 'activated' : 'suspended'}`, acc.email);
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetBusy(true);
    if (resetMode === 'email') {
      if (isSupabaseConfigured) {
        const res = await sendPasswordResetEmailSupabase(resetTarget.email);
        setResetBusy(false);
        if (!res.ok) {
          notify('error', 'Recovery email failed', res.error);
          return;
        }
      } else {
        setResetBusy(false);
      }
      setAccounts((prev) =>
        prev.map((a) =>
          a.id === resetTarget.id
            ? { ...a, passwordResetCount: a.passwordResetCount + 1, lastPasswordResetAt: new Date().toISOString() }
            : a
        )
      );
      notify('success', 'Password recovery email sent', resetTarget.email);
      setResetTarget(null);
      return;
    }

    if (resetTempPassword.length < 8) {
      setResetBusy(false);
      notify('error', 'Password too short', 'Minimum 8 characters required.');
      return;
    }
    if (isSupabaseConfigured) {
      const res = await invokeManageMaktabAccountSupabase({
        action: 'reset_password',
        profileId: resetTarget.id,
        password: resetTempPassword,
        mustChangePassword: false,
      });
      setResetBusy(false);
      if (!res.ok) {
        notify('error', 'Password reset failed', res.error);
        return;
      }
    } else {
      setResetBusy(false);
    }
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === resetTarget.id
          ? {
              ...a,
              passwordResetCount: a.passwordResetCount + 1,
              lastPasswordResetAt: new Date().toISOString(),
              mustChangePassword: false,
            }
          : a
      )
    );
    setResetTempPassword('');
    setShowResetPassword(false);
    notify('success', 'Password updated', `${resetTarget.email} (not stored in plaintext)`);
    setResetTarget(null);
  };

  const allResults = useMemo(() => getAllSessionResults(), [getAllSessionResults]);
  const pendingRequests = db.pendingRequests ?? [];

  // Single source of truth across ALL Maktabs & sessions (overlay local db.students changes immediately)
  const sourceStudents = useMemo(() => {
    if (!globalStudents) return db.students;
    const localById = new Map(db.students.map((s) => [s.id, s]));
    const merged = globalStudents.map((s) => localById.get(s.id) ?? s);
    const seen = new Set(merged.map((s) => s.id));
    for (const s of db.students) {
      if (!seen.has(s.id)) merged.push(s);
    }
    return merged;
  }, [globalStudents, db.students]);

  const activeStudentsCount = useMemo(
    () => sourceStudents.filter((s) => isActiveRosterStudent(s)).length,
    [sourceStudents]
  );

  const totals = useMemo(() => {
    const manualCollected = db.feePayments
      .filter((p) => p.entrySource !== 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    const autoCollected = db.feePayments
      .filter((p) => p.entrySource === 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    const pendingDues = allResults.reduce((s, r) => s + r.fee.outstandingFee, 0);

    return computeSuperAdminRollup({
      maktabs,
      pendingRequests,
      overviewStats,
      fallbackStudentsCount: activeStudentsCount,
      fallbackClassesCount: db.classes.filter((c) => !c.isArchived).length,
      fallbackManualCollected: manualCollected,
      fallbackAutoCollected: autoCollected,
      fallbackPendingDues: pendingDues,
    });
  }, [maktabs, pendingRequests, overviewStats, activeStudentsCount, allResults, db.feePayments, db.classes]);

  const { perMaktabStudentCounts, perMaktabArchivedCounts } = useMemo(() => {
    const active: Record<string, number> = {};
    const archived: Record<string, number> = {};
    for (const m of maktabs) {
      active[m.id] = 0;
      archived[m.id] = 0;
    }
    for (const st of sourceStudents) {
      if (!st.maktabId) continue;
      if (!isActiveRosterStudent(st)) {
        archived[st.maktabId] = (archived[st.maktabId] ?? 0) + 1;
      } else {
        active[st.maktabId] = (active[st.maktabId] ?? 0) + 1;
      }
    }
    return { perMaktabStudentCounts: active, perMaktabArchivedCounts: archived };
  }, [maktabs, sourceStudents]);

  const allStudentsRows = useMemo(() => {
    const resultByStudentId = new Map(allResults.map((r) => [r.student.id, r]));
    const classById = new Map(db.classes.map((c) => [c.id, c]));
    const maktabById = new Map(maktabs.map((m) => [m.id, m]));
    return sourceStudents
      .filter((s) => (includeArchivedStudents ? true : isActiveRosterStudent(s)))
      .map((student) => {
        const res = resultByStudentId.get(student.id);
        const cls = classById.get(student.classId);
        const mkt = student.maktabId ? maktabById.get(student.maktabId) : undefined;
        return {
          student,
          maktabName: mkt?.name || '—',
          className: res?.className || cls?.name || globalClassNames[student.classId] || 'Unassigned',
          feeStatus: res?.fee.status ?? ('CLEARED' as const),
          outstandingFee: res?.fee.outstandingFee ?? 0,
        };
      });
  }, [sourceStudents, db.classes, globalClassNames, maktabs, allResults, includeArchivedStudents]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return allStudentsRows.filter((r) => {
      if (studentMaktabFilter !== 'all' && r.student.maktabId !== studentMaktabFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.student.fullName.toLowerCase().includes(q) ||
        r.student.fatherName.toLowerCase().includes(q) ||
        r.student.studentCode.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q) ||
        r.maktabName.toLowerCase().includes(q)
      );
    });
  }, [allStudentsRows, studentSearch, studentMaktabFilter]);

  const handleAddMaktab = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const slug = `${newName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}-${Math.floor(Math.random() * 900 + 100)}`;
    const now = new Date().toISOString();
    const created: Maktab = {
      id: generateId(),
      name: newName.trim(),
      slug,
      area: newArea.trim() || 'Khrew',
      headName: newHead.trim() || null,
      contactPhone: newPhone.trim() || null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    setMaktabs((prev) => [...prev, created]);
    setAddModalOpen(false);
    setNewName('');
    setNewHead('');
    setNewPhone('');
    notify('success', 'Maktab added', `${created.name} is now active under ${UMBRELLA_NAME}.`);
  };

  const setMaktabStatus = (id: string, status: MaktabStatus) => {
    setMaktabs((prev) => prev.map((m) => (m.id === id ? { ...m, status, updatedAt: new Date().toISOString() } : m)));
    notify('info', 'Maktab status updated', `Status changed to ${status}.`);
  };

  const handleOpenMaktab = (m: Maktab) => {
    openMaktab(m.id);
    notify('info', `Opened ${m.name}`, 'All portal pages are now strictly scoped to this Maktab.');
    navigate('/');
  };

  if (!isSuperAdmin) {
    return (
      <AccessRestricted
        maktabName={activeMaktab?.name}
        staffName={authProfile?.full_name}
        staffEmail={authProfile?.email}
        onSignOut={storageMode === 'supabase' ? signOut : undefined}
      />
    );
  }

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-4 min-w-0 max-w-full overflow-x-clip">
      {/* Compact Header Banner */}
      <div className="rounded-xl bg-[#0F1E36] py-3.5 px-5 text-white border border-[#C59B27]/35 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#C59B27]/15 border border-[#C59B27]/40 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E5C158] whitespace-nowrap">
              <ShieldCheck className="h-3 w-3 shrink-0" />
              {t('super.oversightBadge')}
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white truncate">
              {t('app.umbrella')}
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-300/90 leading-snug">
            {t('super.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/settings?tab=sessions"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/15 transition whitespace-nowrap"
          >
            <Calendar className="h-3.5 w-3.5 text-[#E5C158]" />
            <span>{t('sessions.manageSessions')}</span>
          </Link>
          <button
            type="button"
            onClick={openCreateAccount}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/15 transition whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5 text-[#E5C158]" />
            <span>{t('super.createAccount')}</span>
          </button>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#C59B27] px-3 py-1.5 text-xs font-bold text-[#0F1E36] hover:bg-[#D4AE40] transition whitespace-nowrap shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('super.addMaktab')}</span>
          </button>
        </div>
      </div>

      {statsError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>Overview view warning: {statsError} (showing active view counts as fallback).</span>
        </div>
      )}

      {/* Compact Umbrella KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {[
          {
            label: t('super.totalMaktabs'),
            value: totals.totalMaktabs,
            subtitle: `${totals.activeMaktabs} ${t('status.active')} • ${totals.pendingMaktabs} ${t('exam.pending')}`,
            icon: Building2,
            iconBg: 'bg-[#0F1E36] text-[#E5C158]',
            valueColor: 'text-navy-900',
          },
          {
            label: t('super.pendingApprovals'),
            value: totals.pendingUsers + totals.pendingMaktabs,
            subtitle: t('super.tabApprovals'),
            icon: Clock,
            iconBg:
              totals.pendingUsers + totals.pendingMaktabs > 0
                ? 'bg-amber-100 text-amber-700'
                : 'bg-emerald-100 text-emerald-700',
            valueColor:
              totals.pendingUsers + totals.pendingMaktabs > 0
                ? 'text-amber-700'
                : 'text-emerald-700',
          },
          {
            label: t('super.totalStudents'),
            value: allStudentsRows.length,
            subtitle: `${totals.totalClasses} ${t('super.colClasses')}`,
            icon: Users,
            iconBg: 'bg-[#0F1E36] text-[#E5C158]',
            valueColor: 'text-navy-900',
          },
          {
            label: t('super.feesCollected'),
            value: formatCurrency(totals.totalCollected),
            subtitle: `${formatCurrency(totals.manualCollected)} / ${formatCurrency(totals.autoCollected)} • Due ${formatCurrency(totals.totalDues)}`,
            icon: Wallet,
            iconBg: 'bg-emerald-100 text-emerald-700',
            valueColor: 'text-emerald-700',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">
                  {kpi.label}
                </p>
                <p className={cn('mt-0.5 text-xl font-extrabold tracking-tight truncate', kpi.valueColor)}>
                  {kpi.value}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 truncate">{kpi.subtitle}</p>
              </div>
              <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', kpi.iconBg)}>
                <Icon className="h-4 w-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Slim Underline Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200/90 -mx-1 px-1">
        {[
          { id: 'maktabs', label: t('super.tabMaktabs'), count: maktabs.length },
          { id: 'accounts', label: t('super.tabAccounts'), count: accounts.length },
          { id: 'students', label: t('super.tabStudents'), count: activeStudentsCount },
          { id: 'approvals', label: t('super.tabApprovals'), count: totals.pendingUsers },
          { id: 'audit', label: t('super.tabAudit'), count: db.auditLogs.length },
        ].map((tabItem) => {
          const isSelected = tab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setTab(tabItem.id as typeof tab)}
              className={cn(
                'relative inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold whitespace-nowrap border-b-2 transition',
                isSelected
                  ? 'border-[#C59B27] text-[#0F1E36] bg-white/60'
                  : 'border-transparent text-slate-500 hover:text-[#0F1E36] hover:bg-white/40'
              )}
            >
              <span>{tabItem.label}</span>
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold tabular-nums',
                  isSelected
                    ? 'bg-[#0F1E36] text-[#E5C158]'
                    : 'bg-slate-200/70 text-slate-600'
                )}
              >
                {tabItem.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Maktabs Tab */}
      {tab === 'maktabs' && (
        <div className="rounded-xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="ps-4 pe-3 py-2.5 text-start">{t('dir.colMaktab')}</th>
                  <th className="px-3 py-2.5 text-start">{t('super.colArea')}</th>
                  <th className="px-3 py-2.5 text-center">{t('nav.students')}</th>
                  <th className="px-3 py-2.5 text-center">{t('super.colClasses')}</th>
                  <th className="px-3 py-2.5 text-end">{t('super.feesCollected')}</th>
                  <th className="px-3 py-2.5 text-center">{t('dir.colStatus')}</th>
                  <th className="ps-3 pe-4 py-2.5 text-end">{t('super.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {maktabs.map((m) => {
                  const rowStats = totals.byMaktabId[m.id];
                  const badgeMeta = getMaktabBadgeMeta(m);
                  const statusLabel =
                    m.status === 'active'
                      ? t('status.active')
                      : m.status === 'suspended'
                        ? t('status.suspended')
                        : t('exam.pending');
                  return (
                    <tr key={m.id} className="hover:bg-[#FAF8F3]/80 transition-colors">
                      <td className="ps-4 pe-3 py-2.5">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={cn('mt-1.5 h-2.5 w-2.5 rounded-full shrink-0', badgeMeta.dotClass)}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-[#0F1E36] text-xs sm:text-sm leading-tight">
                              {m.name}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {m.headName ? `${m.headName} • ` : ''}
                              <span className="font-mono text-[10px] text-slate-400">{m.slug}</span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs font-medium text-slate-600 whitespace-nowrap">
                        {m.area || 'Khrew'}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-[#0F1E36] whitespace-nowrap tabular-nums">
                        {perMaktabStudentCounts[m.id] ?? 0}
                        {(perMaktabArchivedCounts[m.id] ?? 0) > 0 && (
                          <span className="ms-1 text-[11px] font-medium text-slate-400">
                            (+{perMaktabArchivedCounts[m.id]})
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center font-semibold text-slate-700 whitespace-nowrap tabular-nums">
                        {rowStats?.classCount ?? 0}
                      </td>
                      <td className="px-3 py-2.5 text-end font-bold text-emerald-700 whitespace-nowrap tabular-nums">
                        {formatCurrency(rowStats?.feeCollected ?? 0)}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <Badge
                          variant={
                            m.status === 'active'
                              ? 'green'
                              : m.status === 'suspended'
                                ? 'amber'
                                : 'gold'
                          }
                        >
                          {statusLabel}
                        </Badge>
                      </td>
                      <td className="ps-3 pe-4 py-2.5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {m.status !== 'active' && (
                            <button
                              type="button"
                              onClick={() => setMaktabStatus(m.id, 'active')}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> {t('super.approve')}
                            </button>
                          )}
                          {m.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => setMaktabStatus(m.id, 'suspended')}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-100"
                            >
                              <XCircle className="h-3.5 w-3.5" /> {t('super.suspend')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenMaktab(m)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F1E36] px-2.5 py-1 text-xs font-bold text-[#E5C158] hover:bg-navy-800"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> {t('super.open')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Maktab Accounts & Credentials Tab */}
      {tab === 'accounts' && (
        <div className="space-y-4">
          {accountsError && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{accountsError}</span>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Maktab Accounts', value: accountKpis.totalAccounts, sub: 'Admin & staff profiles', icon: Users, iconBg: 'bg-[#0F1E36] text-[#E5C158]', valColor: 'text-navy-900' },
              { label: 'Active Logins', value: accountKpis.activeLogins, sub: 'Authorized to sign in', icon: CheckCircle2, iconBg: 'bg-emerald-100 text-emerald-700', valColor: 'text-emerald-700' },
              { label: 'Suspended', value: accountKpis.suspended, sub: 'Access blocked', icon: XCircle, iconBg: accountKpis.suspended > 0 ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600', valColor: accountKpis.suspended > 0 ? 'text-red-700' : 'text-navy-900' },
              { label: 'Password Resets', value: accountKpis.passwordResets, sub: 'Audited resets', icon: KeyRound, iconBg: 'bg-amber-100 text-amber-700', valColor: 'text-amber-700' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.label} className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 truncate">{item.label}</p>
                    <p className={cn('mt-0.5 text-xl font-extrabold tracking-tight truncate', item.valColor)}>{item.value}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">{item.sub}</p>
                  </div>
                  <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', item.iconBg)}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="ps-4 pe-3 py-2.5 text-start">Maktab</th>
                    <th className="px-3 py-2.5 text-start">Admin Name</th>
                    <th className="px-3 py-2.5 text-start">Login Email</th>
                    <th className="px-3 py-2.5 text-center">Password / Auth</th>
                    <th className="px-3 py-2.5 text-center">Status</th>
                    <th className="ps-3 pe-4 py-2.5 text-end">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accounts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-navy-400">
                        No Maktab accounts found yet. Click <strong>Create Maktab Account</strong> to provision one.
                      </td>
                    </tr>
                  ) : (
                    accounts.map((acc) => {
                      const mkt = maktabs.find((m) => m.id === acc.maktabId);
                      return (
                        <tr key={acc.id} className="hover:bg-[#FAF8F3]/80 transition-colors">
                          <td className="ps-4 pe-3 py-2.5 font-bold text-[#0F1E36] whitespace-nowrap">
                            {acc.role === 'super_admin' ? 'All Khrew Maktabs (Super Admin)' : mkt?.name || 'Unassigned'}
                          </td>
                          <td className="px-3 py-2.5 text-navy-800 whitespace-nowrap">{acc.fullName}</td>
                          <td className="px-3 py-2.5 font-mono text-xs text-navy-600 whitespace-nowrap">{acc.email}</td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 rounded-lg bg-cream-100 border border-cream-300 px-2.5 py-0.5 text-[11px] font-bold text-navy-700">
                              <Lock className="h-3 w-3 text-gold-700" /> Managed (Set/Reset)
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center whitespace-nowrap">
                            <Badge variant={acc.status === 'active' ? 'green' : acc.status === 'pending' ? 'gold' : 'amber'}>
                              {acc.status === 'active' ? t('status.active') : acc.status === 'suspended' ? t('status.suspended') : acc.status}
                            </Badge>
                          </td>
                          <td className="ps-3 pe-4 py-2.5 text-end whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openEditAccount(acc)}
                              className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:text-gold-700"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit Login
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(acc);
                                setResetMode('email');
                                setResetTempPassword('');
                              }}
                              className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                            >
                              <KeyRound className="h-3.5 w-3.5" /> Reset Password
                            </button>
                            {acc.role !== 'super_admin' && (
                              <button
                                type="button"
                                onClick={() => handleToggleAccountStatus(acc)}
                                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
                                  acc.status === 'active'
                                    ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                    : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                }`}
                              >
                                {acc.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>
                            )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Students Across Maktabs Tab */}
      {tab === 'students' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student name, father, ID, class, Maktab..."
                  className="input ps-9"
                />
              </div>
              <select
                value={studentMaktabFilter}
                onChange={(e) => setStudentMaktabFilter(e.target.value)}
                className="input w-64"
              >
                <option value="all">{t('app.allMaktabs')} ({maktabs.length})</option>
                {maktabs.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({perMaktabStudentCounts[m.id] ?? 0})
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-700 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={includeArchivedStudents}
                  onChange={(e) => setIncludeArchivedStudents(e.target.checked)}
                />
                Include Archived
              </label>
            </div>
            <p className="text-xs text-navy-500">
              Showing <strong>{filteredStudents.length}</strong> of <strong>{allStudentsRows.length}</strong> student(s) across{' '}
              <strong>{maktabs.length}</strong> Maktabs:{' '}
              {maktabs.map((m) => `${m.name}: ${perMaktabStudentCounts[m.id] ?? 0}`).join(' • ')}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white shadow-xs overflow-hidden">
            {filteredStudents.length === 0 ? (
              <div className="p-8 text-center text-sm text-navy-400">
                No students match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="ps-4 pe-3 py-2.5 text-start">{t('dir.colStudent')}</th>
                      <th className="px-3 py-2.5 text-start">{t('dir.colMaktab')}</th>
                      <th className="px-3 py-2.5 text-start">{t('dir.colClass')}</th>
                      <th className="px-3 py-2.5 text-center">{t('dir.colFee')}</th>
                      <th className="px-3 py-2.5 text-end">Outstanding</th>
                      <th className="ps-3 pe-4 py-2.5 text-end">{t('super.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((r) => (
                      <tr key={r.student.id} className="hover:bg-[#FAF8F3]/80 transition-colors">
                        <td className="ps-4 pe-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-[#0F1E36]">{r.student.fullName}</p>
                            {isArchivedStudent(r.student) && <Badge variant="slate">{t('status.archived')}</Badge>}
                            {isSuspendedStudent(r.student) && <Badge variant="amber">{t('status.suspended')}</Badge>}
                          </div>
                          <p className="text-xs text-navy-500">{t('dir.sonOf')} {r.student.fatherName} • {r.student.studentCode}</p>
                        </td>
                        <td className="px-3 py-2.5 text-xs font-semibold text-navy-700 whitespace-nowrap">{r.maktabName}</td>
                        <td className="px-3 py-2.5 text-navy-700 whitespace-nowrap">{r.className}</td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap"><FeeStatusBadge status={r.feeStatus} /></td>
                        <td className="px-3 py-2.5 text-end font-bold text-red-600 whitespace-nowrap tabular-nums">
                          {formatCurrency(r.outstandingFee)}
                        </td>
                        <td className="ps-3 pe-4 py-2.5 text-end whitespace-nowrap">
                          <Link to={`/students/${r.student.id}`} className="text-xs font-bold text-navy-700 hover:text-gold-600">
                            Open Profile →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Approvals Tab */}
      {tab === 'approvals' && (
        <div className="card p-6">
          {pendingRequests.length === 0 ? (
            <div className="text-center py-8">
              <Clock className="h-8 w-8 text-navy-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-navy-800">No pending signup requests</p>
              <p className="text-xs text-navy-500 mt-1">
                New self-signups from the AuthGate Sign-Up tab arrive here with <code className="font-mono">status = &apos;pending&apos;</code> until approved by the Super Admin.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-cream-200">
              {pendingRequests.map((req) => (
                <div key={req.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-bold text-navy-900">{req.fullName} ({req.email})</p>
                    <p className="text-xs text-navy-500">
                      Requested: {req.requestedMaktabName || req.requestedMaktabId || '—'}
                    </p>
                  </div>
                  <Badge variant="gold">{req.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Global Audit Log Tab */}
      {tab === 'audit' && (
        <div className="card overflow-hidden">
          {db.auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-navy-400">No audit entries recorded yet.</div>
          ) : (
            <div className="divide-y divide-cream-200 max-h-[420px] overflow-y-auto">
              {db.auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <Badge variant="navy">{log.action}</Badge>
                    <span className="ms-2 text-navy-600">{log.entityType}</span>
                  </div>
                  <span className="text-navy-400">{new Date(log.createdAt).toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Add New Maktab Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add New Maktab"
        subtitle={`Create a new isolated Maktab under ${UMBRELLA_NAME}`}
        size="sm"
      >
        <form onSubmit={handleAddMaktab} className="space-y-4">
          <div>
            <label className="label">Maktab Name *</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} className="input" placeholder="e.g. Maktab e Noor Khrew" required />
          </div>
          <div>
            <label className="label">Area / Locality</label>
            <input value={newArea} onChange={(e) => setNewArea(e.target.value)} className="input" placeholder="Khrew" />
          </div>
          <div>
            <label className="label">Head / Responsible Person</label>
            <input value={newHead} onChange={(e) => setNewHead(e.target.value)} className="input" placeholder="Optional" />
          </div>
          <div>
            <label className="label">Contact Phone</label>
            <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} className="input" placeholder="Optional" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAddModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-gold">Create Maktab</button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Maktab Account Modal */}
      <Modal
        open={accountModalOpen}
        onClose={() => { setAccountModalOpen(false); setAccTempPassword(''); setShowCreatePassword(false); }}
        title={editingAccount ? 'Edit Maktab Login' : 'Create Maktab Account'}
        subtitle="Passwords are managed strictly via Supabase Auth (never stored in plaintext)."
        size="sm"
      >
        <form onSubmit={handleSaveAccount} className="space-y-3.5">
          {accError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
              {accError}
            </div>
          )}
          <div>
            <label className="label">Maktab {editingAccount?.role === 'super_admin' ? '(Umbrella Scope)' : '*'}</label>
            {editingAccount?.role === 'super_admin' ? (
              <input
                type="text"
                readOnly
                value="All Khrew Maktabs (Super Admin — maktab_id = NULL)"
                className="input bg-cream-100 text-navy-600 cursor-not-allowed"
              />
            ) : (
              <select value={accMaktabId} onChange={(e) => setAccMaktabId(e.target.value)} className="input" required>
                <option value="">— Select Maktab —</option>
                {maktabs.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            )}
          </div>
          <div>
            <label className="label">Admin Name *</label>
            <input value={accName} onChange={(e) => setAccName(e.target.value)} className="input" placeholder="e.g. Maulana Tariq" required />
          </div>
          <div>
            <label className="label">Login Email *</label>
            <input type="email" value={accEmail} onChange={(e) => setAccEmail(e.target.value)} className="input" placeholder="admin@example.org" required />
          </div>
          {!editingAccount && (
            <>
              <div>
                <label className="label">Initial Password (min 8 chars) *</label>
                <div className="relative">
                  <input
                    type={showCreatePassword ? 'text' : 'password'}
                    minLength={8}
                    value={accTempPassword}
                    onChange={(e) => setAccTempPassword(e.target.value)}
                    className="input pe-10"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword((v) => !v)}
                    aria-pressed={showCreatePassword}
                    aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                    className="absolute end-2.5 top-1/2 -translate-y-1/2 text-navy-400 hover:text-navy-700 p-1"
                  >
                    {showCreatePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-navy-700">
                <input type="checkbox" checked={accMustChange} onChange={(e) => setAccMustChange(e.target.checked)} />
                Require password change on next sign-in
              </label>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAccountModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={accSubmitting} className="btn-gold">
              {accSubmitting ? 'Saving…' : editingAccount ? 'Save Login' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => { setResetTarget(null); setResetTempPassword(''); setShowResetPassword(false); }}
        title={resetTarget ? `Reset Password — ${resetTarget.fullName}` : 'Reset Password'}
        subtitle={resetTarget?.email}
        size="sm"
      >
        <form onSubmit={handleConfirmPasswordReset} className="space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setResetMode('email')}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold inline-flex items-center justify-center gap-1 ${
                resetMode === 'email' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-cream-50 text-navy-700 border-cream-300'
              }`}
            >
              <Mail className="h-3.5 w-3.5" /> Recovery Email
            </button>
            <button
              type="button"
              onClick={() => setResetMode('temp')}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold inline-flex items-center justify-center gap-1 ${
                resetMode === 'temp' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-cream-50 text-navy-700 border-cream-300'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" /> Set Password
            </button>
          </div>

          {resetMode === 'email' ? (
            <p className="text-xs text-navy-600">
              Sends a secure Supabase Auth password recovery link to <strong>{resetTarget?.email}</strong>.
            </p>
          ) : (
            <div>
              <label className="label">New Password (min 8 chars)</label>
              <div className="relative">
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  minLength={8}
                  value={resetTempPassword}
                  onChange={(e) => setResetTempPassword(e.target.value)}
                  className="input pe-10"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((v) => !v)}
                  aria-pressed={showResetPassword}
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 text-navy-400 hover:text-navy-700 p-1"
                >
                  {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => { setResetTarget(null); setResetTempPassword(''); setShowResetPassword(false); }} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={resetBusy} className="btn-gold">
              {resetBusy ? 'Processing…' : resetMode === 'email' ? 'Send Recovery Email' : 'Set Password'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
