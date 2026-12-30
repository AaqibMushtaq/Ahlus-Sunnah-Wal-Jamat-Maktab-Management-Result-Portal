import { describe, expect, it } from 'vitest';
import { DEFAULT_KHREW_MAKTABS } from '@/lib/seedData';
import { isActiveRosterStudent, isSuspendedStudent } from '@/lib/calculations';
import {
  countActiveScopedStudents,
  filterDirectoryStudents,
  getFeeDotMeta,
  getMaktabBadgeMeta,
  getStudentInitials,
  getStudentStatusBadgeMeta,
  resolveEffectiveMaktabFilter,
  resolveStudentMaktab,
} from '@/lib/studentDirectory';
import type { AcademicSession, Maktab, Student } from '@/types/database';

const makeSession = (id: string, maktabId: string, isCurrent = true): AcademicSession => ({
  id,
  maktabId,
  name: `Session ${id}`,
  startDate: '2026-09-01',
  endDate: '2027-06-30',
  examStartDate: '2026-12-15',
  examEndDate: '2026-12-28',
  attendanceStartDate: '2026-09-01',
  attendanceEndDate: '2026-12-31',
  examMaxMarks: 200,
  attendanceMaxMarks: 100,
  passingPercentage: 33,
  defaultAnnualFee: 1500,
  status: 'active',
  isCurrent,
  resultsPublished: false,
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
});

const makeStudent = (overrides: Partial<Student> = {}): Student => ({
  id: 'stu-1',
  maktabId: 'maktab-lone-masjid',
  studentCode: 'ASWJ-2026-0001',
  rollNumber: '1',
  fullName: 'Ikhlas Riyaz',
  fatherName: 'Riyaz Ahmad',
  classId: 'class-nazra',
  sessionId: 'session-lone',
  admissionDate: '2026-09-01',
  quranProgress: 'Para 4',
  status: 'active',
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  ...overrides,
});

