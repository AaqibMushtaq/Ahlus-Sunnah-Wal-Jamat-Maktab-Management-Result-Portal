import type { AttendancePeriod, Maktab, PortalDatabase } from '@/types/database';
import { calculateMonthWorkingDays, MONTH_NAMES } from '@/lib/calculations';
import { generateId } from '@/lib/utils';

export const UMBRELLA_NAME = 'Ihya-ul-Makatib Khrew';
export const UMBRELLA_SLUG = 'ihya-ul-makatib-khrew';

export const DEFAULT_KHREW_MAKTABS: Maktab[] = [
  {
    id: 'maktab-lone-masjid',
    name: 'Ahlus Sunnat Wal Jamat Lone Masjid',
    slug: 'lone-masjid',
    area: 'Khrew',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  },
  {
    id: 'maktab-sabir-shah',
    name: 'Ahlus Sunnat Wal Jamat Sabir Shah Masjid',
    slug: 'sabir-shah-masjid',
    area: 'Khrew',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  },
  {
    id: 'maktab-bilal-ra',
    name: 'Maktab e Bilal (RA)',
    slug: 'maktab-e-bilal-ra',
    area: 'Khrew',
    status: 'active',
    createdAt: '2026-09-01T00:00:00Z',
    updatedAt: '2026-09-01T00:00:00Z',
  },
];

export function buildAttendancePeriod(
  sessionId: string,
  year: number,
  month: number,
  weeklyOffDays: number[],
  displayOrder: number,
  customLabel?: string
): AttendancePeriod {
  const calc = calculateMonthWorkingDays(year, month, weeklyOffDays, [], null);
  const now = new Date().toISOString();
  return {
    id: generateId(),
    sessionId,
    label: customLabel || `${MONTH_NAMES[month - 1]} ${year}`,
    year,
    month,
    calendarDays: calc.calendarDays,
    weeklyOffDays: [...weeklyOffDays],
    weeklyOffCount: calc.weeklyOffCount,
    holidayCount: calc.holidayCount,
    calculatedWorkingDays: calc.calculatedWorkingDays,
    manualWorkingDays: null,
    displayOrder,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Clean production initial state: NO fake hardcoded students, marks, or fees.
 * Contains only institutional settings, 1 active session, 3 starter classes, and 4 default attendance months.
 */
export function createInitialDatabase(): PortalDatabase {
  const now = new Date().toISOString();
  const sessionId = 'session-2026-t1';
  const weeklyOff = [0]; // Sunday default (configurable)

  return {
    maktabs: DEFAULT_KHREW_MAKTABS,
    pendingRequests: [],
    settings: {
      id: 'settings-default',
      organizationName: DEFAULT_KHREW_MAKTABS[0].name,
      appName: `${UMBRELLA_NAME} — Maktab Management & Result Portal`,
      logoUrl: null,
      address: '',
      contactPhone: '',
      contactEmail: '',
      timezone: 'Asia/Kolkata',
      defaultExamMaxMarks: 200,
      defaultAttendanceMaxMarks: 100,
      defaultPassingPercentage: 33,
      defaultWeeklyOffDays: weeklyOff,
      rankingTieStrategy: 'competition',
      rankingBasis: 'grand_total',
      gradeBoundaries: [
        { grade: 'A+', minPercentage: 90, remarks: 'Outstanding' },
        { grade: 'A', minPercentage: 80, remarks: 'Excellent' },
        { grade: 'B+', minPercentage: 70, remarks: 'Very Good' },
        { grade: 'B', minPercentage: 60, remarks: 'Good' },
        { grade: 'C', minPercentage: 50, remarks: 'Satisfactory' },
        { grade: 'D', minPercentage: 33, remarks: 'Pass' },
        { grade: 'F', minPercentage: 0, remarks: 'Needs Improvement' },
      ],
      lastBackupAt: null,
      updatedAt: now,
    },
    sessions: [
      {
        id: sessionId,
        name: '2026-2027 Term 1',
        startDate: '2026-09-01',
        endDate: '2026-12-31',
        examStartDate: '2026-12-15',
        examEndDate: '2026-12-28',
        attendanceStartDate: '2026-09-01',
        attendanceEndDate: '2026-12-31',
        examMaxMarks: 200,
        attendanceMaxMarks: 100,
        passingPercentage: 33,
        defaultAnnualFee: 1500,
        status: 'active',
        isCurrent: true,
        resultsPublished: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    classes: [
      {
        id: 'class-qaida',
        name: 'Class 1 - Qaida',
        code: 'CLS-1',
        description: 'Foundation Arabic alphabet, Makharij & Noorani Qaida',
        defaultFee: 1200,
        displayOrder: 1,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'class-nazra',
        name: 'Class 2 - Nazra',
        code: 'CLS-2',
        description: 'Fluent Quran recitation with Tajweed rules',
        defaultFee: 1500,
        displayOrder: 2,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'class-hifz',
        name: 'Class 3 - Hifz',
        code: 'CLS-3',
        description: 'Quran memorisation & revision with Tajweed',
        defaultFee: 1800,
        displayOrder: 3,
        isArchived: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    students: [],
    attendancePeriods: [
      buildAttendancePeriod(sessionId, 2026, 9, weeklyOff, 1, 'Month 1 - Sep 2026'),
      buildAttendancePeriod(sessionId, 2026, 10, weeklyOff, 2, 'Month 2 - Oct 2026'),
      buildAttendancePeriod(sessionId, 2026, 11, weeklyOff, 3, 'Month 3 - Nov 2026'),
      buildAttendancePeriod(sessionId, 2026, 12, weeklyOff, 4, 'Month 4 - Dec 2026'),
    ],
    holidays: [],
    attendanceRecords: [],
    examinationGroups: [
      {
        id: 'group-first',
        sessionId,
        classId: null,
        name: 'First Assessment',
        description: 'Oral, Fluency & Tajweed evaluation',
        configuredMaxMarks: 100,
        displayOrder: 1,
        createdAt: now,
      },
      {
        id: 'group-second',
        sessionId,
        classId: null,
        name: 'Second Assessment',
        description: 'Term written & comprehensive assessment',
        configuredMaxMarks: 100,
        displayOrder: 2,
        createdAt: now,
      },
    ],
    subjects: [],
    studentMarks: [],
    feeAccounts: [],
    feePayments: [],
    feeWaivers: [],
    examResults: [],
    classHistory: [],
    auditLogs: [],
  };
}
