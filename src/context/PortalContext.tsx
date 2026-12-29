import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type {
  AcademicSession,
  ApplicationSettings,
  AttendancePeriod,
  AttendanceRecord,
  AuditLog,
  ComputedStudentResult,
  ExaminationGroup,
  FeeAccount,
  FeePayment,
  FeeWaiver,
  Holiday,
  Maktab,
  MaktabClass,
  PaymentMethod,
  PortalDatabase,
  SavedExamFieldTemplate,
  SavedExamResultRecord,
  Student,
  StudentClassHistory,
  StudentMark,
  Subject,
  TransferType,
} from '@/types/database';
import {
  calculateClassResults,
  calculateMonthWorkingDays,
  getEffectiveWorkingDays,
  isActiveRosterStudent,
  isArchivedStudent,
  validateObtainedMarks,
  validatePresentDays,
} from '@/lib/calculations';
import { DEFAULT_KHREW_MAKTABS, UMBRELLA_NAME, buildAttendancePeriod, createInitialDatabase } from '@/lib/seedData';
import { mergeExamResultRecords } from '@/lib/examEntry';
import {
  applySavedExamResultsToClassResults,
  buildTransferClassHistoryEntry,
  canSwitchActiveMaktab,
  getClassDeleteGuard,
  getStudentDeleteGuard,
  inferTransferTypeForTargetClass,
  resolveRestoreRollNumber,
  sortClassesNaturally,
} from '@/lib/maktabModel';
import { buildBackupBundle, validateBackupJson } from '@/lib/backup';
import { computeIncomingAutoCollections, getCurrentKolkataMonthKey } from '@/lib/feeMode';
import { canUseLocalDemoMode, isSupabaseConfigured, isValidUuid, PORTAL_LOCAL_STORAGE_KEY } from '@/lib/supabase';
import {
  ACTIVE_MAKTAB_SESSION_KEY,
  pickDefaultSessionIdForMaktab,
  resolveEffectiveActiveMaktabId,
  resolveScopedSessionsForMaktab,
} from '@/lib/routeGuards';
import { useAuthSession } from '@/components/auth/AuthGate';
import {
  fetchServerMeritRankings,
  loadPortalDatabaseFromSupabase,
  type StaffProfile,
} from '@/lib/supabaseService';
import { liveSync, type SyncResult } from '@/lib/liveSync';
import { generateId, generateReceiptNumber, generateUniqueStudentCode } from '@/lib/utils';

const STORAGE_KEY = PORTAL_LOCAL_STORAGE_KEY;

