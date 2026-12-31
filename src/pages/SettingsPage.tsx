import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  Building2,
  CalendarDays,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Edit3,
  History,
  Plus,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { getMaktabBadgeMeta } from '@/lib/studentDirectory';
import {
  getSessionDeleteImpact,
  isStudentWithoutSession,
} from '@/lib/maktabModel';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import { changeOwnPasswordSupabase } from '@/lib/supabaseService';
import { cn, downloadFile, formatCurrency, formatDate } from '@/lib/utils';
import type { AcademicSession, RankingBasis, TieStrategy } from '@/types/database';

export const SettingsPage: React.FC = () => {
  const {
    db,
    currentSession,
    isSuperAdmin,
    assignedMaktabId,
    activeMaktabId,
    activeMaktab,
    updateSettings,
    createSession,
    setCurrentSession,
    updateSession,
    toggleArchiveSession,
    deleteSession,
    bulkAssignNoSessionStudents,
    exportBackupJson,
    restoreBackupJson,
    resetPortalData,
  } = usePortal();
  const { isRtl, t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const resolveInitialTab = (): 'general' | 'sessions' | 'backup' | 'audit' => {
    const qTab = searchParams.get('tab');
    if (qTab === 'sessions' || qTab === 'backup' || qTab === 'audit' || qTab === 'general') {
      return qTab;
    }
    return 'general';
  };
  const [tab, setTab] = useState<'general' | 'sessions' | 'backup' | 'audit'>(resolveInitialTab);

  useEffect(() => {
    const qTab = searchParams.get('tab');
    if (qTab === 'sessions' || qTab === 'backup' || qTab === 'audit' || qTab === 'general') {
      setTab(qTab);
    }
  }, [searchParams]);

  const switchSettingsTab = (nextTab: 'general' | 'sessions' | 'backup' | 'audit') => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  // General form (synced whenever activeMaktabId / settings / session changes)
  const [orgName, setOrgName] = useState(activeMaktab?.name || db.settings.organizationName);
  const [appName, setAppName] = useState(db.settings.appName);
  const [address, setAddress] = useState(db.settings.address);
  const [phone, setPhone] = useState(db.settings.contactPhone);
  const [email, setEmail] = useState(db.settings.contactEmail);
  const [tieStrategy, setTieStrategy] = useState<TieStrategy>(db.settings.rankingTieStrategy);
  const [rankingBasis, setRankingBasis] = useState<RankingBasis>(db.settings.rankingBasis);
  const [examMax, setExamMax] = useState(String(currentSession?.examMaxMarks ?? 200));
  const [attMax, setAttMax] = useState(String(currentSession?.attendanceMaxMarks ?? 100));
  const [passPct, setPassPct] = useState(String(currentSession?.passingPercentage ?? 33));

  useEffect(() => {
    setOrgName(activeMaktab?.name || db.settings.organizationName);
    setAppName(db.settings.appName);
    setAddress(db.settings.address);
    setPhone(db.settings.contactPhone);
    setEmail(db.settings.contactEmail);
    setTieStrategy(db.settings.rankingTieStrategy);
    setRankingBasis(db.settings.rankingBasis);
    setExamMax(String(currentSession?.examMaxMarks ?? 200));
    setAttMax(String(currentSession?.attendanceMaxMarks ?? 100));
    setPassPct(String(currentSession?.passingPercentage ?? 33));
  }, [activeMaktabId, activeMaktab?.name, db.settings.id, currentSession?.id]);

  // Multi-Maktab Session CRUD filters & modal state (ALL hooks at top level before any conditional UI)
  const [sessionMaktabFilter, setSessionMaktabFilter] = useState<string>(
    () => activeMaktabId || (!isSuperAdmin && assignedMaktabId ? assignedMaktabId : 'all')
  );
  const [sessionStatusFilter, setSessionStatusFilter] = useState<'active' | 'archived' | 'all'>('active');

  useEffect(() => {
    if (!isSuperAdmin && assignedMaktabId) {
      setSessionMaktabFilter(assignedMaktabId);
    } else if (activeMaktabId) {
      setSessionMaktabFilter(activeMaktabId);
    } else {
      setSessionMaktabFilter('all');
    }
  }, [isSuperAdmin, assignedMaktabId, activeMaktabId]);

  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<AcademicSession | null>(null);
  const [sessMaktabId, setSessMaktabId] = useState('');
  const [sessName, setSessName] = useState('');
  const [sessStart, setSessStart] = useState(`${new Date().getFullYear()}-01-01`);
  const [sessEnd, setSessEnd] = useState(`${new Date().getFullYear()}-12-31`);
  const [sessFee, setSessFee] = useState('500');
  const [sessExamMax, setSessExamMax] = useState('200');
  const [sessAttMax, setSessAttMax] = useState('100');
  const [sessPassPct, setSessPassPct] = useState('33');
  const [sessIsCurrent, setSessIsCurrent] = useState(false);
  const [sessFormError, setSessFormError] = useState('');
  const [sessSubmitting, setSessSubmitting] = useState(false);

  const [deleteSessionTarget, setDeleteSessionTarget] = useState<AcademicSession | null>(null);
  const [deleteReplacementSessionId, setDeleteReplacementSessionId] = useState('');
  const [deleteSessionError, setDeleteSessionError] = useState('');
  const [deleteSessionBusy, setDeleteSessionBusy] = useState(false);

  const [bulkAssignSessionId, setBulkAssignSessionId] = useState('');
  const [bulkAssignBusy, setBulkAssignBusy] = useState(false);

  const maktabsList = db.maktabs ?? [];
  const maktabById = useMemo(() => new Map(maktabsList.map((m) => [m.id, m])), [maktabsList]);

  const effectiveScopeMaktabId = useMemo(() => {
    if (!isSuperAdmin && assignedMaktabId) return assignedMaktabId;
    if (sessionMaktabFilter !== 'all') return sessionMaktabFilter;
    if (activeMaktabId) return activeMaktabId;
    return maktabsList.length === 1 ? maktabsList[0].id : null;
  }, [isSuperAdmin, assignedMaktabId, sessionMaktabFilter, activeMaktabId, maktabsList]);

  const visibleSessions = useMemo(() => {
    const scopeId = !isSuperAdmin && assignedMaktabId ? assignedMaktabId : sessionMaktabFilter;
    return db.sessions
      .filter((s) => {
        if (!isSuperAdmin && assignedMaktabId && s.maktabId !== assignedMaktabId) return false;
        if (scopeId !== 'all' && s.maktabId !== scopeId) return false;
        if (sessionStatusFilter === 'archived') return s.status === 'archived';
        if (sessionStatusFilter === 'active') return s.status !== 'archived';
        return true;
      })
      .sort((a, b) => {
        if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
        return b.startDate.localeCompare(a.startDate);
      });
  }, [db.sessions, isSuperAdmin, assignedMaktabId, sessionMaktabFilter, sessionStatusFilter]);

  const noSessionStudentsInScope = useMemo(() => {
    const scopeId = !isSuperAdmin && assignedMaktabId ? assignedMaktabId : sessionMaktabFilter;
    return db.students.filter((s) => {
      if (!isSuperAdmin && assignedMaktabId && s.maktabId !== assignedMaktabId) return false;
      if (scopeId !== 'all' && s.maktabId !== scopeId) return false;
      return isStudentWithoutSession(s, db.sessions);
    });
  }, [db.students, db.sessions, isSuperAdmin, assignedMaktabId, sessionMaktabFilter]);

  const bulkAssignTargetMaktabId = useMemo(() => {
    if (effectiveScopeMaktabId) return effectiveScopeMaktabId;
    const distinct = Array.from(
      new Set(noSessionStudentsInScope.map((s) => s.maktabId).filter((x): x is string => Boolean(x)))
    );
    return distinct.length === 1 ? distinct[0] : null;
  }, [effectiveScopeMaktabId, noSessionStudentsInScope]);

  const bulkAssignAvailableSessions = useMemo(
    () =>
      bulkAssignTargetMaktabId
        ? db.sessions.filter(
            (s) => (s.maktabId ?? null) === bulkAssignTargetMaktabId && s.status !== 'archived'
          )
        : [],
    [db.sessions, bulkAssignTargetMaktabId]
  );

  useEffect(() => {
    if (bulkAssignAvailableSessions.length === 0) {
      setBulkAssignSessionId('');
      return;
    }
    if (!bulkAssignAvailableSessions.some((s) => s.id === bulkAssignSessionId)) {
      const def = bulkAssignAvailableSessions.find((s) => s.isCurrent) ?? bulkAssignAvailableSessions[0];
      setBulkAssignSessionId(def?.id ?? '');
    }
  }, [bulkAssignAvailableSessions, bulkAssignSessionId]);

  const deleteSessionImpact = useMemo(
    () =>
      deleteSessionTarget
        ? getSessionDeleteImpact({
            session: deleteSessionTarget,
            sessions: db.sessions,
            students: db.students,
            attendancePeriods: db.attendancePeriods,
            attendanceRecords: db.attendanceRecords,
            subjects: db.subjects,
            examResults: db.examResults ?? [],
            feePayments: db.feePayments,
            feeWaivers: db.feeWaivers,
          })
        : null,
    [
      deleteSessionTarget,
      db.sessions,
      db.students,
      db.attendancePeriods,
      db.attendanceRecords,
      db.subjects,
      db.examResults,
      db.feePayments,
      db.feeWaivers,
    ]
  );

  // Backup state
  const [restoreMsg, setRestoreMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Scoped Account Self-Service Password Change
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    getSupabaseClient()
      ?.auth.getUser()
      .then(({ data }) => {
        if (active && data?.user?.email) setSignedInEmail(data.user.email);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: 'err', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwMsg({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    setPwBusy(true);
    if (isSupabaseConfigured) {
      const res = await changeOwnPasswordSupabase(newPassword);
      setPwBusy(false);
      if (!res.ok) {
        setPwMsg({ type: 'err', text: res.error || 'Could not update password.' });
        return;
      }
      setPwMsg({ type: 'ok', text: 'Password updated successfully.' });
    } else {
      setPwBusy(false);
      setPwMsg({ type: 'ok', text: 'Demo mode: password change verified (never stored in localStorage).' });
    }
    setNewPassword('');
    setConfirmNewPassword('');
  };

  const handleSaveGeneral = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({
      organizationName: orgName.trim(),
      appName: appName.trim(),
      address: address.trim(),
      contactPhone: phone.trim(),
      contactEmail: email.trim(),
      rankingTieStrategy: tieStrategy,
      rankingBasis,
    });
    if (currentSession) {
      updateSession(currentSession.id, {
        examMaxMarks: Math.max(1, Number(examMax)),
        attendanceMaxMarks: Math.max(0, Number(attMax)),
        passingPercentage: Math.max(0, Math.min(100, Number(passPct))),
      });
    }
  };

  const openCreateSessionModal = () => {
    const defaultMktId =
      (!isSuperAdmin && assignedMaktabId) ||
      (sessionMaktabFilter !== 'all' ? sessionMaktabFilter : '') ||
      activeMaktabId ||
      (maktabsList.length === 1 ? maktabsList[0].id : '');
    const mktHasActive = Boolean(
      defaultMktId && db.sessions.some((s) => s.maktabId === defaultMktId && s.isCurrent && s.status !== 'archived')
    );
    const yr = new Date().getFullYear();
    setEditingSession(null);
    setSessMaktabId(defaultMktId);
    setSessName('');
    setSessStart(`${yr}-01-01`);
    setSessEnd(`${yr}-12-31`);
    setSessFee('500');
    setSessExamMax('200');
    setSessAttMax('100');
    setSessPassPct('33');
    setSessIsCurrent(!mktHasActive);
    setSessFormError('');
    setSessionModalOpen(true);
  };

  const openEditSessionModal = (session: AcademicSession) => {
    setEditingSession(session);
    setSessMaktabId(session.maktabId || activeMaktabId || assignedMaktabId || '');
    setSessName(session.name);
    setSessStart(session.startDate);
    setSessEnd(session.endDate);
    setSessFee(String(session.defaultAnnualFee ?? 0));
    setSessExamMax(String(session.examMaxMarks ?? 200));
    setSessAttMax(String(session.attendanceMaxMarks ?? 100));
    setSessPassPct(String(session.passingPercentage ?? 33));
    setSessIsCurrent(session.isCurrent);
    setSessFormError('');
    setSessionModalOpen(true);
  };

  const handleSaveSessionForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (sessSubmitting) return;
    setSessFormError('');
    const targetMktId = !isSuperAdmin && assignedMaktabId ? assignedMaktabId : sessMaktabId;
    if (!targetMktId) {
      setSessFormError('Please select a target Maktab.');
      return;
    }
    const feeVal = Math.max(0, Number(sessFee) || 0);
    const examMaxVal = Math.max(1, Number(sessExamMax) || 200);
    const attMaxVal = Math.max(0, Number(sessAttMax) || 100);
    const passVal = Math.max(0, Math.min(100, Number(sessPassPct) || 33));

    setSessSubmitting(true);
    if (editingSession) {
      const res = updateSession(editingSession.id, {
        maktabId: targetMktId,
        name: sessName.trim(),
        startDate: sessStart,
        endDate: sessEnd,
        defaultAnnualFee: feeVal,
        examMaxMarks: examMaxVal,
        attendanceMaxMarks: attMaxVal,
        passingPercentage: passVal,
        isCurrent: sessIsCurrent,
      });
      setSessSubmitting(false);
      if (!res.ok) {
        setSessFormError(res.error || 'Could not update session.');
        return;
      }
    } else {
      const res = createSession({
        maktabId: targetMktId,
        name: sessName.trim(),
        startDate: sessStart,
        endDate: sessEnd,
        examMaxMarks: examMaxVal,
        attendanceMaxMarks: attMaxVal,
        passingPercentage: passVal,
        defaultAnnualFee: feeVal,
        status: 'active',
        isCurrent: sessIsCurrent,
        resultsPublished: false,
      });
      setSessSubmitting(false);
      if (!res.ok) {
        setSessFormError(res.error || 'Could not create session.');
        return;
      }
    }
    setSessionModalOpen(false);
  };

  const handleConfirmDeleteSession = async () => {
    if (!deleteSessionTarget || deleteSessionBusy) return;
    setDeleteSessionError('');
    setDeleteSessionBusy(true);
    const res = await deleteSession(deleteSessionTarget.id, {
      targetSessionId: deleteReplacementSessionId || null,
    });
    setDeleteSessionBusy(false);
    if (!res.ok) {
      setDeleteSessionError(res.error || 'Could not delete academic session.');
      return;
    }
    setDeleteReplacementSessionId('');
    setDeleteSessionTarget(null);
  };

  const handleBulkAssignNoSession = async () => {
    if (!bulkAssignTargetMaktabId || !bulkAssignSessionId || bulkAssignBusy) return;
    setBulkAssignBusy(true);
    await bulkAssignNoSessionStudents(bulkAssignTargetMaktabId, bulkAssignSessionId);
    setBulkAssignBusy(false);
  };

  const handleDownloadBackup = () => {
    const json = exportBackupJson();
    const stamp = new Date().toISOString().slice(0, 10);
    downloadFile(json, `ASWJ_Maktab_Backup_${stamp}.json`, 'application/json');
  };

  const handleRestoreUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      if (!confirm('Restore this backup? Current browser data will be replaced by the backup contents.')) {
        return;
      }
      const res = restoreBackupJson(content);
      if (res.ok) {
        setRestoreMsg({
          type: 'ok',
          text: `Backup restored: ${res.stats?.students ?? 0} students, ${res.stats?.classes ?? 0} classes, ${res.stats?.payments ?? 0} payments.`,
        });
      } else {
        setRestoreMsg({ type: 'err', text: res.error || 'Backup restoration failed.' });
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6 max-w-5xl w-full min-w-0 overflow-x-clip">
      <div>
        <h2 className="text-2xl font-extrabold text-navy-900">Settings, Sessions & Backup</h2>
        <p className="text-sm text-navy-500">
          Configure institutional identity, academic sessions, ranking rules, and JSON backup/restore.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-cream-300 pb-3">
        {[
          { id: 'general', label: 'General & Ranking Rules', icon: SettingsIcon },
          { id: 'sessions', label: 'Academic Sessions', icon: CalendarDays },
          { id: 'backup', label: 'Backup & Restore', icon: DatabaseBackup },
          { id: 'audit', label: 'Audit Logs', icon: History },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => switchSettingsTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === t.id ? 'bg-navy-800 text-gold-300' : 'bg-white border border-cream-300 text-navy-700 hover:bg-cream-50'
              }`}
            >
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'general' && (
        <div className="space-y-5">
          <form onSubmit={handleSaveGeneral} className="card p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Organization Name</label>
              <input value={orgName} onChange={(e) => setOrgName(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Application Name</label>
              <input value={appName} onChange={(e) => setAppName(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Contact Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Contact Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
            </div>
          </div>
          <div>
            <label className="label">Address</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} className="input" />
          </div>

          <div className="pt-4 border-t border-cream-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="label">Exam Max Marks ({currentSession?.name})</label>
              <input type="number" min="1" value={examMax} onChange={(e) => setExamMax(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Attendance Max Marks</label>
              <input type="number" min="0" value={attMax} onChange={(e) => setAttMax(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Passing Percentage (%)</label>
              <input type="number" min="0" max="100" value={passPct} onChange={(e) => setPassPct(e.target.value)} className="input" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Tie Handling Strategy</label>
              <select value={tieStrategy} onChange={(e) => setTieStrategy(e.target.value as TieStrategy)} className="input">
                <option value="competition">Competition Ranking (1, 2, 2, 4) — Default</option>
                <option value="dense">Dense Ranking (1, 2, 2, 3)</option>
                <option value="ordinal">Ordinal Ranking (1, 2, 3, 4)</option>
              </select>
            </div>
            <div>
              <label className="label">Ranking Basis</label>
              <select value={rankingBasis} onChange={(e) => setRankingBasis(e.target.value as RankingBasis)} className="input">
                <option value="grand_total">Grand Total (Exam + Attendance)</option>
                <option value="exam_total">Examination Marks Only</option>
                <option value="percentage">Overall Percentage</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="btn-primary">
              <Save className="h-4 w-4" /> Save Settings
            </button>
          </div>
        </form>

          {/* Scoped Account & Password Self-Service Card */}
          <form onSubmit={handleChangeOwnPassword} className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-navy-900">Your Own Account Password</h3>
                <p className="text-xs text-navy-600 mt-0.5">
                  Updating password for:{' '}
                  <strong>{signedInEmail || (isSupabaseConfigured ? 'signed-in user' : 'demo user')}</strong>{' '}
                  ({isSuperAdmin ? 'Super Admin' : 'Maktab Admin'})
                </p>
              </div>
              <Badge variant="navy">Self-Service Only</Badge>
            </div>

            {isSuperAdmin && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <p>
                  <strong>Note:</strong> This form changes <strong>your own</strong> Super Admin login password — it does{' '}
                  <strong>not</strong> change{' '}
                  <strong>{activeMaktab?.name || 'a Maktab'}&apos;s</strong> admin password.
                </p>
                <Link
                  to="/super-admin?tab=accounts"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-navy-800 px-3 py-1.5 font-bold text-gold-300 hover:bg-navy-700 whitespace-nowrap"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Manage Maktab Accounts →
                </Link>
              </div>
            )}
            {pwMsg && (
              <div
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                  pwMsg.type === 'ok'
                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {pwMsg.text}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">New Password (min 8 chars)</label>
                <input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="input"
                  placeholder="••••••••"
                />
              </div>
              <div>
                <label className="label">Confirm New Password</label>
                <input
                  type="password"
                  minLength={8}
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="input"
                  placeholder="••••••••"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={pwBusy} className="btn-gold">
                {pwBusy ? 'Updating…' : 'Change Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'sessions' && (
        <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-4">
          {/* Multi-Maktab Session Header & Filter Toolbar */}
          <div className="card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-[#0F1E36]">{t('sessions.title')}</h3>
              <p className="text-xs text-navy-500 mt-0.5">{t('sessions.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={openCreateSessionModal}
              className="btn-gold py-2 px-3.5 text-xs shrink-0 self-start sm:self-auto"
            >
              <Plus className="h-3.5 w-3.5" /> {t('sessions.addSession')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isSuperAdmin ? (
              <div className="flex items-center gap-1.5 rounded-xl border border-gold-300 bg-white px-3 py-2 text-xs">
                <Building2 className="h-3.5 w-3.5 text-gold-700 shrink-0" />
                <select
                  value={sessionMaktabFilter}
                  onChange={(e) => setSessionMaktabFilter(e.target.value)}
                  className="bg-transparent font-bold text-[#0F1E36] focus:outline-none cursor-pointer"
                  aria-label="Filter Sessions by Maktab"
                >
                  <option value="all">{t('app.allMaktabs')}</option>
                  {maktabsList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                <Building2 className="h-3.5 w-3.5 text-emerald-700" />
                <span>{activeMaktab?.name || t('app.assignedMaktab')}</span>
              </div>
            )}

            <div className="inline-flex rounded-xl border border-cream-300 bg-white p-1 text-xs">
              {(
                [
                  { id: 'active', label: t('status.activeOnly') },
                  { id: 'archived', label: t('status.archived') },
                  { id: 'all', label: t('status.all') },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSessionStatusFilter(item.id)}
                  className={cn(
                    'rounded-lg px-3 py-1 font-bold transition',
                    sessionStatusFilter === item.id
                      ? 'bg-[#0F1E36] text-[#C59B27]'
                      : 'text-navy-600 hover:bg-cream-50'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {visibleSessions.length === 0 ? (
            <div className="card p-8 text-center space-y-2">
              <CalendarDays className="h-8 w-8 text-navy-300 mx-auto" />
              <p className="text-sm font-bold text-navy-900">{t('sessions.emptyTitle')}</p>
              <p className="text-xs text-navy-500">{t('sessions.emptyDesc')}</p>
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden space-y-2.5">
                {visibleSessions.map((s) => {
                  const mkt = s.maktabId ? maktabById.get(s.maktabId) : undefined;
                  const mktMeta = getMaktabBadgeMeta(mkt, activeMaktab?.name || t('app.assignedMaktab'));
                  return (
                    <div key={s.id} className="card p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-extrabold text-[#0F1E36] truncate">{s.name}</p>
                          <p className="text-[11px] text-navy-500 ltr-num">
                            {formatDate(s.startDate)} → {formatDate(s.endDate)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {s.isCurrent && <Badge variant="green">{t('status.active')}</Badge>}
                          {s.status === 'archived' && <Badge variant="slate">{t('status.archived')}</Badge>}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {isSuperAdmin && (
                          <Badge variant={mktMeta.variant}>
                            <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', mktMeta.dotClass)} />
                            <span>{mktMeta.shortLabel}</span>
                          </Badge>
                        )}
                        <span className="text-navy-600 ltr-num">
                          Exam {s.examMaxMarks} • Att {s.attendanceMaxMarks} • Fee {formatCurrency(s.defaultAnnualFee)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-cream-200">
                        {!s.isCurrent && s.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => setCurrentSession(s.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3 w-3" /> {t('sessions.setActive')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditSessionModal(s)}
                          className="btn-secondary py-1 px-2.5 text-[11px]"
                        >
                          <Edit3 className="h-3 w-3" /> {t('common.edit')}
                        </button>
                        {!s.isCurrent && (
                          <button
                            type="button"
                            onClick={() => toggleArchiveSession(s.id)}
                            className="btn-secondary py-1 px-2.5 text-[11px]"
                          >
                            {s.status === 'archived' ? (
                              <>
                                <RotateCcw className="h-3 w-3" /> {t('sessions.restoreSession')}
                              </>
                            ) : (
                              <>
                                <Archive className="h-3 w-3" /> {t('sessions.archiveSession')}
                              </>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteSessionError('');
                            setDeleteReplacementSessionId('');
                            setDeleteSessionTarget(s);
                          }}
                          className="ms-auto rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100"
                          title={t('sessions.deleteSession')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#0F1E36] text-start text-xs font-semibold uppercase tracking-wider text-cream-100">
                      <tr>
                        {isSuperAdmin && <th className="px-4 py-3 text-start">{t('dir.colMaktab')}</th>}
                        <th className="px-4 py-3 text-start">{t('sessions.name')}</th>
                        <th className="px-4 py-3 text-start">{t('sessions.colDates')}</th>
                        <th className="px-4 py-3 text-start">{t('sessions.colMaxMarks')}</th>
                        <th className="px-4 py-3 text-center">{t('dir.colStatus')}</th>
                        <th className="px-4 py-3 text-end">{t('super.colActions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {visibleSessions.map((s) => {
                        const mkt = s.maktabId ? maktabById.get(s.maktabId) : undefined;
                        const mktMeta = getMaktabBadgeMeta(mkt, activeMaktab?.name || t('app.assignedMaktab'));
                        return (
                          <tr key={s.id} className="hover:bg-[#FAF8F3]">
                            {isSuperAdmin && (
                              <td className="px-4 py-3 whitespace-nowrap" title={mktMeta.label}>
                                <Badge variant={mktMeta.variant}>
                                  <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', mktMeta.dotClass)} />
                                  <span>{mktMeta.shortLabel}</span>
                                </Badge>
                              </td>
                            )}
                            <td className="px-4 py-3 font-extrabold text-[#0F1E36]">{s.name}</td>
                            <td className="px-4 py-3 text-xs text-navy-600 whitespace-nowrap ltr-num">
                              {formatDate(s.startDate)} → {formatDate(s.endDate)}
                            </td>
                            <td className="px-4 py-3 text-xs text-navy-700 whitespace-nowrap ltr-num">
                              Exam {s.examMaxMarks} • Att {s.attendanceMaxMarks} • Pass {s.passingPercentage}% •{' '}
                              <span className="font-bold text-navy-900">{formatCurrency(s.defaultAnnualFee)}</span>
                            </td>
                            <td className="px-4 py-3 text-center whitespace-nowrap">
                              {s.isCurrent ? (
                                <Badge variant="green">{t('status.active')}</Badge>
                              ) : s.status === 'archived' ? (
                                <Badge variant="slate">{t('status.archived')}</Badge>
                              ) : (
                                <Badge variant="gold">Inactive</Badge>
                              )}
                            </td>
                            <td className="px-4 py-3 text-end whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {!s.isCurrent && s.status !== 'archived' && (
                                  <button
                                    type="button"
                                    onClick={() => setCurrentSession(s.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> {t('sessions.setActive')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditSessionModal(s)}
                                  className="rounded-lg border border-cream-300 bg-white px-2.5 py-1.5 text-xs font-bold text-navy-700 hover:bg-cream-100"
                                  title={t('common.edit')}
                                >
                                  <Edit3 className="h-3.5 w-3.5 inline me-1" />
                                  {t('common.edit')}
                                </button>
                                {!s.isCurrent && (
                                  <button
                                    type="button"
                                    onClick={() => toggleArchiveSession(s.id)}
                                    className="rounded-lg border border-cream-300 bg-white px-2.5 py-1.5 text-xs font-bold text-navy-700 hover:bg-cream-100"
                                  >
                                    {s.status === 'archived' ? t('sessions.restoreSession') : t('sessions.archiveSession')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteSessionError('');
                                    setDeleteReplacementSessionId('');
                                    setDeleteSessionTarget(s);
                                  }}
                                  className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100"
                                  title={t('sessions.deleteSession')}
                                  aria-label={`${t('sessions.deleteSession')}: ${s.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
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
            </>
          )}

          {/* Bulk Assign Banner when "No Session" students exist */}
          {noSessionStudentsInScope.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-amber-950">
                <strong className="font-extrabold ltr-num">{noSessionStudentsInScope.length}</strong>{' '}
                <span>{t('sessions.noSessionBanner')}</span>
              </div>
              {bulkAssignTargetMaktabId && bulkAssignAvailableSessions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={bulkAssignSessionId}
                    onChange={(e) => setBulkAssignSessionId(e.target.value)}
                    className="input py-1.5 px-2.5 text-xs bg-white w-auto"
                    aria-label="Target Session for Bulk Assign"
                  >
                    {bulkAssignAvailableSessions.map((sess) => (
                      <option key={sess.id} value={sess.id}>
                        {sess.name}{sess.isCurrent ? ' (Active)' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!bulkAssignSessionId || bulkAssignBusy}
                    onClick={handleBulkAssignNoSession}
                    className="btn-primary py-1.5 px-3 text-xs whitespace-nowrap"
                  >
                    {bulkAssignBusy ? 'Assigning…' : t('sessions.assignAllToSession')}
                  </button>
                </div>
              ) : (
                <span className="text-[11px] font-semibold text-amber-800">
                  Select a specific Maktab above to bulk assign students.
                </span>
              )}
            </div>
          )}

          {/* Create / Edit Academic Session Modal */}
          <Modal
            open={sessionModalOpen}
            onClose={() => setSessionModalOpen(false)}
            title={editingSession ? t('sessions.editSession') : t('sessions.addSession')}
            subtitle={t('sessions.subtitle')}
            size="md"
          >
            <form onSubmit={handleSaveSessionForm} className="space-y-4">
              {sessFormError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {sessFormError}
                </div>
              )}

              <div>
                <label className="label">{t('dir.colMaktab')} *</label>
                {isSuperAdmin ? (
                  <select
                    value={sessMaktabId}
                    onChange={(e) => {
                      const nextMkt = e.target.value;
                      setSessMaktabId(nextMkt);
                      if (!editingSession && nextMkt) {
                        const hasActive = db.sessions.some(
                          (s) => s.maktabId === nextMkt && s.isCurrent && s.status !== 'archived'
                        );
                        setSessIsCurrent(!hasActive);
                      }
                    }}
                    className="input"
                    disabled={Boolean(editingSession)}
                    required
                  >
                    <option value="">Select target Maktab…</option>
                    {maktabsList.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={activeMaktab?.name || t('app.assignedMaktab')}
                    className="input bg-cream-100 text-navy-700"
                    disabled
                  />
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="label">{t('sessions.name')} *</label>
                  <input
                    value={sessName}
                    onChange={(e) => setSessName(e.target.value)}
                    placeholder="e.g. 2027-2028"
                    className="input"
                    required
                  />
                </div>
                <div>
                  <label className="label">{t('sessions.startDate')} *</label>
                  <input
                    type="date"
                    value={sessStart}
                    onChange={(e) => setSessStart(e.target.value)}
                    className="input ltr-num"
                    required
                  />
                </div>
                <div>
                  <label className="label">{t('sessions.endDate')} *</label>
                  <input
                    type="date"
                    value={sessEnd}
                    onChange={(e) => setSessEnd(e.target.value)}
                    className="input ltr-num"
                    required
                  />
                </div>
                <div>
                  <label className="label">{t('sessions.defaultFee')}</label>
                  <input
                    type="number"
                    min="0"
                    value={sessFee}
                    onChange={(e) => setSessFee(e.target.value)}
                    className="input ltr-num"
                  />
                </div>
                <div>
                  <label className="label">{t('sessions.passingPct')}</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={sessPassPct}
                    onChange={(e) => setSessPassPct(e.target.value)}
                    className="input ltr-num"
                  />
                </div>
                <div>
                  <label className="label">{t('sessions.examMaxMarks')}</label>
                  <input
                    type="number"
                    min="1"
                    value={sessExamMax}
                    onChange={(e) => setSessExamMax(e.target.value)}
                    className="input ltr-num"
                  />
                </div>
                <div>
                  <label className="label">{t('sessions.attMaxMarks')}</label>
                  <input
                    type="number"
                    min="0"
                    value={sessAttMax}
                    onChange={(e) => setSessAttMax(e.target.value)}
                    className="input ltr-num"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-cream-200 bg-cream-50 px-3.5 py-2.5 text-xs font-bold text-navy-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sessIsCurrent}
                  onChange={(e) => setSessIsCurrent(e.target.checked)}
                />
                <span>{t('sessions.setAsActive')}</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSessionModalOpen(false)} className="btn-secondary">
                  {t('common.cancel')}
                </button>
                <button type="submit" disabled={sessSubmitting} className="btn-gold">
                  {sessSubmitting ? 'Saving…' : t('common.save')}
                </button>
              </div>
            </form>
          </Modal>

          {/* Easy Delete Session Confirmation Modal */}
          <Modal
            open={Boolean(deleteSessionTarget)}
            onClose={() => setDeleteSessionTarget(null)}
            title={t('sessions.deleteSession')}
            subtitle={deleteSessionTarget?.name}
            size="sm"
          >
            {deleteSessionTarget && deleteSessionImpact && (
              <div className="space-y-4">
                {deleteSessionError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
                    {deleteSessionError}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {(() => {
                    const mkt = deleteSessionTarget.maktabId
                      ? maktabById.get(deleteSessionTarget.maktabId)
                      : undefined;
                    const meta = getMaktabBadgeMeta(mkt, activeMaktab?.name || t('app.assignedMaktab'));
                    return (
                      <Badge variant={meta.variant}>
                        <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', meta.dotClass)} />
                        <span>{meta.shortLabel}</span>
                      </Badge>
                    );
                  })()}
                  {deleteSessionTarget.isCurrent && <Badge variant="green">{t('status.active')}</Badge>}
                  <span className="text-xs font-bold text-navy-800 ltr-num">
                    {formatDate(deleteSessionTarget.startDate)} → {formatDate(deleteSessionTarget.endDate)}
                  </span>
                </div>

                <div className="rounded-xl border border-cream-300 bg-[#FAF8F3] p-3.5 text-xs text-navy-800 space-y-2">
                  <p className="font-bold text-[#0F1E36]">
                    {deleteSessionImpact.totalStudentCount > 0 ? (
                      <>
                        <span className="ltr-num">{deleteSessionImpact.totalStudentCount}</span> student(s) enrolled (
                        <span className="ltr-num">{deleteSessionImpact.activeStudentCount}</span> active
                        {deleteSessionImpact.archivedStudentCount > 0
                          ? `, ${deleteSessionImpact.archivedStudentCount} archived`
                          : ''}
                        )
                      </>
                    ) : (
                      '0 students enrolled in this session.'
                    )}
                  </p>
                  <p className="text-navy-700 leading-relaxed">{t('sessions.detachNotice')}</p>
                  {(deleteSessionImpact.paymentCount > 0 ||
                    deleteSessionImpact.examResultCount > 0 ||
                    deleteSessionImpact.attendanceCount > 0) && (
                    <p className="text-[11px] text-navy-600 ltr-num">
                      Preserved records: Payments ({deleteSessionImpact.paymentCount}) • Exams ({deleteSessionImpact.examResultCount}) • Attendance ({deleteSessionImpact.attendanceCount})
                    </p>
                  )}
                  {deleteSessionTarget.isCurrent && (
                    <p className="text-[11px] font-semibold text-amber-800">
                      {deleteSessionImpact.nextFallbackActiveSession
                        ? `Active fallback: "${deleteSessionImpact.nextFallbackActiveSession.name}" will automatically become Active.`
                        : 'No other active sessions remain — Maktab will show "No Active Session".'}
                    </p>
                  )}
                </div>

                {deleteSessionImpact.totalStudentCount > 0 && (
                  <div>
                    <label className="label">{t('sessions.moveStudentsTo')}</label>
                    <select
                      value={deleteReplacementSessionId}
                      onChange={(e) => setDeleteReplacementSessionId(e.target.value)}
                      className="input"
                    >
                      <option value="">{t('sessions.leaveNoSession')}</option>
                      {deleteSessionImpact.replacementSessions.map((rs) => (
                        <option key={rs.id} value={rs.id}>
                          {rs.name}{rs.isCurrent ? ' (Active)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteSessionTarget(null)}
                    className="btn-secondary text-xs"
                  >
                    {t('common.cancel')}
                  </button>
                  {!deleteSessionTarget.isCurrent && deleteSessionTarget.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => {
                        const res = toggleArchiveSession(deleteSessionTarget.id);
                        if (res.ok) setDeleteSessionTarget(null);
                        else setDeleteSessionError(res.error || 'Could not archive session.');
                      }}
                      className="btn-primary text-xs"
                    >
                      <Archive className="h-3.5 w-3.5" /> {t('sessions.archiveInstead')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deleteSessionBusy}
                    onClick={handleConfirmDeleteSession}
                    className="btn-danger text-xs disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> {deleteSessionBusy ? 'Deleting…' : t('sessions.deleteSession')}
                  </button>
                </div>
              </div>
            )}
          </Modal>
        </div>
      )}

      {tab === 'backup' && (
        <div className="space-y-5">
          <div className="card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-navy-900">Export Complete Backup (JSON)</h3>
                <p className="text-xs text-navy-500">
                  Exports all sessions, classes, students, embedded photographs, attendance, marks, fee ledgers, waivers, and settings.
                </p>
              </div>
              <button onClick={handleDownloadBackup} className="btn-gold">
                <Download className="h-4 w-4" /> Download Backup
              </button>
            </div>
            <p className="text-xs text-navy-500">
              Last backup: <strong>{db.settings.lastBackupAt ? formatDate(db.settings.lastBackupAt) : 'Never backed up'}</strong>
            </p>
          </div>

          <div className="card p-6 space-y-4">
            <h3 className="text-base font-bold text-navy-900">Restore From Backup File</h3>
            <p className="text-xs text-navy-500">
              Backup structure is validated before replacing existing records. For Google Drive backups, upload the downloaded JSON file to your Drive folder (or configure OAuth credentials for automated sync).
            </p>
            <label className="btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> Select Backup JSON File
              <input type="file" accept="application/json,.json" className="hidden" onChange={handleRestoreUpload} />
            </label>
            {restoreMsg && (
              <div className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${restoreMsg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
                {restoreMsg.text}
              </div>
            )}
          </div>

          <div className="card p-6 border-red-200 bg-red-50/40 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-red-900">Reset Local Portal Data</h3>
              <p className="text-xs text-red-700">Clears local browser records back to the initial 3 starter classes.</p>
            </div>
            <button
              onClick={() => {
                if (confirm('Are you sure? Export a backup first if you want to keep your records.')) {
                  resetPortalData();
                }
              }}
              className="btn-danger"
            >
              <RotateCcw className="h-4 w-4" /> Reset Data
            </button>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="card overflow-hidden">
          <div className="px-5 py-4 border-b border-cream-200">
            <h3 className="text-base font-bold text-navy-900">Audit Logs</h3>
            <p className="text-xs text-navy-500">Recent operational & financial actions (up to 500 entries)</p>
          </div>
          {db.auditLogs.length === 0 ? (
            <div className="p-8 text-center text-sm text-navy-400">No audit entries recorded yet.</div>
          ) : (
            <div className="divide-y divide-cream-200 max-h-[500px] overflow-y-auto">
              {db.auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-3 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <Badge variant="navy">{log.action}</Badge>
                    <span className="ms-2 text-navy-600 font-medium">{log.entityType}</span>
                  </div>
                  <span className="text-navy-400 whitespace-nowrap">{new Date(log.createdAt).toLocaleString('en-IN')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
