import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULT_KHREW_MAKTABS } from '@/lib/seedData';
import {
  buildSavedExamResultFromQuickEntry,
  computeQuickExamTotals,
  getBatchExamEligibleStudents,
  mergeExamResultRecords,
  splitQuranMarksIntoBuckets,
  validateAndBuildBatchExamRecords,
  validateHundredScaleMark,
} from '@/lib/examEntry';
import { calculateCombinedExamsSummary } from '@/lib/maktabModel';
import { liveSync } from '@/lib/liveSync';
import type { AcademicSession, Student } from '@/types/database';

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
  sessionId: 'sess-lone',
  admissionDate: '2026-09-01',
  quranProgress: 'Para 4',
  status: 'active',
  createdAt: '2026-09-01T00:00:00Z',
  updatedAt: '2026-09-01T00:00:00Z',
  ...overrides,
});

describe('examEntry 0-100 validation and /300 computation', () => {
  it('validates 0-100 scale and rejects empty, negative, >100, or NaN', () => {
    expect(validateHundredScaleMark('88.5', 'Quran')).toEqual({ ok: true, value: 88.5 });
    expect(validateHundredScaleMark('', 'Quran').ok).toBe(false);
    expect(validateHundredScaleMark('-1', 'Quran').ok).toBe(false);
    expect(validateHundredScaleMark('100.01', 'Deeniyaat').ok).toBe(false);
    expect(validateHundredScaleMark('abc', 'Attendance').ok).toBe(false);
  });

  it('computes Total / 300 and percentage cleanly', () => {
    const res = computeQuickExamTotals({ quran: '85', deeniyaat: '90', attendance: '95' });
    expect(res.ok).toBe(true);
    expect(res.quranObtained).toBe(85);
    expect(res.deeniyaatObtained).toBe(90);
    expect(res.attendanceObtained).toBe(95);
    expect(res.grandObtained).toBe(270);
    expect(res.grandMax).toBe(300);
    expect(res.percentage).toBe(90);

    const invalid = computeQuickExamTotals({ quran: '105', deeniyaat: '90', attendance: '80' });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors[0]).toContain('between 0 and 100');

    // Supports customized group totals > 100 cleanly while keeping legacy buckets 005-safe
    const customTpl = {
      firstAssessmentLabel: 'Oral Evaluation',
      firstAssessmentTotalLabel: 'Oral Total',
      secondAssessmentLabel: 'Written Exam',
      quranFields: [
        { id: 'qf-adayegi', key: 'adayigi', group: 'quran' as const, label: 'Adayigi', maxMarks: 70, order: 0 },
        { id: 'qf-rawanee', key: 'rawani', group: 'quran' as const, label: 'Rawani', maxMarks: 50, order: 1 },
      ],
      deeniyaatFields: [
        { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat' as const, label: 'Deeniyat', maxMarks: 150, order: 0 },
      ],
      attendanceLabel: 'Hazri',
      attendanceMaxMarks: 50,
      updatedAt: '2026-12-30T00:00:00Z',
    };
    const customCalc = computeQuickExamTotals(
      { quran: '110', deeniyaat: '140', attendance: '45' },
      customTpl
    );
    expect(customCalc.ok).toBe(true);
    expect(customCalc.grandObtained).toBe(295);
    expect(customCalc.grandMax).toBe(320);

    const builtCustom = buildSavedExamResultFromQuickEntry({
      student: makeStudent(),
      examType: 'yearly',
      quranObtained: customCalc.quranObtained,
      deeniyaatObtained: customCalc.deeniyaatObtained,
      attendanceObtained: customCalc.attendanceObtained,
      template: customTpl,
    });
    expect(builtCustom.quranMax).toBe(120);
    expect(builtCustom.deeniyaatMax).toBe(150);
    expect(builtCustom.attendanceMax).toBe(50);
    expect(builtCustom.grandMax).toBe(320);
    expect(builtCustom.quranAdayegi).toBeLessThanOrEqual(50);
    expect(builtCustom.quranRawanee).toBeLessThanOrEqual(30);
    expect(builtCustom.quranLehja).toBeLessThanOrEqual(20);
    expect(builtCustom.fieldSchemaSnapshot?.firstAssessmentLabel).toBe('Oral Evaluation');
  });

  it('splits aggregate 0..100 Quran mark into Postgres 005 CHECK-safe buckets', () => {
    for (const q of [0, 33.33, 67.89, 85, 100]) {
      const b = splitQuranMarksIntoBuckets(q);
      expect(b.quranAdayegi).toBeGreaterThanOrEqual(0);
      expect(b.quranAdayegi).toBeLessThanOrEqual(50);
      expect(b.quranRawanee).toBeGreaterThanOrEqual(0);
      expect(b.quranRawanee).toBeLessThanOrEqual(30);
      expect(b.quranLehja).toBeGreaterThanOrEqual(0);
      expect(b.quranLehja).toBeLessThanOrEqual(20);
      expect(Math.round((b.quranAdayegi + b.quranRawanee + b.quranLehja) * 100) / 100).toBe(q);
    }
  });
});

