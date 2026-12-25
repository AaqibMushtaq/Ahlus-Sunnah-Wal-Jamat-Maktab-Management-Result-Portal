import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  Search,
  ShieldCheck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { computeSuperAdminRollup } from '@/lib/maktabModel';
import { isSupabaseConfigured } from '@/lib/supabase';
import { fetchMaktabOverviewStatsSupabase } from '@/lib/supabaseService';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME } from '@/lib/seedData';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { StatCard } from '@/components/ui/StatCard';
import { formatCurrency, generateId } from '@/lib/utils';
import type { Maktab, MaktabStatus } from '@/types/database';

export const SuperAdminPage: React.FC = () => {
  const { db, getAllSessionResults, openMaktab, notify } = usePortal();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'maktabs' | 'students' | 'approvals' | 'audit'>('maktabs');
  const [maktabs, setMaktabs] = useState<Maktab[]>(() => db.maktabs ?? DEFAULT_KHREW_MAKTABS);
  const [overviewStats, setOverviewStats] = useState<Record<string, unknown>[]>([]);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    if (db.maktabs && db.maktabs.length > 0) {
      setMaktabs(db.maktabs);
    }
  }, [db.maktabs]);

  // Students across Maktabs filter
  const [studentSearch, setStudentSearch] = useState('');
  const [studentMaktabFilter, setStudentMaktabFilter] = useState('all');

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
    return () => {
      active = false;
    };
  }, []);

  const allResults = useMemo(() => getAllSessionResults(), [getAllSessionResults]);
  const pendingRequests = db.pendingRequests ?? [];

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
      fallbackStudentsCount: allResults.length,
      fallbackClassesCount: db.classes.filter((c) => !c.isArchived).length,
      fallbackManualCollected: manualCollected,
      fallbackAutoCollected: autoCollected,
      fallbackPendingDues: pendingDues,
    });
  }, [maktabs, pendingRequests, overviewStats, allResults, db.feePayments, db.classes]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return allResults.filter((r) => {
      if (studentMaktabFilter !== 'all' && (r.student as { maktabId?: string }).maktabId !== studentMaktabFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.student.fullName.toLowerCase().includes(q) ||
        r.student.fatherName.toLowerCase().includes(q) ||
        r.student.studentCode.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q)
      );
    });
  }, [allResults, studentSearch, studentMaktabFilter]);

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
        <button onClick={() => setAddModalOpen(true)} className="btn-gold shrink-0">
          <Plus className="h-4 w-4" /> Add New Maktab
        </button>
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
          value={totals.totalStudents}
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
          { id: 'students', label: `Students Across Maktabs (${allResults.length})` },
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
                        {rowStats?.studentCount ?? 0}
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

      {/* Students Across Maktabs Tab */}
      {tab === 'students' && (
        <div className="space-y-4">
          <div className="card p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
              <input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search student name, father, ID, class..."
                className="input pl-9"
              />
            </div>
            <select
              value={studentMaktabFilter}
              onChange={(e) => setStudentMaktabFilter(e.target.value)}
              className="input w-64"
            >
              <option value="all">All Maktabs</option>
              {maktabs.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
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
                          <p className="font-bold text-navy-900">{r.student.fullName}</p>
                          <p className="text-xs text-navy-500">S/O {r.student.fatherName} • {r.student.studentCode}</p>
                        </td>
                        <td className="px-3 py-3 text-navy-700 whitespace-nowrap">{r.className}</td>
                        <td className="px-3 py-3 text-center whitespace-nowrap"><FeeStatusBadge status={r.fee.status} /></td>
                        <td className="px-3 py-3 text-right font-bold text-red-600 whitespace-nowrap">
                          {formatCurrency(r.fee.outstandingFee)}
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
    </div>
  );
};
