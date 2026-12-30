import type { BadgeVariant } from '@/components/ui/Badge';
import { isActiveRosterStudent, isArchivedStudent, isSuspendedStudent } from '@/lib/calculations';
import type { AcademicSession, FeeStatus, Maktab, Student } from '@/types/database';

export type StudentDirectoryViewMode = 'list' | 'grid';

export type StudentDirectoryStatusFilter = 'active' | 'suspended' | 'archived' | 'all';

export interface FeeDotMeta {
  kind: 'paid' | 'due' | 'partial' | 'unknown';
  dotClass: string;
  textClass: string;
  labelKey: 'paid' | 'due' | 'partial' | 'unknown';
}

/**
 * Crisp fee indicator meta replacing heavy fee pills (green dot Paid / red dot Due).
 */
export function getFeeDotMeta(status?: FeeStatus | string | null): FeeDotMeta {
  if (status === 'CLEARED' || status === 'WAIVED') {
    return {
      kind: 'paid',
      dotClass: 'bg-emerald-500',
      textClass: 'text-emerald-700',
      labelKey: 'paid',
    };
  }
  if (status === 'PARTIALLY_PAID') {
    return {
      kind: 'partial',
      dotClass: 'bg-red-500',
      textClass: 'text-red-700',
      labelKey: 'due',
    };
  }
  if (status === 'DUE') {
    return {
      kind: 'due',
      dotClass: 'bg-red-500',
      textClass: 'text-red-700',
      labelKey: 'due',
    };
  }
  return {
    kind: 'unknown',
    dotClass: 'bg-slate-400',
    textClass: 'text-slate-500',
    labelKey: 'unknown',
  };
}

/**
 * Returns status badge variant and translation key for Active / Suspended / Archived students.
 */
export function getStudentStatusBadgeMeta(student: Pick<Student, 'status' | 'archived' | 'isArchived' | 'archivedAt' | 'deletedAt'>): {
  statusKey: 'active' | 'suspended' | 'archived';
  variant: BadgeVariant;
} {
  if (isArchivedStudent(student)) {
    return { statusKey: 'archived', variant: 'slate' };
  }
  if (isSuspendedStudent(student)) {
    return { statusKey: 'suspended', variant: 'amber' };
  }
  return { statusKey: 'active', variant: 'green' };
}

export interface MaktabBadgeMeta {
  variant: BadgeVariant;
  label: string;
  shortLabel: string;
  dotClass: string;
}

const FALLBACK_PALETTE: Array<{ variant: BadgeVariant; dotClass: string }> = [
  { variant: 'purple', dotClass: 'bg-purple-500' },
  { variant: 'navy', dotClass: 'bg-navy-600' },
  { variant: 'gold', dotClass: 'bg-gold-500' },
];

/**
 * Extracts up to two uppercase initials for avatar placeholders.
 */