describe('studentDirectory helpers', () => {
  const customMaktab: Maktab = {
    id: 'maktab-custom-1',
    name: 'Darul Uloom Noor Bagh',
    slug: 'noor-bagh',
    area: 'Khrew',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  };

  const allMaktabs: Maktab[] = [...DEFAULT_KHREW_MAKTABS, customMaktab];

  it('extracts clean two-character student initials', () => {
    expect(getStudentInitials('Ikhlas Riyaz')).toBe('IR');
    expect(getStudentInitials('Moomin')).toBe('MO');
    expect(getStudentInitials('   ')).toBe('ST');
  });

  it('assigns expected color-coded badges for Khrew Maktabs and dynamic fallbacks', () => {
    const lone = getMaktabBadgeMeta(DEFAULT_KHREW_MAKTABS[0]);
    expect(lone.variant).toBe('blue');
    expect(lone.shortLabel).toBe('Lone Masjid');

    const sabir = getMaktabBadgeMeta(DEFAULT_KHREW_MAKTABS[1]);
    expect(sabir.variant).toBe('amber');
    expect(sabir.shortLabel).toBe('Sabir Shah Masjid');

    const bilal = getMaktabBadgeMeta(DEFAULT_KHREW_MAKTABS[2]);
    expect(bilal.variant).toBe('green');
    expect(bilal.shortLabel).toBe('Maktab e Bilal (RA)');

    const custom = getMaktabBadgeMeta(customMaktab);
    expect(['purple', 'navy', 'gold']).toContain(custom.variant);
    expect(custom.shortLabel).toBe('Darul Uloom Noor Bagh');

    const missing = getMaktabBadgeMeta(null, 'Assigned Maktab');
    expect(missing.variant).toBe('slate');
    expect(missing.shortLabel).toBe('Assigned Maktab');
  });

  it('locks maktab_admin filter to assigned Maktab and allows super_admin all/specific selection', () => {
    expect(
      resolveEffectiveMaktabFilter({
        isSuperAdmin: false,
        requestedFilter: 'all',
        assignedMaktabId: 'maktab-bilal-ra',
        activeMaktabId: null,
        maktabs: allMaktabs,
      })
    ).toBe('maktab-bilal-ra');

    expect(
      resolveEffectiveMaktabFilter({
        isSuperAdmin: false,
        requestedFilter: 'maktab-lone-masjid',
        assignedMaktabId: 'maktab-bilal-ra',
        activeMaktabId: 'maktab-bilal-ra',
        maktabs: allMaktabs,
      })
    ).toBe('maktab-bilal-ra');

    expect(
      resolveEffectiveMaktabFilter({
        isSuperAdmin: true,
        requestedFilter: 'all',
        assignedMaktabId: null,
        activeMaktabId: null,
        maktabs: allMaktabs,
      })
    ).toBe('all');

    expect(
      resolveEffectiveMaktabFilter({
        isSuperAdmin: true,
        requestedFilter: 'sabir-shah-masjid',
        assignedMaktabId: null,
        activeMaktabId: null,
        maktabs: allMaktabs,
      })
    ).toBe('maktab-sabir-shah');
  });

  it('resolves student Maktab by id, slug, activeMaktab fallback, or assignedMaktabId fallback', () => {
    const bySlug = resolveStudentMaktab({ maktabId: 'maktab-e-bilal-ra' }, allMaktabs, null, null);
    expect(bySlug?.id).toBe('maktab-bilal-ra');

    const byActive = resolveStudentMaktab({ maktabId: null }, allMaktabs, DEFAULT_KHREW_MAKTABS[1], null);
    expect(byActive?.id).toBe('maktab-sabir-shah');
  });

  it('enforces isArchivedStudent and combined-session multi-Maktab filtering cleanly', () => {
    const sessions = [
      makeSession('session-lone', 'maktab-lone-masjid', true),
      makeSession('session-bilal', 'maktab-bilal-ra', true),
      makeSession('session-old', 'maktab-lone-masjid', false),
    ];

    const students = [
      makeStudent({ id: 's1', rollNumber: '10', maktabId: 'maktab-lone-masjid', sessionId: 'session-lone', fullName: 'Zaid Lone' }),
      makeStudent({ id: 's2', rollNumber: '2', maktabId: 'maktab-bilal-ra', sessionId: 'session-bilal', fullName: 'Bilal Student' }),
      makeStudent({ id: 's3', rollNumber: '3', maktabId: 'maktab-bilal-ra', sessionId: 'session-bilal', status: 'archived', fullName: 'Archived Status' }),
      makeStudent({ id: 's4', rollNumber: '4', maktabId: 'maktab-lone-masjid', sessionId: 'session-lone', isArchived: true, fullName: 'Archived Flag' }),
      makeStudent({ id: 's5', rollNumber: '5', maktabId: 'maktab-lone-masjid', sessionId: 'session-old', fullName: 'Past Session Student' }),
    ];

    // Super admin in combined All Maktabs sees active students from all current Maktab sessions, sorted naturally
    const combinedActive = filterDirectoryStudents({
      students,
      maktabs: allMaktabs,
      sessions,
      currentSessionId: 'session-lone',
      isSuperAdmin: true,
      activeMaktabId: null,
      assignedMaktabId: null,
      maktabFilter: 'all',
      classFilter: 'all',
      statusFilter: 'active',
      search: '',
    });
    expect(combinedActive.map((s) => s.id)).toEqual(['s2', 's1']);

    // Super admin filtered to Maktab e Bilal (RA) only sees active Bilal students
    const bilalOnly = filterDirectoryStudents({
      students,
      maktabs: allMaktabs,
      sessions,
      currentSessionId: 'session-lone',
      isSuperAdmin: true,
      activeMaktabId: null,
      assignedMaktabId: null,
      maktabFilter: 'maktab-bilal-ra',
      classFilter: 'all',
      statusFilter: 'active',
      search: '',
    });
    expect(bilalOnly.map((s) => s.id)).toEqual(['s2']);

    // Archived filter catches both status='archived' and isArchived=true
    const archivedAll = filterDirectoryStudents({
      students,
      maktabs: allMaktabs,
      sessions,
      currentSessionId: 'session-lone',
      isSuperAdmin: true,
      activeMaktabId: null,
      assignedMaktabId: null,
      maktabFilter: 'all',
      classFilter: 'all',
      statusFilter: 'archived',
      search: '',
    });
    expect(archivedAll.map((s) => s.id)).toEqual(['s3', 's4']);

    // Maktab admin locked to Bilal sees only active Bilal students even if requesting 'all'
    const adminLocked = countActiveScopedStudents({
      students,
      maktabs: allMaktabs,
      sessions,
      currentSessionId: 'session-bilal',
      isSuperAdmin: false,
      activeMaktabId: 'maktab-bilal-ra',
      assignedMaktabId: 'maktab-bilal-ra',
      maktabFilter: 'all',
    });
    expect(adminLocked).toBe(1);
  });

  it('filters Suspended students accurately and excludes them from Active counts & rosters', () => {
    const sessions = [makeSession('session-lone', 'maktab-lone-masjid', true)];
    const students = [
      makeStudent({ id: 'a1', rollNumber: '1', status: 'active', fullName: 'Active One' }),
      makeStudent({ id: 'sp1', rollNumber: '2', status: 'suspended', suspensionReason: 'Overdue fees', fullName: 'Suspended One' }),
      makeStudent({ id: 'ar1', rollNumber: '3', status: 'archived', fullName: 'Archived One' }),
    ];

    expect(isSuspendedStudent(students[1])).toBe(true);
    expect(isActiveRosterStudent(students[1])).toBe(false);
    expect(getStudentStatusBadgeMeta(students[1])).toEqual({ statusKey: 'suspended', variant: 'amber' });

    const activeOnly = filterDirectoryStudents({
      students,
      maktabs: allMaktabs,
      sessions,
      currentSessionId: 'session-lone',
      isSuperAdmin: true,
      activeMaktabId: null,
      assignedMaktabId: null,
      maktabFilter: 'all',
      classFilter: 'all',
      statusFilter: 'active',
      search: '',
    });
    expect(activeOnly.map((s) => s.id)).toEqual(['a1']);

    const suspendedOnly = filterDirectoryStudents({
      students,
      maktabs: allMaktabs,
      sessions,
      currentSessionId: 'session-lone',
      isSuperAdmin: true,
      activeMaktabId: null,
      assignedMaktabId: null,
      maktabFilter: 'all',
      classFilter: 'all',
      statusFilter: 'suspended',
      search: '',
    });
    expect(suspendedOnly.map((s) => s.id)).toEqual(['sp1']);

    expect(
      countActiveScopedStudents({
        students,
        maktabs: allMaktabs,
        sessions,
        currentSessionId: 'session-lone',
        isSuperAdmin: true,
        activeMaktabId: null,
        assignedMaktabId: null,
        maktabFilter: 'all',
      })
    ).toBe(1);
  });

  it('computes crisp red/green fee dot metadata consistently', () => {
    const cleared = getFeeDotMeta('CLEARED');
    expect(cleared.kind).toBe('paid');
    expect(cleared.dotClass).toContain('emerald');

    const waived = getFeeDotMeta('WAIVED');
    expect(waived.kind).toBe('paid');
    expect(waived.dotClass).toContain('emerald');

    const due = getFeeDotMeta('DUE');
    expect(due.kind).toBe('due');
    expect(due.dotClass).toContain('red');

    const partial = getFeeDotMeta('PARTIALLY_PAID');
    expect(partial.kind).toBe('partial');
    expect(partial.dotClass).toContain('red');
    expect(partial.labelKey).toBe('due');
  });

  it('keeps "No Session" (null/deleted session) students visible in default directory and supports no_session / specific session filters', () => {
    const sActive = makeSession('sess-lone', 'maktab-lone', true);
    const sOther = { ...makeSession('sess-lone-2', 'maktab-lone', false), name: 'Next Session' };
    const maktabLone: Maktab = { ...DEFAULT_KHREW_MAKTABS[0], id: 'maktab-lone' };

    const stValid = makeStudent({ id: 'st-v', rollNumber: '1', maktabId: 'maktab-lone', sessionId: 'sess-lone', classId: 'class-nazra', status: 'active' });
    const stNull = makeStudent({ id: 'st-n', rollNumber: '2', maktabId: 'maktab-lone', sessionId: null, classId: 'class-nazra', status: 'active' });
    const stOrphan = makeStudent({ id: 'st-o', rollNumber: '3', maktabId: 'maktab-lone', sessionId: 'deleted-session', classId: 'class-nazra', status: 'active' });
    const stOther = makeStudent({ id: 'st-x', rollNumber: '4', maktabId: 'maktab-lone', sessionId: 'sess-lone-2', classId: 'class-nazra', status: 'active' });

    const common = {
      students: [stValid, stNull, stOrphan, stOther],
      maktabs: [maktabLone],
      sessions: [sActive, sOther],
      currentSessionId: 'sess-lone',
      isSuperAdmin: true,
      activeMaktabId: 'maktab-lone',
      assignedMaktabId: null,
      maktabFilter: 'all' as const,
      classFilter: 'all' as const,
      statusFilter: 'active' as const,
      search: '',
    };

    // Default 'all' view shows active session students + detached/orphan No Session students without hiding anyone
    expect(filterDirectoryStudents({ ...common, sessionFilter: 'all' }).map((s) => s.id)).toEqual([
      'st-v',
      'st-n',
      'st-o',
    ]);

    // 'no_session' filter isolates only null/orphaned students
    expect(filterDirectoryStudents({ ...common, sessionFilter: 'no_session' }).map((s) => s.id)).toEqual([
      'st-n',
      'st-o',
    ]);

    // Specific session filter shows only students in that session
    expect(filterDirectoryStudents({ ...common, sessionFilter: 'sess-lone-2' }).map((s) => s.id)).toEqual([
      'st-x',
    ]);
  });
});
