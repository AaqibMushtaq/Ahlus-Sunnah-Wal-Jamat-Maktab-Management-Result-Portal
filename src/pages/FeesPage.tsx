import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Modal } from '@/components/ui/Modal';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { downloadFeeReceiptPdf } from '@/lib/pdfExport';
import {
  calculateMonthlyPendingPreview,
  computeIncomingAutoCollections,
  getCurrentKolkataMonthKey,
  type FeePaymentMode,
} from '@/lib/feeMode';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { ComputedStudentResult, PaymentMethod } from '@/types/database';

export const FeesPage: React.FC = () => {
  const {
    db,
    currentSession,
    getAllSessionResults,
    recordFeePayment,
    recordPaymentCorrection,
    addFeeWaiver,
    revokeFeeWaiver,
    updateApplicableFee,
    updateStudent,
    notify,
  } = usePortal();

  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState<'all' | FeePaymentMode>('all');

  const [payTarget, setPayTarget] = useState<ComputedStudentResult | null>(null);
  const [waiverTarget, setWaiverTarget] = useState<ComputedStudentResult | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ComputedStudentResult | null>(null);
  const [editFeeTarget, setEditFeeTarget] = useState<ComputedStudentResult | null>(null);
  const [planTarget, setPlanTarget] = useState<ComputedStudentResult | null>(null);

  const [planMode, setPlanMode] = useState<FeePaymentMode>('monthly');
  const [planMonthlyFee, setPlanMonthlyFee] = useState('');
  const [planFromDate, setPlanFromDate] = useState('');
  const [planTillDate, setPlanTillDate] = useState('');
  const [planAutoStartMonth, setPlanAutoStartMonth] = useState(getCurrentKolkataMonthKey());
  const [planAutoDay, setPlanAutoDay] = useState('1');
  const [planLegacyArrears, setPlanLegacyArrears] = useState('0');

  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [allowOverpayment, setAllowOverpayment] = useState(false);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');

  const allResults = useMemo(() => getAllSessionResults(), [getAllSessionResults]);

  // If URL had ?studentId=, pre-open search or highlight
  const urlStudentId = searchParams.get('studentId');

  const filtered = useMemo(() => {
    return allResults
      .filter((r) => (urlStudentId ? r.student.id === urlStudentId : true))
      .filter((r) => (statusFilter === 'all' ? true : r.fee.status === statusFilter))
      .filter((r) => {
        const mode: FeePaymentMode = r.student.feePaymentMode === 'auto' ? 'auto' : 'monthly';
        return modeFilter === 'all' ? true : mode === modeFilter;
      })
      .filter((r) => {
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          r.student.fullName.toLowerCase().includes(q) ||
          r.student.studentCode.toLowerCase().includes(q) ||
          r.className.toLowerCase().includes(q)
        );
      });
  }, [allResults, statusFilter, modeFilter, search, urlStudentId]);

  const paidSplit = useMemo(() => {
    const sessionPayments = db.feePayments.filter((p) => p.sessionId === currentSession?.id);
    const manual = sessionPayments
      .filter((p) => p.entrySource !== 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    const auto = sessionPayments
      .filter((p) => p.entrySource === 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    return { manual, auto };
  }, [db.feePayments, currentSession]);

  const totals = useMemo(
    () => ({
      applicable: allResults.reduce((s, r) => s + r.fee.totalApplicableFee, 0),
      collected: allResults.reduce((s, r) => s + r.fee.totalPaid, 0),
      waived: allResults.reduce((s, r) => s + r.fee.totalWaived, 0),
      outstanding: allResults.reduce((s, r) => s + r.fee.outstandingFee, 0),
    }),
    [allResults]
  );

  const handleSyncAutoMonths = () => {
    const currentMonth = getCurrentKolkataMonthKey();
    const existingAutoKeys = new Set(
      db.feePayments
        .filter((p) => p.entrySource === 'auto_deduct' && p.feeMonth)
        .map((p) => `${p.studentId}:${p.feeMonth}`)
    );
    const res = computeIncomingAutoCollections({
      students: allResults.map((r) => ({
        id: r.student.id,
        studentCode: r.student.studentCode,
        feePaymentMode: r.student.feePaymentMode === 'auto' ? 'auto' : 'monthly',
        autoStartMonth: r.student.autoStartMonth ?? currentMonth,
        autoDeductDay: r.student.autoDeductDay ?? 1,
        monthlyFeeAmount: r.student.monthlyFeeAmount ?? r.fee.totalApplicableFee,
        isActive: r.student.status === 'active',
      })),
      existingAutoKeys,
      upToMonth: currentMonth,
    });
    if (!res.ok) {
      notify('error', 'Auto-collect sync failed', res.error);
      return;
    }
    notify(
      res.paymentsPosted.length > 0 ? 'success' : 'info',
      `Auto-Collect Check (${res.upToMonth})`,
      `${res.paymentsPosted.length} month(s) ready (${formatCurrency(res.amountPosted)}), ${res.skippedExisting} already posted.`
    );
  };

  const handleSaveFeePlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTarget) return;
    const feeVal = planMonthlyFee.trim() === '' ? null : Number(planMonthlyFee);
    const arrearsVal = Number(planLegacyArrears) || 0;
    updateStudent(planTarget.student.id, {
      feePaymentMode: planMode,
      monthlyFeeAmount: feeVal,
      autoStartMonth: planMode === 'auto' ? planAutoStartMonth : null,
      autoDeductDay: Math.max(1, Math.min(28, Number(planAutoDay) || 1)),
      feePendingFromDate: planMode === 'monthly' && planFromDate ? planFromDate : null,
      feePendingTillDate: planMode === 'monthly' && planTillDate ? planTillDate : null,
      legacyArrearsAmount: planMode === 'auto' ? Math.max(0, arrearsVal) : 0,
    });
    if (planMode === 'monthly' && feeVal !== null && planFromDate && planTillDate) {
      const preview = calculateMonthlyPendingPreview(feeVal, planFromDate, planTillDate);
      if (preview.totalDue > 0) {
        updateApplicableFee(planTarget.student.id, preview.totalDue, `Period ${planFromDate} → ${planTillDate}`);
      }
    }
    setPlanTarget(null);
  };

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const res = recordFeePayment({
      studentId: payTarget.student.id,
      amount: Number(amount),
      paymentDate,
      paymentMethod,
      notes,
      allowOverpayment,
    });
    if (!res.ok) {
      setFormError(res.error || 'Payment failed.');
      return;
    }
    setPayTarget(null);
    setAmount('');
    setNotes('');
    setAllowOverpayment(false);
    setFormError('');
  };

  const handleAddWaiver = (e: React.FormEvent) => {
    e.preventDefault();
    if (!waiverTarget) return;
    const res = addFeeWaiver({
      studentId: waiverTarget.student.id,
      amount: Number(amount),
      reason,
      approvedDate: paymentDate,
      notes,
    });
    if (!res.ok) {
      setFormError(res.error || 'Waiver failed.');
      return;
    }
    setWaiverTarget(null);
    setAmount('');
    setReason('');
    setNotes('');
    setFormError('');
  };

  const handleUpdateApplicableFee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFeeTarget) return;
    const res = updateApplicableFee(editFeeTarget.student.id, Number(amount), notes);
    if (!res.ok) {
      setFormError(res.error || 'Update failed.');
      return;
    }
    setEditFeeTarget(null);
    setAmount('');
    setNotes('');
    setFormError('');
  };

  const targetPayments = historyTarget
    ? db.feePayments.filter(
        (p) => p.sessionId === currentSession?.id && p.studentId === historyTarget.student.id
      )
    : [];

  const targetWaivers = historyTarget
    ? db.feeWaivers.filter(
        (w) => w.sessionId === currentSession?.id && w.studentId === historyTarget.student.id
      )
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-navy-900">Fee Management</h2>
        <p className="text-sm text-navy-500">
          Clearing dues or approving a fee waiver immediately promotes eligible students in official class rankings.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase text-navy-400">Total Applicable</p>
          <p className="mt-1 text-xl font-extrabold text-navy-900">{formatCurrency(totals.applicable)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase text-emerald-600">Total Collected</p>
          <p className="mt-1 text-xl font-extrabold text-emerald-700">{formatCurrency(totals.collected)}</p>
          <p className="mt-0.5 text-[11px] font-medium text-navy-500">
            Manual {formatCurrency(paidSplit.manual)} • Auto {formatCurrency(paidSplit.auto)}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase text-gold-600">Approved Waivers</p>
          <p className="mt-1 text-xl font-extrabold text-gold-700">{formatCurrency(totals.waived)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase text-red-600">Outstanding Dues</p>
          <p className="mt-1 text-xl font-extrabold text-red-700">{formatCurrency(totals.outstanding)}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-navy-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name, ID, or class..."
            className="input pl-10"
          />
        </div>
        <select value={modeFilter} onChange={(e) => setModeFilter(e.target.value as 'all' | FeePaymentMode)} className="input sm:w-44">
          <option value="all">All Modes</option>
          <option value="monthly">Monthly Base</option>
          <option value="auto">Auto-Collect</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input sm:w-44">
          <option value="all">All Statuses</option>
          <option value="CLEARED">Cleared</option>
          <option value="WAIVED">Waived</option>
          <option value="PARTIALLY_PAID">Partially Paid</option>
          <option value="DUE">Due</option>
        </select>
        <button type="button" onClick={handleSyncAutoMonths} className="btn-secondary whitespace-nowrap">
          <RefreshCw className="h-4 w-4 text-emerald-700" /> Sync Auto Months
        </button>
      </div>

      {/* Fee Accounts Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No fee accounts found"
          description="Enroll students first. Fee accounts are created automatically for every enrolled student."
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Class</th>
                  <th className="px-3 py-3 text-center">Mode</th>
                  <th className="px-3 py-3">Period (From → Till)</th>
                  <th className="px-4 py-3 text-right">Applicable</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Waived</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {filtered.map((r) => (
                  <tr key={r.student.id} className="hover:bg-cream-50/70">
                    <td className="px-4 py-3">
                      <p className="font-bold text-navy-900">{r.student.fullName}</p>
                      <p className="text-[11px] font-mono text-navy-400">{r.student.studentCode}</p>
                    </td>
                    <td className="px-4 py-3"><Badge variant="navy">{r.className}</Badge></td>
                    <td className="px-3 py-3 text-center">
                      {r.student.feePaymentMode === 'auto' ? (
                        <Badge variant="green">Auto</Badge>
                      ) : (
                        <Badge variant="gold">Monthly</Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-navy-600 whitespace-nowrap">
                      {r.student.feePaymentMode === 'auto' ? (
                        <div>
                          <p className="font-semibold text-emerald-700">Auto from {r.student.autoStartMonth || getCurrentKolkataMonthKey()}</p>
                          <p className="text-[10px] text-navy-400">Day {r.student.autoDeductDay ?? 1}</p>
                        </div>
                      ) : r.student.feePendingFromDate && r.student.feePendingTillDate ? (
                        <span>
                          {formatDate(r.student.feePendingFromDate)} → {formatDate(r.student.feePendingTillDate)}
                        </span>
                      ) : (
                        <span className="text-navy-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      <button
                        onClick={() => {
                          setEditFeeTarget(r);
                          setAmount(String(r.fee.totalApplicableFee));
                          setNotes('');
                          setFormError('');
                        }}
                        className="underline decoration-dotted hover:text-gold-700"
                        title="Click to adjust applicable fee"
                      >
                        {formatCurrency(r.fee.totalApplicableFee)}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">{formatCurrency(r.fee.totalPaid)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-gold-700">{formatCurrency(r.fee.totalWaived)}</td>
                    <td className={`px-4 py-3 text-right font-extrabold ${r.fee.outstandingFee > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                      {formatCurrency(r.fee.outstandingFee)}
                    </td>
                    <td className="px-4 py-3 text-center"><FeeStatusBadge status={r.fee.status} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {r.fee.outstandingFee > 0 && (
                          <button
                            onClick={() => {
                              setPayTarget(r);
                              setAmount(String(r.fee.outstandingFee));
                              setPaymentDate(new Date().toISOString().slice(0, 10));
                              setPaymentMethod('cash');
                              setNotes('');
                              setAllowOverpayment(false);
                              setFormError('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                          >
                            <Plus className="h-3.5 w-3.5" /> Pay
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setWaiverTarget(r);
                            setAmount(String(r.fee.outstandingFee > 0 ? r.fee.outstandingFee : 0));
                            setReason('');
                            setNotes('');
                            setFormError('');
                          }}
                          className="rounded-lg border border-gold-300 bg-gold-50 p-1.5 text-gold-800 hover:bg-gold-100"
                          title="Approve Fee Waiver"
                        >
                          <ShieldCheck className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            setPlanTarget(r);
                            setPlanMode(r.student.feePaymentMode === 'auto' ? 'auto' : 'monthly');
                            setPlanMonthlyFee(String(r.student.monthlyFeeAmount ?? r.fee.totalApplicableFee));
                            setPlanFromDate(r.student.feePendingFromDate || '');
                            setPlanTillDate(r.student.feePendingTillDate || '');
                            setPlanAutoStartMonth(r.student.autoStartMonth || getCurrentKolkataMonthKey());
                            setPlanAutoDay(String(r.student.autoDeductDay ?? 1));
                            setPlanLegacyArrears(String(r.student.legacyArrearsAmount ?? 0));
                          }}
                          className="rounded-lg border border-cream-300 bg-white p-1.5 text-navy-700 hover:bg-cream-100"
                          title="Edit Fee Plan (Monthly / Auto)"
                        >
                          <Settings2 className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => setHistoryTarget(r)}
                          className="rounded-lg border border-cream-300 bg-white p-1.5 text-navy-700 hover:bg-cream-100"
                          title="Payment & Waiver History"
                        >
                          <History className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title="Record Fee Payment"
        subtitle={payTarget ? `${payTarget.student.fullName} • Outstanding: ${formatCurrency(payTarget.fee.outstandingFee)}` : ''}
        size="sm"
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {formError && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{formError}</div>}
          <div>
            <label className="label">Amount (INR) *</label>
            <input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="input" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Payment Date *</label>
              <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Method</label>
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)} className="input">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Notes (Optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" placeholder="e.g. Instalment 1" />
          </div>
          <label className="flex items-center gap-2 text-xs text-navy-600 cursor-pointer">
            <input type="checkbox" checked={allowOverpayment} onChange={(e) => setAllowOverpayment(e.target.checked)} />
            Admin override: Allow overpayment above outstanding balance
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPayTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary"><CheckCircle2 className="h-4 w-4" /> Record Payment</button>
          </div>
        </form>
      </Modal>

      {/* Approve Waiver Modal */}
      <Modal
        open={Boolean(waiverTarget)}
        onClose={() => setWaiverTarget(null)}
        title="Approve Institutional Fee Waiver"
        subtitle={waiverTarget ? `${waiverTarget.student.fullName} • Outstanding: ${formatCurrency(waiverTarget.fee.outstandingFee)}` : ''}
        size="sm"
      >
        <form onSubmit={handleAddWaiver} className="space-y-4">
          {formError && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{formError}</div>}
          <div>
            <label className="label">Waiver Amount (INR) *</label>
            <input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="input" required />
          </div>
          <div>
            <label className="label">Approved Date</label>
            <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="input" required />
          </div>
          <div>
            <label className="label">Reason *</label>
            <input value={reason} onChange={(e) => setReason(e.target.value)} className="input" placeholder="e.g. Orphan scholarship / Financial hardship" required />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setWaiverTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-gold">Approve Waiver</button>
          </div>
        </form>
      </Modal>

      {/* Adjust Applicable Fee Modal */}
      <Modal
        open={Boolean(editFeeTarget)}
        onClose={() => setEditFeeTarget(null)}
        title="Adjust Applicable Session Fee"
        subtitle={editFeeTarget?.student.fullName}
        size="sm"
      >
        <form onSubmit={handleUpdateApplicableFee} className="space-y-4">
          {formError && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{formError}</div>}
          <div>
            <label className="label">Total Applicable Fee (INR) *</label>
            <input type="number" min="0" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} className="input" required />
          </div>
          <div>
            <label className="label">Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditFeeTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Update Fee</button>
          </div>
        </form>
      </Modal>

      {/* Edit Fee Plan Modal (Monthly vs Auto) */}
      <Modal
        open={Boolean(planTarget)}
        onClose={() => setPlanTarget(null)}
        title="Edit Fee Plan"
        subtitle={planTarget ? `${planTarget.student.fullName} (${planTarget.student.studentCode})` : ''}
        size="sm"
      >
        <form onSubmit={handleSaveFeePlan} className="space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPlanMode('monthly')}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                planMode === 'monthly' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-cream-50 text-navy-600 border-cream-300'
              }`}
            >
              Monthly Base
            </button>
            <button
              type="button"
              onClick={() => setPlanMode('auto')}
              className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold ${
                planMode === 'auto' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-cream-50 text-navy-600 border-cream-300'
              }`}
            >
              Auto-Collect
            </button>
          </div>

          <div>
            <label className="label">Monthly Fee (INR)</label>
            <input type="number" min="0" step="1" value={planMonthlyFee} onChange={(e) => setPlanMonthlyFee(e.target.value)} className="input" required />
          </div>

          {planMode === 'monthly' ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Pending From</label>
                  <input type="date" value={planFromDate} onChange={(e) => setPlanFromDate(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Pending Till</label>
                  <input type="date" value={planTillDate} onChange={(e) => setPlanTillDate(e.target.value)} className="input" />
                </div>
              </div>
              {planFromDate && planTillDate && (
                <div className="rounded-xl bg-cream-50 border border-cream-200 px-3 py-2 text-xs text-navy-700">
                  Preview: <strong>{calculateMonthlyPendingPreview(Number(planMonthlyFee) || 0, planFromDate, planTillDate).months} month(s)</strong> × {formatCurrency(Number(planMonthlyFee) || 0)} ={' '}
                  <strong className="text-red-700">{formatCurrency(calculateMonthlyPendingPreview(Number(planMonthlyFee) || 0, planFromDate, planTillDate).totalDue)}</strong>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Auto Start Month</label>
                  <input type="month" value={planAutoStartMonth} onChange={(e) => setPlanAutoStartMonth(e.target.value)} className="input" required />
                </div>
                <div>
                  <label className="label">Collection Day (1–28)</label>
                  <input type="number" min="1" max="28" value={planAutoDay} onChange={(e) => setPlanAutoDay(e.target.value)} className="input" required />
                </div>
              </div>
              <div>
                <label className="label">Legacy Arrears (Optional INR)</label>
                <input type="number" min="0" value={planLegacyArrears} onChange={(e) => setPlanLegacyArrears(e.target.value)} className="input" />
              </div>
              <p className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
                Internal monthly ledger auto-posting (not bank/UPI AutoPay debit). Posts each elapsed month up to the current Asia/Kolkata month once.
              </p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPlanTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-gold">Save Fee Plan</button>
          </div>
        </form>
      </Modal>

      {/* Payment & Waiver History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title="Payment & Waiver Ledger"
        subtitle={historyTarget ? `${historyTarget.student.fullName} (${historyTarget.student.studentCode})` : ''}
        size="lg"
      >
        {historyTarget && (
          <div className="space-y-6">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-navy-500 mb-2">
                Payments & Reversals (Immutable Audit History)
              </h4>
              {targetPayments.length === 0 ? (
                <p className="text-sm text-navy-400">No payments recorded yet.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-cream-200">
                  <table className="w-full text-xs">
                    <thead className="bg-cream-100 text-navy-700 font-bold">
                      <tr>
                        <th className="px-3 py-2 text-left">Receipt</th>
                        <th className="px-3 py-2 text-left">Date</th>
                        <th className="px-3 py-2 text-left">Method</th>
                        <th className="px-3 py-2 text-right">Amount</th>
                        <th className="px-3 py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-cream-200">
                      {targetPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono font-semibold">{p.receiptNumber}</td>
                          <td className="px-3 py-2">{formatDate(p.paymentDate)}</td>
                          <td className="px-3 py-2 uppercase">{p.paymentMethod.replace('_', ' ')}</td>
                          <td className={`px-3 py-2 text-right font-bold ${p.amount < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                            {formatCurrency(p.amount)}
                          </td>
                          <td className="px-3 py-2 text-right space-x-2 whitespace-nowrap">
                            <button
                              onClick={() =>
                                downloadFeeReceiptPdf(
                                  p,
                                  historyTarget.student,
                                  historyTarget.className,
                                  currentSession,
                                  db.settings,
                                  historyTarget.fee.outstandingFee
                                )
                              }
                              className="inline-flex items-center gap-1 font-bold text-navy-700 hover:text-gold-600"
                            >
                              <Download className="h-3.5 w-3.5" /> Receipt PDF
                            </button>
                            {p.amount > 0 && !targetPayments.some((r) => r.correctsPaymentId === p.id) && (
                              <button
                                onClick={() => {
                                  const why = prompt('Enter reason for payment reversal (preserved in audit history):');
                                  if (why && why.trim()) recordPaymentCorrection(p.id, why);
                                }}
                                className="inline-flex items-center gap-1 font-bold text-red-600 hover:text-red-800"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Reverse
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-navy-500 mb-2">Approved Waivers</h4>
              {targetWaivers.length === 0 ? (
                <p className="text-sm text-navy-400">No waivers recorded.</p>
              ) : (
                <div className="space-y-2">
                  {targetWaivers.map((w) => (
                    <div key={w.id} className="flex items-center justify-between rounded-xl border border-cream-200 bg-cream-50 px-4 py-2.5 text-xs">
                      <div>
                        <p className="font-bold text-navy-900">{formatCurrency(w.amount)} — {w.reason}</p>
                        <p className="text-navy-500">{formatDate(w.approvedDate)} • Status: {w.status}</p>
                      </div>
                      {w.status === 'approved' && (
                        <button onClick={() => revokeFeeWaiver(w.id)} className="font-bold text-red-600 hover:underline">
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
