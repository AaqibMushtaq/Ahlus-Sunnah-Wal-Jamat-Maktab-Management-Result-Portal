import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, Award, BookOpen, Edit3, Plus, RotateCcw, Trash2, Users } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { getClassDeleteGuard, isClassArchived, sortClassesNaturally, type ClassSortMode } from '@/lib/maktabModel';
import { formatCurrency, formatNumber } from '@/lib/utils';
import type { MaktabClass } from '@/types/database';

export const ClassesPage: React.FC = () => {
  const { db, addClass, updateClass, toggleArchiveClass, deleteClass, getClassResults } = usePortal();
  const [searchParams, setSearchParams] = useSearchParams();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<MaktabClass | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [sortMode, setSortMode] = useState<ClassSortMode>('natural');

  // Safe Delete / Reassign modal state
  const [deletingClass, setDeletingClass] = useState<MaktabClass | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingBusy, setDeletingBusy] = useState(false);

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

  const openDelete = (cls: MaktabClass) => {
    setDeletingClass(cls);
    setDeleteError('');
    const candidates = sortClassesNaturally(
      db.classes.filter((c) => c.id !== cls.id && !isClassArchived(c))
    );
    setReassignTargetId(candidates[0]?.id || '');
  };

  const handleConfirmDelete = async () => {
    if (!deletingClass || !deletingClassGuard) return;
    if (deletingClassGuard.classHistoryCount > 0) {
      setDeleteError('This class has student transfer history records and cannot be permanently deleted. Archive it instead.');
      return;
    }
    if (deletingClassGuard.hasLinkedRecords && !reassignTargetId) {
      setDeleteError('Select a target class to reassign linked records, or archive this class instead.');
      return;
    }
    setDeleteError('');
    setDeletingBusy(true);
    const res = await deleteClass(
      deletingClass.id,
      deletingClassGuard.hasLinkedRecords ? reassignTargetId : undefined
    );
    setDeletingBusy(false);
    if (!res.ok) {
      setDeleteError(res.error || 'Could not delete class.');
      return;
    }
    setDeletingClass(null);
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

  const archivedCount = useMemo(
    () => db.classes.filter((c) => isClassArchived(c)).length,
    [db.classes]
  );

  const studentCountsByClassId = useMemo(() => {
    const counts: Record<string, number> = {};
    db.classes.forEach((c) => {
      counts[c.id] = getClassResults(c.id).length;
    });
    return counts;
  }, [db.classes, getClassResults]);

  const visibleClasses = useMemo(() => {
    const filtered = db.classes.filter((c) => (showArchived ? true : !isClassArchived(c)));
    return sortClassesNaturally(filtered, sortMode, studentCountsByClassId);
  }, [db.classes, showArchived, sortMode, studentCountsByClassId]);

  const deletingClassGuard = useMemo(() => {
    if (!deletingClass) return null;
    return getClassDeleteGuard({
      classId: deletingClass.id,
      students: db.students,
      examResults: db.examResults ?? [],
      subjects: db.subjects,
      examinationGroups: db.examinationGroups,
      classHistory: db.classHistory ?? [],
    });
  }, [
    deletingClass,
    db.students,
    db.examResults,
    db.subjects,
    db.examinationGroups,
    db.classHistory,
  ]);
  const reassignOptions = useMemo(() => {
    if (!deletingClass) return [];
    return sortClassesNaturally(
      db.classes.filter((c) => c.id !== deletingClass.id && !isClassArchived(c))
    );
  }, [db.classes, deletingClass]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Class Management</h2>
          <p className="text-sm text-navy-500">
            Manage Maktab classes. Every class maintains separate academic results and official rankings.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as ClassSortMode)}
            className="input py-2 w-44 text-xs font-semibold"
            aria-label="Sort classes"
          >
            <option value="natural">Class Order (1→N)</option>
            <option value="name_asc">Name (A–Z)</option>
            <option value="code_asc">Code</option>
            <option value="students_desc">Most Students</option>
          </select>
          <button onClick={() => setShowArchived((v) => !v)} className="btn-secondary">
            <Archive className="h-4 w-4" />
            {showArchived ? `Hide Archived (${archivedCount})` : `Show Archived (${archivedCount})`}
          </button>
          <button onClick={openCreate} className="btn-gold">
            <Plus className="h-4 w-4" /> Add Class
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {visibleClasses.map((cls) => {
          const results = getClassResults(cls.id);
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
                  {isClassArchived(cls) ? <Badge variant="slate">Archived</Badge> : <Badge variant="green">Active</Badge>}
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
                    onClick={() => toggleArchiveClass(cls.id)}
                    className="rounded-lg p-1.5 text-navy-600 hover:bg-cream-200"
                    title={isClassArchived(cls) ? 'Restore class' : 'Archive class'}
                  >
                    {isClassArchived(cls) ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                  </button>
                  <button
                    onClick={() => openDelete(cls)}
                    className="rounded-lg p-1.5 text-navy-500 hover:bg-red-50 hover:text-red-600"
                    title="Delete class"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add / Edit Class Modal */}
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

      {/* Safe Delete / Reassign Class Modal */}
      <Modal
        open={Boolean(deletingClass)}
        onClose={() => {
          if (!deletingBusy) setDeletingClass(null);
        }}
        title={deletingClass ? `Delete "${deletingClass.name}"` : 'Delete Class'}
        subtitle={
          deletingClassGuard?.hasLinkedRecords
            ? `${deletingClassGuard.totalStudentCount} student(s) (${deletingClassGuard.activeStudentCount} active, ${deletingClassGuard.archivedStudentCount} archived/inactive) · ${deletingClassGuard.examResultCount} exam result(s)`
            : 'Zero linked students, exams, subjects, or transfer records found.'
        }
      >
        <div className="space-y-4">
          {deleteError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {deleteError}
            </div>
          )}

          {deletingClassGuard?.hasLinkedRecords ? (
            <>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1.5">
                <p className="font-bold">Linked records detected in this class:</p>
                <p>
                  <strong>{deletingClassGuard.activeStudentCount}</strong> active student(s) ·{' '}
                  <strong>{deletingClassGuard.archivedStudentCount}</strong> archived/inactive student(s) ·{' '}
                  <strong>{deletingClassGuard.examResultCount}</strong> exam result(s) ·{' '}
                  <strong>{deletingClassGuard.subjectCount}</strong> subject(s) ·{' '}
                  <strong>{deletingClassGuard.classHistoryCount}</strong> transfer history record(s).
                </p>
                {deletingClassGuard.classHistoryCount > 0 ? (
                  <p className="font-semibold text-amber-900">
                    Because transfer history references this class, archive it instead to preserve historical transcripts.
                  </p>
                ) : (
                  <p>
                    Choose a target class to reassign all students and exams, or archive this class to hide it from active dropdowns while keeping history intact.
                  </p>
                )}
              </div>

              {deletingClassGuard.classHistoryCount === 0 && (
                <div>
                  <label className="label">Reassign Students &amp; Exams To</label>
                  <select
                    value={reassignTargetId}
                    onChange={(e) => setReassignTargetId(e.target.value)}
                    className="input"
                    disabled={deletingBusy}
                  >
                    {reassignOptions.length === 0 ? (
                      <option value="">No other active classes available</option>
                    ) : (
                      reassignOptions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={() => setDeletingClass(null)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                {deletingClass && !isClassArchived(deletingClass) && (
                  <button
                    type="button"
                    disabled={deletingBusy}
                    onClick={() => {
                      toggleArchiveClass(deletingClass.id);
                      setDeletingClass(null);
                    }}
                    className="btn-gold"
                  >
                    <Archive className="h-4 w-4" /> Archive Class
                  </button>
                )}
                {deletingClassGuard.classHistoryCount === 0 && (
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    disabled={!reassignTargetId || deletingBusy}
                    className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" /> {deletingBusy ? 'Deleting...' : 'Reassign & Delete'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingClass(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" /> {deletingBusy ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
