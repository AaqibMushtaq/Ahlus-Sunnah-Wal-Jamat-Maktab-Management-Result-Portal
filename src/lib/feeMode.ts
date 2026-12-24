/**
 * Ihya-ul-Makatib Khrew — Fee Payment Mode (`monthly` vs `auto`) & IST Month Engine
 * Matches `supabase/migrations/006_fee_mode_auto_and_monthly_period.sql`.
 */

import { round2 } from '@/lib/calculations';

export type FeePaymentMode = 'monthly' | 'auto';

/**
 * Returns the current `YYYY-MM` strictly in `Asia/Kolkata` timezone.
 * Never use raw UTC `.toISOString().slice(0, 7)` (breaks on the 1st between 00:00–05:29 IST).
 */
export function getCurrentKolkataMonthKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? String(date.getUTCFullYear());
  const month = parts.find((p) => p.type === 'month')?.value ?? String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function isValidMonthKey(monthKey: string): boolean {
  return /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(monthKey);
}

/**
 * Enumerates all `YYYY-MM` keys from `fromMonth` through `tillMonth` inclusive.
 */
export function enumerateMonthsInclusive(fromMonth: string, tillMonth: string): string[] {
  if (!isValidMonthKey(fromMonth) || !isValidMonthKey(tillMonth) || fromMonth > tillMonth) {
    return [];
  }
  const [fy, fm] = fromMonth.split('-').map(Number);
  const [ty, tm] = tillMonth.split('-').map(Number);
  const result: string[] = [];
  let y = fy;
  let m = fm;
  while (y < ty || (y === ty && m <= tm)) {
    result.push(`${y}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return result;
}

/**
 * Computes inclusive month count between two `YYYY-MM-DD` dates.
 */
export function countMonthsInDateRange(fromDate?: string | null, tillDate?: string | null): number {
  if (!fromDate || !tillDate) return 0;
  const fromMonth = fromDate.slice(0, 7);
  const tillMonth = tillDate.slice(0, 7);
  return enumerateMonthsInclusive(fromMonth, tillMonth).length;
}

export function calculateMonthlyPendingPreview(
  monthlyFee: number,
  fromDate?: string | null,
  tillDate?: string | null
): { months: number; totalDue: number } {
  const months = countMonthsInDateRange(fromDate, tillDate);
  const safeFee = Number.isFinite(monthlyFee) && monthlyFee > 0 ? monthlyFee : 0;
  return { months, totalDue: round2(months * safeFee) };
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatMonthLabel(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  return `${SHORT_MONTHS[m - 1]} ${y}`;
}

export interface AutoCollectionStudent {
  id: string;
  studentCode: string;
  feePaymentMode: FeePaymentMode;
  autoStartMonth?: string | null;
  autoDeductDay?: number;
  monthlyFeeAmount: number;
  isActive: boolean;
}

export interface AutoCollectionPosting {
  studentId: string;
  studentCode: string;
  feeMonth: string;
  amount: number;
  receiptNumber: string;
}

export interface AutoCollectionResult {
  ok: boolean;
  error?: string;
  upToMonth: string;
  monthsChecked: number;
  paymentsPosted: AutoCollectionPosting[];
  amountPosted: number;
  skippedExisting: number;
  missingFeeAmount: number;
}

/**
 * Idempotent standing monthly auto-collection runner matching `run_incoming_auto_collections`.
 * Strictly rejects future months (> current Asia/Kolkata month) and never double-posts `YYYY-MM`.
 */
export function computeIncomingAutoCollections(params: {
  students: AutoCollectionStudent[];
  existingAutoKeys: Set<string>; // `${studentId}:${YYYY-MM}`
  upToMonth?: string;
  now?: Date;
}): AutoCollectionResult {
  const currentIstMonth = getCurrentKolkataMonthKey(params.now);
  const targetMonth = params.upToMonth?.trim() || currentIstMonth;

  if (!isValidMonthKey(targetMonth)) {
    return {
      ok: false,
      error: `Invalid month "${targetMonth}". Expected YYYY-MM.`,
      upToMonth: targetMonth,
      monthsChecked: 0,
      paymentsPosted: [],
      amountPosted: 0,
      skippedExisting: 0,
      missingFeeAmount: 0,
    };
  }

  if (targetMonth > currentIstMonth) {
    return {
      ok: false,
      error: `Cannot auto-collect future month "${targetMonth}" (current Asia/Kolkata month is "${currentIstMonth}").`,
      upToMonth: targetMonth,
      monthsChecked: 0,
      paymentsPosted: [],
      amountPosted: 0,
      skippedExisting: 0,
      missingFeeAmount: 0,
    };
  }

  const paymentsPosted: AutoCollectionPosting[] = [];
  let monthsChecked = 0;
  let skippedExisting = 0;
  let missingFeeAmount = 0;
  let amountPosted = 0;

  for (const st of params.students) {
    if (!st.isActive || st.feePaymentMode !== 'auto') continue;
    if (!Number.isFinite(st.monthlyFeeAmount) || st.monthlyFeeAmount <= 0) {
      missingFeeAmount++;
      continue;
    }

    const startMonth = st.autoStartMonth && isValidMonthKey(st.autoStartMonth) ? st.autoStartMonth : currentIstMonth;
    const months = enumerateMonthsInclusive(startMonth, targetMonth);

    for (const monthKey of months) {
      monthsChecked++;
      const dedupeKey = `${st.id}:${monthKey}`;
      if (params.existingAutoKeys.has(dedupeKey)) {
        skippedExisting++;
        continue;
      }
      paymentsPosted.push({
        studentId: st.id,
        studentCode: st.studentCode,
        feeMonth: monthKey,
        amount: round2(st.monthlyFeeAmount),
        receiptNumber: `AUTO-${monthKey.replace('-', '')}-${st.studentCode}`,
      });
      amountPosted = round2(amountPosted + st.monthlyFeeAmount);
    }
  }

  return {
    ok: true,
    upToMonth: targetMonth,
    monthsChecked,
    paymentsPosted,
    amountPosted,
    skippedExisting,
    missingFeeAmount,
  };
}
