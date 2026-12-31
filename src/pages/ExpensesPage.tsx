import React, { useMemo, useState } from 'react';
import { Download, Play, Plus, Printer, Receipt, Trash2, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { StatCard } from '@/components/ui/StatCard';
import { calculateMonthlyFinanceSummary, type ExpenseCategory, type MaktabExpense } from '@/lib/maktabModel';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { exportToCsv, formatCurrency, formatDate, generateId } from '@/lib/utils';

const CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: 'salary', label: 'Staff / Teacher Salary' },
  { value: 'electricity', label: 'Electricity' },
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'books_stationery', label: 'Books & Stationery' },
  { value: 'exam_printing', label: 'Exam Printing' },
  { value: 'utilities', label: 'Utilities' },
  { value: 'other', label: 'Other' },
];

export const ExpensesPage: React.FC = () => {
  const { db, currentSession, notify } = usePortal();
  const [monthKey, setMonthKey] = useState(new Date().toISOString().slice(0, 7));
  const [expenses, setExpenses] = useState<MaktabExpense[]>([]);
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('salary');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [paidTo, setPaidTo] = useState('');
  const [notes, setNotes] = useState('');

  const manualFeesThisMonth = useMemo(
    () =>
      db.feePayments
        .filter((p) => p.sessionId === currentSession?.id && p.paymentDate.startsWith(monthKey) && p.entrySource !== 'auto_deduct')
        .reduce((sum, p) => sum + p.amount, 0),
    [db.feePayments, currentSession, monthKey]
  );

  const autoFeesThisMonth = useMemo(
    () =>
      db.feePayments
        .filter((p) => p.sessionId === currentSession?.id && p.paymentDate.startsWith(monthKey) && p.entrySource === 'auto_deduct')
        .reduce((sum, p) => sum + p.amount, 0),
    [db.feePayments, currentSession, monthKey]
  );

  const summary = useMemo(
    () =>
      calculateMonthlyFinanceSummary({
        manualFees: manualFeesThisMonth,
        autoDeductFees: autoFeesThisMonth,
        expenses,
        monthKey,
      }),
    [manualFeesThisMonth, autoFeesThisMonth, expenses, monthKey]
  );

  const monthExpenses = expenses.filter((e) => e.monthKey === monthKey);

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!title.trim() || !Number.isFinite(num) || num <= 0) return;
    const item: MaktabExpense = {
      id: generateId(),
      maktabId: db.maktabs?.[0]?.id || 'maktab-lone-masjid',
      sessionId: currentSession?.id,
      expenseDate,
      monthKey: expenseDate.slice(0, 7),
      category,
      title: title.trim(),
      amount: num,
      paidTo: paidTo.trim() || undefined,
      notes: notes.trim() || undefined,
      status: 'active',
    };
    setExpenses((prev) => [item, ...prev]);
    setModalOpen(false);
    setTitle('');
    setAmount('');
    setPaidTo('');
    setNotes('');
    notify('success', 'Expense recorded', `${item.title} (${formatCurrency(item.amount)})`);
  };

  const handleVoidExpense = (id: string) => {
    const reason = prompt('Enter reason for voiding this expense (history is preserved):');
    if (!reason || !reason.trim()) return;
    setExpenses((prev) =>
      prev.map((e) => (e.id === id ? { ...e, status: 'voided', voidReason: reason.trim() } : e))
    );
    notify('warning', 'Expense voided', 'Excluded from net balance; preserved in audit history.');
  };

  const handleExportCsv = () => {
    exportToCsv(
      ['Date', 'Category', 'Title', 'Paid To', 'Amount', 'Status', 'Void Reason'],
      monthExpenses.map((e) => [e.expenseDate, e.category, e.title, e.paidTo || '', e.amount, e.status, e.voidReason || '']),
      `Expenses_${monthKey}.csv`
    );
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-gold-700">{UMBRELLA_NAME}</p>
          <h2 className="text-2xl font-extrabold text-navy-900">Monthly Fee Collection &amp; Expenses</h2>
          <p className="text-sm text-navy-500">Track income, auto-deduct runs, expenses (void-only audit trail), and monthly net balance.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input type="month" value={monthKey} onChange={(e) => setMonthKey(e.target.value)} className="input py-2 w-40" />
          <button
            onClick={() =>
              notify(
                'info',
                'Monthly Auto-Deduct',
                `Ready to run run_monthly_auto_deduct('${monthKey}') once live migration 005 is applied in Supabase.`
              )
            }
            className="btn-secondary"
          >
            <Play className="h-4 w-4 text-emerald-700" /> Run Auto-Deduct
          </button>
          <button onClick={() => setModalOpen(true)} className="btn-gold">
            <Plus className="h-4 w-4" /> Add Expense
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Fees Collected"
          value={formatCurrency(summary.feeCollectedTotal)}
          subtitle={`Manual ${formatCurrency(summary.feeCollectedManual)} • Auto ${formatCurrency(summary.feeCollectedAuto)}`}
          icon={TrendingUp}
          accent="green"
        />
        <StatCard label="Active Expenses" value={formatCurrency(summary.expenseTotal)} subtitle="Voided items excluded" icon={TrendingDown} accent="red" />
        <StatCard label="Net Balance" value={formatCurrency(summary.netBalance)} subtitle={summary.netBalance >= 0 ? 'Surplus' : 'Deficit'} icon={Wallet} accent={summary.netBalance >= 0 ? 'gold' : 'red'} />
        <StatCard label="Expense Entries" value={monthExpenses.length} subtitle="Auditable void-only ledger" icon={Receipt} accent="navy" />
      </div>

      {/* Expenses Table */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-cream-200 no-print">
          <h3 className="text-base font-bold text-navy-900">Expenses for {monthKey}</h3>
          <div className="flex gap-2">
            <button onClick={handleExportCsv} className="btn-secondary py-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button onClick={() => window.print()} className="btn-primary py-1.5 text-xs">
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-header">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Paid To</th>
                <th className="px-4 py-3 text-end">Amount</th>
                <th className="px-4 py-3 text-center">Status</th>
                <th className="px-4 py-3 text-end no-print">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {monthExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-navy-400">
                    No expenses recorded for {monthKey}.
                  </td>
                </tr>
              ) : (
                monthExpenses.map((e) => (
                  <tr key={e.id} className={e.status === 'voided' ? 'opacity-60 bg-cream-50' : 'hover:bg-cream-50/70'}>
                    <td className="px-4 py-3">{formatDate(e.expenseDate)}</td>
                    <td className="px-4 py-3"><Badge variant="navy">{e.category.replace('_', ' ')}</Badge></td>
                    <td className="px-4 py-3 font-bold text-navy-900">
                      {e.title}
                      {e.voidReason && <p className="text-[11px] font-normal text-red-600">Voided: {e.voidReason}</p>}
                    </td>
                    <td className="px-4 py-3 text-navy-600">{e.paidTo || '—'}</td>
                    <td className="px-4 py-3 text-end font-extrabold text-red-600">{formatCurrency(e.amount)}</td>
                    <td className="px-4 py-3 text-center"><Badge variant={e.status === 'active' ? 'green' : 'red'}>{e.status}</Badge></td>
                    <td className="px-4 py-3 text-end no-print">
                      {e.status === 'active' && (
                        <button onClick={() => handleVoidExpense(e.id)} className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:underline">
                          <Trash2 className="h-3.5 w-3.5" /> Void
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Expense Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Monthly Expense" size="sm">
        <form onSubmit={handleAddExpense} className="space-y-4">
          <div>
            <label className="label">Title *</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="input" placeholder="e.g. Teacher Salary / Electricity Bill" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className="input">
                {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Amount (INR) *</label>
              <input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="input" required />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Date</label>
              <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="input" required />
            </div>
            <div>
              <label className="label">Paid To</label>
              <input value={paidTo} onChange={(e) => setPaidTo(e.target.value)} className="input" placeholder="Optional" />
            </div>
          </div>
          <div>
            <label className="label">Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" placeholder="Optional reference..." />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-gold">Save Expense</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
