import React, { useMemo, useState } from 'react';
import { CalendarCheck, CalendarPlus, Plus, Trash2, AlertTriangle } from 'lucide-react';
import { usePortal } from '@/context/PortalContext';
import {
  calculateAttendanceSummary,
  getEffectiveWorkingDays,
  MONTH_NAMES,
  WEEKDAY_NAMES,
} from '@/lib/calculations';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/StatCard';
import { isActiveRosterStudent, isClassArchived, sortClassesNaturally } from '@/lib/maktabModel';
import { formatCompactMark, formatDate, formatNumber, handleDecimalFocus, normalizeDecimalInput, round2 } from '@/lib/utils';

export const AttendancePage: React.FC = () => {
  const {
    db,
    currentSession,
    addAttendancePeriod,
    updateAttendancePeriod,
    deleteAttendancePeriod,
    addHoliday,
    deleteHoliday,
    upsertAttendanceRecord,
    notify,
  } = usePortal();

  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );
  const [selectedClassId, setSelectedClassId] = useState(activeClasses[0]?.id || '');
  const [periodModalOpen, setPeriodModalOpen] = useState(false);
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);

  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [newMonth, setNewMonth] = useState(String(new Date().getMonth() + 1));
  const [newLabel, setNewLabel] = useState('');
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [modalError, setModalError] = useState('');
  const [cellErrors, setCellErrors] = useState<Record<string, string>>({});
  const [cellDrafts, setCellDrafts] = useState<Record<string, string>>({});
  const [manualDrafts, setManualDrafts] = useState<Record<string, string>>({});
  const [manualErrors, setManualErrors] = useState<Record<string, string>>({});

  const sessionPeriods = useMemo(
    () =>
      db.attendancePeriods
        .filter((p) => p.sessionId === currentSession?.id)
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [db.attendancePeriods, currentSession]
  );

  const sessionHolidays = useMemo(
    () =>
      db.holidays
        .filter((h) => h.sessionId === currentSession?.id)
        .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate)),
    [db.holidays, currentSession]
  );

  const classStudents = useMemo(
    () =>
      db.students
        .filter(
          (s) =>
            s.sessionId === currentSession?.id &&
            s.classId === selectedClassId &&
            isActiveRosterStudent(s)
        )
        .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true })),
    [db.students, currentSession, selectedClassId]
  );

  const totalWorkingDays = round2(
    sessionPeriods.reduce((s, p) => s + getEffectiveWorkingDays(p), 0)
  );

  const handleAddPeriod = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addAttendancePeriod(Number(newYear), Number(newMonth), newLabel.trim() || undefined);
    if (!res.ok) {
      setModalError(res.error || 'Could not add month.');
      return;
    }
    setPeriodModalOpen(false);
    setNewLabel('');
    setModalError('');
  };

  const handleAddHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    if (!holidayDate || !holidayName.trim()) {
      setModalError('Date and holiday name are required.');
      return;
    }
    const res = addHoliday(holidayDate, holidayName);
    if (!res.ok) {
      setModalError(res.error || 'Could not add holiday.');
      return;
    }
    setHolidayModalOpen(false);
    setHolidayDate('');
    setHolidayName('');
    setModalError('');
  };

  const handlePresentChange = (periodId: string, studentId: string, raw: string) => {
    const key = `${studentId}:${periodId}`;
    const cleaned = normalizeDecimalInput(raw);
    setCellDrafts((prev) => ({ ...prev, [key]: cleaned }));
    if (cleaned.trim() === '') {
      upsertAttendanceRecord(periodId, studentId, null);
      setCellErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    const num = Number.parseFloat(cleaned);
    const validSyntax = /^-?\d+(\.\d*)?$/.test(cleaned.trim());
    if (!validSyntax || !Number.isFinite(num)) {
      const msg = 'Enter a valid decimal number.';
      setCellErrors((prev) => ({ ...prev, [key]: msg }));
      return;
    }
    const res = upsertAttendanceRecord(periodId, studentId, round2(num));
    if (!res.ok) {
      setCellErrors((prev) => ({ ...prev, [key]: res.error || 'Invalid value' }));
      notify('error', 'Invalid attendance entry', res.error);
    } else {
      setCellErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleManualWorkingChange = (periodId: string, calendarDays: number, raw: string) => {
    const cleaned = normalizeDecimalInput(raw);
    setManualDrafts((prev) => ({ ...prev, [periodId]: cleaned }));
    const trimmed = cleaned.trim();
    if (trimmed === '') {
      updateAttendancePeriod(periodId, { manualWorkingDays: null });
      setManualErrors((prev) => {
        const next = { ...prev };
        delete next[periodId];
        return next;
      });
      return;
    }
    const parsed = Number.parseFloat(trimmed);
    const validSyntax = /^-?\d+(\.\d*)?$/.test(trimmed);
    if (!validSyntax || !Number.isFinite(parsed) || parsed < 0 || parsed > calendarDays) {
      const msg = `Enter 0 to ${calendarDays} days (e.g. 28.5).`;
      setManualErrors((prev) => ({ ...prev, [periodId]: msg }));
      return;
    }
    setManualErrors((prev) => {
      const next = { ...prev };
      delete next[periodId];
      return next;
    });
    updateAttendancePeriod(periodId, { manualWorkingDays: round2(parsed) });
  };

  const toggleWeeklyOff = (periodId: string, currentOffs: number[], weekday: number) => {
    const exists = currentOffs.includes(weekday);
    const next = exists ? currentOffs.filter((d) => d !== weekday) : [...currentOffs, weekday];
    updateAttendancePeriod(periodId, { weeklyOffDays: next });
  };

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip pb-6 sm:pb-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold text-navy-900">Attendance Management</h2>
          <p className="text-sm text-navy-500">
            Monthly total entry (default 4 months). Working days adjust automatically for calendar days, weekly offs & holidays.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setModalError(''); setHolidayModalOpen(true); }} className="btn-secondary">
            <CalendarPlus className="h-4 w-4" /> Add Holiday
          </button>
          <button onClick={() => { setModalError(''); setPeriodModalOpen(true); }} className="btn-gold">
            <Plus className="h-4 w-4" /> Add Month
          </button>
        </div>
      </div>

      {/* Period Calendar Configuration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {sessionPeriods.map((period) => {
          const effWorking = getEffectiveWorkingDays(period);
          return (
            <div key={period.id} className="card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-extrabold text-navy-900">{period.label}</p>
                  <p className="text-xs text-navy-500">
                    {MONTH_NAMES[period.month - 1]} {period.year} • {period.calendarDays} days
                  </p>
                </div>
                <button
                  onClick={() => {
                    if (confirm(`Remove attendance month "${period.label}" and its entries?`)) {
                      deleteAttendancePeriod(period.id);
                    }
                  }}
                  className="text-navy-400 hover:text-red-600 p-1"
                  title="Remove month"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center rounded-xl bg-cream-50 p-2 border border-cream-200 text-xs">
                <div>
                  <p className="text-[10px] font-semibold text-navy-400 uppercase">Offs</p>
                  <p className="font-bold text-navy-800">{period.weeklyOffCount}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-navy-400 uppercase">Holidays</p>
                  <p className="font-bold text-gold-700">{period.holidayCount}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold text-navy-400 uppercase">Working</p>
                  <p className="font-extrabold text-emerald-700">{formatCompactMark(effWorking)}</p>
                </div>
              </div>

              <div>
                <p className="text-[10px] font-semibold uppercase text-navy-400 mb-1">Weekly Off Days</p>
                <div className="flex flex-wrap gap-1">
                  {WEEKDAY_NAMES.map((day, idx) => {
                    const active = period.weeklyOffDays.includes(idx);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleWeeklyOff(period.id, period.weeklyOffDays, idx)}
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold border transition ${
                          active
                            ? 'bg-navy-800 text-gold-300 border-navy-800'
                            : 'bg-white text-navy-500 border-cream-300 hover:bg-cream-100'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-1 border-t border-cream-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-navy-500">Manual override:</span>
                  <input
                    type="number"
                    min={0}
                    max={period.calendarDays}
                    step="0.5"
                    inputMode="decimal"
                    dir="ltr"
                    value={
                      Object.prototype.hasOwnProperty.call(manualDrafts, period.id)
                        ? manualDrafts[period.id]
                        : period.manualWorkingDays ?? ''
                    }
                    placeholder={formatCompactMark(period.calculatedWorkingDays)}
                    onFocus={(e) =>
                      handleDecimalFocus(e, (nextVal) =>
                        handleManualWorkingChange(period.id, period.calendarDays, nextVal)
                      )
                    }
                    onChange={(e) => handleManualWorkingChange(period.id, period.calendarDays, e.target.value)}
                    onBlur={() => {
                      if (!manualErrors[period.id]) {
                        setManualDrafts((prev) => {
                          const next = { ...prev };
                          delete next[period.id];
                          return next;
                        });
                      }
                    }}
                    className={`w-20 rounded-lg border px-2 py-1 text-xs font-bold text-end focus:outline-none ${
                      manualErrors[period.id]
                        ? 'border-red-500 bg-red-50 text-red-900'
                        : 'border-cream-300 focus:border-gold-500'
                    }`}
                  />
                </div>
                {manualErrors[period.id] && (
                  <p className="text-[10px] font-semibold text-red-600 text-end">{manualErrors[period.id]}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Holidays strip */}
      {sessionHolidays.length > 0 && (
        <div className="card p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-navy-500 mb-2">
            Configured Holidays ({sessionHolidays.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {sessionHolidays.map((h) => (
              <span key={h.id} className="inline-flex items-center gap-2 rounded-full bg-gold-50 border border-gold-200 px-3 py-1 text-xs font-semibold text-gold-900">
                {h.name} ({formatDate(h.holidayDate)})
                <button onClick={() => deleteHoliday(h.id)} className="text-gold-600 hover:text-red-600 font-bold">
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Monthly Total Entry Table */}
      <div className="card overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-cream-200">
          <div className="flex items-center gap-3">
            <label className="text-xs font-bold uppercase text-navy-600">Class:</label>
            <select
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="input py-1.5 w-52"
            >
              {activeClasses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <Badge variant="navy">Total Working Days: {formatCompactMark(totalWorkingDays)}</Badge>
            <Badge variant="gold">Max Marks: {currentSession?.attendanceMaxMarks}</Badge>
          </div>
        </div>

        {classStudents.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={CalendarCheck}
              title="No students in this class"
              description="Enroll students in this class first to enter their monthly present days."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-4 py-3">Roll</th>
                  <th className="px-4 py-3">Student Name</th>
                  {sessionPeriods.map((p) => (
                    <th key={p.id} className="px-3 py-3 text-center whitespace-nowrap">
                      <div>{p.label}</div>
                      <div className="text-[10px] font-normal text-gold-300">
                        Max {formatCompactMark(getEffectiveWorkingDays(p))} days
                      </div>
                    </th>
                  ))}
                  <th className="px-3 py-3 text-center">Present</th>
                  <th className="px-3 py-3 text-center">Absent</th>
                  <th className="px-4 py-3 text-center">Marks / {currentSession?.attendanceMaxMarks}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {classStudents.map((student) => {
                  const summary = calculateAttendanceSummary(
                    student.id,
                    sessionPeriods,
                    db.attendanceRecords.filter((r) => r.sessionId === currentSession?.id),
                    currentSession?.attendanceMaxMarks ?? 100
                  );

                  return (
                    <tr key={student.id} className="hover:bg-cream-50/70">
                      <td className="px-4 py-3 font-bold text-navy-700">{student.rollNumber}</td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-navy-900">{student.fullName}</p>
                        {summary.hasMissingEntries && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700">
                            <AlertTriangle className="h-3 w-3" /> Missing entries
                          </span>
                        )}
                      </td>
                      {sessionPeriods.map((p) => {
                        const rec = db.attendanceRecords.find(
                          (r) => r.attendancePeriodId === p.id && r.studentId === student.id
                        );
                        const errKey = `${student.id}:${p.id}`;
                        const hasErr = Boolean(cellErrors[errKey]);
                        return (
                          <td key={p.id} className="px-3 py-2 text-center">
                            <input
                              type="number"
                              min={0}
                              max={getEffectiveWorkingDays(p)}
                              step="0.5"
                              inputMode="decimal"
                              dir="ltr"
                              value={
                                Object.prototype.hasOwnProperty.call(cellDrafts, errKey)
                                  ? cellDrafts[errKey]
                                  : rec?.presentDays ?? ''
                              }
                              placeholder="0.5"
                              onFocus={(e) =>
                                handleDecimalFocus(e, (nextVal) =>
                                  handlePresentChange(p.id, student.id, nextVal)
                                )
                              }
                              onChange={(e) => handlePresentChange(p.id, student.id, e.target.value)}
                              onBlur={() => {
                                if (!cellErrors[errKey]) {
                                  setCellDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[errKey];
                                    return next;
                                  });
                                }
                              }}
                              className={`w-20 rounded-lg border px-2 py-1.5 text-center text-sm font-semibold focus:outline-none focus:ring-2 ${
                                hasErr
                                  ? 'border-red-500 bg-red-50 text-red-900 focus:ring-red-200'
                                  : 'border-cream-300 bg-white focus:border-gold-500 focus:ring-gold-200'
                              }`}
                            />
                            {hasErr && (
                              <p className="text-[10px] font-semibold text-red-600 mt-0.5">{cellErrors[errKey]}</p>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-3 text-center font-bold text-navy-900">{formatCompactMark(summary.totalPresentDays)}</td>
                      <td className="px-3 py-3 text-center font-semibold text-red-600">{formatCompactMark(summary.totalAbsentDays)}</td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center rounded-lg bg-navy-800 px-2.5 py-1 text-xs font-extrabold text-gold-300">
                          {formatNumber(summary.attendanceMarks)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Month Modal */}
      <Modal open={periodModalOpen} onClose={() => setPeriodModalOpen(false)} title="Add Attendance Month" size="sm">
        <form onSubmit={handleAddPeriod} className="space-y-4">
          {modalError && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{modalError}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Month</label>
              <select value={newMonth} onChange={(e) => setNewMonth(e.target.value)} className="input">
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx + 1}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Year</label>
              <input type="number" min={2000} max={2100} value={newYear} onChange={(e) => setNewYear(e.target.value)} className="input" />
            </div>
          </div>
          <div>
            <label className="label">Custom Label (Optional)</label>
            <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} className="input" placeholder="e.g. Month 5 - Jan 2027" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPeriodModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Add Month</button>
          </div>
        </form>
      </Modal>

      {/* Add Holiday Modal */}
      <Modal open={holidayModalOpen} onClose={() => setHolidayModalOpen(false)} title="Add Holiday" size="sm">
        <form onSubmit={handleAddHoliday} className="space-y-4">
          {modalError && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{modalError}</div>}
          <div>
            <label className="label">Holiday Date *</label>
            <input type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} className="input" required />
          </div>
          <div>
            <label className="label">Holiday Name *</label>
            <input value={holidayName} onChange={(e) => setHolidayName(e.target.value)} className="input" placeholder="e.g. Eid-ul-Fitr" required />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setHolidayModalOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Save Holiday</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
