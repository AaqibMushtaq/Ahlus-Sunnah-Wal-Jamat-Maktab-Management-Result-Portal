import type { PortalDatabase } from '@/types/database';

export interface BackupPhotoEntry {
  studentId: string;
  studentCode: string;
  mimeType: string;
  sizeEstimateBytes: number;
  dataUrl: string;
}

export interface BackupManifest {
  format: 'ASWJ_MAKTAB_BACKUP_V2';
  version: '2.0';
  scope?: 'single_maktab' | 'all_maktabs';
  maktabId?: string | null;
  exportedAt: string;
  organization: string;
  counts: {
    sessions: number;
    classes: number;
    students: number;
    photos: number;
    attendancePeriods: number;
    holidays: number;
    attendanceRecords: number;
    examinationGroups: number;
    subjects: number;
    studentMarks: number;
    feeAccounts: number;
    feePayments: number;
    feeWaivers: number;
    auditLogs: number;
    classSyllabi?: number;
    exams?: number;
    examResults?: number;
    classHistory?: number;
    expenses?: number;
  };
  checksum: string;
}

export interface BackupBundle {
  manifest: BackupManifest;
  photoManifest: BackupPhotoEntry[];
  data: PortalDatabase;
}

export interface BackupValidationResult {
  ok: boolean;
  error?: string;
  warnings: string[];
  bundle?: {
    version: string;
    exportedAt: string;
    counts: BackupManifest['counts'];
    checksumValid: boolean | null;
    data: PortalDatabase;
  };
}

/**
 * Deterministic lightweight FNV-1a hex digest so checksum verification works
 * synchronously in both browser and Node/Vitest environments without external deps.
 */
