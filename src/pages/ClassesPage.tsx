import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, Award, BookOpen, Edit3, Plus, RotateCcw, Users } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { formatCurrency, formatNumber } from '@/lib/utils';
import type { MaktabClass } from '@/types/database';

export const ClassesPage: React.FC = () => {
  const { db, addClass, updateClass, toggleArchiveClass, getClassResults, notify } = usePortal();
  const [searchParams, setSearchParams] = useSearchParams();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MaktabClass | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [defaultFee, setDefaultFee] = useState('1500');
  const [error, setError] = useState('');

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCode(`CLS-${db.classes.length + 1}`);
    setDescription('');
    setDefaultFee('1500');
    setError('');
    setModalOpen(true);
  };

  const openEdit = (cls: MaktabClass) => {
    setEditing(cls);
    setName(cls.name);
    setCode(cls.code);
    setDescription(cls.description);
    setDefaultFee(String(cls.defaultFee));
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      setError('Class name and code are required.');
      return;
    }
    const fee = Number(defaultFee);
    if (!Number.isFinite(fee) || fee < 0) {
      setError('Default fee must be a valid non-negative number.');
      return;
    }

    if (editing) {
      const res = updateClass(editing.id, { name: name.trim(), code: code.trim().toUpperCase(), description: description.trim(), defaultFee: fee });
      if (!res.ok) {
        setError(res.error || 'Failed to update class.');
        return;
      }
    } else {
      const res = addClass({ name, code, description, defaultFee: fee });
      if (!res.ok) {
        setError(res.error || 'Failed to add class.');
        return;
      }
    }
    setModalOpen(false);
  };

  const visibleClasses = db.classes.filter((c) => (showArchived ? true : !c.isArchived));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Class Management</h2>
          <p className="text-sm text-navy-500">
            Manage Maktab classes. Every class maintains separate academic results and official rankings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowArchived((v) => !v)} className="btn-secondary">
            <Archive className="h-4 w-4" />
            {showArchived ? 'Hide Archived' : 'Show Archived'}
          </button>
          <button onClick={openCreate} className="btn-gold">
            <Plus className="h-4 w-4" /> Add Class
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {visibleClasses.map((cls) => {
          const results = getClassResults(cls.id);
          const avgExam = results.length > 0 ? results.reduce((s, r) => s + r.exam.examPercentage, 0) / results.length : 0;
          const avgAtt = results.length > 0 ? results.reduce((s, r) => s + r.attendance.attendancePercentage, 0) / results.length : 0;
          const eligibleCount = results.filter((r) => r.isRankingEligible).length;

          return (
            <div key={cls.id} className="card-hover flex flex-col justify-between overflow-hidden">
              <div className="p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-navy-800 text-gold-300">
                      <BookOpen className="h-5 w-5" />
                    </div>
                    <div>
                      <Link to={`/classes/${cls.id}`} className="text-base font-extrabold text-navy-900 hover:text-gold-600 transition">
                        {cls.name}
                      </Link>
                      <span className="block text-xs font-semibold text-navy-400">{cls.code}</span>
                    </div>
                  </div>
                  {cls.isArchived ? <Badge variant="slate">Archived</Badge> : <Badge variant="green">Active</Badge>}
                </div>

                <p className="mt-3 text-xs text-navy-600 min-h-[32px]">
                  {cls.description || 'No description added.'}
                </p>

                <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-cream-50 p-3 border border-cream-200">
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-navy-400">Students</p>
                    <p className="text-lg font-extrabold text-navy-900">{results.length}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-navy-400">Default Fee</p>
                    <p className="text-lg font-extrabold text-navy-900">{formatCurrency(cls.defaultFee)}</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-navy-400">Avg Attendance</p>
                    <p className="text-sm font-bold text-gold-700">{formatNumber(avgAtt, 1)}%</p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase text-navy-400">Eligible Ranked</p>
                    <p className="text-sm font-bold text-emerald-700">{eligibleCount} / {results.length}</p>
                  </div>
                </div>
              </div>

              <div className="border-t border-cream-200 bg-cream-50/70 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Link to={`/students?classId=${cls.id}`} className="text-xs font-bold text-navy-700 hover:text-gold-600 inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" /> Students
                  </Link>
                  <span className="text-cream-300">|</span>
                  <Link to={`/results?classId=${cls.id}`} className="text-xs font-bold text-navy-700 hover:text-gold-600 inline-flex items-center gap-1">
                    <Award className="h-3.5 w-3.5" /> Results
                  </Link>
                  <span className="text-cream-300">|</span>
                  <Link to={`/merit-list?classId=${cls.id}`} className="text-xs font-bold text-navy-700 hover:text-gold-600">
                    Merit
                  </Link>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openEdit(cls)}
                    className="rounded-lg p-1.5 text-navy-600 hover:bg-cream-200"
                    title="Edit class"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => {
                      toggleArchiveClass(cls.id);
                      notify('info', cls.isArchived ? 'Class restored' : 'Class archived');
                    }}
                    className="rounded-lg p-1.5 text-navy-600 hover:bg-cream-200"
                    title={cls.isArchived ? 'Restore class' : 'Archive class'}
                  >
                    {cls.isArchived ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Class' : 'Add New Class'}
        subtitle="Configure class name, unique code, and default session fee"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="label">Class Name *</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="input" placeholder="e.g. Class 4 - Tajweed" required />
            </div>
            <div>
              <label className="label">Class Code *</label>
              <input value={code} onChange={(e) => setCode(e.target.value)} className="input uppercase" placeholder="CLS-4" required />
            </div>
          </div>
          <div>
            <label className="label">Default Session Fee (INR)</label>
            <input type="number" min="0" step="1" value={defaultFee} onChange={(e) => setDefaultFee(e.target.value)} className="input" />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="input" placeholder="Optional curriculum summary..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{editing ? 'Save Changes' : 'Create Class'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
