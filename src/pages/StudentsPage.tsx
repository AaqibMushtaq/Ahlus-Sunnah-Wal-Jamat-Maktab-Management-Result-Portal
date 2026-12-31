import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRightLeft,
  Building2,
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
  isClassArchived,
  isStudentTaggedTransferred,
  isStudentWithoutSession,
  resolveAddStudentInitialClass,
  sortClassesNaturally,
  suggestNextFreeRollForClass,
  validateEnrollClassSelection,
} from '@/lib/maktabModel';
import { isSupabaseConfigured } from '@/lib/supabase';
import { calculateFeeSummary } from '@/lib/calculations';
import {
  countActiveScopedStudents,
  filterDirectoryStudents,
  getFeeDotMeta,
  getMaktabBadgeMeta,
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
  const [sessionFilter, setSessionFilter] = useState<string>('all');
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
  const [editSessionId, setEditSessionId] = useState<string>('');
  const [studentStatus, setStudentStatus] = useState<StudentStatus>('active');
  const [suspensionReason, setSuspensionReason] = useState('');
  const pendingUrlClassRef = useRef<string | null>(null);

  const maktabs = useMemo(() => db.maktabs ?? [], [db.maktabs]);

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

  const activeClasses = useMemo(() => {
    const scopedMkt = effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : null;
    return sortClassesNaturally(
      db.classes.filter(
        (c) => !isClassArchived(c) && (!scopedMkt || !c.maktabId || c.maktabId === scopedMkt)
      )
    );
  }, [db.classes, effectiveMaktabFilter]);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      const requestedClassId = searchParams.get('classId');
      pendingUrlClassRef.current = requestedClassId;
      openCreate(requestedClassId || undefined);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // If ?classId=...&new=1 opened before live classes finished loading, populate ONLY that explicit URL class (never classes[0])
  useEffect(() => {
    if (!modalOpen || editing || classId || !pendingUrlClassRef.current || activeClasses.length === 0) {
      return;
    }
    const resolved = resolveAddStudentInitialClass({
      classFilter: pendingUrlClassRef.current,
      scopedClasses: activeClasses,
    });
    if (resolved) {
      const matched = activeClasses.find((c) => c.id === resolved);
      setClassId(resolved);
      if (matched) setApplicableFee(String(matched.defaultFee));
      setRollNumber(
        suggestNextFreeRollForClass({
          classId: resolved,
          sessionId: currentSession?.id ?? null,
          maktabId: effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : null,
          students: db.students,
        })
      );
      pendingUrlClassRef.current = null;
    }
  }, [modalOpen, editing, classId, activeClasses, currentSession, effectiveMaktabFilter, db.students]);

  useEffect(() => {
    if (!isSuperAdmin) {
      setMaktabFilter(assignedMaktabId || activeMaktabId || maktabs[0]?.id || 'all');
      return;
    }
    setMaktabFilter(activeMaktabId || 'all');
  }, [isSuperAdmin, assignedMaktabId, activeMaktabId, maktabs]);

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
        sessionFilter,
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
      sessionFilter,
      isSuperAdmin,
      activeMaktabId,
      assignedMaktabId,
      effectiveMaktabFilter,
      classFilter,
      statusFilter,
      search,
    ]
  );

  const scopedSessionOptions = useMemo(() => {
    const scopeMkt = effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : null;
    return db.sessions.filter((sess) => {
      if (sess.status === 'archived') return false;
      if (scopeMkt) return (sess.maktabId ?? null) === scopeMkt;
      return true;
    });
  }, [db.sessions, effectiveMaktabFilter]);

  const getStudentFeeStatus = (student: Student) => {
    const mapped = resultsMap.get(student.id)?.fee.status;
    if (mapped) return mapped;
    const acc = db.feeAccounts.find(
      (f) => f.studentId === student.id && (student.sessionId ? f.sessionId === student.sessionId : true)
    );
    const cls = classById.get(student.classId);
    return calculateFeeSummary(
      acc,
      db.feePayments.filter((p) => p.studentId === student.id),
      db.feeWaivers.filter((w) => w.studentId === student.id),
      cls?.defaultFee ?? 0,
      student
    ).status;
  };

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

  const openCreate = (explicitClassFilter?: string) => {
    setEditing(null);
    const chosenFilter = explicitClassFilter ?? searchParams.get('classId') ?? classFilter;
    const initialClassId = resolveAddStudentInitialClass({
      classFilter: chosenFilter,
      scopedClasses: activeClasses,
    });
    const matchedClass = initialClassId
      ? activeClasses.find((c) => c.id === initialClassId)
      : undefined;
    const targetMkt = effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : null;

    setFullName('');
    setFatherName('');
    setClassId(initialClassId);
    setRollNumber(
      initialClassId
        ? suggestNextFreeRollForClass({
            classId: initialClassId,
            sessionId: currentSession?.id ?? null,
            maktabId: targetMkt,
            students: db.students,
          })
        : '1'
    );
    setAdmissionDate(new Date().toISOString().slice(0, 10));
    setQuranProgress('');
    setContactPhone('');
    setGuardianAddress('');
    setNotes('');
    setApplicableFee(String(matchedClass?.defaultFee ?? currentSession?.defaultAnnualFee ?? 1500));
    setStudentStatus('active');
    setSuspensionReason('');
    setFormError('');
    setModalOpen(true);
  };

  const selectedFormClass = useMemo(
    () => (classId ? activeClasses.find((c) => c.id === classId) : undefined),
    [classId, activeClasses]
  );

  const nextFreeRollForSelectedClass = useMemo(() => {
    if (!classId) return '1';
    return suggestNextFreeRollForClass({
      classId,
      sessionId: currentSession?.id ?? null,
      maktabId: effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : null,
      students: db.students,
    });
  }, [classId, currentSession, effectiveMaktabFilter, db.students]);

  const openEdit = (student: Student) => {
    pendingUrlClassRef.current = null;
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
    setEditSessionId(student.sessionId || '');
    const meta = getStudentStatusBadgeMeta(student);
    setStudentStatus(meta.statusKey);
    setSuspensionReason(student.suspensionReason || '');
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !fatherName.trim() || !rollNumber.trim()) {
      setFormError('Name, Father name, Roll number, and Class are required.');
      return;
    }
    const targetMkt =
      editing?.maktabId ??
      (effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : activeMaktabId || assignedMaktabId || null);
    const classValidation = validateEnrollClassSelection({
      classId,
      targetMaktabId: targetMkt,
      classes: activeClasses,
      requireUuid: isSupabaseConfigured && !editing,
    });
    if (!classValidation.ok) {
      setFormError(classValidation.error || t('dir.invalidClassError'));
      return;
    }

    if (editing) {
      const res = updateStudent(editing.id, {
        fullName,
        fatherName,
        rollNumber,
        classId: classValidation.targetClass.id,
        sessionId: editSessionId || null,
        admissionDate,
        quranProgress,
        contactPhone,
        guardianAddress,
        notes,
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
        classId: classValidation.targetClass.id,
        admissionDate,
        quranProgress,
        contactPhone,
        guardianAddress,
        notes,
        applicableFee: feeNum,
      });
      if (!res.ok) {
        setFormError(res.error || 'Could not enroll student.');
        return;
      }
    }
    pendingUrlClassRef.current = null;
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
    <div className="space-y-3 sm:space-y-4 bg-[#FAF8F3] min-w-0 max-w-full overflow-x-clip">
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
          onClick={() => openCreate()}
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
            aria-label="Filter by Session"
            value={sessionFilter}
            onChange={(e) => setSessionFilter(e.target.value)}
            className="input py-1.5 px-2 text-xs min-w-0 lg:order-4 lg:w-36"
          >
            <option value="all">{t('sessions.allSessions')}</option>
            <option value="no_session">{t('sessions.noSessionFilter')}</option>
            {scopedSessionOptions.map((sess) => (
              <option key={sess.id} value={sess.id}>{sess.name}</option>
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
            <button type="button" onClick={() => openCreate()} className="btn-primary">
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
            const feeStatus = getStudentFeeStatus(s);
            const noSession = isStudentWithoutSession(s, db.sessions);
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
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          'h-2 w-2 rounded-full shrink-0',
                          statusMeta.statusKey === 'active'
                            ? 'bg-emerald-500'
                            : statusMeta.statusKey === 'suspended'
                              ? 'bg-amber-500'
                              : 'bg-slate-400'
                        )}
                      />
                      <span className="text-[11px] font-bold text-navy-700 ltr-num truncate">
                        #{s.rollNumber} · <span className="font-mono text-navy-400">{s.studentCode}</span>
                      </span>
                    </div>
                    {renderFeeDot(res?.fee.status ?? feeStatus)}
                  </div>

                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F1E36] truncate">{s.fullName}</p>
                    <p className="text-xs text-navy-500 truncate">
                      {t('dir.sonOf')} {s.fatherName}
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
                    {noSession && (
                      <Badge variant="slate" className="px-1.5 py-0.5 text-[10px]">
                        {t('app.noSession')}
                      </Badge>
                    )}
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
              const feeStatus = getStudentFeeStatus(s);
              const noSession = isStudentWithoutSession(s, db.sessions);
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
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#0F1E36] truncate">{s.fullName}</p>
                      <p className="text-xs text-navy-500 truncate">
                        {t('dir.sonOf')} {s.fatherName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {renderFeeDot(res?.fee.status ?? feeStatus)}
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
                    {noSession && (
                      <Badge variant="slate" className="px-1.5 py-0.5 text-[10px]">
                        {t('app.noSession')}
                      </Badge>
                    )}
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
                    const feeStatus = getStudentFeeStatus(s);
                    const noSession = isStudentWithoutSession(s, db.sessions);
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
                        <td className="px-4 py-2.5 text-start">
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
                            {noSession && (
                              <Badge variant="slate" className="text-[10px] px-1.5 py-0.5">
                                {t('app.noSession')}
                              </Badge>
                            )}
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
                            {renderFeeDot(res?.fee.status ?? feeStatus)}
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
        subtitle="Enter student personal, class, guardian, and monthly fee details"
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {formError}
            </div>
          )}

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
                  setFormError('');
                  pendingUrlClassRef.current = null;
                  if (!editing) {
                    const cls = activeClasses.find((c) => c.id === id);
                    if (cls) setApplicableFee(String(cls.defaultFee));
                    setRollNumber(
                      suggestNextFreeRollForClass({
                        classId: id,
                        sessionId: currentSession?.id ?? null,
                        maktabId: effectiveMaktabFilter !== 'all' ? effectiveMaktabFilter : null,
                        students: db.students,
                      })
                    );
                  }
                }}
                className="input"
                required
              >
                <option value="">{t('dir.selectClassPlaceholder')}</option>
                {activeClasses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {!editing && selectedFormClass && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-[#C59B27]/40 bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-semibold text-[#0F1E36]">
                  {t('dir.enrollingIntoHint')
                    .replace('{className}', selectedFormClass.name)
                    .replace('{roll}', nextFreeRollForSelectedClass)}
                </p>
              )}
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
            {!editing ? (
              <div>
                <label className="label">Applicable Session Fee (INR)</label>
                <input type="number" min="0" value={applicableFee} onChange={(e) => setApplicableFee(e.target.value)} className="input" />
              </div>
            ) : (
              <div>
                <label className="label">{t('app.session')}</label>
                <select
                  value={editSessionId}
                  onChange={(e) => setEditSessionId(e.target.value)}
                  className="input"
                >
                  <option value="">{t('app.noSession')}</option>
                  {db.sessions
                    .filter(
                      (sess) =>
                        sess.status !== 'archived' &&
                        (!editing.maktabId || !sess.maktabId || sess.maktabId === editing.maktabId)
                    )
                    .map((sess) => (
                      <option key={sess.id} value={sess.id}>
                        {sess.name}{sess.isCurrent ? ' (Active)' : ''}
                      </option>
                    ))}
                </select>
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