export function computeDataChecksum(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}-${input.length}`;
}

function inferMimeType(dataUrl: string): string {
  const match = dataUrl.match(/^data:([^;]+);base64,/i);
  return match ? match[1] : 'application/octet-stream';
}

function estimateBase64Bytes(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return 0;
  const b64Len = dataUrl.length - idx - 1;
  return Math.max(0, Math.floor((b64Len * 3) / 4));
}

export function buildBackupBundle(
  db: PortalDatabase,
  exportedAt = new Date().toISOString(),
  options: { scope?: 'single_maktab' | 'all_maktabs'; maktabId?: string | null } = {}
): BackupBundle {
  const photoManifest: BackupPhotoEntry[] = db.students
    .filter((s) => Boolean(s.photoDataUrl && s.photoDataUrl.startsWith('data:image/')))
    .map((s) => ({
      studentId: s.id,
      studentCode: s.studentCode,
      mimeType: inferMimeType(s.photoDataUrl!),
      sizeEstimateBytes: estimateBase64Bytes(s.photoDataUrl!),
      dataUrl: s.photoDataUrl!,
    }));

  // Deduplicate: keep embedded base64 image data ONLY in photoManifest, not repeated on each student row.
  const deduplicatedData: PortalDatabase = {
    ...db,
    students: db.students.map((s) =>
      s.photoDataUrl && s.photoDataUrl.startsWith('data:image/')
        ? { ...s, photoDataUrl: null }
        : s
    ),
  };

  const serializedData = JSON.stringify(deduplicatedData);
  const checksum = computeDataChecksum(serializedData);

  const manifest: BackupManifest = {
    format: 'ASWJ_MAKTAB_BACKUP_V2',
    version: '2.0',
    scope: options.scope ?? 'all_maktabs',
    maktabId: options.maktabId ?? null,
    exportedAt,
    organization: db.settings.organizationName,
    counts: {
      sessions: deduplicatedData.sessions.length,
      classes: deduplicatedData.classes.length,
      students: deduplicatedData.students.length,
      photos: photoManifest.length,
      attendancePeriods: deduplicatedData.attendancePeriods.length,
      holidays: deduplicatedData.holidays.length,
      attendanceRecords: deduplicatedData.attendanceRecords.length,
      examinationGroups: deduplicatedData.examinationGroups.length,
      subjects: deduplicatedData.subjects.length,
      studentMarks: deduplicatedData.studentMarks.length,
      feeAccounts: deduplicatedData.feeAccounts.length,
      feePayments: deduplicatedData.feePayments.length,
      feeWaivers: deduplicatedData.feeWaivers.length,
      examResults: (deduplicatedData.examResults ?? []).length,
      classHistory: (deduplicatedData.classHistory ?? []).length,
      auditLogs: deduplicatedData.auditLogs.length,
    },
    checksum,
  };

  return { manifest, photoManifest, data: deduplicatedData };
}

export function validateBackupJson(jsonText: string): BackupValidationResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.', warnings };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Backup file root must be a JSON object.', warnings };
  }

  const obj = parsed as Record<string, unknown>;
  const candidate = (obj.data ?? obj) as Partial<PortalDatabase>;

  const requiredArrays: (keyof PortalDatabase)[] = [
    'sessions',
    'classes',
    'students',
    'attendancePeriods',
    'holidays',
    'attendanceRecords',
    'examinationGroups',
    'subjects',
    'studentMarks',
    'feeAccounts',
    'feePayments',
    'feeWaivers',
    'auditLogs',
  ];

  if (!candidate.settings || typeof candidate.settings !== 'object') {
    return { ok: false, error: 'Missing required "settings" section in backup.', warnings };
  }

  for (const key of requiredArrays) {
    if (!Array.isArray(candidate[key])) {
      return { ok: false, error: `Missing or invalid collection "${key}" in backup.`, warnings };
    }
  }

  const data = candidate as PortalDatabase;

  // Verify checksum BEFORE re-attaching photoDataUrl from photoManifest
  let checksumValid: boolean | null = null;
  let version = '1.0 (legacy)';
  let exportedAt = new Date().toISOString();

  if (obj.manifest && typeof obj.manifest === 'object') {
    const manifest = obj.manifest as BackupManifest;
    version = manifest.version || '2.0';
    exportedAt = manifest.exportedAt || exportedAt;
    if (manifest.checksum) {
      const actual = computeDataChecksum(JSON.stringify(obj.data));
      checksumValid = actual === manifest.checksum;
      if (!checksumValid) {
        return {
          ok: false,
          error: 'Backup checksum mismatch: file may be corrupted or modified after export.',
          warnings,
        };
      }
    }
  } else {
    warnings.push('Legacy backup format (no manifest checksum). Verified required table schemas.');
  }

  // Restore photo links from photoManifest if any student entry is missing photoDataUrl
  if (Array.isArray(obj.photoManifest)) {
    const photoMap = new Map(
      (obj.photoManifest as BackupPhotoEntry[])
        .filter((p) => p && typeof p.studentId === 'string' && typeof p.dataUrl === 'string')
        .map((p) => [p.studentId, p.dataUrl])
    );
    data.students = data.students.map((s) =>
      !s.photoDataUrl && photoMap.has(s.id) ? { ...s, photoDataUrl: photoMap.get(s.id) } : s
    );
  }

  // Detect duplicate IDs in critical tables
  const studentCodes = new Set<string>();
  const duplicateCodes: string[] = [];
  for (const s of data.students) {
    if (studentCodes.has(s.studentCode)) duplicateCodes.push(s.studentCode);
    studentCodes.add(s.studentCode);
  }
  if (duplicateCodes.length > 0) {
    warnings.push(`Duplicate student codes detected: ${duplicateCodes.slice(0, 5).join(', ')}`);
  }

  const photos = data.students.filter((s) => Boolean(s.photoDataUrl)).length;

  return {
    ok: true,
    warnings,
    bundle: {
      version,
      exportedAt,
      checksumValid,
      counts: {
        sessions: data.sessions.length,
        classes: data.classes.length,
        students: data.students.length,
        photos,
        attendancePeriods: data.attendancePeriods.length,
        holidays: data.holidays.length,
        attendanceRecords: data.attendanceRecords.length,
        examinationGroups: data.examinationGroups.length,
        subjects: data.subjects.length,
        studentMarks: data.studentMarks.length,
        feeAccounts: data.feeAccounts.length,
        feePayments: data.feePayments.length,
        feeWaivers: data.feeWaivers.length,
        examResults: (data.examResults ?? []).length,
        classHistory: (data.classHistory ?? []).length,
        auditLogs: data.auditLogs.length,
      },
      data,
    },
  };
}
