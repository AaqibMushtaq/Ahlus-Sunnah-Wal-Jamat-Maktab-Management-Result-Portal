import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialDatabase } from '@/lib/seedData';
import { LanguageProvider } from '@/context/LanguageContext';
import type { PortalDatabase, Student } from '@/types/database';
import { TransferClassModal } from './TransferClassModal';

const mockDb = createInitialDatabase();
const mockUpdateStudent = vi.fn(() => ({ ok: true }));
const mockArchiveStudent = vi.fn();
const mockDeleteStudent = vi.fn(() => ({ ok: true }));

let activeMockDb: PortalDatabase = mockDb;

vi.mock('@/context/PortalContext', () => ({
  usePortal: () => ({
    db: activeMockDb,
    updateStudent: mockUpdateStudent,
    archiveStudent: mockArchiveStudent,
    deleteStudent: mockDeleteStudent,
  }),
}));

import { DeleteStudentModal } from './DeleteStudentModal';

interface MinimalDispatcher {
  useState: <T>(initial: T | (() => T)) => [T, (v: T) => void];
  useEffect: (fn: () => void, deps?: readonly unknown[]) => void;
  useMemo: <T>(fn: () => T, deps?: readonly unknown[]) => T;
  useCallback: <T>(fn: T, deps?: readonly unknown[]) => T;
  useRef: <T>(init: T) => { current: T };
  useReducer: <S, A>(
    reducer: (state: S, action: A) => S,
    initialArg: unknown,
    init?: (arg: unknown) => S
  ) => [S, (action: A) => void];
  useContext: <T>(ctx: React.Context<T> & { _currentValue?: T }) => T;
}

/**
 * Mirrors React's Rules-of-Hooks invariant across sequential re-renders of a component:
 * throws `'Rendered more hooks than during the previous render.'` if a later render invokes
 * additional hooks (e.g., calling useMemo after an `if (!student) return null;` guard).
 */
function renderWithHookOrderVerification(renders: Array<() => React.ReactNode>): string[][] {
  const internals = (
    React as unknown as {
      __SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED: {
        ReactCurrentDispatcher: { current: MinimalDispatcher | null };
      };
    }
  ).__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED;

  const prevDispatcher = internals.ReactCurrentDispatcher.current;
  const slots: unknown[] = [];
  let baselineKinds: string[] | null = null;
  const allSequences: string[][] = [];

  try {
    for (const renderOnce of renders) {
      const kinds: string[] = [];
      let idx = 0;

      const nextIdx = (kind: string) => {
        const current = idx++;
        kinds.push(kind);
        if (baselineKinds && current >= baselineKinds.length) {
          throw new Error('Rendered more hooks than during the previous render.');
        }
        if (baselineKinds && baselineKinds[current] !== kind) {
          throw new Error(
            `Rendered a different hook order (${baselineKinds[current]} -> ${kind} at #${current}).`
          );
        }
        return current;
      };

      const dispatcher: MinimalDispatcher = {
        useState: (initial) => {
          const i = nextIdx('useState');
          if (!(i in slots)) {
            slots[i] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
          }
          return [slots[i] as never, vi.fn()];
        },
        useEffect: () => {
          nextIdx('useEffect');
        },
        useMemo: (fn) => {
          nextIdx('useMemo');
          return fn();
        },
        useCallback: (fn) => {
          nextIdx('useCallback');
          return fn;
        },
        useRef: (init) => {
          const i = nextIdx('useRef');
          if (!(i in slots)) slots[i] = { current: init };
          return slots[i] as never;
        },
        useReducer: (_reducer, initialArg, init) => {
          const i = nextIdx('useReducer');
          if (!(i in slots)) {
            slots[i] = init ? init(initialArg) : initialArg;
          }
          return [slots[i] as never, vi.fn()];
        },
        useContext: (ctx) => {
          nextIdx('useContext');
          return (ctx as { _currentValue?: unknown })._currentValue as never;
        },
      };

      internals.ReactCurrentDispatcher.current = dispatcher;
      renderOnce();

      if (baselineKinds === null) {
        baselineKinds = kinds;
      } else if (kinds.length < baselineKinds.length) {
        throw new Error('Rendered fewer hooks than during the previous render.');
      }
      allSequences.push(kinds);
    }
  } finally {
    internals.ReactCurrentDispatcher.current = prevDispatcher;
  }

  return allSequences;
}

