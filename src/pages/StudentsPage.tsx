import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRightLeft,
  Building2,
  Camera,
  ChevronRight,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { useLanguage } from '@/context/LanguageContext';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { TransferClassModal } from '@/components/students/TransferClassModal';
import { DeleteStudentModal } from '@/components/students/DeleteStudentModal';
import {
  isActiveRosterStudent,
  isClassArchived,
  isStudentTaggedTransferred,
  sortClassesNaturally,
} from '@/lib/maktabModel';
import {
  countActiveScopedStudents,
  filterDirectoryStudents,
  getFeeDotMeta,
  getMaktabBadgeMeta,
  getStudentInitials,
  getStudentStatusBadgeMeta,
  resolveEffectiveMaktabFilter,
  resolveStudentMaktab,
  type StudentDirectoryStatusFilter,
  type StudentDirectoryViewMode,
} from '@/lib/studentDirectory';
import { cn } from '@/lib/utils';
import type { ComputedStudentResult, Student, StudentStatus } from '@/types/database';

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
  } = usePortal();
  const { isRtl, t } = useLanguage();
  const navigate = useNavigate();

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
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [formError, setFormError] = useState('');

  // Form state
  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [classId, setClassId] = useState('');
  const [admissionDate, setAdmissionDate] = useState(new Date().toISOString().slice(0, 10));
  const [quranProgress, setQuranProgress] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [guardianAddress, setGuardianAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [applicableFee, setApplicableFee] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [studentStatus, setStudentStatus] = useState<StudentStatus>('active');
  const [suspensionReason, setSuspensionReason] = useState('');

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

  const suspendedScopedCount = useMemo(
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
        classFilter: 'all',
        statusFilter: 'suspended',
        search: '',
      }).length,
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

  const archivedScopedCount = useMemo(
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
        classFilter: 'all',
        statusFilter: 'archived',
        search: '',
      }).length,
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
          (s) => s.classId === defaultClass?.id && s.sessionId === currentSession?.id && isActiveRosterStudent(s)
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
    setStudentStatus('active');
    setSuspensionReason('');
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
    const meta = getStudentStatusBadgeMeta(student);
    setStudentStatus(meta.statusKey);
    setSuspensionReason(student.suspensionReason || '');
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
        status: studentStatus,
        suspensionReason: studentStatus === 'suspended' ? suspensionReason.trim() || null : null,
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

  const scopeCountLabel =
    statusFilter === 'suspended'
      ? `${suspendedScopedCount} ${t('status.suspended')}`
      : statusFilter === 'archived'
        ? `${archivedScopedCount} ${t('status.archived')}`
        : `${activeScopedCount} ${t('status.active')}`;

  const renderFeeDot = (status?: string | null) => {
    const feeMeta = getFeeDotMeta(status);
    return (
      <span className={cn('inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap', feeMeta.textClass)}>
        <span className={cn('h-2 w-2 rounded-full shrink-0', feeMeta.dotClass)} />
        <span>{t(`fee.${feeMeta.labelKey}` as 'fee.paid' | 'fee.due' | 'fee.unknown')}</span>
      </span>
    );
  };

  const openStudentProfile = (studentId: string) => {
    navigate(`/students/${studentId}`);
  };

  return (
    <div className="space-y-3 sm:space-y-4 bg-[#FAF8F3] overflow-x-hidden">
      {/* Compact Tight Header Row (zero subtitle) */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="text-lg sm:text-xl font-extrabold text-[#0F1E36] truncate">
            {t('dir.title')}
          </h2>
          <Badge variant="navy" className="text-[11px] ltr-num">
            {filteredStudents.length} {t('dir.shown')} · {scopeCountLabel}
          </Badge>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C59B27] hover:bg-[#dfb03b] text-[#0F1E36] px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-bold shadow-sm transition shrink-0"
        >
          <Plus className="h-3.5 w-3.5 sm:hidden" />
          <UserPlus className="hidden sm:block h-3.5 w-3.5" />
          <span className="sm:hidden">{t('common.add')}</span>
          <span className="hidden sm:inline">{t('dir.addStudent')}</span>
        </button>
      </div>

      {/* Inline Desktop Toolbar / 2-Row Mobile Toolbar */}
      <div className="card p-2.5 sm:p-3 flex flex-col lg:flex-row lg:items-center gap-2">
        <div className="flex items-center gap-2 lg:contents">
          <div className="relative flex-1 min-w-0 lg:order-1">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
            <input
              type="text"
              dir="auto"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('common.searchPlaceholder')}
              className="input ps-9 py-1.5 text-xs sm:text-sm"
            />
          </div>
          <div
            role="group"
            aria-label="Student directory layout"
            className="inline-flex shrink-0 items-center rounded-xl border border-cream-300 bg-cream-100 p-0.5 lg:order-5"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label={t('dir.listView')}
              aria-pressed={viewMode === 'list'}
              title={t('dir.listView')}
              className={cn(
                'inline-flex items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition',
                viewMode === 'list'
                  ? 'bg-[#0F1E36] text-[#C59B27] shadow-sm'
                  : 'text-navy-500 hover:text-[#0F1E36]'
              )}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label={t('dir.gridView')}
              aria-pressed={viewMode === 'grid'}
              title={t('dir.gridView')}
              className={cn(
                'inline-flex items-center justify-center rounded-lg px-2 py-1.5 text-xs font-semibold transition',
                viewMode === 'grid'
                  ? 'bg-[#0F1E36] text-[#C59B27] shadow-sm'
                  : 'text-navy-500 hover:text-[#0F1E36]'
              )}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:gap-2 lg:contents">
          {isSuperAdmin ? (
            <select
              aria-label="Filter by Maktab"
              value={effectiveMaktabFilter}
              onChange={(e) => handleMaktabFilterChange(e.target.value)}
              className="input py-1.5 px-2 text-xs min-w-0 lg:order-2 lg:w-40"
            >
              <option value="all">{t('app.allMaktabs')}</option>
              {maktabs.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          ) : (
            <div
              className="input py-1.5 px-2 text-xs flex items-center justify-between gap-1 bg-cream-100 text-navy-700 cursor-not-allowed min-w-0 lg:order-2 lg:w-40"
              title={t('app.assignedMaktab')}
            >
              <span className="inline-flex items-center gap-1 min-w-0">
                <Building2 className="h-3 w-3 text-navy-500 shrink-0" />
                <span className="truncate font-semibold">
                  {lockedMaktab?.name || activeMaktab?.name || t('app.assignedMaktab')}
                </span>
              </span>
              <Lock className="h-3 w-3 text-navy-400 shrink-0" />
            </div>
          )}

          <select
            aria-label="Filter by Class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="input py-1.5 px-2 text-xs min-w-0 lg:order-3 lg:w-36"
          >
            <option value="all">{t('dir.allClasses')}</option>
            {activeClasses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StudentDirectoryStatusFilter)}
            className="input py-1.5 px-2 text-xs min-w-0 lg:order-4 lg:w-32"
          >
            <option value="active">{t('status.activeOnly')}</option>
            <option value="suspended">{t('status.suspended')}</option>
            <option value="archived">{t('status.archived')}</option>
            <option value="all">{t('status.all')}</option>
          </select>
        </div>
      </div>

      {/* Directory Content */}
      {filteredStudents.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t('dir.emptyTitle')}
          description={search ? t('dir.emptySearchDesc') : t('dir.emptyDefaultDesc')}
          action={
            <button type="button" onClick={openCreate} className="btn-primary">
              <Plus className="h-4 w-4" /> {t('dir.enrollStudent')}
            </button>
          }
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 sm:gap-3">
          {filteredStudents.map((s) => {
            const cls = classById.get(s.classId);
            const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
            const maktabMeta = getMaktabBadgeMeta(studentMaktab, activeMaktab?.name || t('app.assignedMaktab'));
            const res = resultsMap.get(s.id);
            const statusMeta = getStudentStatusBadgeMeta(s);
            const transferredTag = isStudentTaggedTransferred(s.id, db.classHistory);

            return (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => openStudentProfile(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openStudentProfile(s.id);
                  }
                }}
                className="rounded-xl bg-white border border-cream-300/90 shadow-card hover:shadow-card-hover hover:border-[#C59B27]/60 p-3 flex flex-col justify-between gap-2 transition min-w-0 cursor-pointer text-start"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="relative h-10 w-10 shrink-0">
                      <div className="h-10 w-10 rounded-xl bg-navy-100 border border-cream-300 overflow-hidden flex items-center justify-center">
                        {s.photoDataUrl ? (
                          <img src={s.photoDataUrl} alt={s.fullName} className="h-full w-full object-contain bg-white" />
                        ) : (
                          <span className="text-xs font-extrabold text-navy-700 ltr-num">
                            {getStudentInitials(s.fullName)}
                          </span>
                        )}
                      </div>
                      <span
                        className={cn(
                          'absolute -bottom-0.5 -end-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white',
                          statusMeta.statusKey === 'active'
                            ? 'bg-emerald-500'
                            : statusMeta.statusKey === 'suspended'
                              ? 'bg-amber-500'
                              : 'bg-slate-400'
                        )}
                      />
                    </div>
                    {renderFeeDot(res?.fee.status)}
                  </div>

                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F1E36] truncate">{s.fullName}</p>
                    <p className="text-xs text-navy-500 truncate">
                      {t('dir.sonOf')} {s.fatherName}
                    </p>
                    <p className="text-[11px] font-semibold text-navy-600 truncate mt-0.5 ltr-num">
                      #{s.rollNumber} · <span className="font-mono text-navy-400">{s.studentCode}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <Badge variant={maktabMeta.variant} className="max-w-full px-1.5 py-0.5 text-[10px]">
                      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabMeta.dotClass)} />
                      <span className="truncate">{maktabMeta.shortLabel}</span>
                    </Badge>
                    <Badge variant="navy" className="max-w-full px-1.5 py-0.5 text-[10px]">
                      <span className="truncate">{cls?.name || '—'}</span>
                    </Badge>
                    {transferredTag && (
                      <Badge variant="amber" className="px-1.5 py-0.5 text-[10px]">
                        {t('transfer.transferredBadge')}
                      </Badge>
                    )}
                    {statusMeta.statusKey !== 'active' && (
                      <Badge variant={statusMeta.variant} className="px-1.5 py-0.5 text-[10px]">
                        {t(`status.${statusMeta.statusKey}` as 'status.suspended' | 'status.archived')}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-cream-100 text-[11px] font-semibold text-navy-500">
                  <span className="truncate">{t(`status.${statusMeta.statusKey}` as 'status.active' | 'status.suspended' | 'status.archived')}</span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTransferTarget(s);
                      }}
                      title={t('dir.transferClass')}
                      aria-label={`${t('dir.transferClass')}: ${s.fullName}`}
                      className="rounded-md p-1 text-navy-500 hover:bg-[#0F1E36]/10 hover:text-[#0F1E36] transition"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget(s);
                      }}
                      title={t('dir.deleteStudent')}
                      aria-label={`${t('dir.deleteStudent')}: ${s.fullName}`}
                      className="rounded-md p-1 text-red-400 hover:bg-red-50 hover:text-red-600 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    <ChevronRight className={cn('h-4 w-4 text-navy-400 ms-0.5', isRtl && 'rotate-180')} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {/* Mobile List View: Floating 2-Line Clickable Cards */}
          <div className="md:hidden space-y-2.5">
            {filteredStudents.map((s) => {
              const cls = classById.get(s.classId);
              const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
              const maktabMeta = getMaktabBadgeMeta(studentMaktab, activeMaktab?.name || t('app.assignedMaktab'));
              const res = resultsMap.get(s.id);
              const statusMeta = getStudentStatusBadgeMeta(s);
              const transferredTag = isStudentTaggedTransferred(s.id, db.classHistory);

              return (
                <div
                  key={s.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openStudentProfile(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openStudentProfile(s.id);
                    }
                  }}
                  className="rounded-xl bg-white border border-cream-300/90 shadow-card hover:border-[#C59B27]/60 p-3 space-y-2 min-w-0 cursor-pointer transition text-start"
                >
                  {/* Line 1 */}
                  <div className="flex items-center justify-between gap-2.5 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="h-9 w-9 shrink-0 rounded-lg bg-navy-100 border border-cream-300 overflow-hidden flex items-center justify-center">
                        {s.photoDataUrl ? (
                          <img src={s.photoDataUrl} alt={s.fullName} className="h-full w-full object-contain bg-white" />
                        ) : (
                          <span className="text-xs font-extrabold text-navy-700 ltr-num">
                            {getStudentInitials(s.fullName)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F1E36] truncate">{s.fullName}</p>
                        <p className="text-xs text-navy-500 truncate">
                          {t('dir.sonOf')} {s.fatherName}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {renderFeeDot(res?.fee.status)}
                      <ChevronRight className={cn('h-4 w-4 text-navy-400', isRtl && 'rotate-180')} />
                    </div>
                  </div>

                  {/* Line 2 */}
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <Badge variant={maktabMeta.variant} className="max-w-[140px] px-2 py-0.5 text-[10px]">
                      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabMeta.dotClass)} />
                      <span className="truncate">{maktabMeta.shortLabel}</span>
                    </Badge>
                    <Badge variant="navy" className="max-w-[120px] px-2 py-0.5 text-[10px]">
                      <span className="truncate">{cls?.name || '—'}</span>
                    </Badge>
                    {transferredTag && (
                      <Badge variant="amber" className="px-1.5 py-0.5 text-[10px]">
                        {t('transfer.transferredBadge')}
                      </Badge>
                    )}
                    <span className="text-[11px] font-semibold text-navy-500 ltr-num">
                      #{s.rollNumber}
                    </span>
                    {statusMeta.statusKey !== 'active' && (
                      <Badge variant={statusMeta.variant} className="px-2 py-0.5 text-[10px]">
                        {t(`status.${statusMeta.statusKey}` as 'status.suspended' | 'status.archived')}
                      </Badge>
                    )}
                    <div className="ms-auto flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setTransferTarget(s);
                        }}
                        title={t('dir.transferClass')}
                        aria-label={`${t('dir.transferClass')}: ${s.fullName}`}
                        className="rounded-md p-1 text-navy-500 hover:bg-[#0F1E36]/10 hover:text-[#0F1E36] transition"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(s);
                        }}
                        title={t('dir.deleteStudent')}
                        aria-label={`${t('dir.deleteStudent')}: ${s.fullName}`}
                        className="rounded-md p-1 text-red-400 hover:bg-red-50 hover:text-red-600 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop List View: Dense Clickable Table (no extra action clutter) */}
          <div className="hidden md:block card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#0F1E36] text-start text-xs font-semibold uppercase tracking-wider text-cream-100">
                  <tr>
                    <th className="px-4 py-2.5 text-start">{t('dir.colStudent')}</th>
                    <th className="px-3 py-2.5 text-start">{t('dir.colRollId')}</th>
                    <th className="px-3 py-2.5 text-start">{t('dir.colMaktab')}</th>
                    <th className="px-3 py-2.5 text-start">{t('dir.colClass')}</th>
                    <th className="px-3 py-2.5 text-center">{t('dir.colStatus')}</th>
                    <th className="px-3 py-2.5 text-center">{t('dir.colFee')}</th>
                    <th className="px-3 py-2.5 text-end w-24" aria-label={t('super.colActions')} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {filteredStudents.map((s) => {
                    const cls = classById.get(s.classId);
                    const studentMaktab = resolveStudentMaktab(s, maktabs, activeMaktab, assignedMaktabId);
                    const maktabMeta = getMaktabBadgeMeta(studentMaktab, activeMaktab?.name || t('app.assignedMaktab'));
                    const res = resultsMap.get(s.id);
                    const statusMeta = getStudentStatusBadgeMeta(s);
                    const transferredTag = isStudentTaggedTransferred(s.id, db.classHistory);

                    return (
                      <tr
                        key={s.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => openStudentProfile(s.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openStudentProfile(s.id);
                          }
                        }}
                        className="hover:bg-[#FAF8F3] cursor-pointer transition"
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <div className="h-9 w-9 shrink-0 rounded-lg bg-navy-100 border border-cream-300 overflow-hidden flex items-center justify-center">
                              {s.photoDataUrl ? (
                                <img src={s.photoDataUrl} alt={s.fullName} className="h-full w-full object-contain bg-white" />
                              ) : (
                                <span className="text-xs font-extrabold text-navy-700 ltr-num">
                                  {getStudentInitials(s.fullName)}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <Link
                                to={`/students/${s.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="font-bold text-[#0F1E36] truncate hover:text-[#C59B27] block"
                              >
                                {s.fullName}
                              </Link>
                              <p className="text-xs text-navy-500 truncate">
                                {t('dir.sonOf')} {s.fatherName}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap ltr-num">
                          <span className="font-bold text-navy-800">#{s.rollNumber}</span>
                          <span className="mx-1.5 text-navy-300">·</span>
                          <span className="text-xs font-mono text-navy-500">{s.studentCode}</span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap" title={maktabMeta.label}>
                          <Badge variant={maktabMeta.variant}>
                            <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', maktabMeta.dotClass)} />
                            <span>{maktabMeta.shortLabel}</span>
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center gap-1">
                            <Badge variant="navy">{cls?.name || '—'}</Badge>
                            {transferredTag && (
                              <Badge variant="amber" className="text-[10px] px-1.5 py-0.5">
                                {t('transfer.transferredBadge')}
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <Badge variant={statusMeta.variant}>
                            {t(`status.${statusMeta.statusKey}` as 'status.active' | 'status.suspended' | 'status.archived')}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <div className="inline-flex justify-center">
                            {renderFeeDot(res?.fee.status)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-end whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTransferTarget(s);
                              }}
                              title={t('dir.transferClass')}
                              aria-label={`${t('dir.transferClass')}: ${s.fullName}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-navy-500 hover:bg-[#0F1E36]/10 hover:text-[#0F1E36] transition"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(s);
                              }}
                              title={t('dir.deleteStudent')}
                              aria-label={`${t('dir.deleteStudent')}: ${s.fullName}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-red-400 hover:bg-red-50 hover:text-red-600 transition"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            <ChevronRight className={cn('h-4 w-4 text-navy-400 inline ms-0.5', isRtl && 'rotate-180')} />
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
              <input dir="auto" value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Father's Name *</label>
              <input dir="auto" value={fatherName} onChange={(e) => setFatherName(e.target.value)} className="input" required />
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
                          (s) => s.classId === id && s.sessionId === currentSession?.id && isActiveRosterStudent(s)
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
              <input value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} className="input ltr-num" required />
            </div>
            <div>
              <label className="label">Admission Date</label>
              <input type="date" value={admissionDate} onChange={(e) => setAdmissionDate(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Quran Memorised / Studied</label>
              <input dir="auto" value={quranProgress} onChange={(e) => setQuranProgress(e.target.value)} className="input" placeholder="e.g. Para 1 to 5 / Qaida Lesson 12" />
            </div>
            <div>
              <label className="label">Contact Number (Optional)</label>
              <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="input ltr-num" placeholder="+91 ..." />
            </div>
            {!editing && (
              <div>
                <label className="label">Applicable Session Fee (INR)</label>
                <input type="number" min="0" value={applicableFee} onChange={(e) => setApplicableFee(e.target.value)} className="input" />
              </div>
            )}
          </div>

          {editing && (
            <div className="space-y-3 rounded-xl border border-cream-200 bg-[#FAF8F3] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="label mb-0">{t('dir.colStatus')}</label>
                <div className="inline-flex rounded-xl border border-cream-300 bg-white p-0.5">
                  {(['active', 'suspended', 'archived'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStudentStatus(st)}
                      className={cn(
                        'rounded-lg px-3 py-1 text-xs font-bold transition',
                        studentStatus === st
                          ? st === 'suspended'
                            ? 'bg-amber-500 text-white'
                            : st === 'archived'
                              ? 'bg-slate-600 text-white'
                              : 'bg-emerald-600 text-white'
                          : 'text-navy-600 hover:bg-cream-50'
                      )}
                    >
                      {t(`status.${st}` as 'status.active' | 'status.suspended' | 'status.archived')}
                    </button>
                  ))}
                </div>
              </div>
              {studentStatus === 'suspended' && (
                <div>
                  <label className="label">{t('profile.reasonLabel')}</label>
                  <input
                    dir="auto"
                    value={suspensionReason}
                    onChange={(e) => setSuspensionReason(e.target.value)}
                    placeholder={t('profile.reasonPlaceholder')}
                    className="input"
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="label">Notes (Optional)</label>
            <textarea dir="auto" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="input" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">{editing ? 'Save Profile' : 'Enroll Student'}</button>
          </div>
        </form>
      </Modal>

      <TransferClassModal
        open={Boolean(transferTarget)}
        onClose={() => setTransferTarget(null)}
        student={transferTarget}
        classes={db.classes}
        sessions={db.sessions}
        students={db.students}
        onConfirmTransfer={transferStudent}
      />

      <DeleteStudentModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        student={deleteTarget}
      />
    </div>
  );
};
