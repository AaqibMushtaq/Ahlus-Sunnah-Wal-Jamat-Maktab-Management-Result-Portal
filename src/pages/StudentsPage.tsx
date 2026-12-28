import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Archive,
  ArrowRightLeft,
  Award,
  Building2,
  Camera,
  Edit3,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Modal } from '@/components/ui/Modal';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { isArchivedStudent, isClassArchived, sortClassesNaturally } from '@/lib/maktabModel';
import {
  countActiveScopedStudents,
  filterDirectoryStudents,
  getMaktabBadgeMeta,
  getStudentInitials,
  resolveEffectiveMaktabFilter,
  resolveStudentMaktab,
  type StudentDirectoryStatusFilter,
  type StudentDirectoryViewMode,
} from '@/lib/studentDirectory';
import { cn, formatDate } from '@/lib/utils';
import type { ComputedStudentResult, Student } from '@/types/database';

export const StudentsPage: React.FC = () => {
  const {
    db,
    currentSession,
    isSuperAdmin,
    assignedMaktabId,
    activeMaktabId,
    activeMaktab,
    setActiveMaktabId,
    getAllSessionResults,
    addStudent,
    updateStudent,
    transferStudent,
    archiveStudent,
  } = usePortal();

  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [classFilter, setClassFilter] = useState(searchParams.get('classId') || 'all');
  const [statusFilter, setStatusFilter] = useState<StudentDirectoryStatusFilter>('active');
  const [viewMode, setViewMode] = useState<StudentDirectoryViewMode>('list');
  const [maktabFilter, setMaktabFilter] = useState<string>(
    () => activeMaktabId || (!isSuperAdmin && assignedMaktabId ? assignedMaktabId : 'all')
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [transferTarget, setTransferTarget] = useState<Student | null>(null);
  const [transferClassId, setTransferClassId] = useState('');
  const [transferRoll, setTransferRoll] = useState('');
  const [formError, setFormError] = useState('');

  // Form state
  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [classId, setClassId] = useState(db.classes[0]?.id || '');
  const [admissionDate, setAdmissionDate] = useState(new Date().toISOString().slice(0, 10));
  const [quranProgress, setQuranProgress] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [guardianAddress, setGuardianAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [applicableFee, setApplicableFee] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);

  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const maktabs = useMemo(() => db.maktabs ?? [], [db.maktabs]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setMaktabFilter(assignedMaktabId || activeMaktabId || maktabs[0]?.id || 'all');
      return;
    }
    setMaktabFilter(activeMaktabId || 'all');
  }, [isSuperAdmin, assignedMaktabId, activeMaktabId, maktabs]);

  const effectiveMaktabFilter = useMemo(
    () =>
      resolveEffectiveMaktabFilter({
        isSuperAdmin,
        requestedFilter: maktabFilter,
        assignedMaktabId,
        activeMaktabId,
        maktabs,
      }),
    [isSuperAdmin, maktabFilter, assignedMaktabId, activeMaktabId, maktabs]
  );

  const lockedMaktab = useMemo(
    () =>
      resolveStudentMaktab(
        { maktabId: assignedMaktabId || activeMaktabId || null },
        maktabs,
        activeMaktab,
        assignedMaktabId
      ),
    [assignedMaktabId, activeMaktabId, maktabs, activeMaktab]
  );

  const classById = useMemo(
    () => new Map(db.classes.map((c) => [c.id, c])),
    [db.classes]
  );

  const resultsMap = useMemo(() => {
    const map = new Map<string, ComputedStudentResult>();
    const sessionIds = new Set<string>();
    if (currentSession?.id) sessionIds.add(currentSession.id);
    if (isSuperAdmin && !activeMaktabId) {
      db.sessions.filter((s) => s.isCurrent).forEach((s) => sessionIds.add(s.id));
    }
    sessionIds.forEach((sid) => {
      getAllSessionResults(sid).forEach((r) => {
        if (!map.has(r.student.id)) map.set(r.student.id, r);
      });
    });
    return map;
  }, [getAllSessionResults, currentSession, db.sessions, isSuperAdmin, activeMaktabId]);

  const filteredStudents = useMemo(
    () =>
      filterDirectoryStudents({
        students: db.students,
        maktabs,
        sessions: db.sessions,
        currentSessionId: currentSession?.id,
        isSuperAdmin,
        activeMaktabId,
        assignedMaktabId,
        maktabFilter: effectiveMaktabFilter,
        classFilter,
        statusFilter,
        search,
      }),
    [
      db.students,
      maktabs,
      db.sessions,
      currentSession,
      isSuperAdmin,
      activeMaktabId,
      assignedMaktabId,
      effectiveMaktabFilter,
      classFilter,
      statusFilter,
      search,
    ]
  );

  const activeScopedCount = useMemo(
    () =>
      countActiveScopedStudents({
        students: db.students,
        maktabs,
        sessions: db.sessions,
        currentSessionId: currentSession?.id,
        isSuperAdmin,
        activeMaktabId,
        assignedMaktabId,
        maktabFilter: effectiveMaktabFilter,
      }),
    [
      db.students,
      maktabs,
      db.sessions,
      currentSession,
      isSuperAdmin,
      activeMaktabId,
      assignedMaktabId,
      effectiveMaktabFilter,
    ]
  );

  const handleMaktabFilterChange = (nextValue: string) => {
    if (!isSuperAdmin) return;
    setMaktabFilter(nextValue);
    // If portal is currently narrowed to a specific Maktab, update live scope so data reloads
    if (activeMaktabId !== null && (nextValue === 'all' || nextValue !== activeMaktabId)) {
      setActiveMaktabId(nextValue === 'all' ? null : nextValue);
    }
  };

  const openCreate = () => {
    setEditing(null);
    const defaultClass = activeClasses[0];
    setFullName('');
    setFatherName('');
    setRollNumber(
      String(
        db.students.filter(
          (s) => s.classId === defaultClass?.id && s.sessionId === currentSession?.id && !isArchivedStudent(s)
        ).length + 1
      )
    );
    setClassId(defaultClass?.id || '');
    setAdmissionDate(new Date().toISOString().slice(0, 10));
    setQuranProgress('');
    setContactPhone('');
    setGuardianAddress('');
    setNotes('');
    setApplicableFee(String(defaultClass?.defaultFee ?? currentSession?.defaultAnnualFee ?? 1500));
    setPhotoDataUrl(null);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (student: Student) => {
    setEditing(student);
    setFullName(student.fullName);
    setFatherName(student.fatherName);
    setRollNumber(student.rollNumber);
    setClassId(student.classId);
    setAdmissionDate(student.admissionDate);
    setQuranProgress(student.quranProgress);
    setContactPhone(student.contactPhone || '');
    setGuardianAddress(student.guardianAddress || '');
    setNotes(student.notes || '');
    setApplicableFee('');
    setPhotoDataUrl(student.photoDataUrl ?? null);
    setFormError('');
    setModalOpen(true);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setFormError('Please upload a JPG, PNG, or WebP photograph.');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setFormError('Photograph must be smaller than 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPhotoDataUrl(reader.result as string);
      setFormError('');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !fatherName.trim() || !rollNumber.trim() || !classId) {
      setFormError('Name, Father name, Roll number, and Class are required.');
      return;
    }
    if (editing) {
      const res = updateStudent(editing.id, {
        fullName,
        fatherName,
        rollNumber,
        classId,
        admissionDate,
        quranProgress,
        contactPhone,
        guardianAddress,
        notes,
        photoDataUrl,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not update student.');
        return;
      }
    } else {
      const feeNum = applicableFee ? Number(applicableFee) : undefined;
      const res = addStudent({
        fullName,
        fatherName,
        rollNumber,
        classId,
        admissionDate,
        quranProgress,
        contactPhone,
        guardianAddress,
        notes,
        photoDataUrl,
        applicableFee: feeNum,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not enroll student.');
        return;
      }
    }
    setModalOpen(false);
  };

  const handleTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget || !transferClassId || !transferRoll.trim()) return;
    const res = transferStudent(transferTarget.id, transferClassId, transferRoll);
    if (!res.ok) {
      setFormError(res.error || 'Transfer failed.');
      return;
    }
    setTransferTarget(null);
  };

  const renderStudentActions = (s: Student, compact = false) => (
    <div className={cn('inline-flex items-center', compact ? 'w-full justify-between gap-0.5' : 'gap-1')}>
      <Link
        to={`/results/${s.id}`}
        className={cn(
          'rounded-lg text-navy-600 hover:bg-gold-100 hover:text-gold-800 transition',
          compact ? 'p-1' : 'p-1.5'
        )}
        title="View Result Card"
      >
        <Award className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </Link>
      <Link
        to={`/fees?studentId=${s.id}`}
        className={cn(
          'rounded-lg text-navy-600 hover:bg-emerald-100 hover:text-emerald-800 transition',
          compact ? 'p-1' : 'p-1.5'
        )}
        title="Fee History"
      >
        <Wallet className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </Link>
      <button
        type="button"
        onClick={() => openEdit(s)}
        className={cn('rounded-lg text-navy-600 hover:bg-cream-200 transition', compact ? 'p-1' : 'p-1.5')}
        title="Edit Student"
      >
        <Edit3 className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </button>
      <button
        type="button"
        onClick={() => {
          setTransferTarget(s);
          setTransferClassId(activeClasses.find((c) => c.id !== s.classId)?.id || s.classId);
          setTransferRoll(s.rollNumber);
          setFormError('');
        }}
        className={cn('rounded-lg text-navy-600 hover:bg-navy-100 transition', compact ? 'p-1' : 'p-1.5')}
        title="Transfer Class"
      >
        <ArrowRightLeft className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </button>
      <button
        type="button"
        onClick={() => archiveStudent(s.id)}
        className={cn(
          'rounded-lg text-navy-600 hover:bg-red-50 hover:text-red-700 transition',
          compact ? 'p-1' : 'p-1.5'
        )}
        title={isArchivedStudent(s) ? 'Restore' : 'Archive'}
      >
        <Archive className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </button>
    </div>
  );

  return (
    <div className="space-y-4 sm:space-y-5 bg-[#FAF8F3] overflow-x-hidden">
      {/* Directory Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-extrabold text-navy-900 truncate">Student Directory</h2>
            <Badge variant="navy" className="text-[11px]">
              {filteredStudents.length} Shown · {activeScopedCount} Active
            </Badge>
          </div>
          <p className="hidden sm:block text-sm text-navy-500 mt-0.5">
            Complete student profiles, photographs, class transfers, and academic/fee records.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="btn-gold px-3 py-2 sm:px-4 sm:py-2.5 text-xs sm:text-sm shrink-0"
        >
          <Plus className="h-4 w-4 sm:hidden" />
          <UserPlus className="hidden sm:block h-4 w-4" />
          <span className="sm:hidden">Add</span>
          <span className="hidden sm:inline">Add Student</span>
        </button>
      </div>

      {/* Filters + Grid/List Segmented Control */}
      <div className="card p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, father name, student ID, roll..."
              className="input pl-10"
            />
          </div>
          <div
            role="group"
            aria-label="Student directory layout"
            className="inline-flex shrink-0 items-center rounded-xl border border-cream-300 bg-cream-100 p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              title="List view"
              className={cn(
                'inline-flex items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                viewMode === 'list'
                  ? 'bg-navy-800 text-gold-300 shadow-sm'
                  : 'text-navy-500 hover:text-navy-900'
              )}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              title="Grid view"
              className={cn(
                'inline-flex items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-semibold transition',
                viewMode === 'grid'
                  ? 'bg-navy-800 text-gold-300 shadow-sm'
                  : 'text-navy-500 hover:text-navy-900'
              )}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {isSuperAdmin ? (
            <select
              aria-label="Filter by Maktab"
              value={effectiveMaktabFilter}
              onChange={(e) => handleMaktabFilterChange(e.target.value)}
              className="input"
            >
              <option value="all">All Maktabs</option>
              {maktabs.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          ) : (
            <div
              className="input flex items-center justify-between gap-2 bg-cream-100 text-navy-700 cursor-not-allowed"
              title="Scope locked to your assigned Maktab"
            >
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Building2 className="h-3.5 w-3.5 text-navy-500 shrink-0" />
                <span className="truncate font-semibold text-xs sm:text-sm">
                  {lockedMaktab?.name || activeMaktab?.name || 'Assigned Maktab'}
                </span>
              </span>
              <Lock className="h-3.5 w-3.5 text-navy-400 shrink-0" />
            </div>
          )}

          <select
            aria-label="Filter by Class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="input"
          >
            <option value="all">All Classes</option>
            {activeClasses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StudentDirectoryStatusFilter)}
            className="input"
          >
            <option value="active">Active Only</option>
            <option value="all">All Students</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </div>

      {/* Directory Content */}
      {filteredStudents.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No students found"
          description={search ? 'Try clearing your search or filter criteria.' : 'Enroll your first student to begin managing attendance, exams, fees, and rankings.'}
          action={
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="h-4 w-4" /> Enroll Student
            </button>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {filteredStudents.map((s) => {
            const cls = classById.get(s.classId);
            const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
            const maktabMeta = getMaktabBadgeMeta(studentMaktab, activeMaktab?.name || 'Current Maktab');
            const res = resultsMap.get(s.id);
            const archived = isArchivedStudent(s);

            return (
              <div
                key={s.id}
                className="rounded-xl bg-white border border-cream-300/90 shadow-card hover:shadow-card-hover p-3 sm:p-4 flex flex-col justify-between gap-2.5 transition min-w-0"
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="relative h-11 w-11 shrink-0">
                      <div className="h-11 w-11 rounded-xl bg-navy-100 border border-cream-300 overflow-hidden flex items-center justify-center">
                        {s.photoDataUrl ? (
                          <img src={s.photoDataUrl} alt={s.fullName} className="h-full w-full object-contain bg-white" />
                        ) : (
                          <span className="text-xs font-extrabold text-navy-700">
                            {getStudentInitials(s.fullName)}
                          </span>
                        )}
                      </div>
                      <span
                        title={archived ? 'Archived' : 'Active'}
                        className={cn(
                          'absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white',
                          archived ? 'bg-slate-400' : 'bg-emerald-500'
                        )}
                      />
                    </div>
                    <div className="shrink-0">
                      {res ? <FeeStatusBadge status={res.fee.status} /> : <Badge variant="slate">—</Badge>}
                    </div>
                  </div>

                  <div className="min-w-0">
                    <Link
                      to={`/students/${s.id}`}
                      className="block text-sm font-bold text-navy-900 truncate hover:text-gold-600"
                    >
                      {s.fullName}
                    </Link>
                    <p className="text-xs text-navy-500 truncate">S/O {s.fatherName}</p>
                    <p className="text-[11px] font-semibold text-navy-600 truncate mt-0.5">
                      Roll #{s.rollNumber} · <span className="font-mono text-navy-400">{s.studentCode}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <Badge variant={maktabMeta.variant} className="max-w-full px-2 py-0.5 text-[10px]">
                      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabMeta.dotClass)} />
                      <span className="truncate">{maktabMeta.shortLabel}</span>
                    </Badge>
                    <Badge variant="navy" className="max-w-full px-2 py-0.5 text-[10px]">
                      <span className="truncate">{cls?.name || '—'}</span>
                    </Badge>
                    {archived && (
                      <Badge variant="slate" className="px-2 py-0.5 text-[10px]">Archived</Badge>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-cream-100">
                  {renderStudentActions(s, true)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {/* Mobile List View: Separated Floating White Cards */}
          <div className="md:hidden space-y-3">
            {filteredStudents.map((s) => {
              const cls = classById.get(s.classId);
              const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
              const maktabMeta = getMaktabBadgeMeta(studentMaktab, activeMaktab?.name || 'Current Maktab');
              const res = resultsMap.get(s.id);
              const archived = isArchivedStudent(s);

              return (
                <div
                  key={s.id}
                  className="rounded-xl bg-white border border-cream-300/90 shadow-card p-3.5 space-y-2.5 min-w-0"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="h-10 w-10 shrink-0 rounded-xl bg-navy-100 border border-cream-300 overflow-hidden flex items-center justify-center">
                        {s.photoDataUrl ? (
                          <img src={s.photoDataUrl} alt={s.fullName} className="h-full w-full object-contain bg-white" />
                        ) : (
                          <span className="text-xs font-extrabold text-navy-700">
                            {getStudentInitials(s.fullName)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Link to={`/students/${s.id}`} className="text-sm font-bold text-navy-900 truncate hover:text-gold-600">
                            {s.fullName}
                          </Link>
                          {archived && <Badge variant="slate">Archived</Badge>}
                        </div>
                        <p className="text-xs text-navy-500 truncate">S/O {s.fatherName}</p>
                        <p className="text-[11px] font-semibold text-navy-600 mt-0.5 truncate">
                          Roll #{s.rollNumber} · <span className="font-mono text-navy-400">{s.studentCode}</span>
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0">
                      {res ? <FeeStatusBadge status={res.fee.status} /> : <Badge variant="slate">—</Badge>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs min-w-0">
                    <Badge variant={maktabMeta.variant} className="max-w-full">
                      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabMeta.dotClass)} />
                      <span className="truncate">{maktabMeta.shortLabel}</span>
                    </Badge>
                    <Badge variant="navy" className="max-w-full">
                      <span className="truncate">{cls?.name || '—'}</span>
                    </Badge>
                    {s.quranProgress && (
                      <span className="rounded-lg bg-cream-100 border border-cream-200 px-2 py-0.5 text-[11px] font-medium text-navy-700 truncate max-w-[170px]">
                        {s.quranProgress}
                      </span>
                    )}
                    <span className="text-[11px] text-navy-400 ml-auto">{formatDate(s.admissionDate)}</span>
                  </div>

                  <div className="flex items-center justify-end pt-1.5 border-t border-cream-100">
                    {renderStudentActions(s)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop List View: Full Readable Table with Dedicated Maktab Column */}
          <div className="hidden md:block card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="table-header">
                  <tr>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Roll / ID</th>
                    <th className="px-4 py-3">Maktab</th>
                    <th className="px-4 py-3">Class</th>
                    <th className="px-4 py-3">Quran Progress</th>
                    <th className="px-4 py-3">Admission</th>
                    <th className="px-4 py-3 text-center">Fee Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {filteredStudents.map((s) => {
                    const cls = classById.get(s.classId);
                    const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
                    const maktabMeta = getMaktabBadgeMeta(studentMaktab, activeMaktab?.name || 'Current Maktab');
                    const res = resultsMap.get(s.id);
                    const archived = isArchivedStudent(s);

                    return (
                      <tr key={s.id} className="hover:bg-cream-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 shrink-0 rounded-xl bg-navy-100 border border-cream-300 overflow-hidden flex items-center justify-center">
                              {s.photoDataUrl ? (
                                <img src={s.photoDataUrl} alt={s.fullName} className="h-full w-full object-contain bg-white" />
                              ) : (
                                <span className="text-xs font-extrabold text-navy-700">
                                  {getStudentInitials(s.fullName)}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Link to={`/students/${s.id}`} className="font-bold text-navy-900 truncate hover:text-gold-600">
                                  {s.fullName}
                                </Link>
                                {archived && <Badge variant="slate">Archived</Badge>}
                              </div>
                              <p className="text-xs text-navy-500 truncate">S/O {s.fatherName}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-bold text-navy-800">Roll #{s.rollNumber}</p>
                          <p className="text-[11px] font-mono text-navy-400">{s.studentCode}</p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap" title={maktabMeta.label}>
                          <Badge variant={maktabMeta.variant}>
                            <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabMeta.dotClass)} />
                            <span>{maktabMeta.shortLabel}</span>
                          </Badge>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <Badge variant="navy">{cls?.name || '—'}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-navy-700">{s.quranProgress || '—'}</td>
                        <td className="px-4 py-3 text-xs text-navy-500 whitespace-nowrap">{formatDate(s.admissionDate)}</td>
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          {res ? <FeeStatusBadge status={res.fee.status} /> : <Badge variant="slate">—</Badge>}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {renderStudentActions(s)}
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

      {/* Add / Edit Student Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Student Profile' : 'Enroll New Student'}
        subtitle="Original photograph aspect ratio is preserved automatically without cropping"
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {formError}
            </div>
          )}

          {/* Photo upload */}
          <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl bg-cream-50 p-4 border border-cream-200">
            <div className="h-24 w-20 rounded-xl border border-cream-300 bg-white flex items-center justify-center overflow-hidden shrink-0">
              {photoDataUrl ? (
                <img src={photoDataUrl} alt="Preview" className="h-full w-full object-contain" />
              ) : (
                <Camera className="h-6 w-6 text-navy-300" />
              )}
            </div>
            <div className="flex-1 text-center sm:text-left">
              <p className="text-sm font-bold text-navy-900">Student Photograph</p>
              <p className="text-xs text-navy-500 mt-0.5">JPG, PNG, or WebP (max 3 MB). Displayed on profile & printable result cards.</p>
              <div className="mt-2.5 flex flex-wrap justify-center sm:justify-start gap-2">
                <label className="btn-secondary cursor-pointer py-1.5 text-xs">
                  <Camera className="h-3.5 w-3.5" /> {photoDataUrl ? 'Replace Photo' : 'Upload Photo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoUpload} />
                </label>
                {photoDataUrl && (
                  <button type="button" onClick={() => setPhotoDataUrl(null)} className="text-xs font-semibold text-red-600 hover:underline px-2">
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Student Full Name *</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Father's Name *</label>
              <input value={fatherName} onChange={(e) => setFatherName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Class *</label>
              <select
                value={classId}
                onChange={(e) => {
                  const id = e.target.value;
                  setClassId(id);
                  if (!editing) {
                    const cls = activeClasses.find((c) => c.id === id);
                    if (cls) setApplicableFee(String(cls.defaultFee));
                    setRollNumber(
                      String(
                        db.students.filter(
                          (s) => s.classId === id && s.sessionId === currentSession?.id && !isArchivedStudent(s)
                        ).length + 1
                      )
                    );
                  }
                }}
                className="input"
                required
              >
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Roll Number *</label>
              <input value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Admission Date</label>
              <input type="date" value={admissionDate} onChange={(e) => setAdmissionDate(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Quran Memorised / Studied</label>
              <input value={quranProgress} onChange={(e) => setQuranProgress(e.target.value)} className="input" placeholder="e.g. Para 1 to 5 / Qaida Lesson 12" />
            </div>
            <div>
              <label className="label">Contact Number (Optional)</label>
              <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="input" placeholder="+91 ..." />
            </div>
            {!editing && (
              <div>
                <label className="label">Applicable Session Fee (INR)</label>
                <input type="number" min="0" value={applicableFee} onChange={(e) => setApplicableFee(e.target.value)} className="input" />
              </div>
            )}
          </div>

          <div>
            <label className="label">Notes (Optional)</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="input" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{editing ? 'Save Profile' : 'Enroll Student'}</button>
          </div>
        </form>
      </Modal>

      {/* Transfer Student Modal */}
      <Modal
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        title="Transfer Student Between Classes"
        subtitle={transferTarget ? `${transferTarget.fullName} (${transferTarget.studentCode})` : ''}
        size="sm"
      >
        <form onSubmit={handleTransfer} className="space-y-4">
          {formError && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700">{formError}</div>}
          <div>
            <label className="label">Destination Class</label>
            <select value={transferClassId} onChange={(e) => setTransferClassId(e.target.value)} className="input" required>
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">New Roll Number</label>
            <input value={transferRoll} onChange={(e) => setTransferRoll(e.target.value)} className="input" required />
          </div>
          <p className="text-xs text-navy-500">
            Both source and destination class merit rankings will recalculate automatically.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTransferTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Confirm Transfer</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
