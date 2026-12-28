import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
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
import { StatCard } from '@/components/ui/StatCard';
import { formatCurrency, generateId } from '@/lib/utils';
import type { Maktab, MaktabStatus } from '@/types/database';

export const SuperAdminPage: React.FC = () => {
  const { db, isSuperAdmin, storageMode, activeMaktab, authProfile, signOut, getAllSessionResults, openMaktab, notify } = usePortal();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialTab = (() => {
    const t = searchParams.get('tab');
    if (t === 'accounts' || t === 'students' || t === 'approvals' || t === 'audit' || t === 'maktabs') return t;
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
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-950 via-navy-900 to-navy-800 p-6 text-white border border-gold-500/30 shadow-card flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-gold-500/20 border border-gold-400/40 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-gold-300 mb-2">
            <ShieldCheck className="h-3.5 w-3.5" /> Umbrella Super Admin Panel
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{UMBRELLA_NAME}</h2>
          <p className="mt-1 text-xs sm:text-sm text-cream-200/80">
            Combined oversight across all Khrew Maktabs. Click <strong>Open</strong> on any Maktab to enter its strictly isolated workspace.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button onClick={openCreateAccount} className="btn-secondary">
            <UserPlus className="h-4 w-4" /> Create Maktab Account
          </button>
          <button onClick={() => setAddModalOpen(true)} className="btn-gold">
            <Plus className="h-4 w-4" /> Add New Maktab
          </button>
        </div>
      </div>

      {statsError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <span>Overview view warning: {statsError} (showing active view counts as fallback).</span>
        </div>
      )}

      {/* Umbrella KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Maktabs"
          value={totals.totalMaktabs}
          subtitle={`${totals.activeMaktabs} active • ${totals.pendingMaktabs} pending`}
          icon={Building2}
          accent="navy"
        />
        <StatCard
          label="Pending Approvals"
          value={totals.pendingUsers + totals.pendingMaktabs}
          subtitle="User & Maktab requests"
          icon={Clock}
          accent={totals.pendingUsers + totals.pendingMaktabs > 0 ? 'gold' : 'green'}
        />
        <StatCard
          label="Total Students (All Maktabs)"
          value={allStudentsRows.length}
          subtitle={`${totals.totalClasses} active classes`}
          icon={Users}
          accent="navy"
        />
        <StatCard
          label="Fees Collected"
          value={formatCurrency(totals.totalCollected)}
          subtitle={`Manual ${formatCurrency(totals.manualCollected)} • Auto ${formatCurrency(totals.autoCollected)} • Due ${formatCurrency(totals.totalDues)}`}
          icon={Wallet}
          accent="green"
        />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-cream-300 pb-3">
        {[
          { id: 'maktabs', label: `Maktabs (${maktabs.length})` },
          { id: 'accounts', label: `Maktab Accounts & Credentials (${accounts.length})` },
          { id: 'students', label: `Students Across Maktabs (${activeStudentsCount})` },
          { id: 'approvals', label: `Approvals & Requests (${totals.pendingUsers})` },
          { id: 'audit', label: `Global Audit Log (${db.auditLogs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === t.id ? 'bg-navy-800 text-gold-300' : 'bg-white border border-cream-300 text-navy-700 hover:bg-cream-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Maktabs Tab */}
      {tab === 'maktabs' && (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-5 py-3 text-left">Maktab Name</th>
                  <th className="px-3 py-3 text-left">Area</th>
                  <th className="px-3 py-3 text-center">Students</th>
                  <th className="px-3 py-3 text-center">Classes</th>
                  <th className="px-3 py-3 text-right">Fees Collected</th>
                  <th className="px-3 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {maktabs.map((m) => {
                  const rowStats = totals.byMaktabId[m.id];
                  return (
                    <tr key={m.id} className="hover:bg-cream-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-navy-900">{m.name}</p>
                        {m.headName && <p className="text-xs text-navy-500">Head: {m.headName}</p>}
                        <p className="font-mono text-[10px] text-navy-400">{m.slug}</p>
                      </td>
                      <td className="px-3 py-3.5 text-navy-700 whitespace-nowrap">{m.area || 'Khrew'}</td>
                      <td className="px-3 py-3.5 text-center font-bold text-navy-900 whitespace-nowrap">
                        {perMaktabStudentCounts[m.id] ?? 0}
                        {(perMaktabArchivedCounts[m.id] ?? 0) > 0 && (
                          <span className="ml-1 text-[11px] font-medium text-navy-400">
                            (+{perMaktabArchivedCounts[m.id]} arch.)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-center font-semibold text-navy-700 whitespace-nowrap">
                        {rowStats?.classCount ?? 0}
                      </td>
                      <td className="px-3 py-3.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                        {formatCurrency(rowStats?.feeCollected ?? 0)}
                      </td>
                      <td className="px-3 py-3.5 text-center whitespace-nowrap">
                        <Badge variant={m.status === 'active' ? 'green' : m.status === 'pending' ? 'gold' : 'red'}>
                          {m.status}
                        </Badge>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-2">
                        {m.status !== 'active' && (
                          <button
                            onClick={() => setMaktabStatus(m.id, 'active')}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                          </button>
                        )}
                        {m.status === 'active' && (
                          <button
                            onClick={() => setMaktabStatus(m.id, 'suspended')}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-700 hover:bg-red-100"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Suspend
                          </button>
                        )}
                        <button
                          onClick={() => handleOpenMaktab(m)}
                          className="inline-flex items-center gap-1 rounded-lg bg-navy-800 px-2.5 py-1 text-xs font-bold text-gold-300 hover:bg-navy-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Open
                        </button>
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

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Maktab Accounts" value={accountKpis.totalAccounts} subtitle="Admin & staff profiles" icon={Users} accent="navy" />
            <StatCard label="Active Logins" value={accountKpis.activeLogins} subtitle="Authorized to sign in" icon={CheckCircle2} accent="green" />
            <StatCard label="Suspended" value={accountKpis.suspended} subtitle="Access blocked" icon={XCircle} accent={accountKpis.suspended > 0 ? 'red' : 'navy'} />
            <StatCard label="Password Resets" value={accountKpis.passwordResets} subtitle="Audited resets" icon={KeyRound} accent="gold" />
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="table-header">
                  <tr>
                    <th className="px-4 py-3 text-left">Maktab</th>
                    <th className="px-3 py-3 text-left">Admin Name</th>
                    <th className="px-3 py-3 text-left">Login Email</th>
                    <th className="px-3 py-3 text-center">Password / Auth</th>
                    <th className="px-3 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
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
                        <tr key={acc.id} className="hover:bg-cream-50/70">
                          <td className="px-4 py-3 font-bold text-navy-900 whitespace-nowrap">
                            {acc.role === 'super_admin' ? 'All Khrew Maktabs (Super Admin)' : mkt?.name || 'Unassigned'}
                          </td>
                          <td className="px-3 py-3 text-navy-800 whitespace-nowrap">{acc.fullName}</td>
                          <td className="px-3 py-3 font-mono text-xs text-navy-600 whitespace-nowrap">{acc.email}</td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 rounded-lg bg-cream-100 border border-cream-300 px-2.5 py-0.5 text-[11px] font-bold text-navy-700">
                              <Lock className="h-3 w-3 text-gold-700" /> Managed (Set/Reset)
                            </span>
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <Badge variant={acc.status === 'active' ? 'green' : acc.status === 'pending' ? 'gold' : 'red'}>
                              {acc.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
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
          <div className="card p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student name, father, ID, class, Maktab..."
                  className="input pl-9"
                />
              </div>
              <select
                value={studentMaktabFilter}
                onChange={(e) => setStudentMaktabFilter(e.target.value)}
                className="input w-64"
              >
                <option value="all">All Maktabs ({maktabs.length})</option>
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

          <div className="card overflow-hidden">
            {filteredStudents.length === 0 ? (
              <div className="p-8 text-center text-sm text-navy-400">
                No students match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="table-header">
                    <tr>
                      <th className="px-4 py-3 text-left">Student</th>
                      <th className="px-3 py-3 text-left">Maktab</th>
                      <th className="px-3 py-3 text-left">Class</th>
                      <th className="px-3 py-3 text-center">Fee Status</th>
                      <th className="px-3 py-3 text-right">Outstanding</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-cream-200">
                    {filteredStudents.map((r) => (
                      <tr key={r.student.id} className="hover:bg-cream-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-navy-900">{r.student.fullName}</p>
                            {isArchivedStudent(r.student) && <Badge variant="slate">Archived</Badge>}
                            {isSuspendedStudent(r.student) && <Badge variant="amber">Suspended</Badge>}
                          </div>
                          <p className="text-xs text-navy-500">S/O {r.student.fatherName} • {r.student.studentCode}</p>
                        </td>
                        <td className="px-3 py-3 text-xs font-semibold text-navy-700 whitespace-nowrap">{r.maktabName}</td>
                        <td className="px-3 py-3 text-navy-700 whitespace-nowrap">{r.className}</td>
                        <td className="px-3 py-3 text-center whitespace-nowrap"><FeeStatusBadge status={r.feeStatus} /></td>
                        <td className="px-3 py-3 text-right font-bold text-red-600 whitespace-nowrap">
                          {formatCurrency(r.outstandingFee)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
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
                    <span className="ml-2 text-navy-600">{log.entityType}</span>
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
                    className="input pr-10"
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowCreatePassword((v) => !v)}
                    aria-pressed={showCreatePassword}
                    aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-navy-400 hover:text-navy-700 p-1"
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
                  className="input pr-10"
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((v) => !v)}
                  aria-pressed={showResetPassword}
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-navy-400 hover:text-navy-700 p-1"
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
