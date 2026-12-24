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
});
