import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  DatabaseBackup,
  Download,
  History,
  Plus,
  RotateCcw,
  Save,
  Settings as SettingsIcon,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge } from '@/components/ui/Badge';
import { getSupabaseClient, isSupabaseConfigured, supabaseEnvStatus } from '@/lib/supabase';
import { changeOwnPasswordSupabase } from '@/lib/supabaseService';
import { downloadFile, formatDate } from '@/lib/utils';
import type { RankingBasis, TieStrategy } from '@/types/database';

export const SettingsPage: React.FC = () => {
  const {
    db,
    currentSession,
    isSuperAdmin,
    activeMaktabId,
    activeMaktab,
    updateSettings,
    createSession,
    setCurrentSession,
    updateSession,
    exportBackupJson,
    restoreBackupJson,
    resetPortalData,
  } = usePortal();

  const [tab, setTab] = useState<'general' | 'sessions' | 'backup' | 'audit'>('general');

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

  // New session form
  const [sessName, setSessName] = useState('');
  const [sessStart, setSessStart] = useState('2027-01-01');
  const [sessEnd, setSessEnd] = useState('2027-04-30');
  const [sessFee, setSessFee] = useState('1500');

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

  const handleCreateSession = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessName.trim()) return;
    createSession({
      name: sessName.trim(),
      startDate: sessStart,
      endDate: sessEnd,
      examMaxMarks: 200,
      attendanceMaxMarks: 100,
      passingPercentage: 33,
      defaultAnnualFee: Number(sessFee) || 1500,
      status: 'active',
      isCurrent: true,
      resultsPublished: false,
    });
    setSessName('');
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
    <div className="space-y-6 max-w-5xl">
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
              onClick={() => setTab(t.id as typeof tab)}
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
          {/* Compact Supabase Connection Diagnostics (booleans only, never secrets) */}
          <div className="card p-5 space-y-3 border-gold-300/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-navy-900">Supabase Connection Diagnostics</h3>
                <p className="text-xs text-navy-500">
                  Restart <code className="font-mono bg-cream-100 px-1 rounded">npm run dev</code> after updating <code className="font-mono bg-cream-100 px-1 rounded">.env</code>.
                </p>
              </div>
              <Badge variant={supabaseEnvStatus.isConfigured ? 'green' : supabaseEnvStatus.configError ? 'red' : 'gold'}>
                {supabaseEnvStatus.isConfigured ? 'Supabase Live Mode' : supabaseEnvStatus.configError ? 'Config Error' : 'Local Demo Mode'}
              </Badge>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-cream-200 bg-cream-50 px-3 py-2 flex items-center justify-between">
                <span className="font-mono text-navy-700">VITE_SUPABASE_URL</span>
                <Badge variant={supabaseEnvStatus.hasUrl ? 'green' : 'slate'}>{supabaseEnvStatus.hasUrl ? 'Set' : 'Missing'}</Badge>
              </div>
              <div className="rounded-lg border border-cream-200 bg-cream-50 px-3 py-2 flex items-center justify-between">
                <span className="font-mono text-navy-700">VITE_SUPABASE_ANON_KEY</span>
                <Badge variant={supabaseEnvStatus.hasAnonKeyVar ? 'green' : supabaseEnvStatus.hasPublishableKeyVar ? 'navy' : 'slate'}>
                  {supabaseEnvStatus.hasAnonKeyVar
                    ? 'Set'
                    : supabaseEnvStatus.hasPublishableKeyVar
                      ? 'Optional'
                      : 'Missing'}
                </Badge>
              </div>
              <div className="rounded-lg border border-cream-200 bg-cream-50 px-3 py-2 flex items-center justify-between">
                <span className="font-mono text-navy-700">VITE_SUPABASE_PUBLISHABLE_KEY</span>
                <Badge variant={supabaseEnvStatus.hasPublishableKeyVar ? 'green' : 'slate'}>{supabaseEnvStatus.hasPublishableKeyVar ? 'Set' : 'Missing'}</Badge>
              </div>
            </div>
            {supabaseEnvStatus.configError && (
              <p className="text-xs font-semibold text-red-700">{supabaseEnvStatus.configError}</p>
            )}
          </div>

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
        <div className="space-y-6">
          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-cream-200">
              <h3 className="text-base font-bold text-navy-900">Academic Sessions</h3>
              <p className="text-xs text-navy-500">Previous session records are never overwritten when creating a new session.</p>
            </div>
            <div className="divide-y divide-cream-200">
              {db.sessions.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-navy-900 flex items-center gap-2">
                      {s.name}
                      {s.isCurrent && <Badge variant="green">Active</Badge>}
                      {s.status === 'archived' && <Badge variant="slate">Archived</Badge>}
                    </p>
                    <p className="text-xs text-navy-500">
                      {formatDate(s.startDate)} → {formatDate(s.endDate)} • Exam Max: {s.examMaxMarks} • Att Max: {s.attendanceMaxMarks}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button onClick={() => setCurrentSession(s.id)} className="btn-secondary py-1.5 text-xs">
                      Set Active
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={handleCreateSession} className="card p-5 space-y-4">
            <h3 className="text-base font-bold text-navy-900">Create New Academic Session</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input value={sessName} onChange={(e) => setSessName(e.target.value)} placeholder="e.g. 2027 Term 1" className="input" required />
              <input type="date" value={sessStart} onChange={(e) => setSessStart(e.target.value)} className="input" required />
              <input type="date" value={sessEnd} onChange={(e) => setSessEnd(e.target.value)} className="input" required />
              <input type="number" min="0" value={sessFee} onChange={(e) => setSessFee(e.target.value)} placeholder="Default Fee" className="input" />
            </div>
            <button type="submit" className="btn-gold">
              <Plus className="h-4 w-4" /> Create Session (Auto 4 Months)
            </button>
          </form>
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
                    <span className="ml-2 text-navy-600 font-medium">{log.entityType}</span>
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