function createEmptyPortalDatabase(): PortalDatabase {
  const base = createInitialDatabase();
  return {
    ...base,
    settings: {
      ...base.settings,
      organizationName: UMBRELLA_NAME,
    },
    sessions: [],
    classes: [],
    students: [],
    attendancePeriods: [],
    holidays: [],
    attendanceRecords: [],
    examinationGroups: [],
    subjects: [],
    studentMarks: [],
    feeAccounts: [],
    feePayments: [],
    feeWaivers: [],
    auditLogs: [],
    examResults: [],
    classHistory: [],
  };
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

interface PortalContextValue {
  db: PortalDatabase;
  currentSession: AcademicSession | undefined;
  scopedSessions: AcademicSession[];
  activeSessionId: string;
  setActiveSessionId: (id: string) => void;
  isSupabaseConnected: boolean;
  storageMode: 'supabase' | 'local';
  authProfile: StaffProfile | null;
  signOut: () => Promise<void>;
  isSuperAdmin: boolean;
  assignedMaktabId: string | null;
  activeMaktabId: string | null;
  activeMaktab: Maktab | null;
  setActiveMaktabId: (id: string | null) => boolean;
  openMaktab: (id: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (type: ToastMessage['type'], title: string, description?: string) => void;

  // Computed results (central engine, never duplicated)
  getClassResults: (classId: string, sessionId?: string) => ComputedStudentResult[];
  getAllSessionResults: (sessionId?: string) => ComputedStudentResult[];

  // Settings & Sessions
  updateSettings: (patch: Partial<ApplicationSettings>) => void;
  createSession: (input: Omit<AcademicSession, 'id' | 'createdAt' | 'updatedAt'>) => AcademicSession;
  updateSession: (id: string, patch: Partial<AcademicSession>) => void;
  setCurrentSession: (id: string) => void;

  // Classes
  addClass: (input: { name: string; code: string; description: string; defaultFee: number }) => { ok: boolean; error?: string };
  updateClass: (id: string, patch: Partial<MaktabClass>) => { ok: boolean; error?: string };
  toggleArchiveClass: (id: string) => void;
  deleteClass: (id: string, reassignToClassId?: string) => Promise<{ ok: boolean; error?: string }>;

  // Students
  addStudent: (input: {
    rollNumber: string;
    fullName: string;
    fatherName: string;
    classId: string;
    admissionDate: string;
    quranProgress: string;
    contactPhone?: string;
    guardianAddress?: string;
    notes?: string;
    photoDataUrl?: string | null;
    applicableFee?: number;
  }) => { ok: boolean; student?: Student; error?: string };
  updateStudent: (id: string, patch: Partial<Student>) => { ok: boolean; error?: string };
  transferStudent: (
    studentId: string,
    targetClassId: string,
    newRollNumber: string,
    options?: {
      targetSessionId?: string;
      transferDate?: string;
      reason?: string;
      transferType?: TransferType;
    }
  ) => { ok: boolean; error?: string };
  archiveStudent: (studentId: string) => void;
  deleteStudent: (studentId: string, options?: { force?: boolean }) => { ok: boolean; error?: string };

  // Attendance
  addAttendancePeriod: (year: number, month: number, label?: string, weeklyOffDays?: number[]) => { ok: boolean; error?: string };
  updateAttendancePeriod: (id: string, patch: Partial<Pick<AttendancePeriod, 'label' | 'weeklyOffDays' | 'manualWorkingDays'>>) => void;
  deleteAttendancePeriod: (id: string) => void;
  addHoliday: (holidayDate: string, name: string, notes?: string) => { ok: boolean; error?: string };
  deleteHoliday: (id: string) => void;
  upsertAttendanceRecord: (periodId: string, studentId: string, presentDays: number | null, remarks?: string) => { ok: boolean; error?: string };

  // Subjects & Exams
  addExamGroup: (input: { name: string; description?: string; configuredMaxMarks: number; classId?: string | null }) => void;
  deleteExamGroup: (id: string) => void;
  addSubject: (input: { name: string; code?: string; maxMarks: number; passMarks?: number | null; groupId?: string | null; classId?: string | null }) => { ok: boolean; error?: string };
  updateSubject: (id: string, patch: Partial<Subject>) => { ok: boolean; error?: string };
  deleteSubject: (id: string) => void;
  reorderSubject: (id: string, direction: 'up' | 'down') => void;
  upsertStudentMark: (studentId: string, subjectId: string, obtainedMarks: number | null, isAbsent?: boolean, remarks?: string) => { ok: boolean; error?: string };

  // Fees
  ensureFeeAccount: (studentId: string, applicableFee?: number) => FeeAccount;
  updateApplicableFee: (studentId: string, totalApplicableFee: number, notes?: string) => { ok: boolean; error?: string };
  recordFeePayment: (input: {
    studentId: string;
    amount: number;
    paymentDate: string;
    paymentMethod: PaymentMethod;
    notes?: string;
    allowOverpayment?: boolean;
  }) => { ok: boolean; payment?: FeePayment; error?: string };
  recordPaymentCorrection: (originalPaymentId: string, reason: string) => { ok: boolean; error?: string };
  addFeeWaiver: (input: { studentId: string; amount: number; reason: string; approvedDate: string; notes?: string }) => { ok: boolean; error?: string };
  revokeFeeWaiver: (waiverId: string) => void;
  syncIncomingAutoCollections: (upToMonth?: string) => { ok: boolean; posted: number; amount: number; skipped: number; error?: string };

  // Unified 300-Mark Exam Results & Custom Field Template
  upsertExamResult: (record: SavedExamResultRecord) => void;
  batchUpsertExamResults: (
    records: SavedExamResultRecord[]
  ) => Promise<{ ok: boolean; savedCount: number; error?: string }>;
  publishExamResult: (id: string) => void;
  deleteExamResult: (id: string) => void;
  updateExamFieldTemplate: (template: SavedExamFieldTemplate) => void;

  // Backup & Restore
  exportBackupJson: () => string;
  restoreBackupJson: (jsonText: string) => { ok: boolean; error?: string; stats?: Record<string, number> };
  resetPortalData: () => void;
}

const PortalContext = createContext<PortalContextValue | null>(null);

function loadInitialDb(): PortalDatabase {
  // Fail closed: NEVER load localStorage or seed demo students outside dev demo mode
  if (isSupabaseConfigured || !canUseLocalDemoMode) {
    return createEmptyPortalDatabase();
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PortalDatabase;
      if (parsed && parsed.settings && Array.isArray(parsed.sessions) && Array.isArray(parsed.classes)) {
        return parsed;
      }
    }
  } catch {
    // Fallback to clean initial DB
  }
  return createInitialDatabase();
}

function appendAudit(logs: AuditLog[], action: string, entityType: string, entityId?: string | null, details?: Record<string, unknown>): AuditLog[] {
  const entry: AuditLog = {
    id: generateId(),
    action,
    entityType,
    entityId,
    details,
    createdAt: new Date().toISOString(),
  };
  return [entry, ...logs].slice(0, 500);
}

function recomputePeriod(period: AttendancePeriod, holidays: Holiday[]): AttendancePeriod {
  const sessionHolidays = holidays.filter((h) => h.sessionId === period.sessionId);
  const calc = calculateMonthWorkingDays(
    period.year,
    period.month,
    period.weeklyOffDays,
    sessionHolidays,
    period.manualWorkingDays
  );
  return {
    ...period,
    calendarDays: calc.calendarDays,
    weeklyOffCount: calc.weeklyOffCount,
    holidayCount: calc.holidayCount,
    calculatedWorkingDays: calc.calculatedWorkingDays,
    updatedAt: new Date().toISOString(),
  };
}

export const PortalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<PortalDatabase>(() => loadInitialDb());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    const initial = loadInitialDb();
    return initial.sessions.find((s) => s.isCurrent)?.id ?? initial.sessions[0]?.id ?? '';
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [rawActiveMaktabId, setActiveMaktabIdState] = useState<string | null>(() => {
    try {
      const saved = sessionStorage.getItem(ACTIVE_MAKTAB_SESSION_KEY) || null;
      if (isSupabaseConfigured && saved && !isValidUuid(saved)) {
        sessionStorage.removeItem(ACTIVE_MAKTAB_SESSION_KEY);
        return null;
      }
      return saved;
    } catch {
      return null;
    }
  });
  // In Local Demo Mode (dev only), allow switching across all 3 Khrew Maktabs; otherwise derive strictly from verified profile.
  const { profile: authProfile, signOut } = useAuthSession();
  const isSuperAdmin = canUseLocalDemoMode
    ? true
    : authProfile?.role === 'super_admin' && authProfile?.status === 'active';
  const assignedMaktabId: string | null = canUseLocalDemoMode ? null : (authProfile?.maktab_id ?? null);

  const activeMaktabId = useMemo(
    () =>
      resolveEffectiveActiveMaktabId({
        isSupabaseConfigured,
        isSuperAdmin,
        assignedMaktabId,
        storedMaktabId: rawActiveMaktabId,
      }),
    [isSuperAdmin, assignedMaktabId, rawActiveMaktabId]
  );

  // Keep sessionStorage aligned for non-super_admin staff in Live Mode
  useEffect(() => {
    if (isSupabaseConfigured && !isSuperAdmin && assignedMaktabId && rawActiveMaktabId !== assignedMaktabId) {
      setActiveMaktabIdState(assignedMaktabId);
      try {
        sessionStorage.setItem(ACTIVE_MAKTAB_SESSION_KEY, assignedMaktabId);
      } catch {
        // Ignore sessionStorage errors gracefully
      }
    }
  }, [isSuperAdmin, assignedMaktabId, rawActiveMaktabId]);

  const activeMaktab = useMemo(() => {
    const list = db.maktabs ?? DEFAULT_KHREW_MAKTABS;
    return activeMaktabId ? list.find((m) => m.id === activeMaktabId) ?? null : null;
  }, [db.maktabs, activeMaktabId]);

  useEffect(() => {
    if (isSupabaseConfigured || !canUseLocalDemoMode) {
      // NEVER write portal data to localStorage when Supabase Live Mode or production build is active
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // Handle storage quota gracefully
    }
  }, [db]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = generateId();
    setToasts((prev) => [...prev, { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const setActiveMaktabId = useCallback(
    (nextId: string | null): boolean => {
      const role = isSuperAdmin ? 'super_admin' : 'maktab_admin';
      let resolvedId = nextId;

      if (isSupabaseConfigured && resolvedId && !isValidUuid(resolvedId)) {
        const norm = resolvedId.trim().toLowerCase();
        const found = (db.maktabs ?? []).find(
          (m) => m.slug.toLowerCase() === norm || `maktab-${m.slug.toLowerCase()}` === norm
        );
        if (found && isValidUuid(found.id)) {
          resolvedId = found.id;
        } else {
          notify('error', 'Invalid Maktab selection', 'Wait for live Maktabs to finish loading before switching.');
          return false;
        }
      }

      if (!canSwitchActiveMaktab(role, resolvedId, assignedMaktabId)) {
        return false;
      }
      setActiveMaktabIdState(resolvedId);
      if (!resolvedId) {
        setActiveSessionId('');
      } else {
        const nextScoped = resolveScopedSessionsForMaktab({
          sessions: db.sessions,
          activeMaktabId: resolvedId,
          isSuperAdmin,
          isSupabaseConfigured,
        });
        setActiveSessionId(pickDefaultSessionIdForMaktab(nextScoped));
      }
      try {
        if (resolvedId) sessionStorage.setItem(ACTIVE_MAKTAB_SESSION_KEY, resolvedId);
        else sessionStorage.removeItem(ACTIVE_MAKTAB_SESSION_KEY);
      } catch {
        // Ignore sessionStorage errors gracefully
      }
      return true;
    },
    [isSuperAdmin, assignedMaktabId, db.maktabs, db.sessions, notify]
  );

  const openMaktab = useCallback(
    (id: string) => {
      setActiveMaktabId(id);
    },
    [setActiveMaktabId]
  );

  /**
   * Executes a Supabase write in Live Mode and rolls back React state if the DB write rejects.
   * Surfaces audit warnings and ranking refresh errors clearly.
   * Does nothing when in Local Demo Mode (localStorage).
   */
  const runLiveSync = useCallback(
    (previousDb: PortalDatabase, task: () => Promise<SyncResult<unknown>>, successLabel: string) => {
      if (!isSupabaseConfigured) return;
      task()
        .then((res) => {
          if (!res.ok) {
            setDb(previousDb);
            notify('error', `${successLabel} failed (rolled back)`, res.error || 'Supabase write rejected.');
          } else if (res.auditWarning) {
            notify('warning', `${successLabel} saved with warning`, res.auditWarning);
          }
        })
        .catch((err: unknown) => {
          setDb(previousDb);
          notify(
            'error',
            `${successLabel} failed (rolled back)`,
            err instanceof Error ? err.message : 'Unexpected network/database error.'
          );
        });
    },
    [notify]
  );

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    // Defense in depth: never fetch or hold live data unless verified active profile exists
    if (!authProfile?.id || authProfile.status !== 'active') {
      setDb(createEmptyPortalDatabase());
      setActiveSessionId('');
      return;
    }
    let active = true;
    loadPortalDatabaseFromSupabase(undefined, activeMaktabId).then((res) => {
      if (!active) return;
      if (!res.ok || !res.data) {
        notify('error', 'Supabase load error', res.error || 'Could not load database records.');
        return;
      }
      setDb(res.data);
      const scoped = resolveScopedSessionsForMaktab({
        sessions: res.data.sessions,
        activeMaktabId,
        isSuperAdmin,
        isSupabaseConfigured: true,
      });
      const curr = pickDefaultSessionIdForMaktab(scoped);
      setActiveSessionId(curr);
      if (curr) {
        fetchServerMeritRankings(curr).then((rankRes) => {
          if (!rankRes.ok && active) {
            notify('warning', 'Ranking view warning', rankRes.error);
          }
        });
      }
    });
    return () => {
      active = false;
    };
  }, [notify, activeMaktabId, isSuperAdmin, authProfile?.id, authProfile?.status]);

  const scopedSessions = useMemo(
    () =>
      resolveScopedSessionsForMaktab({
        sessions: db.sessions,
        activeMaktabId,
        isSuperAdmin,
        isSupabaseConfigured,
      }),
    [db.sessions, activeMaktabId, isSuperAdmin]
  );

  const currentSession = useMemo(() => {
    if (activeMaktabId) {
      return (
        scopedSessions.find((s) => s.id === activeSessionId) ??
        scopedSessions.find((s) => s.isCurrent) ??
        scopedSessions[0]
      );
    }
    return (
      db.sessions.find((s) => s.id === activeSessionId) ??
      db.sessions.find((s) => s.isCurrent) ??
      db.sessions[0]
    );
  }, [db.sessions, scopedSessions, activeSessionId, activeMaktabId]);

  const getClassResults = useCallback(
    (classId: string, sessionId?: string): ComputedStudentResult[] => {
      const targetSession = sessionId
        ? db.sessions.find((s) => s.id === sessionId) ?? currentSession
        : currentSession;
      const maktabClass = db.classes.find((c) => c.id === classId);
      if (!targetSession || !maktabClass) return [];

      const base = calculateClassResults({
        students: db.students,
        maktabClass,
        session: targetSession,
        settings: db.settings,
        periods: db.attendancePeriods,
        attendanceRecords: db.attendanceRecords,
        subjects: db.subjects,
        studentMarks: db.studentMarks,
        feeAccounts: db.feeAccounts,
        feePayments: db.feePayments,
        feeWaivers: db.feeWaivers,
      });

      return applySavedExamResultsToClassResults({
        baseResults: base,
        examResults: db.examResults ?? [],
        session: targetSession,
        settings: db.settings,
      });
    },
    [db, currentSession]
  );

  const getAllSessionResults = useCallback(
    (sessionId?: string): ComputedStudentResult[] => {
      const targetSessionId = sessionId ?? currentSession?.id;
      if (!targetSessionId) return [];
      const studentClassIds = new Set(
        db.students
          .filter((s) => s.sessionId === targetSessionId && isActiveRosterStudent(s))
          .map((s) => s.classId)
      );
      return sortClassesNaturally(
        db.classes.filter((c) => !c.isArchived || studentClassIds.has(c.id))
      ).flatMap((c) => getClassResults(c.id, targetSessionId));
    },
    [db.classes, db.students, currentSession, getClassResults]
  );

  const updateSettings = useCallback(
    (patch: Partial<ApplicationSettings>) => {
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      const prevSnapshot = db;
      const nextSettings: ApplicationSettings = {
        ...db.settings,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      setDb((prev) => ({
        ...prev,
        settings: nextSettings,
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_SETTINGS', 'settings', prev.settings.id, patch),
      }));
      if (isSupabaseConfigured) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.saveSettings(nextSettings, undefined, targetMaktabId),
          'Settings save'
        );
      } else {
        notify('success', 'Settings saved', 'Institutional configuration updated successfully.');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const createSession = useCallback(
    (input: Omit<AcademicSession, 'id' | 'createdAt' | 'updatedAt'>): AcademicSession => {
      const now = new Date().toISOString();
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      const newSession: AcademicSession = {
        ...input,
        maktabId: input.maktabId ?? targetMaktabId,
        id: generateId(),
        createdAt: now,
        updatedAt: now,
      };
      const prevSnapshot = db;
      setDb((prev) => {
        const sessions = input.isCurrent
          ? prev.sessions.map((s) =>
              s.maktabId === targetMaktabId || (!s.maktabId && !isSupabaseConfigured)
                ? { ...s, isCurrent: false }
                : s
            )
          : prev.sessions;
        // Do NOT auto-create 4 default attendance periods — respect explicit user dates/periods only.
        return {
          ...prev,
          sessions: [...sessions, newSession],
          auditLogs: appendAudit(prev.auditLogs, 'CREATE_SESSION', 'academic_session', newSession.id, { name: newSession.name }),
        };
      });
      setActiveSessionId(newSession.id);
      if (isSupabaseConfigured) {
        if (!targetMaktabId || !isValidUuid(targetMaktabId)) {
          notify('error', 'Select a Maktab', 'Please select a specific Maktab before creating a session.');
        } else {
          runLiveSync(
            prevSnapshot,
            () => liveSync.upsertSession(newSession, 'CREATE_SESSION', undefined, targetMaktabId),
            'Create session'
          );
        }
      } else {
        notify('success', 'Academic session created', `${newSession.name} is now available.`);
      }
      return newSession;
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const updateSession = useCallback(
    (id: string, patch: Partial<AcademicSession>) => {
      const existing = db.sessions.find((s) => s.id === id);
      if (!existing) return;
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      const updated: AcademicSession = { ...existing, ...patch, updatedAt: new Date().toISOString() };
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) => (s.id === id ? updated : s)),
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_SESSION', 'academic_session', id, patch),
      }));
      if (isSupabaseConfigured && targetMaktabId && isValidUuid(targetMaktabId)) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.upsertSession(updated, 'UPDATE_SESSION', undefined, targetMaktabId),
          'Update session'
        );
      } else {
        notify('success', 'Session updated');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const setCurrentSession = useCallback(
    (id: string) => {
      const target = db.sessions.find((s) => s.id === id);
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          !targetMaktabId || s.maktabId === targetMaktabId || (!s.maktabId && !isSupabaseConfigured)
            ? { ...s, isCurrent: s.id === id }
            : s
        ),
      }));
      setActiveSessionId(id);
      if (isSupabaseConfigured && target && targetMaktabId && isValidUuid(targetMaktabId)) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.upsertSession({ ...target, isCurrent: true }, 'SET_CURRENT_SESSION', undefined, targetMaktabId),
          'Switch active session'
        );
      } else {
        notify('success', 'Active session changed');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const addClass = useCallback(
    (input: { name: string; code: string; description: string; defaultFee: number }) => {
      const code = input.code.trim().toUpperCase();
      if (db.classes.some((c) => c.code.toUpperCase() === code)) {
        return { ok: false, error: `Class code "${code}" already exists.` };
      }
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      if (isSupabaseConfigured && (!targetMaktabId || !isValidUuid(targetMaktabId))) {
        return {
          ok: false,
          error: 'Please select a specific Maktab from the header switcher before adding a class.',
        };
      }
      const now = new Date().toISOString();
      const newClass: MaktabClass = {
        id: generateId(),
        name: input.name.trim(),
        code,
        description: input.description.trim(),
        defaultFee: Math.max(0, input.defaultFee),
        displayOrder: db.classes.length + 1,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      };
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        classes: [...prev.classes, newClass],
        auditLogs: appendAudit(prev.auditLogs, 'CREATE_CLASS', 'class', newClass.id, { name: newClass.name }),
      }));
      if (isSupabaseConfigured) {
        runLiveSync(prevSnapshot, () => liveSync.upsertClass(newClass, 'CREATE_CLASS', undefined, targetMaktabId), 'Add class');
      } else {
        notify('success', 'Class added', `${newClass.name} created successfully.`);
      }
      return { ok: true };
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const updateClass = useCallback(
    (id: string, patch: Partial<MaktabClass>) => {
      if (patch.code) {
        const dup = db.classes.find((c) => c.id !== id && c.code.toUpperCase() === patch.code!.trim().toUpperCase());
        if (dup) return { ok: false, error: `Class code "${patch.code}" is already in use.` };
      }
      const existing = db.classes.find((c) => c.id === id);
      if (!existing) return { ok: false, error: 'Class not found.' };
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      if (isSupabaseConfigured && (!targetMaktabId || !isValidUuid(targetMaktabId))) {
        return {
          ok: false,
          error: 'Please select a specific Maktab before updating a class.',
        };
      }
      const prevSnapshot = db;
      const updated: MaktabClass = { ...existing, ...patch, updatedAt: new Date().toISOString() };
      setDb((prev) => ({
        ...prev,
        classes: prev.classes.map((c) => (c.id === id ? updated : c)),
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_CLASS', 'class', id, patch),
      }));
      if (isSupabaseConfigured) {
        runLiveSync(prevSnapshot, () => liveSync.upsertClass(updated, 'UPDATE_CLASS', undefined, targetMaktabId), 'Update class');
      } else {
        notify('success', 'Class updated');
      }
      return { ok: true };
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const toggleArchiveClass = useCallback(
    (id: string) => {
      const existing = db.classes.find((c) => c.id === id);
      if (!existing) return;
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      if (isSupabaseConfigured && (!targetMaktabId || !isValidUuid(targetMaktabId))) {
        notify('error', 'Select a Maktab', 'Please select a specific Maktab before archiving or restoring a class.');
        return;
      }
      const prevSnapshot = db;
      const updated: MaktabClass = {
        ...existing,
        isArchived: !existing.isArchived,
        updatedAt: new Date().toISOString(),
      };
      setDb((prev) => ({
        ...prev,
        classes: prev.classes.map((c) => (c.id === id ? updated : c)),
        auditLogs: appendAudit(prev.auditLogs, 'TOGGLE_ARCHIVE_CLASS', 'class', id),
      }));
      if (isSupabaseConfigured) {
        runLiveSync(prevSnapshot, () => liveSync.upsertClass(updated, 'TOGGLE_ARCHIVE_CLASS', undefined, targetMaktabId), 'Archive class');
      } else {
        notify('info', existing.isArchived ? 'Class restored' : 'Class archived');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const deleteClass = useCallback(
    async (id: string, reassignToClassId?: string): Promise<{ ok: boolean; error?: string }> => {
      const existing = db.classes.find((c) => c.id === id);
      if (!existing) return { ok: false, error: 'Class not found.' };

      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      if (isSupabaseConfigured && (!targetMaktabId || !isValidUuid(targetMaktabId))) {
        return {
          ok: false,
          error: 'Please select a specific Maktab before deleting a class.',
        };
      }

      const guard = getClassDeleteGuard({
        classId: id,
        students: db.students,
        examResults: db.examResults ?? [],
        subjects: db.subjects,
        examinationGroups: db.examinationGroups,
        classHistory: db.classHistory ?? [],
      });

      if (guard.hasLinkedRecords && !reassignToClassId) {
        return {
          ok: false,
          error:
            guard.reason ||
            'Linked students, exams, or subjects exist. Reassign them to another class or archive this class instead.',
        };
      }

      if (reassignToClassId) {
        if (reassignToClassId === id) {
          return { ok: false, error: 'Please select a different target class.' };
        }
        const targetClass = db.classes.find((c) => c.id === reassignToClassId);
        if (!targetClass) {
          return { ok: false, error: 'Selected target class does not exist.' };
        }
      }

      const now = new Date().toISOString();
      const reassignedStudents: Student[] = reassignToClassId
        ? db.students
            .filter((s) => s.classId === id)
            .map((s) => ({ ...s, classId: reassignToClassId, updatedAt: now }))
        : [];
      const reassignedSubjects: Subject[] = reassignToClassId
        ? db.subjects
            .filter((sub) => sub.classId === id)
            .map((sub) => ({ ...sub, classId: reassignToClassId, updatedAt: now }))
        : [];
      const reassignedExamResults: SavedExamResultRecord[] = reassignToClassId
        ? (db.examResults ?? [])
            .filter((er) => er.classId === id)
            .map((er) => ({ ...er, classId: reassignToClassId, updatedAt: now }))
        : [];

      if (reassignToClassId) {
        for (const moved of reassignedStudents) {
          if (!isActiveRosterStudent(moved)) continue;
          const dupRoll = db.students.find(
            (s) =>
              s.classId === reassignToClassId &&
              s.sessionId === moved.sessionId &&
              isActiveRosterStudent(s) &&
              s.rollNumber.trim().toLowerCase() === moved.rollNumber.trim().toLowerCase()
          );
          if (dupRoll) {
            return {
              ok: false,
              error: `Cannot reassign "${moved.fullName}" (Roll #${moved.rollNumber}): destination class already has active student "${dupRoll.fullName}" with Roll #${moved.rollNumber}. Transfer students individually or archive this class instead.`,
            };
          }
        }
      }

      if (isSupabaseConfigured) {
        const syncRes = await liveSync.deleteClass(existing, undefined, targetMaktabId, {
          reassignToClassId: reassignToClassId ?? null,
          reassignedStudents,
          reassignedSubjects,
          reassignedExamResults,
        });
        if (!syncRes.ok) {
          notify('error', 'Delete class failed', syncRes.error || 'Could not delete class.');
          return { ok: false, error: syncRes.error || 'Could not delete class.' };
        }
        if (syncRes.auditWarning) {
          notify('warning', 'Class deleted (audit notice)', syncRes.auditWarning);
        }
      }

      setDb((prev) => ({
        ...prev,
        classes: prev.classes.filter((c) => c.id !== id),
        students: reassignToClassId
          ? prev.students.map((s) =>
              s.classId === id ? { ...s, classId: reassignToClassId, updatedAt: now } : s
            )
          : prev.students,
        subjects: reassignToClassId
          ? prev.subjects.map((sub) =>
              sub.classId === id ? { ...sub, classId: reassignToClassId, updatedAt: now } : sub
            )
          : prev.subjects,
        examinationGroups: reassignToClassId
          ? prev.examinationGroups.map((g) =>
              g.classId === id ? { ...g, classId: reassignToClassId } : g
            )
          : prev.examinationGroups,
        examResults: reassignToClassId
          ? (prev.examResults ?? []).map((er) =>
              er.classId === id ? { ...er, classId: reassignToClassId, updatedAt: now } : er
            )
          : prev.examResults,
        classHistory: reassignToClassId
          ? (prev.classHistory ?? []).map((h) => ({
              ...h,
              fromClassId: h.fromClassId === id ? reassignToClassId : h.fromClassId,
              toClassId: h.toClassId === id ? reassignToClassId : h.toClassId,
            }))
          : prev.classHistory,
        auditLogs: appendAudit(prev.auditLogs, 'CLASS_DELETED', 'class', id, {
          deletedClassName: existing.name,
          reassignedCount: reassignedStudents.length,
          reassignToClassId: reassignToClassId ?? null,
        }),
      }));

      notify(
        'success',
        'Class deleted',
        reassignToClassId && reassignedStudents.length > 0
          ? `${reassignedStudents.length} student(s) reassigned and "${existing.name}" deleted permanently.`
          : `"${existing.name}" deleted permanently.`
      );
      return { ok: true };
    },
    [db, activeMaktabId, assignedMaktabId, notify]
  );

  const addStudent = useCallback(
    (input: {
      rollNumber: string;
      fullName: string;
      fatherName: string;
      classId: string;
      admissionDate: string;
      quranProgress: string;
      contactPhone?: string;
      guardianAddress?: string;
      notes?: string;
      photoDataUrl?: string | null;
      applicableFee?: number;
    }) => {
      const sessionId = currentSession?.id;
      if (!sessionId) {
        return {
          ok: false,
          error: 'No active academic session found for this Maktab. Create one in Settings → Sessions first.',
        };
      }
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      if (isSupabaseConfigured && (!targetMaktabId || !isValidUuid(targetMaktabId))) {
        return {
          ok: false,
          error: 'Please select a specific Maktab from the header switcher before enrolling a student.',
        };
      }
      const roll = input.rollNumber.trim();
      const dup = db.students.find(
        (s) =>
          s.sessionId === sessionId &&
          s.classId === input.classId &&
          (!targetMaktabId || !s.maktabId || s.maktabId === targetMaktabId) &&
          s.rollNumber.trim().toLowerCase() === roll.toLowerCase() &&
          isActiveRosterStudent(s)
      );
      if (dup) {
        return { ok: false, error: `Roll number "${roll}" already exists in this class (held by ${dup.fullName}).` };
      }
      const cls = db.classes.find((c) => c.id === input.classId);
      const now = new Date().toISOString();
      const year = new Date().getFullYear();
      const studentCode = generateUniqueStudentCode(
        year,
        db.students.map((s) => s.studentCode),
        isSupabaseConfigured && targetMaktabId ? targetMaktabId.slice(0, 4).toUpperCase() : undefined
      );
      const student: Student = {
        id: generateId(),
        maktabId: targetMaktabId,
        studentCode,
        rollNumber: roll,
        fullName: input.fullName.trim(),
        fatherName: input.fatherName.trim(),
        classId: input.classId,
        sessionId,
        admissionDate: input.admissionDate,
        quranProgress: input.quranProgress.trim(),
        contactPhone: input.contactPhone?.trim(),
        guardianAddress: input.guardianAddress?.trim(),
        notes: input.notes?.trim(),
        status: 'active',
        photoDataUrl: input.photoDataUrl ?? null,
        createdAt: now,
        updatedAt: now,
      };
      const feeAccount: FeeAccount = {
        id: generateId(),
        sessionId,
        studentId: student.id,
        totalApplicableFee: input.applicableFee ?? cls?.defaultFee ?? currentSession?.defaultAnnualFee ?? 0,
        createdAt: now,
        updatedAt: now,
      };
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        students: [...prev.students, student],
        feeAccounts: [...prev.feeAccounts, feeAccount],
        auditLogs: appendAudit(prev.auditLogs, 'CREATE_STUDENT', 'student', student.id, {
          name: student.fullName,
          code: student.studentCode,
        }),
      }));
      if (isSupabaseConfigured) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.upsertStudent(student, 'CREATE_STUDENT', feeAccount, undefined, targetMaktabId),
          'Enroll student'
        );
      } else {
        notify('success', 'Student enrolled', `${student.fullName} (${student.studentCode}) added.`);
      }
      return { ok: true, student };
    },
    [db, currentSession, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const updateStudent = useCallback(
    (id: string, patch: Partial<Student>) => {
      const target = db.students.find((s) => s.id === id);
      if (!target) return { ok: false, error: 'Student not found.' };
      let nextRoll = (patch.rollNumber ?? target.rollNumber).trim();
      const nextClassId = patch.classId ?? target.classId;
      const nextStatus = patch.status ?? target.status;
      let autoAssignedNote: string | null = null;

      if (nextStatus === 'active' && (patch.rollNumber || patch.classId || patch.status === 'active')) {
        if (!isActiveRosterStudent(target) && patch.rollNumber === undefined) {
          const resolution = resolveRestoreRollNumber({
            student: target,
            students: db.students,
            targetClassId: nextClassId,
          });
          nextRoll = resolution.resolvedRollNumber;
          if (!resolution.canKeepOriginalRoll && resolution.conflictHolderName) {
            autoAssignedNote = `Roll #${target.rollNumber} is held by ${resolution.conflictHolderName}; restored as Roll #${nextRoll} (ID ${target.studentCode} preserved).`;
          }
        } else {
          const dup = db.students.find(
            (s) =>
              s.id !== id &&
              s.sessionId === target.sessionId &&
              s.classId === nextClassId &&
              (!target.maktabId || !s.maktabId || s.maktabId === target.maktabId) &&
              s.rollNumber.trim().toLowerCase() === nextRoll.toLowerCase() &&
              isActiveRosterStudent(s)
          );
          if (dup) {
            return {
              ok: false,
              error: `Roll number "${nextRoll}" is already assigned to active student "${dup.fullName}" in this class.`,
            };
          }
        }
      }
      const prevSnapshot = db;
      const now = new Date().toISOString();
      const nextArchivedAt =
        patch.status === 'archived'
          ? target.archivedAt || now
          : patch.status === 'active'
            ? null
            : target.archivedAt;
      const updated: Student = {
        ...target,
        ...patch,
        rollNumber: nextRoll,
        archived: patch.status === 'archived' ? true : patch.status === 'active' ? false : target.archived,
        isArchived: patch.status === 'archived' ? true : patch.status === 'active' ? false : target.isArchived,
        archivedAt: nextArchivedAt,
        updatedAt: now,
      };

      // Immediate idempotent auto-collection post when switching/saving a student in 'auto' mode
      const currentIstMonth = getCurrentKolkataMonthKey();
      const cls = db.classes.find((c) => c.id === updated.classId);
      const existingFeeAcc = db.feeAccounts.find(
        (f) => f.sessionId === updated.sessionId && f.studentId === updated.id
      );
      const effectiveMonthlyFee =
        updated.monthlyFeeAmount ??
        existingFeeAcc?.totalApplicableFee ??
        cls?.defaultFee ??
        currentSession.defaultAnnualFee;

      const nextAutoPayments: FeePayment[] = [];
      let autoAccountToCreate: FeeAccount | undefined;

      if (updated.feePaymentMode === 'auto' && updated.status === 'active' && !isSupabaseConfigured) {
        const existingAutoKeys = new Set(
          db.feePayments
            .filter((p) => p.entrySource === 'auto_deduct' && p.feeMonth)
            .map((p) => `${p.studentId}:${p.feeMonth}`)
        );
        const autoRes = computeIncomingAutoCollections({
          students: [
            {
              id: updated.id,
              studentCode: updated.studentCode,
              feePaymentMode: 'auto',
              autoStartMonth: updated.autoStartMonth || currentIstMonth,
              autoDeductDay: updated.autoDeductDay ?? 1,
              monthlyFeeAmount: effectiveMonthlyFee,
              isActive: true,
            },
          ],
          existingAutoKeys,
          upToMonth: currentIstMonth,
        });

        if (autoRes.ok && autoRes.paymentsPosted.length > 0) {
          const accountId = existingFeeAcc?.id ?? generateId();
          if (!existingFeeAcc) {
            autoAccountToCreate = {
              id: accountId,
              sessionId: updated.sessionId,
              studentId: updated.id,
              totalApplicableFee: effectiveMonthlyFee,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
          }
          for (const post of autoRes.paymentsPosted) {
            const [y, m] = post.feeMonth.split('-').map(Number);
            const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
            const payDay = Math.min(updated.autoDeductDay ?? 1, lastDay);
            nextAutoPayments.push({
              id: generateId(),
              feeAccountId: accountId,
              sessionId: updated.sessionId,
              studentId: updated.id,
              receiptNumber: post.receiptNumber,
              amount: post.amount,
              paymentDate: `${post.feeMonth}-${String(payDay).padStart(2, '0')}`,
              paymentMethod: 'other',
              entryType: 'payment',
              entrySource: 'auto_deduct',
              feeMonth: post.feeMonth,
              coveredFromDate: `${post.feeMonth}-01`,
              coveredTillDate: `${post.feeMonth}-${String(lastDay).padStart(2, '0')}`,
              notes: `Standing monthly auto-collection for ${post.feeMonth}`,
              createdAt: new Date().toISOString(),
            });
          }
        }
      }

      setDb((prev) => ({
        ...prev,
        students: prev.students.map((s) => (s.id === id ? updated : s)),
        feeAccounts: autoAccountToCreate ? [...prev.feeAccounts, autoAccountToCreate] : prev.feeAccounts,
        feePayments: nextAutoPayments.length > 0 ? [...nextAutoPayments, ...prev.feePayments] : prev.feePayments,
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_STUDENT', 'student', id, {
          feePaymentMode: updated.feePaymentMode,
          autoPostedCount: nextAutoPayments.length,
        }),
      }));
      if (isSupabaseConfigured) {
        const targetMaktabId = activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () => liveSync.upsertStudent(updated, 'UPDATE_STUDENT', undefined, undefined, targetMaktabId),
          'Update student'
        );
      } else if (nextAutoPayments.length > 0) {
        const total = nextAutoPayments.reduce((s, p) => s + p.amount, 0);
        notify('success', 'Auto-Collect Active & Posted', `${updated.fullName} — posted ₹${total} for ${nextAutoPayments.length} month(s).`);
      } else if (autoAssignedNote) {
        notify('success', 'Student restored', autoAssignedNote);
      } else {
        notify('success', 'Student updated');
      }
      return { ok: true };
    },
    [db, currentSession, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const transferStudent = useCallback(
    (
      studentId: string,
      targetClassId: string,
      newRollNumber: string,
      options?: {
        targetSessionId?: string;
        transferDate?: string;
        reason?: string;
        transferType?: TransferType;
      }
    ) => {
      const student = db.students.find((s) => s.id === studentId);
      if (!student) return { ok: false, error: 'Student not found.' };
      const targetSessionId = options?.targetSessionId || student.sessionId;
      const cleanRoll = newRollNumber.trim();
      if (!targetClassId) return { ok: false, error: 'Please select a destination class.' };
      if (targetClassId === student.classId && targetSessionId === student.sessionId) {
        return { ok: false, error: 'Destination class and session must differ from current placement.' };
      }
      if (!cleanRoll) return { ok: false, error: 'New roll number is required.' };

      const targetMaktabId = student.maktabId || activeMaktabId || assignedMaktabId || null;
      const dup = db.students.find(
        (s) =>
          s.id !== studentId &&
          s.sessionId === targetSessionId &&
          s.classId === targetClassId &&
          (!targetMaktabId || !s.maktabId || s.maktabId === targetMaktabId) &&
          s.rollNumber.trim().toLowerCase() === cleanRoll.toLowerCase() &&
          isActiveRosterStudent(s)
      );
      if (dup) {
        return {
          ok: false,
          error: `Roll number "${cleanRoll}" already exists in the destination class (held by active student "${dup.fullName}").`,
        };
      }

      const prevSnapshot = db;
      const now = new Date().toISOString();
      const fromClass = db.classes.find((c) => c.id === student.classId);
      const toClass = db.classes.find((c) => c.id === targetClassId);
      const fromSession = db.sessions.find((s) => s.id === student.sessionId);
      const toSession = db.sessions.find((s) => s.id === targetSessionId);

      const fromClassName = fromClass?.name || 'Previous Class';
      const toClassName = toClass?.name || 'Next Class';
      const fromSessionName = fromSession?.name || '—';
      const toSessionName = toSession?.name || fromSessionName;
      const transferDate = options?.transferDate || now.slice(0, 10);
      const transferType: TransferType =
        options?.transferType ?? inferTransferTypeForTargetClass(student.classId, targetClassId, db.classes);
      const reason =
        options?.reason?.trim() ||
        (transferType === 'demoted' ? 'Class Demotion' : 'Annual Promotion');

      const historyEntry: StudentClassHistory = buildTransferClassHistoryEntry({
        maktabId: targetMaktabId,
        student,
        fromClassName,
        toClassId: targetClassId,
        toClassName,
        sessionName: fromSessionName,
        toSessionId: targetSessionId,
        toSessionName,
        newRollNumber: cleanRoll,
        transferDate,
        transferType,
        reason,
        examResults: db.examResults ?? [],
        createdAt: now,
      });

      const updatedStudent: Student = {
        ...student,
        classId: targetClassId,
        sessionId: targetSessionId,
        rollNumber: cleanRoll,
        updatedAt: now,
      };

      const needsTargetFeeAccount =
        targetSessionId !== student.sessionId &&
        !db.feeAccounts.some((fa) => fa.studentId === studentId && fa.sessionId === targetSessionId);
      const newFeeAccount: FeeAccount | null = needsTargetFeeAccount
        ? {
            id: generateId(),
            sessionId: targetSessionId,
            studentId,
            totalApplicableFee: toClass?.defaultFee ?? toSession?.defaultAnnualFee ?? 0,
            createdAt: now,
            updatedAt: now,
          }
        : null;

      setDb((prev) => ({
        ...prev,
        students: prev.students.map((s) => (s.id === studentId ? updatedStudent : s)),
        // Preserve historical exams cleanly with original class/session and snapshot class name if missing
        examResults: (prev.examResults ?? []).map((er) =>
          er.studentId === studentId &&
          er.sessionId === student.sessionId &&
          (!er.classId || er.classId === student.classId) &&
          !er.classNameSnapshot
            ? { ...er, classNameSnapshot: fromClassName }
            : er
        ),
        classHistory: [historyEntry, ...(prev.classHistory ?? [])],
        feeAccounts: newFeeAccount ? [...prev.feeAccounts, newFeeAccount] : prev.feeAccounts,
        auditLogs: appendAudit(prev.auditLogs, 'STUDENT_CLASS_TRANSFERRED', 'student', studentId, {
          studentName: student.fullName,
          studentCode: student.studentCode,
          fromClassId: student.classId,
          fromClassName,
          toClassId: targetClassId,
          toClassName,
          fromSessionId: student.sessionId,
          toSessionId: targetSessionId,
          previousRollNumber: student.rollNumber,
          newRollNumber: cleanRoll,
          transferDate,
          transferType,
          reason,
        }),
      }));

      if (isSupabaseConfigured) {
        runLiveSync(
          prevSnapshot,
          async () => {
            const transferRes = await liveSync.transferStudent(updatedStudent, historyEntry, undefined, targetMaktabId);
            if (!transferRes.ok) return transferRes;
            if (newFeeAccount) {
              await liveSync.upsertFeeAccount(newFeeAccount, undefined, targetMaktabId);
            }
            return transferRes;
          },
          'Transfer student'
        );
      } else {
        notify(
          'success',
          'Student transferred',
          `${student.fullName} moved from ${fromClassName} to ${toClassName}. Previous marks preserved in Class History.`
        );
      }
      return { ok: true };
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const archiveStudent = useCallback(
    (studentId: string) => {
      const target = db.students.find((s) => s.id === studentId);
      if (!target) return;
      const nextStatus = isArchivedStudent(target) ? 'active' : 'archived';
      const now = new Date().toISOString();
      const restoreRes =
        nextStatus === 'active'
          ? resolveRestoreRollNumber({ student: target, students: db.students })
          : null;
      const resolvedRoll = restoreRes ? restoreRes.resolvedRollNumber : target.rollNumber;
      const updated: Student = {
        ...target,
        rollNumber: resolvedRoll,
        status: nextStatus,
        archived: nextStatus === 'archived',
        isArchived: nextStatus === 'archived',
        archivedAt: nextStatus === 'archived' ? now : null,
        updatedAt: now,
      };
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        students: prev.students.map((s) => (s.id === studentId ? updated : s)),
        auditLogs: appendAudit(
          prev.auditLogs,
          nextStatus === 'archived' ? 'STUDENT_ARCHIVED' : 'STUDENT_RESTORED',
          'student',
          studentId,
          restoreRes && !restoreRes.canKeepOriginalRoll
            ? {
                previousRoll: target.rollNumber,
                assignedRoll: resolvedRoll,
                conflictHolderName: restoreRes.conflictHolderName,
                studentCode: target.studentCode,
              }
            : undefined
        ),
      }));
      if (isSupabaseConfigured) {
        const targetMaktabId = updated.maktabId || activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () =>
            liveSync.upsertStudent(
              updated,
              nextStatus === 'archived' ? 'STUDENT_ARCHIVED' : 'STUDENT_RESTORED',
              undefined,
              undefined,
              targetMaktabId
            ),
          nextStatus === 'archived' ? 'Archive student' : 'Restore student'
        );
      } else if (restoreRes && !restoreRes.canKeepOriginalRoll) {
        notify(
          'success',
          `Restored as Roll #${resolvedRoll}`,
          `Roll #${target.rollNumber} is active for ${restoreRes.conflictHolderName}. Assigned Roll #${resolvedRoll} (ID ${target.studentCode} preserved).`
        );
      } else {
        notify('info', nextStatus === 'archived' ? 'Student archived' : 'Student restored');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const deleteStudent = useCallback(
    (studentId: string, options?: { force?: boolean }) => {
      const target = db.students.find((s) => s.id === studentId);
      if (!target) return { ok: false, error: 'Student not found.' };

      const guard = getStudentDeleteGuard({
        studentId,
        feePayments: db.feePayments,
        examResults: db.examResults ?? [],
        studentMarks: db.studentMarks,
        attendanceRecords: db.attendanceRecords,
        classHistory: db.classHistory ?? [],
      });

      const forceCascade = Boolean(options?.force);
      if (!guard.canHardDelete && !forceCascade) {
        return { ok: false, error: guard.reason || 'Cannot delete student with linked records.' };
      }

      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        students: prev.students.filter((s) => s.id !== studentId),
        feeAccounts: prev.feeAccounts.filter((f) => f.studentId !== studentId),
        feePayments: forceCascade
          ? prev.feePayments.filter((p) => p.studentId !== studentId)
          : prev.feePayments,
        feeWaivers: forceCascade
          ? prev.feeWaivers.filter((w) => w.studentId !== studentId)
          : prev.feeWaivers,
        examResults: forceCascade
          ? (prev.examResults ?? []).filter((e) => e.studentId !== studentId)
          : prev.examResults,
        studentMarks: forceCascade
          ? prev.studentMarks.filter((m) => m.studentId !== studentId)
          : prev.studentMarks,
        attendanceRecords: forceCascade
          ? prev.attendanceRecords.filter((a) => a.studentId !== studentId)
          : prev.attendanceRecords,
        classHistory: (prev.classHistory ?? []).filter((h) => h.studentId !== studentId),
        auditLogs: appendAudit(prev.auditLogs, 'STUDENT_DELETED', 'student', studentId, {
          studentName: target.fullName,
          studentCode: target.studentCode,
          forcedCascade: forceCascade && guard.hasLinkedRecords,
        }),
      }));
      if (isSupabaseConfigured) {
        const targetMaktabId = target.maktabId || activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () =>
            liveSync.deleteStudent(target, undefined, targetMaktabId, {
              force: forceCascade && guard.hasLinkedRecords,
            }),
          'Delete student'
        );
      } else {
        notify('success', 'Student deleted', `"${target.fullName}" removed permanently.`);
      }
      return { ok: true };
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const addAttendancePeriod = useCallback(
    (year: number, month: number, label?: string, weeklyOffDays?: number[]) => {
      const dup = db.attendancePeriods.find(
        (p) => p.sessionId === currentSession.id && p.year === year && p.month === month
      );
      if (dup) return { ok: false, error: 'An attendance period for that month and year already exists in this session.' };
      const existingCount = db.attendancePeriods.filter((p) => p.sessionId === currentSession.id).length;
      const period = recomputePeriod(
        buildAttendancePeriod(
          currentSession.id,
          year,
          month,
          weeklyOffDays ?? db.settings.defaultWeeklyOffDays,
          existingCount + 1,
          label
        ),
        db.holidays
      );
      setDb((prev) => ({
        ...prev,
        attendancePeriods: [...prev.attendancePeriods, period],
        auditLogs: appendAudit(prev.auditLogs, 'ADD_ATTENDANCE_PERIOD', 'attendance_period', period.id, { year, month }),
      }));
      notify('success', 'Attendance month added', period.label);
      return { ok: true };
    },
    [db.attendancePeriods, db.holidays, db.settings.defaultWeeklyOffDays, currentSession, notify]
  );

  const updateAttendancePeriod = useCallback(
    (id: string, patch: Partial<Pick<AttendancePeriod, 'label' | 'weeklyOffDays' | 'manualWorkingDays'>>) => {
      setDb((prev) => ({
        ...prev,
        attendancePeriods: prev.attendancePeriods.map((p) => {
          if (p.id !== id) return p;
          const updated = { ...p, ...patch };
          return recomputePeriod(updated, prev.holidays);
        }),
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_ATTENDANCE_PERIOD', 'attendance_period', id, patch),
      }));
      notify('success', 'Attendance period updated', 'Working days and results recalculated.');
    },
    [notify]
  );

  const deleteAttendancePeriod = useCallback(
    (id: string) => {
      setDb((prev) => ({
        ...prev,
        attendancePeriods: prev.attendancePeriods.filter((p) => p.id !== id),
        attendanceRecords: prev.attendanceRecords.filter((r) => r.attendancePeriodId !== id),
        auditLogs: appendAudit(prev.auditLogs, 'DELETE_ATTENDANCE_PERIOD', 'attendance_period', id),
      }));
      notify('info', 'Attendance month removed');
    },
    [notify]
  );

  const addHoliday = useCallback(
    (holidayDate: string, name: string, notes?: string) => {
      const dup = db.holidays.find(
        (h) => h.sessionId === currentSession.id && h.holidayDate === holidayDate
      );
      if (dup) return { ok: false, error: 'A holiday is already recorded on this date.' };
      const holiday: Holiday = {
        id: generateId(),
        sessionId: currentSession.id,
        holidayDate,
        name: name.trim(),
        notes: notes?.trim(),
        createdAt: new Date().toISOString(),
      };
      setDb((prev) => {
        const nextHolidays = [...prev.holidays, holiday];
        return {
          ...prev,
          holidays: nextHolidays,
          attendancePeriods: prev.attendancePeriods.map((p) =>
            p.sessionId === currentSession.id ? recomputePeriod(p, nextHolidays) : p
          ),
          auditLogs: appendAudit(prev.auditLogs, 'ADD_HOLIDAY', 'holiday', holiday.id, { holidayDate, name }),
        };
      });
      notify('success', 'Holiday added', `${name} — working days recalculated.`);
      return { ok: true };
    },
    [db.holidays, currentSession, notify]
  );

  const deleteHoliday = useCallback(
    (id: string) => {
      setDb((prev) => {
        const nextHolidays = prev.holidays.filter((h) => h.id !== id);
        return {
          ...prev,
          holidays: nextHolidays,
          attendancePeriods: prev.attendancePeriods.map((p) =>
            p.sessionId === currentSession.id ? recomputePeriod(p, nextHolidays) : p
          ),
          auditLogs: appendAudit(prev.auditLogs, 'DELETE_HOLIDAY', 'holiday', id),
        };
      });
      notify('info', 'Holiday removed', 'Working days recalculated.');
    },
    [currentSession, notify]
  );

  const upsertAttendanceRecord = useCallback(
    (periodId: string, studentId: string, presentDays: number | null, remarks?: string) => {
      const period = db.attendancePeriods.find((p) => p.id === periodId);
      if (!period) return { ok: false, error: 'Attendance period not found.' };
      const workingDays = getEffectiveWorkingDays(period);
      const err = validatePresentDays(presentDays, workingDays);
      if (err) return { ok: false, error: err };

      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.attendanceRecords.find(
          (r) => r.attendancePeriodId === periodId && r.studentId === studentId
        );
        const records = existing
          ? prev.attendanceRecords.map((r) =>
              r.id === existing.id ? { ...r, presentDays, remarks, updatedAt: now } : r
            )
          : [
              ...prev.attendanceRecords,
              {
                id: generateId(),
                sessionId: currentSession.id,
                attendancePeriodId: periodId,
                studentId,
                presentDays,
                remarks,
                updatedAt: now,
              } as AttendanceRecord,
            ];
        return { ...prev, attendanceRecords: records };
      });
      return { ok: true };
    },
    [db.attendancePeriods, currentSession]
  );

  const addExamGroup = useCallback(
    (input: { name: string; description?: string; configuredMaxMarks: number; classId?: string | null }) => {
      const newGroup: ExaminationGroup = {
        id: generateId(),
        sessionId: currentSession.id,
        classId: input.classId ?? null,
        name: input.name.trim(),
        description: input.description?.trim(),
        configuredMaxMarks: Math.max(1, input.configuredMaxMarks),
        displayOrder: db.examinationGroups.length + 1,
        createdAt: new Date().toISOString(),
      };
      setDb((prev) => ({
        ...prev,
        examinationGroups: [...prev.examinationGroups, newGroup],
        auditLogs: appendAudit(prev.auditLogs, 'CREATE_EXAM_GROUP', 'examination_group', newGroup.id, { name: newGroup.name }),
      }));
      notify('success', 'Examination group added');
    },
    [currentSession, db.examinationGroups.length, notify]
  );

  const deleteExamGroup = useCallback(
    (id: string) => {
      setDb((prev) => ({
        ...prev,
        examinationGroups: prev.examinationGroups.filter((g) => g.id !== id),
        subjects: prev.subjects.map((s) => (s.groupId === id ? { ...s, groupId: null } : s)),
      }));
      notify('info', 'Examination group removed');
    },
    [notify]
  );

  const addSubject = useCallback(
    (input: { name: string; code?: string; maxMarks: number; passMarks?: number | null; groupId?: string | null; classId?: string | null }) => {
      if (!input.name.trim()) return { ok: false, error: 'Subject name is required.' };
      if (!Number.isFinite(input.maxMarks) || input.maxMarks <= 0) {
        return { ok: false, error: 'Maximum marks must be greater than zero.' };
      }
      if (input.passMarks !== null && input.passMarks !== undefined && (input.passMarks < 0 || input.passMarks > input.maxMarks)) {
        return { ok: false, error: 'Passing marks must be between 0 and maximum marks.' };
      }
      const now = new Date().toISOString();
      const subject: Subject = {
        id: generateId(),
        sessionId: currentSession.id,
        classId: input.classId || null,
        groupId: input.groupId || null,
        name: input.name.trim(),
        code: input.code?.trim(),
        maxMarks: input.maxMarks,
        passMarks: input.passMarks ?? null,
        displayOrder: db.subjects.filter((s) => s.sessionId === currentSession.id).length + 1,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      setDb((prev) => ({
        ...prev,
        subjects: [...prev.subjects, subject],
        auditLogs: appendAudit(prev.auditLogs, 'CREATE_SUBJECT', 'subject', subject.id, { name: subject.name, maxMarks: subject.maxMarks }),
      }));
      notify('success', 'Subject added', `${subject.name} (${subject.maxMarks} marks)`);
      return { ok: true };
    },
    [currentSession, db.subjects, notify]
  );

  const updateSubject = useCallback(
    (id: string, patch: Partial<Subject>) => {
      if (patch.maxMarks !== undefined && patch.maxMarks <= 0) {
        return { ok: false, error: 'Maximum marks must be greater than zero.' };
      }
      setDb((prev) => ({
        ...prev,
        subjects: prev.subjects.map((s) =>
          s.id === id ? { ...s, ...patch, updatedAt: new Date().toISOString() } : s
        ),
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_SUBJECT', 'subject', id, patch),
      }));
      notify('success', 'Subject updated', 'Totals recalculated automatically.');
      return { ok: true };
    },
    [notify]
  );

  const deleteSubject = useCallback(
    (id: string) => {
      setDb((prev) => ({
        ...prev,
        subjects: prev.subjects.filter((s) => s.id !== id),
        studentMarks: prev.studentMarks.filter((m) => m.subjectId !== id),
        auditLogs: appendAudit(prev.auditLogs, 'DELETE_SUBJECT', 'subject', id),
      }));
      notify('info', 'Subject deleted', 'Results recalculated.');
    },
    [notify]
  );

  const reorderSubject = useCallback((id: string, direction: 'up' | 'down') => {
    setDb((prev) => {
      const sorted = [...prev.subjects].sort((a, b) => a.displayOrder - b.displayOrder);
      const idx = sorted.findIndex((s) => s.id === id);
      if (idx === -1) return prev;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= sorted.length) return prev;
      const tempOrder = sorted[idx].displayOrder;
      sorted[idx] = { ...sorted[idx], displayOrder: sorted[swapIdx].displayOrder };
      sorted[swapIdx] = { ...sorted[swapIdx], displayOrder: tempOrder };
      return { ...prev, subjects: sorted };
    });
  }, []);

  const upsertStudentMark = useCallback(
    (studentId: string, subjectId: string, obtainedMarks: number | null, isAbsent = false, remarks?: string) => {
      const subject = db.subjects.find((s) => s.id === subjectId);
      if (!subject) return { ok: false, error: 'Subject not found.' };
      if (!isAbsent) {
        const err = validateObtainedMarks(obtainedMarks, subject.maxMarks);
        if (err) return { ok: false, error: err };
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.studentMarks.find(
          (m) => m.sessionId === currentSession.id && m.studentId === studentId && m.subjectId === subjectId
        );
        const marks = existing
          ? prev.studentMarks.map((m) =>
              m.id === existing.id
                ? { ...m, obtainedMarks: isAbsent ? 0 : obtainedMarks, isAbsent, remarks, updatedAt: now }
                : m
            )
          : [
              ...prev.studentMarks,
              {
                id: generateId(),
                sessionId: currentSession.id,
                studentId,
                subjectId,
                obtainedMarks: isAbsent ? 0 : obtainedMarks,
                isAbsent,
                remarks,
                updatedAt: now,
              } as StudentMark,
            ];
        return { ...prev, studentMarks: marks };
      });
      return { ok: true };
    },
    [db.subjects, currentSession]
  );

  const ensureFeeAccount = useCallback(
    (studentId: string, applicableFee?: number): FeeAccount => {
      const existing = db.feeAccounts.find(
        (f) => f.sessionId === currentSession.id && f.studentId === studentId
      );
      if (existing) return existing;
      const student = db.students.find((s) => s.id === studentId);
      const cls = db.classes.find((c) => c.id === student?.classId);
      const now = new Date().toISOString();
      const created: FeeAccount = {
        id: generateId(),
        sessionId: currentSession.id,
        studentId,
        totalApplicableFee: applicableFee ?? cls?.defaultFee ?? currentSession.defaultAnnualFee,
        createdAt: now,
        updatedAt: now,
      };
      setDb((prev) => ({
        ...prev,
        feeAccounts: [...prev.feeAccounts, created],
      }));
      return created;
    },
    [db.feeAccounts, db.students, db.classes, currentSession]
  );

  const updateApplicableFee = useCallback(
    (studentId: string, totalApplicableFee: number, notes?: string) => {
      if (!Number.isFinite(totalApplicableFee) || totalApplicableFee < 0) {
        return { ok: false, error: 'Applicable fee cannot be negative.' };
      }
      const now = new Date().toISOString();
      setDb((prev) => {
        const existing = prev.feeAccounts.find(
          (f) => f.sessionId === currentSession.id && f.studentId === studentId
        );
        const accounts = existing
          ? prev.feeAccounts.map((f) =>
              f.id === existing.id ? { ...f, totalApplicableFee, notes: notes ?? f.notes, updatedAt: now } : f
            )
          : [
              ...prev.feeAccounts,
              {
                id: generateId(),
                sessionId: currentSession.id,
                studentId,
                totalApplicableFee,
                notes,
                createdAt: now,
                updatedAt: now,
              },
            ];
        return {
          ...prev,
          feeAccounts: accounts,
          auditLogs: appendAudit(prev.auditLogs, 'UPDATE_APPLICABLE_FEE', 'fee_account', studentId, { totalApplicableFee }),
        };
      });
      notify('success', 'Fee account updated', 'Ranking eligibility recalculated automatically.');
      return { ok: true };
    },
    [currentSession, notify]
  );

  const recordFeePayment = useCallback(
    (input: {
      studentId: string;
      amount: number;
      paymentDate: string;
      paymentMethod: PaymentMethod;
      notes?: string;
      allowOverpayment?: boolean;
    }) => {
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return { ok: false, error: 'Payment amount must be greater than zero.' };
      }
      const student = db.students.find((s) => s.id === input.studentId);
      if (!student) return { ok: false, error: 'Student not found.' };
      const cls = db.classes.find((c) => c.id === student.classId);

      const existingAccount = db.feeAccounts.find(
        (f) => f.sessionId === currentSession.id && f.studentId === input.studentId
      );
      const totalApplicable = existingAccount?.totalApplicableFee ?? cls?.defaultFee ?? currentSession.defaultAnnualFee;
      const paidSoFar = existingAccount
        ? db.feePayments.filter((p) => p.feeAccountId === existingAccount.id).reduce((sum, p) => sum + p.amount, 0)
        : 0;
      const waivedSoFar = existingAccount
        ? db.feeWaivers.filter((w) => w.feeAccountId === existingAccount.id && w.status === 'approved').reduce((sum, w) => sum + w.amount, 0)
        : 0;
      const outstanding = Math.max(0, totalApplicable - paidSoFar - waivedSoFar);

      if (!input.allowOverpayment && input.amount > outstanding + 0.001) {
        return {
          ok: false,
          error: `Payment (${input.amount}) exceeds outstanding balance (${outstanding.toFixed(2)}). Check "Allow overpayment" only with admin approval.`,
        };
      }

      const now = new Date().toISOString();
      const accountId = existingAccount?.id ?? generateId();
      const payment: FeePayment = {
        id: generateId(),
        feeAccountId: accountId,
        sessionId: currentSession.id,
        studentId: input.studentId,
        receiptNumber: generateReceiptNumber(db.feePayments.length + 1),
        amount: input.amount,
        paymentDate: input.paymentDate,
        paymentMethod: input.paymentMethod,
        entryType: 'payment',
        notes: input.notes?.trim(),
        createdAt: now,
      };

      const prevSnapshot = db;
      const createdAccount: FeeAccount | undefined = existingAccount
        ? undefined
        : {
            id: accountId,
            sessionId: currentSession.id,
            studentId: input.studentId,
            totalApplicableFee: totalApplicable,
            createdAt: now,
            updatedAt: now,
          };

      setDb((prev) => ({
        ...prev,
        feeAccounts: existingAccount ? prev.feeAccounts : [...prev.feeAccounts, createdAccount!],
        feePayments: [payment, ...prev.feePayments],
        auditLogs: appendAudit(prev.auditLogs, 'RECORD_FEE_PAYMENT', 'fee_payment', payment.id, {
          receiptNumber: payment.receiptNumber,
          studentId: input.studentId,
          amount: input.amount,
        }),
      }));
      if (isSupabaseConfigured) {
        const targetMaktabId = activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () => liveSync.insertFeePayment(payment, createdAccount, undefined, targetMaktabId),
          'Fee payment'
        );
      } else {
        notify('success', 'Payment recorded', `Receipt ${payment.receiptNumber} generated. Class rankings updated automatically.`);
      }
      return { ok: true, payment };
    },
    [db, currentSession, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const recordPaymentCorrection = useCallback(
    (originalPaymentId: string, reason: string) => {
      const original = db.feePayments.find((p) => p.id === originalPaymentId);
      if (!original) return { ok: false, error: 'Original payment not found.' };
      if (original.amount <= 0) return { ok: false, error: 'Only positive payments can be reversed.' };
      const alreadyReversed = db.feePayments.some((p) => p.correctsPaymentId === originalPaymentId);
      if (alreadyReversed) return { ok: false, error: 'This payment has already been reversed.' };

      const prevSnapshot = db;
      const reversal: FeePayment = {
        id: generateId(),
        feeAccountId: original.feeAccountId,
        sessionId: original.sessionId,
        studentId: original.studentId,
        receiptNumber: `REV-${original.receiptNumber}`,
        amount: -original.amount,
        paymentDate: new Date().toISOString().slice(0, 10),
        paymentMethod: original.paymentMethod,
        entryType: 'reversal',
        correctsPaymentId: original.id,
        notes: `Reversal: ${reason.trim()}`,
        createdAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        feePayments: [reversal, ...prev.feePayments],
        auditLogs: appendAudit(prev.auditLogs, 'REVERSE_FEE_PAYMENT', 'fee_payment', reversal.id, {
          originalPaymentId,
          reason,
        }),
      }));
      if (isSupabaseConfigured) {
        const targetMaktabId = activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () => liveSync.insertFeePayment(reversal, undefined, undefined, targetMaktabId),
          'Payment reversal'
        );
      } else {
        notify('warning', 'Payment reversed', 'Original entry preserved in audit history. Rankings recalculated.');
      }
      return { ok: true };
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const addFeeWaiver = useCallback(
    (input: { studentId: string; amount: number; reason: string; approvedDate: string; notes?: string }) => {
      if (!Number.isFinite(input.amount) || input.amount <= 0) {
        return { ok: false, error: 'Waiver amount must be greater than zero.' };
      }
      if (!input.reason.trim()) return { ok: false, error: 'Waiver reason is required.' };
      const existingAccount = db.feeAccounts.find(
        (f) => f.sessionId === currentSession.id && f.studentId === input.studentId
      );
      const student = db.students.find((s) => s.id === input.studentId);
      const cls = db.classes.find((c) => c.id === student?.classId);
      const now = new Date().toISOString();
      const accountId = existingAccount?.id ?? generateId();

      const waiver: FeeWaiver = {
        id: generateId(),
        feeAccountId: accountId,
        sessionId: currentSession.id,
        studentId: input.studentId,
        amount: input.amount,
        reason: input.reason.trim(),
        approvedDate: input.approvedDate,
        status: 'approved',
        notes: input.notes?.trim(),
        createdAt: now,
      };

      const prevSnapshot = db;
      const createdAccount: FeeAccount | undefined = existingAccount
        ? undefined
        : {
            id: accountId,
            sessionId: currentSession.id,
            studentId: input.studentId,
            totalApplicableFee: cls?.defaultFee ?? currentSession.defaultAnnualFee,
            createdAt: now,
            updatedAt: now,
          };

      setDb((prev) => ({
        ...prev,
        feeAccounts: existingAccount ? prev.feeAccounts : [...prev.feeAccounts, createdAccount!],
        feeWaivers: [waiver, ...prev.feeWaivers],
        auditLogs: appendAudit(prev.auditLogs, 'APPROVE_FEE_WAIVER', 'fee_waiver', waiver.id, {
          studentId: input.studentId,
          amount: input.amount,
          reason: input.reason,
        }),
      }));
      if (isSupabaseConfigured) {
        const targetMaktabId = activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () => liveSync.insertFeeWaiver(waiver, createdAccount, undefined, targetMaktabId),
          'Fee waiver'
        );
      } else {
        notify('success', 'Fee waiver approved', 'Fee balance and official class rankings updated.');
      }
      return { ok: true };
    },
    [db, currentSession, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const revokeFeeWaiver = useCallback(
    (waiverId: string) => {
      const prevSnapshot = db;
      const target = db.feeWaivers.find((w) => w.id === waiverId);
      setDb((prev) => ({
        ...prev,
        feeWaivers: prev.feeWaivers.map((w) => (w.id === waiverId ? { ...w, status: 'revoked' } : w)),
        auditLogs: appendAudit(prev.auditLogs, 'REVOKE_FEE_WAIVER', 'fee_waiver', waiverId),
      }));
      if (isSupabaseConfigured && target) {
        const targetMaktabId = activeMaktabId || assignedMaktabId || null;
        runLiveSync(
          prevSnapshot,
          () => liveSync.revokeFeeWaiver(waiverId, target.sessionId, undefined, targetMaktabId),
          'Revoke fee waiver'
        );
      } else {
        notify('info', 'Fee waiver revoked', 'Rankings recalculated.');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const syncIncomingAutoCollections = useCallback(
    (upToMonth?: string) => {
      const targetMonth = upToMonth?.trim() || getCurrentKolkataMonthKey();
      const existingAutoKeys = new Set(
        db.feePayments
          .filter((p) => p.entrySource === 'auto_deduct' && p.feeMonth)
          .map((p) => `${p.studentId}:${p.feeMonth}`)
      );

      const candidates = db.students
        .filter((s) => s.sessionId === currentSession?.id && isActiveRosterStudent(s))
        .map((s) => {
          const cls = db.classes.find((c) => c.id === s.classId);
          const acc = db.feeAccounts.find((f) => f.sessionId === s.sessionId && f.studentId === s.id);
          return {
            id: s.id,
            studentCode: s.studentCode,
            feePaymentMode: (s.feePaymentMode === 'auto' ? 'auto' : 'monthly') as 'auto' | 'monthly',
            autoStartMonth: s.autoStartMonth || targetMonth,
            autoDeductDay: s.autoDeductDay ?? 1,
            monthlyFeeAmount: s.monthlyFeeAmount ?? acc?.totalApplicableFee ?? cls?.defaultFee ?? currentSession.defaultAnnualFee,
            isActive: isActiveRosterStudent(s) && s.status !== 'inactive',
          };
        });

      const res = computeIncomingAutoCollections({
        students: candidates,
        existingAutoKeys,
        upToMonth: targetMonth,
      });

      if (!res.ok) {
        notify('error', 'Auto-Collect sync failed', res.error);
        return { ok: false, posted: 0, amount: 0, skipped: 0, error: res.error };
      }

      if (res.paymentsPosted.length > 0) {
        const now = new Date().toISOString();
        const newAccounts: FeeAccount[] = [];
        const newPayments: FeePayment[] = [];
        const accountMap = new Map(
          db.feeAccounts.filter((f) => f.sessionId === currentSession.id).map((f) => [f.studentId, f.id])
        );

        for (const post of res.paymentsPosted) {
          const st = db.students.find((s) => s.id === post.studentId);
          let accId = accountMap.get(post.studentId);
          if (!accId) {
            accId = generateId();
            accountMap.set(post.studentId, accId);
            newAccounts.push({
              id: accId,
              sessionId: currentSession.id,
              studentId: post.studentId,
              totalApplicableFee: post.amount,
              createdAt: now,
              updatedAt: now,
            });
          }
          const [y, m] = post.feeMonth.split('-').map(Number);
          const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
          const payDay = Math.min(st?.autoDeductDay ?? 1, lastDay);
          newPayments.push({
            id: generateId(),
            feeAccountId: accId,
            sessionId: currentSession.id,
            studentId: post.studentId,
            receiptNumber: post.receiptNumber,
            amount: post.amount,
            paymentDate: `${post.feeMonth}-${String(payDay).padStart(2, '0')}`,
            paymentMethod: 'other',
            entryType: 'payment',
            entrySource: 'auto_deduct',
            feeMonth: post.feeMonth,
            coveredFromDate: `${post.feeMonth}-01`,
            coveredTillDate: `${post.feeMonth}-${String(lastDay).padStart(2, '0')}`,
            notes: `Standing monthly auto-collection for ${post.feeMonth}`,
            createdAt: now,
          });
        }

        setDb((prev) => ({
          ...prev,
          feeAccounts: newAccounts.length > 0 ? [...prev.feeAccounts, ...newAccounts] : prev.feeAccounts,
          feePayments: [...newPayments, ...prev.feePayments],
          auditLogs: appendAudit(prev.auditLogs, 'RUN_INCOMING_AUTO_COLLECTIONS', 'fee_payments', targetMonth, {
            posted: newPayments.length,
            amount: res.amountPosted,
            skipped: res.skippedExisting,
          }),
        }));
      }

      notify(
        res.paymentsPosted.length > 0 ? 'success' : 'info',
        `Auto-Collect Synced (${res.upToMonth})`,
        `${res.paymentsPosted.length} payment(s) posted (₹${res.amountPosted}), ${res.skippedExisting} already existed.`
      );
      return {
        ok: true,
        posted: res.paymentsPosted.length,
        amount: res.amountPosted,
        skipped: res.skippedExisting,
      };
    },
    [db, currentSession, notify]
  );

  const exportBackupJson = useCallback(() => {
    const now = new Date().toISOString();
    const bundle = buildBackupBundle(db, now);
    setDb((prev) => ({
      ...prev,
      settings: { ...prev.settings, lastBackupAt: now, updatedAt: now },
      auditLogs: appendAudit(prev.auditLogs, 'EXPORT_BACKUP', 'backup', null, {
        exportedAt: now,
        version: bundle.manifest.version,
        checksum: bundle.manifest.checksum,
        counts: bundle.manifest.counts,
      }),
    }));
    return JSON.stringify(bundle, null, 2);
  }, [db]);

  const restoreBackupJson = useCallback(
    (jsonText: string) => {
      const validation = validateBackupJson(jsonText);
      if (!validation.ok || !validation.bundle) {
        return { ok: false, error: validation.error || 'Backup validation failed.' };
      }
      const { data: candidate, counts } = validation.bundle;
      const prevSnapshot = db;
      setDb(candidate);
      const targetSession = candidate.sessions.find((s) => s.isCurrent)?.id ?? candidate.sessions[0]?.id;
      if (targetSession) setActiveSessionId(targetSession);

      if (isSupabaseConfigured) {
        liveSync.restoreDatabaseToSupabase(candidate, undefined, activeMaktabId).then((report) => {
          if (!report.ok) {
            setDb(prevSnapshot);
            notify(
              'error',
              'Supabase restore incomplete (rolled back)',
              `${report.error || 'Error'} (photos uploaded: ${report.uploadedPhotos}, table failures: ${report.tableFailures.length}, photo failures: ${report.photoFailures.length})`
            );
          } else {
            notify(
              'success',
              'Backup restored to Supabase',
              `${counts.students} students & ${report.uploadedPhotos} photo(s) uploaded to private Storage.`
            );
          }
        });
      } else {
        notify(
          validation.warnings.length > 0 ? 'warning' : 'success',
          'Backup restored successfully',
          `${counts.students} students & ${counts.photos} photos restored.`
        );
      }

      return {
        ok: true,
        stats: {
          sessions: counts.sessions,
          classes: counts.classes,
          students: counts.students,
          photos: counts.photos,
          payments: counts.feePayments,
          subjects: counts.subjects,
        },
      };
    },
    [db, notify]
  );

  const resetPortalData = useCallback(() => {
    const fresh = createInitialDatabase();
    setDb(fresh);
    setActiveSessionId(fresh.sessions[0].id);
    notify('info', 'Portal reset to clean state');
  }, [notify]);

  const upsertExamResult = useCallback(
    (record: SavedExamResultRecord) => {
      const studentObj = db.students.find((s) => s.id === record.studentId);
      const targetMaktabId = studentObj?.maktabId || activeMaktabId || assignedMaktabId || null;
      const prevSnapshot = db;
      setDb((prev) => {
        const nextList = mergeExamResultRecords(prev.examResults ?? [], [record], false);
        return {
          ...prev,
          examResults: nextList,
          auditLogs: appendAudit(prev.auditLogs, 'UPSERT_EXAM_RESULT', 'exam_result', record.id, {
            studentId: record.studentId,
            examStatus: record.examStatus,
            grandObtained: record.grandObtained,
          }),
        };
      });
      if (isSupabaseConfigured) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.upsertSavedExamResult(record, undefined, targetMaktabId),
          'Save exam result'
        );
      }
      notify(
        'success',
        `Exam Result Saved (${record.examStatus.toUpperCase()})`,
        `${record.grandObtained.toFixed(2)} / ${record.grandMax} (${record.percentage.toFixed(2)}%) synced to Results.`
      );
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const batchUpsertExamResults = useCallback(
    async (
      records: SavedExamResultRecord[]
    ): Promise<{ ok: boolean; savedCount: number; error?: string }> => {
      if (records.length === 0) {
        return { ok: false, savedCount: 0, error: 'Enter marks for at least one student.' };
      }

      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        examResults: mergeExamResultRecords(prev.examResults ?? [], records, true),
        auditLogs: appendAudit(prev.auditLogs, 'BATCH_UPSERT_EXAM_RESULTS', 'exam_result', records[0].classId, {
          savedCount: records.length,
          examType: records[0].examType,
          classId: records[0].classId,
        }),
      }));

      if (!isSupabaseConfigured) {
        notify(
          'success',
          'All Marks Saved',
          `${records.length} student exam record(s) updated across Results & Merit List.`
        );
        return { ok: true, savedCount: records.length };
      }

      const items = records.map((record) => {
        const studentObj = prevSnapshot.students.find((s) => s.id === record.studentId);
        return {
          record,
          maktabId: studentObj?.maktabId || activeMaktabId || assignedMaktabId || '',
        };
      });

      const auditMaktabId = activeMaktabId || items[0]?.maktabId || assignedMaktabId || null;
      const syncRes = await liveSync.batchUpsertSavedExamResults(items, auditMaktabId);

      if (!syncRes.ok) {
        setDb(prevSnapshot);
        notify('error', 'Batch Save Failed (rolled back)', syncRes.error || 'Could not save marks to Supabase.');
        return { ok: false, savedCount: 0, error: syncRes.error || 'Could not save marks to Supabase.' };
      }

      if (syncRes.auditWarning) {
        notify('warning', `Saved ${records.length} student marks with warning`, syncRes.auditWarning);
      } else {
        notify(
          'success',
          'All Marks Saved',
          `${records.length} student exam record(s) persisted and synced to Results & Merit List.`
        );
      }
      return { ok: true, savedCount: records.length };
    },
    [db, activeMaktabId, assignedMaktabId, notify]
  );

  const publishExamResult = useCallback(
    (id: string) => {
      const existing = (db.examResults ?? []).find((r) => r.id === id);
      const studentObj = existing ? db.students.find((s) => s.id === existing.studentId) : undefined;
      const targetMaktabId = studentObj?.maktabId || activeMaktabId || assignedMaktabId || null;
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        examResults: (prev.examResults ?? []).map((r) =>
          r.id === id ? { ...r, examStatus: 'published', updatedAt: new Date().toISOString() } : r
        ),
        auditLogs: appendAudit(prev.auditLogs, 'PUBLISH_EXAM_RESULT', 'exam_result', id),
      }));
      if (isSupabaseConfigured && existing) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.publishExamResult(id, existing.sessionId, undefined, targetMaktabId),
          'Publish exam'
        );
      } else {
        notify('success', 'Exam Published', 'Official merit ranking updated.');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const deleteExamResult = useCallback(
    (id: string) => {
      const existing = (db.examResults ?? []).find((r) => r.id === id);
      const studentObj = existing ? db.students.find((s) => s.id === existing.studentId) : undefined;
      const targetMaktabId = studentObj?.maktabId || activeMaktabId || assignedMaktabId || null;
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        examResults: (prev.examResults ?? []).filter((r) => r.id !== id),
        auditLogs: appendAudit(prev.auditLogs, 'DELETE_EXAM_RESULT', 'exam_result', id),
      }));
      if (isSupabaseConfigured && existing) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.deleteExamResult(id, existing.sessionId, undefined, targetMaktabId),
          'Delete exam'
        );
      } else {
        notify('info', 'Exam result deleted');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const updateExamFieldTemplate = useCallback(
    (template: SavedExamFieldTemplate) => {
      const targetMaktabId = activeMaktabId || assignedMaktabId || null;
      const prevSnapshot = db;
      setDb((prev) => ({
        ...prev,
        examFieldTemplate: template,
        auditLogs: appendAudit(prev.auditLogs, 'UPDATE_EXAM_FIELDS', 'exam_field_template', 'default'),
      }));
      if (isSupabaseConfigured && targetMaktabId && isValidUuid(targetMaktabId)) {
        runLiveSync(
          prevSnapshot,
          () => liveSync.upsertExamFieldTemplate(template, undefined, targetMaktabId),
          'Update exam fields'
        );
      } else {
        notify('success', 'Exam fields updated', 'Template synced to Student Profile & Results.');
      }
    },
    [db, activeMaktabId, assignedMaktabId, notify, runLiveSync]
  );

  const value = useMemo<PortalContextValue>(
    () => ({
      db,
      currentSession,
      scopedSessions,
      activeSessionId,
      setActiveSessionId,
      isSupabaseConnected: isSupabaseConfigured,
      storageMode: isSupabaseConfigured ? 'supabase' : 'local',
      authProfile,
      signOut,
      isSuperAdmin,
      assignedMaktabId,
      activeMaktabId,
      activeMaktab,
      setActiveMaktabId,
      openMaktab,
      toasts,
      dismissToast,
      notify,
      getClassResults,
      getAllSessionResults,
      updateSettings,
      createSession,
      updateSession,
      setCurrentSession,
      addClass,
      updateClass,
      toggleArchiveClass,
      deleteClass,
      addStudent,
      updateStudent,
      transferStudent,
      archiveStudent,
      deleteStudent,
      addAttendancePeriod,
      updateAttendancePeriod,
      deleteAttendancePeriod,
      addHoliday,
      deleteHoliday,
      upsertAttendanceRecord,
      addExamGroup,
      deleteExamGroup,
      addSubject,
      updateSubject,
      deleteSubject,
      reorderSubject,
      upsertStudentMark,
      ensureFeeAccount,
      updateApplicableFee,
      recordFeePayment,
      recordPaymentCorrection,
      addFeeWaiver,
      revokeFeeWaiver,
      syncIncomingAutoCollections,
      upsertExamResult,
      batchUpsertExamResults,
      publishExamResult,
      deleteExamResult,
      updateExamFieldTemplate,
      exportBackupJson,
      restoreBackupJson,
      resetPortalData,
    }),
    [
      db,
      currentSession,
      scopedSessions,
      activeSessionId,
      authProfile,
      signOut,
      isSuperAdmin,
      assignedMaktabId,
      activeMaktabId,
      activeMaktab,
      setActiveMaktabId,
      openMaktab,
      toasts,
      dismissToast,
      notify,
      getClassResults,
      getAllSessionResults,
      updateSettings,
      createSession,
      updateSession,
      setCurrentSession,
      addClass,
      updateClass,
      toggleArchiveClass,
      deleteClass,
      addStudent,
      updateStudent,
      transferStudent,
      archiveStudent,
      deleteStudent,
      addAttendancePeriod,
      updateAttendancePeriod,
      deleteAttendancePeriod,
      addHoliday,
      deleteHoliday,
      upsertAttendanceRecord,
      addExamGroup,
      deleteExamGroup,
      addSubject,
      updateSubject,
      deleteSubject,
      reorderSubject,
      upsertStudentMark,
      ensureFeeAccount,
      updateApplicableFee,
      recordFeePayment,
      recordPaymentCorrection,
      addFeeWaiver,
      revokeFeeWaiver,
      syncIncomingAutoCollections,
      upsertExamResult,
      batchUpsertExamResults,
      publishExamResult,
      deleteExamResult,
      updateExamFieldTemplate,
      exportBackupJson,
      restoreBackupJson,
      resetPortalData,
    ]
  );

  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
};

export function usePortal(): PortalContextValue {
  const ctx = useContext(PortalContext);
  if (!ctx) throw new Error('usePortal must be used inside PortalProvider');
  return ctx;
}