describe('DeleteStudentModal — Hook Order Safety & End-to-End Delete Flow', () => {
  const baseDb = createInitialDatabase();
  const sampleStudent: Student = {
    ...baseDb.students[0],
    id: 'st-del-target',
    studentCode: 'ASWJ-2026-0099',
    rollNumber: '1',
    fullName: 'Bilal Ahmad',
    classId: baseDb.classes[0].id,
    sessionId: baseDb.sessions[0].id,
    status: 'active',
    archived: false,
  };
  const archivedStudent: Student = {
    ...sampleStudent,
    id: 'st-arch-target',
    fullName: 'Archived Tariq',
    status: 'archived',
    archived: true,
  };

  it('transitions deleteTarget from null -> student -> archived student -> null without violating Rules of Hooks', () => {
    activeMockDb = {
      ...baseDb,
      students: [sampleStudent, archivedStudent],
    };

    const sequences = renderWithHookOrderVerification([
      () =>
        DeleteStudentModal({
          open: false,
          onClose: () => {},
          student: null,
        }),
      () =>
        DeleteStudentModal({
          open: true,
          onClose: () => {},
          student: sampleStudent,
        }),
      () =>
        DeleteStudentModal({
          open: true,
          onClose: () => {},
          student: archivedStudent,
          showStatusControls: true,
        }),
      () =>
        DeleteStudentModal({
          open: false,
          onClose: () => {},
          student: null,
        }),
    ]);

    expect(sequences).toHaveLength(4);
    expect(sequences[0]).toEqual(sequences[1]);
    expect(sequences[1]).toEqual(sequences[2]);
    expect(sequences[2]).toEqual(sequences[3]);
  });

  it('transitions TransferClassModal from null -> student -> null without violating Rules of Hooks', () => {
    const sequences = renderWithHookOrderVerification([
      () =>
        TransferClassModal({
          open: false,
          onClose: () => {},
          student: null,
          classes: baseDb.classes,
          sessions: baseDb.sessions,
          students: [sampleStudent],
          onConfirmTransfer: () => ({ ok: true }),
        }),
      () =>
        TransferClassModal({
          open: true,
          onClose: () => {},
          student: sampleStudent,
          classes: baseDb.classes,
          sessions: baseDb.sessions,
          students: [sampleStudent],
          onConfirmTransfer: () => ({ ok: true }),
        }),
      () =>
        TransferClassModal({
          open: false,
          onClose: () => {},
          student: null,
          classes: baseDb.classes,
          sessions: baseDb.sessions,
          students: [sampleStudent],
          onConfirmTransfer: () => ({ ok: true }),
        }),
    ]);

    expect(sequences).toHaveLength(3);
    expect(sequences[0]).toEqual(sequences[1]);
    expect(sequences[1]).toEqual(sequences[2]);
  });

  it('renders DeleteStudentModal cleanly with linked record counts, Archive button, and gated Permanent Delete option', () => {
    activeMockDb = {
      ...baseDb,
      students: [sampleStudent],
      examResults: [
        {
          id: 'er-1',
          sessionId: sampleStudent.sessionId,
          classId: sampleStudent.classId,
          studentId: sampleStudent.id,
          examType: 'monthly',
          examDate: '2026-12-20',
          examStatus: 'published',
          quranAdayegi: 40,
          quranRawanee: 25,
          quranLehja: 15,
          quranObtained: 80,
          quranMax: 100,
          deeniyaatObtained: 75,
          deeniyaatMax: 100,
          attendanceObtained: 85,
          attendanceMax: 100,
          grandObtained: 240,
          grandMax: 300,
          percentage: 80,
          updatedAt: '2026-12-20T00:00:00Z',
        },
      ],
      feePayments: [
        {
          id: 'fp-1',
          feeAccountId: 'fa-1',
          sessionId: sampleStudent.sessionId,
          studentId: sampleStudent.id,
          amount: 200,
          paymentDate: '2026-12-20',
          paymentMethod: 'cash',
          receiptNumber: 'RCP-1',
          entryType: 'payment',
          createdAt: '2026-12-20T00:00:00Z',
        },
      ],
      attendanceRecords: [
        {
          id: 'att-1',
          attendancePeriodId: 'ap-1',
          sessionId: sampleStudent.sessionId || baseDb.sessions[0].id,
          studentId: sampleStudent.id,
          presentDays: 20,
          updatedAt: '2026-12-20T00:00:00Z',
        },
      ],
      classHistory: [
        {
          id: 'hist-1',
          studentId: sampleStudent.id,
          fromClassId: baseDb.classes[0].id,
          fromClassName: baseDb.classes[0].name,
          toClassId: sampleStudent.classId,
          toClassName: baseDb.classes[0].name,
          sessionId: sampleStudent.sessionId,
          sessionName: baseDb.sessions[0].name,
          previousRollNumber: '1',
          newRollNumber: '1',
          transferDate: '2026-12-01',
          transferType: 'promoted',
          reason: 'Annual Promotion',
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    };

    const html = renderToStaticMarkup(
      <LanguageProvider initialLocale="en">
        <DeleteStudentModal open={true} onClose={() => {}} student={sampleStudent} />
      </LanguageProvider>
    );

    expect(html).toContain('Delete / Archive Student');
    expect(html).toContain('Bilal Ahmad');
    expect(html).toContain('<strong>1</strong> exam result(s)');
    expect(html).toContain('<strong>1</strong> fee payment(s)');
    expect(html).toContain('<strong>1</strong> attendance');
    expect(html).toContain('<strong>1</strong> class transfer(s)');
    expect(html).toContain('Archive Student');
    expect(html).toContain('Delete Permanently');
  });
});
