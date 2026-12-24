import { getSupabaseClient } from '@/lib/supabase';
import type { PortalDatabase, Student } from '@/types/database';

export const STUDENT_PHOTOS_BUCKET = 'student-photos';
const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB (matches storage bucket limit)

export function validatePhotoFile(file: File): string | null {
  if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
    return 'Only JPG, PNG, or WebP student photographs are allowed.';
  }
  if (file.size > MAX_PHOTO_BYTES) {
    return 'Photograph size must not exceed 5 MB.';
  }
  return null;
}

/**
 * Uploads a student photo to the PRIVATE `student-photos` bucket and records metadata.
 * Never generates a public URL — callers must request a short-lived signed URL.
 */
export async function uploadStudentPhotoToSupabase(
  studentId: string,
  file: File
): Promise<{ ok: boolean; storagePath?: string; error?: string }> {
  const validationError = validatePhotoFile(file);
  if (validationError) return { ok: false, error: validationError };

  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase is not configured.' };

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const storagePath = `students/${studentId}/profile-${Date.now()}.${ext}`;

  const { error: uploadError } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .upload(storagePath, file, {
      cacheControl: '3600',
      upsert: true,
      contentType: file.type,
    });

  if (uploadError) {
    return { ok: false, error: `Photo upload failed: ${uploadError.message}` };
  }

  return { ok: true, storagePath };
}

/**
 * Returns a short-lived signed URL (default 1 hour) for a private student photograph.
 */
export async function getStudentPhotoSignedUrl(
  storagePath: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client || !storagePath) return null;

  const { data, error } = await client.storage
    .from(STUDENT_PHOTOS_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

export interface MigrationPreview {
  sourceCounts: {
    sessions: number;
    classes: number;
    students: number;
    photos: number;
    attendancePeriods: number;
    holidays: number;
    attendanceRecords: number;
    subjects: number;
    studentMarks: number;
    feeAccounts: number;
    feePayments: number;
    feeWaivers: number;
  };
  duplicateStudentCodes: string[];
  duplicateClassCodes: string[];
  duplicateSessionNames: string[];
}

/**
 * Analyzes local browser data against existing cloud records to preview counts
 * and flag potential duplicates BEFORE any migration write occurs.
 */
export function buildLocalToCloudPreview(
  localDb: PortalDatabase,
  existingCloud: {
    sessionNames: string[];
    classCodes: string[];
    studentCodes: string[];
  }
): MigrationPreview {
  const cloudSessions = new Set(existingCloud.sessionNames.map((n) => n.toLowerCase()));
  const cloudClasses = new Set(existingCloud.classCodes.map((c) => c.toUpperCase()));
  const cloudStudents = new Set(existingCloud.studentCodes.map((c) => c.toUpperCase()));

  return {
    sourceCounts: {
      sessions: localDb.sessions.length,
      classes: localDb.classes.length,
      students: localDb.students.length,
      photos: localDb.students.filter((s: Student) => Boolean(s.photoDataUrl)).length,
      attendancePeriods: localDb.attendancePeriods.length,
      holidays: localDb.holidays.length,
      attendanceRecords: localDb.attendanceRecords.length,
      subjects: localDb.subjects.length,
      studentMarks: localDb.studentMarks.length,
      feeAccounts: localDb.feeAccounts.length,
      feePayments: localDb.feePayments.length,
      feeWaivers: localDb.feeWaivers.length,
    },
    duplicateSessionNames: localDb.sessions
      .filter((s) => cloudSessions.has(s.name.toLowerCase()))
      .map((s) => s.name),
    duplicateClassCodes: localDb.classes
      .filter((c) => cloudClasses.has(c.code.toUpperCase()))
      .map((c) => c.code),
    duplicateStudentCodes: localDb.students
      .filter((s) => cloudStudents.has(s.studentCode.toUpperCase()))
      .map((s) => s.studentCode),
  };
}
