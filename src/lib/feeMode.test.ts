import { describe, expect, it } from 'vitest';
import {
  calculateMonthlyPendingPreview,
  computeIncomingAutoCollections,
  enumerateMonthsInclusive,
  getCurrentKolkataMonthKey,
  isValidMonthKey,
} from './feeMode';

describe('Fee Payment Mode (monthly vs auto) & Asia/Kolkata Month Engine (006)', () => {
  it('computes current Asia/Kolkata month across UTC year-end boundary', () => {
    // 2026-12-31T19:00:00Z == 2027-01-01T00:30:00+05:30 (IST!)
    const istNewYear = new Date('2026-12-31T19:00:00Z');
    expect(getCurrentKolkataMonthKey(istNewYear)).toBe('2027-01');

    // 2026-12-31T18:00:00Z == 2026-12-31T23:30:00+05:30 (still Dec in IST)
    const stillDec = new Date('2026-12-31T18:00:00Z');
    expect(getCurrentKolkataMonthKey(stillDec)).toBe('2026-12');
  });

  it('validates YYYY-MM keys and enumerates months inclusively', () => {
    expect(isValidMonthKey('2026-12')).toBe(true);
    expect(isValidMonthKey('2026-13')).toBe(false);
    expect(enumerateMonthsInclusive('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });

  it('computes exact month count and monthly pending preview from From -> Till dates', () => {
    expect(calculateMonthlyPendingPreview(200, '2026-12-01', '2026-12-31')).toEqual({
      months: 1,
      totalDue: 200,
    });
    expect(calculateMonthlyPendingPreview(200, '2026-12-01', '2027-02-28')).toEqual({
      months: 3,
      totalDue: 600,
    });
  });

  it('posts incoming month once, deduplicates re-runs, catches up missed months, and rejects future months', () => {
    const students = [
      {
        id: 'st-ikhlas',
        studentCode: 'ASWJ-2026-0001',
        feePaymentMode: 'auto' as const,
        autoStartMonth: '2026-12',
        autoDeductDay: 1,
        monthlyFeeAmount: 200,
        isActive: true,
      },
      {
        id: 'st-manual',
        studentCode: 'ASWJ-2026-0002',
        feePaymentMode: 'monthly' as const,
        monthlyFeeAmount: 200,
        isActive: true,
      },
    ];

    // 1. First run in Dec 2026 -> posts 2026-12 (+₹200)
    const run1 = computeIncomingAutoCollections({
      students,
      existingAutoKeys: new Set(),
      upToMonth: '2026-12',
      now: new Date('2026-12-24T10:00:00Z'),
    });
    expect(run1.ok).toBe(true);
    expect(run1.paymentsPosted).toHaveLength(1);
    expect(run1.paymentsPosted[0].feeMonth).toBe('2026-12');
    expect(run1.amountPosted).toBe(200);

    // 2. Re-running in Dec 2026 -> 0 duplicates!
    const existing = new Set(run1.paymentsPosted.map((p) => `${p.studentId}:${p.feeMonth}`));
    const run2 = computeIncomingAutoCollections({
      students,
      existingAutoKeys: existing,
      upToMonth: '2026-12',
      now: new Date('2026-12-24T10:00:00Z'),
    });
    expect(run2.ok).toBe(true);
    expect(run2.paymentsPosted).toHaveLength(0);
    expect(run2.skippedExisting).toBe(1);

    // 3. Jumping to March 2027 -> catches up 2027-01, 2027-02, 2027-03 (total +₹600, grand ₹800)
    const run3 = computeIncomingAutoCollections({
      students,
      existingAutoKeys: existing,
      upToMonth: '2027-03',
      now: new Date('2027-03-10T10:00:00Z'),
    });
    expect(run3.ok).toBe(true);
    expect(run3.paymentsPosted.map((p) => p.feeMonth)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(run3.amountPosted).toBe(600);
    expect(run3.skippedExisting).toBe(1);

    // 4. Rejects future month (2027-04 when current IST month is 2027-03)
    const future = computeIncomingAutoCollections({
      students,
      existingAutoKeys: existing,
      upToMonth: '2027-04',
      now: new Date('2027-03-10T10:00:00Z'),
    });
    expect(future.ok).toBe(false);
    expect(future.error).toContain('Cannot auto-collect future month');
  });

  it('matches Ikhlas Riyaz scenario: ₹200 due in 2026-12 -> switch to auto -> immediate ₹200 post -> 0 duplicates on resync', () => {
    const ikhlas = {
      id: 'st-ikhlas-riyaz',
      studentCode: 'ASWJ-2026-0001',
      feePaymentMode: 'auto' as const,
      autoStartMonth: '2026-12',
      autoDeductDay: 1,
      monthlyFeeAmount: 200,
      isActive: true,
    };

    const immediate = computeIncomingAutoCollections({
      students: [ikhlas],
      existingAutoKeys: new Set(),
      upToMonth: '2026-12',
      now: new Date('2026-12-24T14:00:00Z'),
    });
    expect(immediate.ok).toBe(true);
    expect(immediate.paymentsPosted).toHaveLength(1);
    expect(immediate.paymentsPosted[0].receiptNumber).toBe('AUTO-202612-ASWJ-2026-0001');
    expect(immediate.amountPosted).toBe(200);

    // Re-sync adds 0 duplicates
    const resync = computeIncomingAutoCollections({
      students: [ikhlas],
      existingAutoKeys: new Set(['st-ikhlas-riyaz:2026-12']),
      upToMonth: '2026-12',
      now: new Date('2026-12-24T14:00:00Z'),
    });
    expect(resync.ok).toBe(true);
    expect(resync.paymentsPosted).toHaveLength(0);
    expect(resync.amountPosted).toBe(0);
    expect(resync.skippedExisting).toBe(1);
  });

  it('matches Moomin Majeed scenario: 2024-03-01 -> 2026-12-24 = 34 months × ₹200 = ₹6,800', () => {
    const preview = calculateMonthlyPendingPreview(200, '2024-03-01', '2026-12-24');
    expect(preview.months).toBe(34);
    expect(preview.totalDue).toBe(6800);

    // Paying ₹1,000 leaves ₹5,800 (no double subtraction)
    const remainingAfterPayment = Math.max(0, preview.totalDue - 1000);
    expect(remainingAfterPayment).toBe(5800);

    // Reversed invalid range yields 0 safely
    const invalid = calculateMonthlyPendingPreview(200, '2026-12-24', '2024-03-01');
    expect(invalid.months).toBe(0);
    expect(invalid.totalDue).toBe(0);
  });
});
