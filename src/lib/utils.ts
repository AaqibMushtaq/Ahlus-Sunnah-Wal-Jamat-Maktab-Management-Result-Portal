import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const generateIdSafe = generateId;

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

/**
 * Rounds any finite number to 2 decimal places without IEEE-754 float drift.
 */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const rounded = sign * (Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100);
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Formats integer or decimal values cleanly without trailing zero noise
 * (e.g. `28` -> `"28"`, `28.5` -> `"28.5"`, `85.25` -> `"85.25"`).
 */
export function formatNumber(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const places = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const factor = 10 ** places;
  const sign = safe < 0 ? -1 : 1;
  const rounded = sign * (Math.round((Math.abs(safe) + Number.EPSILON) * factor) / factor);
  const normalized = Object.is(rounded, -0) ? 0 : rounded;
  return String(normalized);
}

/**
 * Formats integer or decimal marks without trailing `.00` noise (e.g. `100` -> `"100"`, `25.5` -> `"25.5"`).
 */
export function formatCompactMark(value: number): string {
  return String(round2(value));
}

/**
 * Strips leading zeros before another integer digit (e.g. `"020.5"` -> `"20.5"`),
 * preserving empty `""` and `"0.5"` cleanly so default `0` never sticks.
 */
export function normalizeDecimalInput(raw: string): string {
  if (raw === '') return '';
  if (/^0+\d/.test(raw)) return raw.replace(/^0+(?=\d)/, '');
  if (/^-0+\d/.test(raw)) return `-${raw.slice(1).replace(/^0+(?=\d)/, '')}`;
  return raw;
}

/**
 * Clears default `"0"` on focus (when clearZero is provided) or selects existing
 * content so typing immediately replaces instead of producing `"020.5"`.
 */
export function handleDecimalFocus(
  e: { currentTarget: HTMLInputElement },
  onClearZero?: (nextValue: string) => void
): void {
  const raw = (e.currentTarget?.value ?? '').trim();
  if ((raw === '0' || raw === '0.0' || raw === '0.00') && onClearZero) {
    onClearZero('');
    return;
  }
  try {
    e.currentTarget?.select?.();
  } catch {
    // Non-DOM or mock inputs safely ignore select()
  }
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

export function generateStudentCode(year: number, sequenceNumber: number): string {
  return `ASWJ-${year}-${String(sequenceNumber).padStart(4, '0')}`;
}

export function generateUniqueStudentCode(
  year: number,
  existingCodes: readonly string[],
  scopePrefix?: string
): string {
  const existing = new Set(existingCodes.map((c) => c.trim().toUpperCase()));
  const prefix = scopePrefix ? `ASWJ-${scopePrefix.toUpperCase()}-${year}-` : `ASWJ-${year}-`;
  let seq = existingCodes.length + 1;
  while (seq < existingCodes.length + 500) {
    const candidate = `${prefix}${String(seq).padStart(4, '0')}`;
    if (!existing.has(candidate)) return candidate;
    seq++;
  }
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}${suffix}`;
}

export function generateReceiptNumber(sequenceNumber: number): string {
  const year = new Date().getFullYear();
  return `RCPT-${year}-${String(sequenceNumber).padStart(5, '0')}`;
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToCsv(headers: string[], rows: (string | number | null | undefined)[][], filename: string): void {
  const escape = (val: string | number | null | undefined) => {
    const s = val === null || val === undefined ? '' : String(val);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [
    headers.map(escape).join(','),
    ...rows.map((row) => row.map(escape).join(',')),
  ].join('\n');
  downloadFile(csv, filename, 'text/csv;charset=utf-8;');
}

export function getFeeStatusLabel(status: string): string {
  switch (status) {
    case 'CLEARED':
      return 'Cleared';
    case 'PARTIALLY_PAID':
      return 'Partially Paid';
    case 'WAIVED':
      return 'Waived';
    case 'DUE':
    default:
      return 'Due';
  }
}

export function ordinalSuffix(rank: number | null): string {
  if (rank === null || !Number.isFinite(rank)) return '—';
  const j = rank % 10;
  const k = rank % 100;
  if (j === 1 && k !== 11) return `${rank}st`;
  if (j === 2 && k !== 12) return `${rank}nd`;
  if (j === 3 && k !== 13) return `${rank}rd`;
  return `${rank}th`;
}
