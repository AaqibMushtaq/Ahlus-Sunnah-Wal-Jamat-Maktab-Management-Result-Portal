import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Plus, Printer, Save, Trash2, Wallet } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import { Badge, FeeStatusBadge } from '@/components/ui/Badge';
import {
  calculateMultiMonthAttendance,
  calculateStandardizedTotals,
  enumerateExamMonths,
  getMonthDateBounds,
  getNextMonthKey,
  validateStandardizedMarks,
  type ExamAttendanceMonth,
  type ExamStatus,
} from '@/lib/maktabModel';
import {
  calculateMonthlyPendingPreview,
  enumerateMonthsInclusive,
  formatMonthLabel,
  getCurrentKolkataMonthKey,
  type FeePaymentMode,
} from '@/lib/feeMode';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatCurrency, formatDate, formatNumber, generateId } from '@/lib/utils';

export const StudentProfilePage: React.FC = () => {
  const { studentId } = useParams<{ studentId: string }>();
  const { db, currentSession, getClassResults, updateStudent, updateApplicableFee, upsertExamResult, notify } = usePortal();

  const student = db.students.find((s) => s.id === studentId);
  const [tab, setTab] = useState<'exams' | 'fees'>('exams');
  const [examType, setExamType] = useState<'monthly' | 'six_month' | 'yearly'>('monthly');
  const [examDate, setExamDate] = useState(new Date().toISOString().slice(0, 10));
  const [examStatus, setExamStatus] = useState<ExamStatus>('draft');
  const [periodFrom, setPeriodFrom] = useState('2026-10-01');
  const [periodTill, setPeriodTill] = useState('2026-12-31');

  // Standardized 300-Mark Exam form
  const [adayegi, setAdayegi] = useState('0');
  const [rawanee, setRawanee] = useState('0');
  const [lehja, setLehja] = useState('0');
  const [deeniyaat, setDeeniyaat] = useState('0');
  const [quranSyllabus, setQuranSyllabus] = useState('');
  const [deeniyaatSyllabus, setDeeniyaatSyllabus] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);

  // Multi-month Attendance Calculator (incl. Sundays)
  const [attMonths, setAttMonths] = useState<ExamAttendanceMonth[]>([
    { monthKey: '2026-10', workingDays: getMonthDateBounds('2026-10').daysInMonth, presentDays: 0 },
    { monthKey: '2026-11', workingDays: getMonthDateBounds('2026-11').daysInMonth, presentDays: 0 },
    { monthKey: '2026-12', workingDays: getMonthDateBounds('2026-12').daysInMonth, presentDays: 0 },
  ]);

  // 006 Fee Plan fields (synced to student record)
  const [feeMode, setFeeMode] = useState<FeePaymentMode>(student?.feePaymentMode === 'auto' ? 'auto' : 'monthly');
  const [monthlyFee, setMonthlyFee] = useState(String(student?.monthlyFeeAmount ?? 500));
  const [autoStartMonth, setAutoStartMonth] = useState(student?.autoStartMonth || getCurrentKolkataMonthKey());
  const [deductDay, setDeductDay] = useState(String(student?.autoDeductDay ?? 1));
  const [pendingFrom, setPendingFrom] = useState(student?.feePendingFromDate || '');
  const [pendingTill, setPendingTill] = useState(student?.feePendingTillDate || '');
  const [legacyArrears, setLegacyArrears] = useState(String(student?.legacyArrearsAmount ?? 0));
  const [showMonthsList, setShowMonthsList] = useState(false);

  if (!student) {
    return (
      <div className="card p-8 text-center">
        <p className="text-lg font-bold text-navy-900">Student not found</p>
        <Link to="/students" className="btn-primary mt-4 inline-flex">
          <ArrowLeft className="h-4 w-4" /> Back to Students
        </Link>
      </div>
    );
  }

  const classResults = getClassResults(student.classId, student.sessionId);
  const result = classResults.find((r) => r.student.id === student.id);

  const attCalc = calculateMultiMonthAttendance(attMonths);
  const periodInvalid = Boolean(periodFrom && periodTill && periodTill < periodFrom);

  const numericMarks = {
    quranAdayegi: Number(adayegi) || 0,
    quranRawanee: Number(rawanee) || 0,
    quranLehja: Number(lehja) || 0,
    deeniyaatMarks: Number(deeniyaat) || 0,
    attendanceMarks: attCalc.attendanceMarks,
  };
  const liveTotals = calculateStandardizedTotals(numericMarks);
  const hasAnyError = attCalc.errors.length > 0 || periodInvalid;

  const handleAddAttendanceMonth = () => {
    const lastKey = attMonths[attMonths.length - 1]?.monthKey || '2026-12';
    const nextKey = getNextMonthKey(lastKey);
    const bounds = getMonthDateBounds(nextKey);
    setAttMonths((prev) => [...prev, { monthKey: nextKey, workingDays: bounds.daysInMonth, presentDays: 0 }]);
  };

  const handlePopulateFromPeriod = () => {
    const keys = enumerateExamMonths(periodFrom, periodTill);
    if (keys.length === 0) return;
    setAttMonths(keys.map((k) => ({ monthKey: k, workingDays: getMonthDateBounds(k).daysInMonth, presentDays: 0 })));
  };

  const handleSaveExam = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [...attCalc.errors];
    if (periodInvalid) errs.push('Period Till date cannot be earlier than Period From date.');
    const validation = validateStandardizedMarks(numericMarks);
    if (!validation.ok) errs.push(...validation.errors);
    if (errs.length > 0) {
      setFormErrors(errs);
      return;
    }
    setFormErrors([]);
    upsertExamResult({
      id: generateId(),
      sessionId: student.sessionId,
      classId: student.classId,
      studentId: student.id,
      examType,
      examDate,
      examStatus,
      periodFromDate: periodFrom || null,
      periodTillDate: periodTill || null,
      quranAdayegi: numericMarks.quranAdayegi,
      quranRawanee: numericMarks.quranRawanee,
      quranLehja: numericMarks.quranLehja,
      quranObtained: liveTotals.quranTotal,
      quranMax: 100,
      deeniyaatObtained: numericMarks.deeniyaatMarks,
      deeniyaatMax: 100,
      attendanceObtained: attCalc.attendanceMarks,
      attendanceMax: 100,
      attendancePresentDays: attCalc.totalPresentDays,
      attendanceWorkingDays: attCalc.totalWorkingDays,
      attendanceSundaysCount: attCalc.totalSundays,
      attendanceMonths: attMonths,
      grandObtained: liveTotals.grandTotal,
      grandMax: 300,
      percentage: liveTotals.percentage,
      quranSyllabusCovered: quranSyllabus,
      deeniyaatSyllabusCovered: deeniyaatSyllabus,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <Link to="/students" className="btn-secondary">
          <ArrowLeft className="h-4 w-4" /> Back to Students
        </Link>
        <div className="flex gap-2">
          <Link
            to={result?.savedExam ? `/results/${student.id}?examId=${encodeURIComponent(result.savedExam.id)}` : `/results/${student.id}`}
            className="btn-gold"
          >
            <Award className="h-4 w-4" /> Result Card
          </Link>
          <button onClick={() => window.print()} className="btn-primary">
            <Printer className="h-4 w-4" /> Print Profile
          </button>
        </div>
      </div>

      {/* Student Profile Header */}
      <div className="card p-6 flex flex-col sm:flex-row gap-6 items-center sm:items-start">
        <div className="h-28 w-24 rounded-2xl border-2 border-gold-400/70 bg-cream-50 overflow-hidden flex items-center justify-center shrink-0">
          {student.photoDataUrl ? (
            <img src={student.photoDataUrl} alt={student.fullName} className="h-full w-full object-contain" />
          ) : (
            <span className="text-2xl font-extrabold text-navy-300">{student.fullName.slice(0, 2).toUpperCase()}</span>
          )}
        </div>
        <div className="flex-1 text-center sm:text-left">
          <p className="text-[11px] font-bold uppercase tracking-wider text-gold-700">{UMBRELLA_NAME}</p>
          <h2 className="text-2xl font-extrabold text-navy-900">{student.fullName}</h2>
          <p className="text-sm text-navy-600">
            S/O <strong>{student.fatherName}</strong> • {result?.className} • Roll #{student.rollNumber} •{' '}
            <span className="font-mono text-xs">{student.studentCode}</span>
          </p>
          <div className="mt-3 flex flex-wrap justify-center sm:justify-start gap-2">
            <Badge variant={student.status === 'active' ? 'green' : 'slate'}>{student.status}</Badge>
            {result && <FeeStatusBadge status={result.fee.status} />}
            <Badge variant="navy">{currentSession?.name}</Badge>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-cream-300 pb-3 no-print">
        <button
          onClick={() => setTab('exams')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'exams' ? 'bg-navy-800 text-gold-300' : 'bg-white border border-cream-300 text-navy-700'
          }`}
        >
          <Award className="h-4 w-4" /> Academic &amp; 300-Mark Exams
        </button>
        <button
          onClick={() => setTab('fees')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ${
            tab === 'fees' ? 'bg-navy-800 text-gold-300' : 'bg-white border border-cream-300 text-navy-700'
          }`}
        >
          <Wallet className="h-4 w-4" /> Fees &amp; Auto-Deduct
        </button>
      </div>

      {tab === 'exams' && (
        <form onSubmit={handleSaveExam} className="card p-6 space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-navy-900">Enter / Edit Standardized Exam Marks (/300)</h3>
            <p className="text-xs text-navy-500 mt-0.5">
              Set exam basis, manual exam date, publication status, period range, and multi-month attendance (including Sundays).
            </p>
          </div>

          {/* 4-Column Exam Header Row (zero clipped text) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl bg-cream-50 border border-cream-200 p-4">
            <div>
              <label className="label">Exam Basis</label>
              <select value={examType} onChange={(e) => setExamType(e.target.value as typeof examType)} className="input py-2">
                <option value="monthly">Monthly Exam</option>
                <option value="six_month">6-Month Exam</option>
                <option value="yearly">Yearly Exam</option>
              </select>
            </div>
            <div>
              <label className="label">Exam Date (Manual)</label>
              <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="input py-2" required />
            </div>
            <div>
              <label className="label">Exam Status</label>
              <div className="relative">
                <span
                  className={`absolute left-3 top-1/2 -translate-y-1/2 h-2.5 w-2.5 rounded-full pointer-events-none ${
                    examStatus === 'published'
                      ? 'bg-emerald-500'
                      : examStatus === 'pending'
                        ? 'bg-amber-500'
                        : 'bg-slate-400'
                  }`}
                />
                <select
                  value={examStatus}
                  onChange={(e) => setExamStatus(e.target.value as ExamStatus)}
                  className="input py-2 pl-7"
                >
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="pending">Pending</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">Period (From → Till)</label>
              <div className="grid grid-cols-2 gap-1.5">
                <input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className="input py-2 px-2 text-xs" />
                <input type="date" value={periodTill} onChange={(e) => setPeriodTill(e.target.value)} className="input py-2 px-2 text-xs" />
              </div>
            </div>
          </div>

          {periodInvalid && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700">
              Period Till date cannot be earlier than Period From date.
            </div>
          )}

          {formErrors.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700 space-y-1">
              {formErrors.map((err) => <p key={err}>{err}</p>)}
            </div>
          )}

          {/* Quran & Qaida (100) */}
          <div className="rounded-xl bg-cream-50 border border-cream-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold uppercase tracking-wide text-navy-800">Quran &amp; Qaida (100 Marks)</p>
              <Badge variant="gold">Quran Total: {liveTotals.quranTotal} / 100</Badge>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="label">Adayegi (0–50)</label>
                <input type="number" min="0" max="50" step="0.5" value={adayegi} onChange={(e) => setAdayegi(e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">Rawanee (0–30)</label>
                <input type="number" min="0" max="30" step="0.5" value={rawanee} onChange={(e) => setRawanee(e.target.value)} className="input" />
              </div>
              <div>
                <label className="label">Lehja (0–20)</label>
                <input type="number" min="0" max="20" step="0.5" value={lehja} onChange={(e) => setLehja(e.target.value)} className="input" />
              </div>
            </div>
          </div>

          {/* Deeniyaat + Syllabus */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="label">Deeniyaat (0–100)</label>
              <input type="number" min="0" max="100" step="0.5" value={deeniyaat} onChange={(e) => setDeeniyaat(e.target.value)} className="input" />
            </div>
            <div>
              <label className="label">Quran / Qaida Syllabus Covered</label>
              <input value={quranSyllabus} onChange={(e) => setQuranSyllabus(e.target.value)} className="input" placeholder="e.g. Para 1 completed" />
            </div>
            <div>
              <label className="label">Deeniyaat Syllabus Covered</label>
              <input value={deeniyaatSyllabus} onChange={(e) => setDeeniyaatSyllabus(e.target.value)} className="input" placeholder="e.g. 5 Kalmas & Duas" />
            </div>
          </div>

          {/* Multi-Month Attendance Calculator (Out of 100 • Incl. Sundays) */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-emerald-200 bg-emerald-50">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-navy-900">
                  Attendance Calculator (Out of 100 • Incl. Sundays)
                </p>
                <Badge variant="green">Attendance Marks: {attCalc.attendanceMarks.toFixed(2)} / 100</Badge>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePopulateFromPeriod}
                  className="text-[11px] font-bold text-navy-700 hover:text-emerald-800 underline"
                >
                  Fill from Period
                </button>
                <button
                  type="button"
                  onClick={handleAddAttendanceMonth}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-white px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Month
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-white border-b border-emerald-200 text-navy-600 font-bold uppercase">
                  <tr>
                    <th className="px-3 py-2 text-left">Month</th>
                    <th className="px-3 py-2 text-left">Date Range</th>
                    <th className="px-3 py-2 text-center">Working Days (Incl. Sundays)</th>
                    <th className="px-3 py-2 text-center">Present Days</th>
                    <th className="px-3 py-2 text-center">Month %</th>
                    <th className="px-3 py-2 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100 bg-white">
                  {attCalc.rows.map((row, idx) => (
                    <tr key={`${row.monthKey}-${idx}`}>
                      <td className="px-3 py-2">
                        <input
                          type="month"
                          value={row.monthKey}
                          onChange={(e) => {
                            const nextKey = e.target.value;
                            if (!nextKey) return;
                            const bounds = getMonthDateBounds(nextKey);
                            setAttMonths((prev) =>
                              prev.map((m, i) =>
                                i === idx ? { ...m, monthKey: nextKey, workingDays: bounds.daysInMonth } : m
                              )
                            );
                          }}
                          className="input py-1 px-2 text-xs w-36"
                        />
                      </td>
                      <td className="px-3 py-2 text-navy-500 whitespace-nowrap">
                        {formatDate(row.fromDate)} → {formatDate(row.tillDate)}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input
                          type="number"
                          min="0"
                          max="31"
                          value={row.workingDays}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setAttMonths((prev) =>
                              prev.map((m, i) => (i === idx ? { ...m, workingDays: Number.isFinite(val) ? val : 0 } : m))
                            );
                          }}
                          className="input py-1 px-2 text-xs text-center w-20 mx-auto"
                        />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <input
                          type="number"
                          min="0"
                          max={row.workingDays}
                          value={row.presentDays}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setAttMonths((prev) =>
                              prev.map((m, i) => (i === idx ? { ...m, presentDays: Number.isFinite(val) ? val : 0 } : m))
                            );
                          }}
                          className={`input py-1 px-2 text-xs text-center w-20 mx-auto ${row.error ? 'border-red-500 bg-red-50' : ''}`}
                        />
                        {row.error && <p className="text-[10px] text-red-600 mt-0.5">{row.error}</p>}
                      </td>
                      <td className="px-3 py-2 text-center font-bold text-navy-800">{row.monthPercent.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => setAttMonths((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-navy-400 hover:text-red-600 p-1"
                          title="Remove month"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-emerald-200 bg-emerald-50/70 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-navy-900">
                <span>
                  Total Present Days: {attCalc.totalPresentDays} / {attCalc.totalWorkingDays} working days (incl. {attCalc.totalSundays} Sundays)
                </span>
                <span className="text-emerald-800">
                  {attCalc.totalPresentDays} ÷ {attCalc.totalWorkingDays || 1} × 100 = {attCalc.attendanceMarks.toFixed(2)} / 100 Marks
                </span>
              </div>
              <p className="text-[11px] text-navy-600">
                All calendar days including Sundays are counted ({attCalc.perMonthSundaysLabel} = {attCalc.totalSundays} Sundays). Working days stay editable for holidays.
              </p>
            </div>
          </div>

          {/* Dark Navy Live Grand Total Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-navy-900 text-white px-5 py-4">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-gold-400 font-bold">Live Grand Total</p>
              <p className="text-2xl font-extrabold">
                {liveTotals.grandTotal.toFixed(2)} / 300 ({liveTotals.percentage.toFixed(2)}%)
              </p>
              <p className="text-xs text-cream-200/80 mt-0.5">
                Quran {liveTotals.quranTotal} • Deeniyaat {numericMarks.deeniyaatMarks} • Attendance {attCalc.attendanceMarks.toFixed(2)}
              </p>
            </div>
            <button type="submit" disabled={hasAnyError} className="btn-gold">
              <Save className="h-4 w-4" /> Save Exam Marks
            </button>
          </div>
        </form>
      )}

      {tab === 'fees' && (
        <div className="card p-6 space-y-5">
          {result && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-cream-50 border border-cream-200 p-3">
                <p className="text-[11px] font-bold uppercase text-navy-400">Applicable</p>
                <p className="text-lg font-extrabold text-navy-900">{formatCurrency(result.fee.totalApplicableFee)}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                <p className="text-[11px] font-bold uppercase text-emerald-700">Paid</p>
                <p className="text-lg font-extrabold text-emerald-800">{formatCurrency(result.fee.totalPaid)}</p>
              </div>
              <div className="rounded-xl bg-gold-50 border border-gold-200 p-3">
                <p className="text-[11px] font-bold uppercase text-gold-800">Waived</p>
                <p className="text-lg font-extrabold text-gold-800">{formatCurrency(result.fee.totalWaived)}</p>
              </div>
              <div className="rounded-xl bg-red-50 border border-red-200 p-3">
                <p className="text-[11px] font-bold uppercase text-red-700">Outstanding</p>
                <p className="text-lg font-extrabold text-red-700">{formatCurrency(result.fee.outstandingFee)}</p>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-cream-300 bg-cream-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-navy-900">Fee Payment Mode (Monthly Base vs Auto-Collect)</p>
                <p className="text-xs text-navy-500">
                  Internal monthly ledger auto-posting (not bank/UPI AutoPay debit).
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setFeeMode('monthly')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
                    feeMode === 'monthly' ? 'bg-navy-800 text-gold-300 border-navy-800' : 'bg-white text-navy-600 border-cream-300'
                  }`}
                >
                  Monthly Base
                </button>
                <button
                  type="button"
                  onClick={() => setFeeMode('auto')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
                    feeMode === 'auto' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-navy-600 border-cream-300'
                  }`}
                >
                  Auto-Collect
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div>
                <label className="label">Monthly Fee (INR)</label>
                <input type="number" min="0" value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} className="input" />
              </div>
              {feeMode === 'monthly' ? (
                <>
                  <div>
                    <label className="label">Pending From</label>
                    <input type="date" value={pendingFrom} onChange={(e) => setPendingFrom(e.target.value)} className="input" />
                  </div>
                  <div>
                    <label className="label">Pending Till</label>
                    <input type="date" value={pendingTill} onChange={(e) => setPendingTill(e.target.value)} className="input" />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="label">Auto Start Month</label>
                    <input type="month" value={autoStartMonth} onChange={(e) => setAutoStartMonth(e.target.value)} className="input" />
                  </div>
                  <div>
                    <label className="label">Collection Day (1–28)</label>
                    <input type="number" min="1" max="28" value={deductDay} onChange={(e) => setDeductDay(e.target.value)} className="input" />
                  </div>
                </>
              )}
            </div>

            {feeMode === 'auto' && (
              <div className="sm:w-1/3">
                <label className="label">Legacy Arrears (Optional INR)</label>
                <input type="number" min="0" value={legacyArrears} onChange={(e) => setLegacyArrears(e.target.value)} className="input" />
              </div>
            )}

            {/* Unsaved Changes Notice */}
            {(() => {
              const savedMode = student.feePaymentMode === 'auto' ? 'auto' : 'monthly';
              const savedFee = String(student.monthlyFeeAmount ?? 500);
              const savedFrom = student.feePendingFromDate || '';
              const savedTill = student.feePendingTillDate || '';
              const savedStart = student.autoStartMonth || getCurrentKolkataMonthKey();
              const savedDay = String(student.autoDeductDay ?? 1);
              const savedArrears = String(student.legacyArrearsAmount ?? 0);
              const dirty =
                feeMode !== savedMode ||
                monthlyFee !== savedFee ||
                (feeMode === 'monthly' && (pendingFrom !== savedFrom || pendingTill !== savedTill)) ||
                (feeMode === 'auto' && (autoStartMonth !== savedStart || deductDay !== savedDay || legacyArrears !== savedArrears));
              if (!dirty) return null;
              return (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
                  Unsaved changes — click <strong>Save Fee Plan</strong> to update KPI cards, Fee Management &amp; Dashboard.
                </div>
              );
            })()}

            {/* Live Pending Months & Total Pending Fee Preview */}
            {feeMode === 'monthly' && pendingFrom && pendingTill && (() => {
              const invalidRange = pendingTill < pendingFrom;
              const feeNum = Number(monthlyFee) || 0;
              const preview = invalidRange ? { months: 0, totalDue: 0 } : calculateMonthlyPendingPreview(feeNum, pendingFrom, pendingTill);
              const paidAmt = result?.fee.totalPaid ?? 0;
              const waivedAmt = result?.fee.totalWaived ?? 0;
              const remaining = Math.max(0, preview.totalDue - paidAmt - waivedAmt);
              const monthsList = invalidRange ? [] : enumerateMonthsInclusive(pendingFrom.slice(0, 7), pendingTill.slice(0, 7));

              if (invalidRange) {
                return (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
                    Pending Till date cannot be earlier than Pending From date.
                  </div>
                );
              }

              return (
                <div className="rounded-xl border border-gold-300 bg-gold-50/70 p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-navy-900">
                      Pending Period: {formatMonthLabel(pendingFrom.slice(0, 7))} → {formatMonthLabel(pendingTill.slice(0, 7))}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMonthsList((v) => !v)}
                      className="font-bold text-gold-800 hover:underline"
                    >
                      {showMonthsList ? 'Hide months' : `View ${preview.months} pending months`}
                    </button>
                  </div>
                  <p className="text-sm font-extrabold text-navy-900">
                    {preview.months} pending month{preview.months === 1 ? '' : 's'} × {formatCurrency(feeNum)}/month ={' '}
                    <span className="text-red-700">{formatCurrency(preview.totalDue)}</span> total applicable
                  </p>
                  <p className="text-xs text-navy-700">
                    After Paid ({formatCurrency(paidAmt)}) &amp; Waived ({formatCurrency(waivedAmt)}) →{' '}
                    <strong className={remaining > 0 ? 'text-red-700' : 'text-emerald-700'}>
                      {formatCurrency(remaining)} Total Pending
                    </strong>
                  </p>
                  {showMonthsList && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gold-200 max-h-40 overflow-y-auto">
                      {monthsList.map((mk) => (
                        <span key={mk} className="rounded-md bg-white border border-gold-200 px-2 py-0.5 text-[11px] font-semibold text-navy-800">
                          {formatMonthLabel(mk)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              onClick={() => {
                if (feeMode === 'monthly' && pendingFrom && pendingTill && pendingTill < pendingFrom) {
                  notify('error', 'Invalid date range', 'Pending Till date cannot be earlier than Pending From date.');
                  return;
                }
                const feeVal = monthlyFee.trim() === '' ? null : Number(monthlyFee);
                updateStudent(student.id, {
                  feePaymentMode: feeMode,
                  monthlyFeeAmount: feeVal,
                  autoStartMonth: feeMode === 'auto' ? autoStartMonth : null,
                  autoDeductDay: Math.max(1, Math.min(28, Number(deductDay) || 1)),
                  feePendingFromDate: feeMode === 'monthly' && pendingFrom ? pendingFrom : null,
                  feePendingTillDate: feeMode === 'monthly' && pendingTill ? pendingTill : null,
                  legacyArrearsAmount: feeMode === 'auto' ? Math.max(0, Number(legacyArrears) || 0) : 0,
                });
                // Sync full-range applicable total so KPI cards, FeesPage, Dashboard & Merit List match immediately!
                if (feeMode === 'monthly' && feeVal !== null && pendingFrom && pendingTill) {
                  const preview = calculateMonthlyPendingPreview(feeVal, pendingFrom, pendingTill);
                  if (preview.totalDue > 0) {
                    updateApplicableFee(
                      student.id,
                      preview.totalDue,
                      `Pending period ${pendingFrom} → ${pendingTill} (${preview.months} months × ₹${feeVal})`
                    );
                  }
                }
              }}
              className="btn-gold py-2 text-xs"
            >
              <Save className="h-3.5 w-3.5" /> Save Fee Plan
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase text-navy-500">Recent Payment History</p>
            {db.feePayments.filter((p) => p.studentId === student.id).length === 0 ? (
              <p className="text-xs text-navy-400">No payments recorded yet.</p>
            ) : (
              db.feePayments
                .filter((p) => p.studentId === student.id)
                .map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-xl border border-cream-200 bg-white px-4 py-2 text-xs">
                    <div>
                      <span className="font-mono font-bold text-navy-800">{p.receiptNumber}</span>
                      <span className="ml-2 text-navy-500">{formatDate(p.paymentDate)}</span>
                      <Badge variant={p.entrySource === 'auto_deduct' ? 'green' : 'gold'} className="ml-2">
                        {p.entrySource === 'auto_deduct' ? 'Auto' : 'Manual'}
                      </Badge>
                    </div>
                    <span className="font-extrabold text-emerald-700">{formatCurrency(p.amount)}</span>
                  </div>
                ))
            )}
          </div>

          <Link to={`/fees?studentId=${student.id}`} className="btn-primary inline-flex">
            <Wallet className="h-4 w-4" /> Open Full Fee Ledger &amp; Record Payment
          </Link>
        </div>
      )}
    </div>
  );
};