describe('examEntry single & batch workflows, archive & Maktab filtering', () => {
  it('excludes archived/transferred students and enforces maktab_admin Maktab lock', () => {
    const sessions = [
      makeSession('sess-lone', 'maktab-lone-masjid', true),
      makeSession('sess-bilal', 'maktab-bilal-ra', true),
    ];
    const students = [
      makeStudent({ id: 's1', rollNumber: '2', maktabId: 'maktab-lone-masjid', sessionId: 'sess-lone' }),
      makeStudent({ id: 's2', rollNumber: '1', maktabId: 'maktab-bilal-ra', sessionId: 'sess-bilal', fullName: 'Bilal Active' }),
      makeStudent({ id: 's3', rollNumber: '3', maktabId: 'maktab-bilal-ra', sessionId: 'sess-bilal', status: 'archived', fullName: 'Archived' }),
      makeStudent({ id: 's4', rollNumber: '4', maktabId: 'maktab-bilal-ra', sessionId: 'sess-bilal', isArchived: true, fullName: 'Flagged Archive' }),
    ];

    // maktab_admin assigned to Bilal only sees Bilal active students, even if 'all' is requested
    const adminList = getBatchExamEligibleStudents({
      students,
      maktabs: DEFAULT_KHREW_MAKTABS,
      sessions,
      currentSessionId: 'sess-bilal',
      isSuperAdmin: false,
      activeMaktabId: 'maktab-bilal-ra',
      assignedMaktabId: 'maktab-bilal-ra',
      selectedMaktabFilter: 'all',
      selectedClassId: 'class-nazra',
    });
    expect(adminList.map((s) => s.id)).toEqual(['s2']);

    // super_admin in All Maktabs sees active students from both Maktabs sorted naturally
    const superList = getBatchExamEligibleStudents({
      students,
      maktabs: DEFAULT_KHREW_MAKTABS,
      sessions,
      currentSessionId: 'sess-lone',
      isSuperAdmin: true,
      activeMaktabId: null,
      assignedMaktabId: null,
      selectedMaktabFilter: 'all',
      selectedClassId: 'class-nazra',
    });
    expect(superList.map((s) => s.id)).toEqual(['s2', 's1']);
  });

  it('validates partial/invalid batch rows and merges updates cleanly into state', () => {
    const s1 = makeStudent({ id: 's1', rollNumber: '1', fullName: 'Student One' });
    const s2 = makeStudent({ id: 's2', rollNumber: '2', fullName: 'Student Two' });
    const s3 = makeStudent({ id: 's3', rollNumber: '3', fullName: 'Untouched Student' });

    const invalidBatch = validateAndBuildBatchExamRecords({
      drafts: {
        s1: { studentId: 's1', quran: '90', deeniyaat: '80', attendance: '85' },
        s2: { studentId: 's2', quran: '120', deeniyaat: '70', attendance: '' },
        s3: { studentId: 's3', quran: '', deeniyaat: '', attendance: '' },
      },
      students: [s1, s2, s3],
      existingExams: [],
      examType: 'monthly',
    });
    expect(invalidBatch.ok).toBe(false);
    expect(invalidBatch.rowErrors.s2).toBeDefined();
    expect(invalidBatch.records).toHaveLength(1);

    const validBatch = validateAndBuildBatchExamRecords({
      drafts: {
        s1: { studentId: 's1', quran: '90', deeniyaat: '80', attendance: '85' },
        s2: { studentId: 's2', quran: '75', deeniyaat: '70', attendance: '90' },
        s3: { studentId: 's3', quran: '', deeniyaat: '', attendance: '' },
      },
      students: [s1, s2, s3],
      existingExams: [],
      examType: 'monthly',
    });
    expect(validBatch.ok).toBe(true);
    expect(validBatch.records).toHaveLength(2);
    expect(validBatch.records[0].grandObtained).toBe(255);
    expect(validBatch.records[1].grandObtained).toBe(235);

    // Updating existing student Monthly slot via quick entry replaces cleanly and updates Exams Recorded
    const sixMonthRec = buildSavedExamResultFromQuickEntry({
      student: s1,
      examType: 'six_month',
      quranObtained: 95,
      deeniyaatObtained: 92,
      attendanceObtained: 98,
    });
    const merged = mergeExamResultRecords(validBatch.records, [sixMonthRec], true);
    const s1Exams = merged.filter((r) => r.studentId === 's1');
    expect(calculateCombinedExamsSummary(s1Exams).recordedCount).toBe(2);
  });

  it('persists batch exam results to Supabase Live Mode and logs audit_logs with valid Maktab UUID', async () => {
    const auditPayloads: Record<string, unknown>[] = [];
    const examUpserts: Record<string, unknown>[] = [];
    const resultUpserts: Record<string, unknown>[] = [];
    const maktabUuid = '550e8400-e29b-41d4-a716-446655440000';
    const examUuid = '660e8400-e29b-41d4-a716-446655440001';

    const from = vi.fn((table: string) => {
      if (table === 'exams') {
        return {
          upsert: vi.fn((payload: Record<string, unknown>) => {
            examUpserts.push(payload);
            return {
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: { id: examUuid }, error: null })),
              })),
            };
          }),
        };
      }
      if (table === 'exam_results') {
        return {
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            resultUpserts.push(payload);
            return { error: null };
          }),
        };
      }
      if (table === 'audit_logs') {
        return {
          insert: vi.fn(async (payload: Record<string, unknown>) => {
            auditPayloads.push(payload);
            return { error: null };
          }),
        };
      }
      if (table === 'v_class_merit_rankings') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(async () => ({ data: [], error: null })),
          })),
        };
      }
      return { upsert: vi.fn(async () => ({ error: null })) };
    });

    const client = { from } as unknown as SupabaseClient;
    const student = makeStudent({ id: '770e8400-e29b-41d4-a716-446655440010', maktabId: maktabUuid });
    const record = buildSavedExamResultFromQuickEntry({
      student,
      examType: 'yearly',
      quranObtained: 88,
      deeniyaatObtained: 91,
      attendanceObtained: 96,
    });

    const syncRes = await liveSync.batchUpsertSavedExamResults(
      [{ record, maktabId: maktabUuid }],
      maktabUuid,
      client
    );
    expect(syncRes.ok).toBe(true);
    expect(syncRes.data?.savedCount).toBe(1);
    expect(syncRes.auditWarning).toBeUndefined();
    expect(examUpserts).toHaveLength(1);
    expect(resultUpserts).toHaveLength(1);
    expect(auditPayloads[0].action).toBe('BATCH_UPSERT_EXAM_RESULTS');
    expect(auditPayloads[0].maktab_id).toBe(maktabUuid);
  });
});