export function getStudentInitials(fullName: string): string {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

/**
 * Returns deterministic color-coding and compact labels for each Maktab badge.
 */
export function getMaktabBadgeMeta(
  maktab?: Pick<Maktab, 'id' | 'slug' | 'name'> | null,
  fallbackLabel = 'Current Maktab'
): MaktabBadgeMeta {
  if (!maktab) {
    return {
      variant: 'slate',
      label: fallbackLabel,
      shortLabel: fallbackLabel,
      dotClass: 'bg-slate-400',
    };
  }

  const fingerprint = `${maktab.id} ${maktab.slug} ${maktab.name}`.toLowerCase();

  if (fingerprint.includes('bilal')) {
    return {
      variant: 'green',
      label: maktab.name,
      shortLabel: 'Maktab e Bilal (RA)',
      dotClass: 'bg-emerald-500',
    };
  }

  if (fingerprint.includes('lone')) {
    return {
      variant: 'blue',
      label: maktab.name,
      shortLabel: 'Lone Masjid',
      dotClass: 'bg-blue-600',
    };
  }

  if (fingerprint.includes('sabir')) {
    return {
      variant: 'amber',
      label: maktab.name,
      shortLabel: 'Sabir Shah Masjid',
      dotClass: 'bg-amber-500',
    };
  }

  // Deterministic distinct color for dynamically added Maktabs
  const seed = (maktab.id || maktab.slug || maktab.name || 'maktab')
    .split('')
    .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const chosen = FALLBACK_PALETTE[seed % FALLBACK_PALETTE.length];

  return {
    variant: chosen.variant,
    label: maktab.name,
    shortLabel: maktab.name,
    dotClass: chosen.dotClass,
  };
}

/**
 * Finds the matching Maktab record for an ID or slug value.
 */
export function findMaktabByRef(
  maktabRef: string | null | undefined,
  maktabs: Maktab[]
): Maktab | null {
  if (!maktabRef) return null;
  const normalized = maktabRef.trim().toLowerCase();
  return (
    maktabs.find(
      (m) => m.id.toLowerCase() === normalized || m.slug.toLowerCase() === normalized
    ) ?? null
  );
}

/**
 * Resolves the owning Maktab for a student row across Supabase Live Mode and Demo Mode.
 */
export function resolveStudentMaktab(
  student: Pick<Student, 'maktabId'>,
  maktabs: Maktab[],
  activeMaktab?: Maktab | null,
  assignedMaktabId?: string | null
): Maktab | null {
  const explicit = findMaktabByRef(student.maktabId, maktabs);
  if (explicit) return explicit;
  if (activeMaktab) return activeMaktab;
  const assigned = findMaktabByRef(assignedMaktabId, maktabs);
  if (assigned) return assigned;
  return null;
}

/**
 * Enforces role-based Maktab filter bounds:
 * - maktab_admin is always locked to their assigned/active Maktab
 * - super_admin may select 'all' or any existing Maktab
 */
export function resolveEffectiveMaktabFilter(params: {
  isSuperAdmin: boolean;
  requestedFilter: string;
  assignedMaktabId: string | null;
  activeMaktabId: string | null;
  maktabs: Maktab[];
}): string {
  const { isSuperAdmin, requestedFilter, assignedMaktabId, activeMaktabId, maktabs } = params;

  if (!isSuperAdmin) {
    const locked =
      findMaktabByRef(assignedMaktabId, maktabs)?.id ||
      assignedMaktabId ||
      findMaktabByRef(activeMaktabId, maktabs)?.id ||
      activeMaktabId ||
      maktabs[0]?.id ||
      'all';
    return locked;
  }

  if (!requestedFilter || requestedFilter === 'all') {
    return 'all';
  }

  return findMaktabByRef(requestedFilter, maktabs)?.id ?? 'all';
}

export interface FilterDirectoryStudentsInput {
  students: Student[];
  maktabs: Maktab[];
  sessions: AcademicSession[];
  currentSessionId?: string | null;
  sessionFilter?: 'all' | 'no_session' | string;
  isSuperAdmin: boolean;
  activeMaktabId: string | null;
  assignedMaktabId: string | null;
  maktabFilter: string;
  classFilter: string;
  statusFilter: StudentDirectoryStatusFilter;
  search: string;
}

/**
 * Filters and sorts students for the Student Directory using a single archive predicate
 * and role-safe Maktab + session scoping.
 * Detached students with "No Session" (null/missing session) remain visible in default view.
 */
export function filterDirectoryStudents(input: FilterDirectoryStudentsInput): Student[] {
  const {
    students,
    maktabs,
    sessions,
    currentSessionId,
    sessionFilter = 'all',
    isSuperAdmin,
    activeMaktabId,
    assignedMaktabId,
    maktabFilter,
    classFilter,
    statusFilter,
    search,
  } = input;

  const effectiveMaktabFilter = resolveEffectiveMaktabFilter({
    isSuperAdmin,
    requestedFilter: maktabFilter,
    assignedMaktabId,
    activeMaktabId,
    maktabs,
  });

  // In Combined Super Admin view (activeMaktabId === null), each Maktab has its own current session ID.
  // Include all active/current session IDs alongside currentSessionId so no Maktab's students are hidden.
  const combinedSessionIds = new Set<string>();
  if (currentSessionId) combinedSessionIds.add(currentSessionId);
  if (isSuperAdmin && !activeMaktabId) {
    sessions.filter((s) => s.isCurrent).forEach((s) => combinedSessionIds.add(s.id));
  }

  const knownSessionIds = new Set(sessions.map((s) => s.id));
  const query = search.trim().toLowerCase();
  const activeMaktabObj = findMaktabByRef(activeMaktabId, maktabs);

  return students
    .filter((student) => {
      const hasNoValidSession = !student.sessionId || !knownSessionIds.has(student.sessionId);

      if (sessionFilter === 'no_session') {
        return hasNoValidSession;
      }
      if (sessionFilter && sessionFilter !== 'all') {
        return student.sessionId === sessionFilter;
      }

      // Default view ('all'): NEVER hide students whose session was deleted ("No Session")
      if (hasNoValidSession) return true;

      if (isSuperAdmin && !activeMaktabId) {
        return combinedSessionIds.size === 0
          ? true
          : Boolean(student.sessionId && combinedSessionIds.has(student.sessionId));
      }
      return currentSessionId ? student.sessionId === currentSessionId : true;
    })
    .filter((student) => {
      if (statusFilter === 'active') return isActiveRosterStudent(student);
      if (statusFilter === 'suspended') return isSuspendedStudent(student) && !isArchivedStudent(student);
      if (statusFilter === 'archived') return isArchivedStudent(student);
      return true;
    })
    .filter((student) => {
      if (effectiveMaktabFilter === 'all') return true;
      const studentMaktab = resolveStudentMaktab(
        student,
        maktabs,
        activeMaktabObj,
        assignedMaktabId
      );
      if (studentMaktab) return studentMaktab.id === effectiveMaktabFilter;
      return student.maktabId === effectiveMaktabFilter;
    })
    .filter((student) => (classFilter === 'all' ? true : student.classId === classFilter))
    .filter((student) => {
      if (!query) return true;
      return (
        student.fullName.toLowerCase().includes(query) ||
        student.fatherName.toLowerCase().includes(query) ||
        student.rollNumber.toLowerCase().includes(query) ||
        student.studentCode.toLowerCase().includes(query) ||
        (student.quranProgress || '').toLowerCase().includes(query)
      );
    })
    .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
}

/**
 * Counts active (non-archived) students across the visible directory scope.
 */
export function countActiveScopedStudents(params: {
  students: Student[];
  maktabs: Maktab[];
  sessions: AcademicSession[];
  currentSessionId?: string | null;
  isSuperAdmin: boolean;
  activeMaktabId: string | null;
  assignedMaktabId: string | null;
  maktabFilter: string;
}): number {
  return filterDirectoryStudents({
    ...params,
    classFilter: 'all',
    statusFilter: 'active',
    search: '',
  }).length;
}
