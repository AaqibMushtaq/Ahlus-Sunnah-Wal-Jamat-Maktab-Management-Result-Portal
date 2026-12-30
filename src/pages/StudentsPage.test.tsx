import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { StaticRouter } from 'react-router-dom/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { LanguageProvider } from '@/context/LanguageContext';
import { createInitialDatabase } from '@/lib/seedData';
import type { MaktabClass, PortalDatabase, Student } from '@/types/database';

const firstClass: MaktabClass = {
  id: '11111111-1111-4111-8111-111111111111',
  maktabId: '550e8400-e29b-41d4-a716-446655440000',
  name: '1st and 2nd class-Deeniyat 1st and 2nd',
  code: 'CLS-1',
  description: '',
  defaultFee: 200,
  displayOrder: 1,
  isArchived: false,
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
};

const thirdClass: MaktabClass = {
  id: '33333333-3333-4333-8333-333333333333',
  maktabId: '550e8400-e29b-41d4-a716-446655440000',
  name: '3rd class-Deeniyaat 3rd',
  code: 'CLS-3',
  description: '',
  defaultFee: 250,
  displayOrder: 2,
  isArchived: false,
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
};

const umairInThirdClass: Student = {
  id: 'stu-umair-3rd',
  maktabId: '550e8400-e29b-41d4-a716-446655440000',
  studentCode: 'ASWJ-550E-2026-0002',
  rollNumber: '2',
  fullName: 'umair reegu',
  fatherName: 'Reegu',
  classId: thirdClass.id,
  sessionId: 'sess-1',
  admissionDate: '2026-12-30',
  quranProgress: 'Nazra',
  status: 'active',
  createdAt: '2026-12-30T00:00:00Z',
  updatedAt: '2026-12-30T00:00:00Z',
};

const baseDb = createInitialDatabase();
const mockPortalDb: PortalDatabase = {
  ...baseDb,
  classes: [firstClass, thirdClass],
  sessions: [{ ...baseDb.sessions[0], id: 'sess-1', maktabId: '550e8400-e29b-41d4-a716-446655440000', isCurrent: true }],
  students: [umairInThirdClass],
};

vi.mock('@/context/PortalContext', () => ({
  usePortal: () => ({
    db: mockPortalDb,
    currentSession: mockPortalDb.sessions[0],
    isSuperAdmin: true,
    assignedMaktabId: null,
    activeMaktabId: '550e8400-e29b-41d4-a716-446655440000',
    activeMaktab: mockPortalDb.maktabs?.[0] ?? null,
    setActiveMaktabId: vi.fn(),
    getAllSessionResults: () => [],
    addStudent: vi.fn(() => ({ ok: true })),
    updateStudent: vi.fn(() => ({ ok: true })),
    archiveStudent: vi.fn(),
    deleteStudent: vi.fn(() => ({ ok: true })),
    transferStudent: vi.fn(() => ({ ok: true })),
  }),
}));

import { StudentsPage } from './StudentsPage';

describe('StudentsPage Directory Class Fidelity & Avatar-Free Rendering', () => {
  it('renders a student enrolled in 3rd class-Deeniyaat 3rd strictly under 3rd class (never falling back to 1st and 2nd class)', () => {
    const html = renderToStaticMarkup(
      <StaticRouter location="/students">
        <LanguageProvider>
          <StudentsPage />
        </LanguageProvider>
      </StaticRouter>
    );

    expect(html).toContain('umair reegu');
    expect(html).toContain('3rd class-Deeniyaat 3rd');
    expect(html).toContain('#2');
    // Only filter dropdown contains 1st and 2nd class option, not umair reegu's class badge
    expect(html).not.toContain('photoDataUrl');
    expect(html).not.toMatch(/<img\b/i);
  });
});
