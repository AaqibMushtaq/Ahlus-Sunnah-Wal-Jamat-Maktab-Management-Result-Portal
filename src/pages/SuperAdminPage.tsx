import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  ShieldCheck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME } from '@/lib/seedData';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { StatCard } from '@/components/ui/StatCard';
import { formatCurrency, generateId } from '@/lib/utils';
import type { Maktab, MaktabStatus } from '@/types/database';

export const SuperAdminPage: React.FC = () => {
  const { db, getAllSessionResults, notify } = usePortal();
  const navigate = useNavigate();

  const [tab, setTab] = useState<'maktabs' | 'approvals' | 'audit'>('maktabs');
  const [maktabs, setMaktabs] = useState<Maktab[]>(() => db.maktabs ?? DEFAULT_KHREW_MAKTABS);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newArea, setNewArea] = useState('Khrew');
  const [newHead, setNewHead] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const allResults = useMemo(() => getAllSessionResults(), [getAllSessionResults]);
  const pendingRequests = db.pendingRequests ?? [];

  const totals = useMemo(() => {
    const active = maktabs.filter((m) => m.status === 'active').length;
    const pending = maktabs.filter((m) => m.status === 'pending').length;
    const totalCollected = allResults.reduce((s, r) => s + r.fee.totalPaid, 0);
    const totalDues = allResults.reduce((s, r) => s + r.fee.outstandingFee, 0);
    const manualCollected = db.feePayments
      .filter((p) => p.entrySource !== 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    const autoCollected = db.feePayments
      .filter((p) => p.entrySource === 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    return {
      totalMaktabs: maktabs.length,
      active,
      pending,
      totalStudents: allResults.length,
      totalCollected,
      manualCollected,
      autoCollected,
      totalDues,
      pendingUsers: pendingRequests.filter((p) => p.status === 'pending').length,
    };
  }, [maktabs, allResults, pendingRequests, db.feePayments]);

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
            Unified oversight across all Khrew Maktabs. Every Maktab keeps strictly isolated records, photos, fees, and merit lists.
          </p>
        </div>
        <button onClick={() => setAddModalOpen(true)} className="btn-gold shrink-0">
          <Plus className="h-4 w-4" /> Add New Maktab
        </button>
      </div>

      {/* Umbrella KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Maktabs"
          value={totals.totalMaktabs}
          subtitle={`${totals.active} active • ${totals.pending} pending`}
          icon={Building2}
          accent="navy"
        />
        <StatCard
          label="Pending Approvals"
          value={totals.pendingUsers + totals.pending}
          subtitle="User & Maktab requests"
          icon={Clock}
          accent={totals.pendingUsers + totals.pending > 0 ? 'gold' : 'green'}
        />
        <StatCard
          label="Total Students (Active View)"
          value={totals.totalStudents}
          subtitle="Across isolated classes"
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
                  <th className="px-5 py-3">Maktab Name</th>
                  <th className="px-4 py-3">Area</th>
                  <th className="px-4 py-3">Slug</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {maktabs.map((m) => (
                  <tr key={m.id} className="hover:bg-cream-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-bold text-navy-900">{m.name}</p>
                      {m.headName && <p className="text-xs text-navy-500">Head: {m.headName}</p>}
                    </td>
                    <td className="px-4 py-3.5 text-navy-700">{m.area || 'Khrew'}</td>
                    <td className="px-4 py-3.5 font-mono text-xs text-navy-500">{m.slug}</td>
                    <td className="px-4 py-3.5 text-center">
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
                        onClick={() => {
                          notify('info', `Viewing ${m.name}`, 'Use the Maktab switcher in the header to inspect isolated records.');
                          navigate('/');
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-navy-700 hover:text-gold-600"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
