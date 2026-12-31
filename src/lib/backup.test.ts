import { describe, expect, it } from 'vitest';
import { buildBackupBundle, validateBackupJson } from './backup';
import { createInitialDatabase } from './seedData';

describe('Backup & Restore Validation (V2)', () => {
  it('builds a versioned bundle with manifest checksum and embedded student photos', () => {
    const db = createInitialDatabase();
    db.students.push({
      id: 'st-test-1',
      studentCode: 'ASWJ-2026-0001',
      rollNumber: '1',
      fullName: 'Test Student',
      fatherName: 'Test Father',
      classId: db.classes[0].id,
      sessionId: db.sessions[0].id,
      admissionDate: '2026-09-01',
      quranProgress: 'Qaida',
      status: 'active',
      photoDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    });

    const bundle = buildBackupBundle(db, '2026-12-24T10:00:00Z');
    expect(bundle.manifest.format).toBe('ASWJ_MAKTAB_BACKUP_V2');
    expect(bundle.manifest.counts.students).toBe(1);
    expect(bundle.manifest.counts.photos).toBe(1);
    expect(bundle.photoManifest.length).toBe(1);
    // Deduplication check: photo base64 is stored ONCE in photoManifest, NOT duplicated on data.students[0]
    expect(bundle.data.students[0].photoDataUrl).toBeNull();

    const validated = validateBackupJson(JSON.stringify(bundle));
    expect(validated.ok).toBe(true);
    expect(validated.bundle?.checksumValid).toBe(true);
    expect(validated.bundle?.counts.photos).toBe(1);
    expect(validated.bundle?.data.students[0].photoDataUrl).toContain('data:image/png;base64,');
  });

  it('rejects tampered backup files with invalid checksum', () => {
    const db = createInitialDatabase();
    const bundle = buildBackupBundle(db);
    bundle.data.settings.organizationName = 'Tampered Name';

    const validated = validateBackupJson(JSON.stringify(bundle));
    expect(validated.ok).toBe(false);
    expect(validated.error).toContain('checksum mismatch');
  });

  it('rejects malformed JSON and missing required tables', () => {
    expect(validateBackupJson('not json').ok).toBe(false);
    expect(validateBackupJson(JSON.stringify({ settings: {} })).ok).toBe(false);
  });

  it('accepts valid legacy V1 backup format with warning', () => {
    const db = createInitialDatabase();
    const legacy = { format: 'ASWJ_MAKTAB_BACKUP_V1', exportedAt: '2026-12-01T00:00:00Z', data: db };
    const validated = validateBackupJson(JSON.stringify(legacy));
    expect(validated.ok).toBe(true);
    expect(validated.bundle?.checksumValid).toBeNull();
    expect(validated.warnings.length).toBeGreaterThan(0);
  });

  it('round-trips all 006 fee mode fields and covered dates with valid checksum', () => {
    const db = createInitialDatabase();
    db.students.push({
      id: 'st-006',
      studentCode: 'ASWJ-2026-0006',
      rollNumber: '6',
      fullName: 'Ikhlas Riyaz',
      fatherName: 'Riyaz Ahmad',
      classId: db.classes[0].id,
      sessionId: db.sessions[0].id,
      admissionDate: '2026-09-01',
      quranProgress: 'Nazra',
      status: 'active',
      feePaymentMode: 'auto',
      monthlyFeeAmount: 200,
      autoStartMonth: '2026-12',
      autoDeductDay: 1,
      feePendingFromDate: null,
      feePendingTillDate: null,
      legacyArrearsAmount: 0,
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    });
    db.feePayments.push({
      id: 'fp-006',
      feeAccountId: 'fa-006',
      sessionId: db.sessions[0].id,
      studentId: 'st-006',
      receiptNumber: 'AUTO-202612-ASWJ-2026-0006',
      amount: 200,
      paymentDate: '2026-12-01',
      paymentMethod: 'other',
      entryType: 'payment',
      entrySource: 'auto_deduct',
      feeMonth: '2026-12',
      coveredFromDate: '2026-12-01',
      coveredTillDate: '2026-12-31',
      createdAt: '2026-12-01T00:00:00Z',
    });

    const bundle = buildBackupBundle(db, '2026-12-24T12:00:00Z', {
      scope: 'single_maktab',
      maktabId: 'maktab-lone-masjid',
    });
    const validated = validateBackupJson(JSON.stringify(bundle));
    expect(validated.ok).toBe(true);
    expect(validated.bundle?.checksumValid).toBe(true);
    expect(validated.bundle?.data.students[0].feePaymentMode).toBe('auto');
    expect(validated.bundle?.data.students[0].autoStartMonth).toBe('2026-12');
    expect(validated.bundle?.data.feePayments[0].entrySource).toBe('auto_deduct');
    expect(validated.bundle?.data.feePayments[0].coveredFromDate).toBe('2026-12-01');
  });

  it('round-trips custom examFieldTemplate group headers, decimal fields, and examResults cleanly', () => {
    const db = createInitialDatabase();
    db.examFieldTemplate = {
      firstAssessmentLabel: 'First Assessment (Oral)',
      firstAssessmentTotalLabel: 'Oral Subtotal',
      secondAssessmentLabel: 'Second Assessment (Deeniyat)',
      quranFields: [
        { id: 'qf-adayegi', key: 'adayigi', group: 'quran', label: 'Adayigi', maxMarks: 50, order: 0 },
        { id: 'qf-rawanee', key: 'rawani', group: 'quran', label: 'Rawani', maxMarks: 32.5, order: 1 },
        { id: 'qf-lehja', key: 'tajweed_qawaid', group: 'quran', label: 'Tajweed & Qawaid', maxMarks: 17.5, order: 2 },
      ],
      deeniyaatFields: [
        { id: 'df-deeniyaat', key: 'deeniyat', group: 'deeniyaat', label: 'Deeniyat', maxMarks: 100, order: 0 },
      ],
      attendanceLabel: 'Hazri',
      attendanceMaxMarks: 100,
      updatedAt: '2026-12-30T10:00:00Z',
    };

    const bundle = buildBackupBundle(db, '2026-12-30T10:00:00Z');
    const validated = validateBackupJson(JSON.stringify(bundle));
    expect(validated.ok).toBe(true);
    expect(validated.bundle?.checksumValid).toBe(true);
    expect(validated.bundle?.data.examFieldTemplate?.firstAssessmentLabel).toBe('First Assessment (Oral)');
    expect(validated.bundle?.data.examFieldTemplate?.firstAssessmentTotalLabel).toBe('Oral Subtotal');
    expect(validated.bundle?.data.examFieldTemplate?.secondAssessmentLabel).toBe('Second Assessment (Deeniyat)');
    expect(validated.bundle?.data.examFieldTemplate?.quranFields[1].maxMarks).toBe(32.5);
    expect(validated.bundle?.data.examFieldTemplate?.attendanceLabel).toBe('Hazri');
  });

  it('preserves monthly, semester/six_month, and annual/yearly exam results cleanly in backup round-trips', () => {
    const db = createInitialDatabase();
    const session = db.sessions[0];
    db.examResults = [
      {
        id: 'er-b-1',
        sessionId: session.id,
        classId: db.classes[0].id,
        studentId: 'st-b-1',
        examType: 'semester',
        examDate: '2026-12-20',
        examStatus: 'published',
        quranAdayegi: 40,
        quranRawanee: 25,
        quranLehja: 15,
        quranObtained: 80,
        quranMax: 100,
        deeniyaatObtained: 85,
        deeniyaatMax: 100,
        attendanceObtained: 90,
        attendanceMax: 100,
        grandObtained: 255,
        grandMax: 300,
        percentage: 85,
        updatedAt: '2026-12-20T00:00:00Z',
      },
      {
        id: 'er-b-2',
        sessionId: session.id,
        classId: db.classes[0].id,
        studentId: 'st-b-1',
        examType: 'annual',
        examDate: '2026-12-30',
        examStatus: 'published',
        quranAdayegi: 45,
        quranRawanee: 28,
        quranLehja: 18,
        quranObtained: 91,
        quranMax: 100,
        deeniyaatObtained: 92,
        deeniyaatMax: 100,
        attendanceObtained: 95,
        attendanceMax: 100,
        grandObtained: 278,
        grandMax: 300,
        percentage: 92.67,
        updatedAt: '2026-12-30T00:00:00Z',
      },
    ];

    const bundle = buildBackupBundle(db, '2026-12-30T12:00:00Z');
    const validated = validateBackupJson(JSON.stringify(bundle));
    expect(validated.ok).toBe(true);
    expect(validated.bundle?.checksumValid).toBe(true);
    expect(validated.bundle?.counts.examResults).toBe(2);
    expect(validated.bundle?.data.examResults?.map((e) => e.examType)).toEqual(['semester', 'annual']);
  });

  it('preserves decimal attendance values (28.5 present, 28.5 manual working days, 1.5 absent) across backup round-trips', () => {
    const db = createInitialDatabase();
    const session = db.sessions[0];
    db.attendancePeriods.push({
      id: 'ap-dec-1',
      sessionId: session.id,
      label: 'Nov 2026',
      year: 2026,
      month: 11,
      calendarDays: 30,
      weeklyOffDays: [0],
      weeklyOffCount: 5,
      holidayCount: 0,
      calculatedWorkingDays: 25,
      manualWorkingDays: 28.5,
      displayOrder: 1,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    });
    db.attendanceRecords.push({
      id: 'ar-dec-1',
      sessionId: session.id,
      attendancePeriodId: 'ap-dec-1',
      studentId: 'st-dec-1',
      presentDays: 28.5,
      updatedAt: '2026-11-30T00:00:00Z',
    });
    db.examResults = [
      {
        id: 'er-dec-backup',
        sessionId: session.id,
        classId: db.classes[0].id,
        studentId: 'st-dec-1',
        examType: 'monthly',
        examDate: '2026-11-30',
        examStatus: 'published',
        quranAdayegi: 45,
        quranRawanee: 27,
        quranLehja: 18,
        quranObtained: 90,
        quranMax: 100,
        deeniyaatObtained: 85,
        deeniyaatMax: 100,
        attendanceObtained: 95,
        attendanceMax: 100,
        attendancePresentDays: 28.5,
        attendanceWorkingDays: 30,
        attendanceSundaysCount: 5,
        attendanceMonths: [{ monthKey: '2026-11', workingDays: 30, presentDays: 28.5 }],
        grandObtained: 270,
        grandMax: 300,
        percentage: 90,
        updatedAt: '2026-11-30T00:00:00Z',
      },
    ];

    const bundle = buildBackupBundle(db, '2026-12-30T12:00:00Z');
    const validated = validateBackupJson(JSON.stringify(bundle));
    expect(validated.ok).toBe(true);
    expect(validated.bundle?.checksumValid).toBe(true);
    const restoredPeriod = validated.bundle?.data.attendancePeriods.find((p) => p.id === 'ap-dec-1');
    const restoredRecord = validated.bundle?.data.attendanceRecords.find((r) => r.id === 'ar-dec-1');
    const restoredExam = validated.bundle?.data.examResults?.find((e) => e.id === 'er-dec-backup');
    expect(restoredPeriod?.manualWorkingDays).toBe(28.5);
    expect(restoredRecord?.presentDays).toBe(28.5);
    expect(restoredExam?.attendancePresentDays).toBe(28.5);
    expect(restoredExam?.attendanceMonths?.[0].presentDays).toBe(28.5);
  });
});
