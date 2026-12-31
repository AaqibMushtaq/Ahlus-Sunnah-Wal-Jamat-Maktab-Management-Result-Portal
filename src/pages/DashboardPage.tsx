import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  FileBarChart2,
  GraduationCap,
  Plus,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { usePortal } from '@/context/PortalContext';
import { StatCard, EmptyState } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { isClassArchived, sortClassesNaturally } from '@/lib/maktabModel';
import { resolvePortalPresentation } from '@/lib/routeGuards';
import { UMBRELLA_NAME } from '@/lib/seedData';
import { formatCurrency, formatNumber, ordinalSuffix } from '@/lib/utils';

export const DashboardPage: React.FC = () => {
  const { db, currentSession, isSuperAdmin, storageMode, authProfile, activeMaktab, getAllSessionResults, getClassResults } = usePortal();

  const presentation = resolvePortalPresentation({
    isSuperAdmin,
    storageMode,
    activeMaktabName: activeMaktab?.name,
    organizationName: db.settings.organizationName,
    umbrellaName: UMBRELLA_NAME,
    profileFullName: authProfile?.full_name,
    profileEmail: authProfile?.email,
    profileRole: authProfile?.role,
    activeSessionName: currentSession?.name,
    activeSessionIsCurrent: currentSession?.isCurrent,
  });

  const allResults = useMemo(() => getAllSessionResults(), [getAllSessionResults]);
  const activeClasses = useMemo(
    () => sortClassesNaturally(db.classes.filter((c) => !isClassArchived(c))),
    [db.classes]
  );

  const metrics = useMemo(() => {
    const totalStudents = allResults.length;
    const activeStudentIds = new Set(allResults.map((r) => r.student.id));
    const totalAttendancePct =
      totalStudents > 0
        ? allResults.reduce((s, r) => s + r.attendance.attendancePercentage, 0) / totalStudents
        : 0;
    const totalExamPct =
      totalStudents > 0
        ? allResults.reduce((s, r) => s + r.exam.examPercentage, 0) / totalStudents
        : 0;
    const totalFees = allResults.reduce((s, r) => s + r.fee.totalApplicableFee, 0);
    const totalCollected = allResults.reduce((s, r) => s + r.fee.totalPaid, 0);
    const totalWaived = allResults.reduce((s, r) => s + r.fee.totalWaived, 0);
    const totalOutstanding = allResults.reduce((s, r) => s + r.fee.outstandingFee, 0);
    const sessionPayments = db.feePayments.filter(
      (p) => p.sessionId === currentSession?.id && activeStudentIds.has(p.studentId)
    );
    const manualCollected = sessionPayments
      .filter((p) => p.entrySource !== 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    const autoCollected = sessionPayments
      .filter((p) => p.entrySource === 'auto_deduct')
      .reduce((s, p) => s + p.amount, 0);
    const feeClearedStudents = allResults.filter(
      (r) => r.fee.status === 'CLEARED' || r.fee.status === 'WAIVED'
    ).length;
    const studentsWithDues = totalStudents - feeClearedStudents;

    const eligibleScorers = allResults
      .filter((r) => r.isRankingEligible)
      .sort((a, b) => b.grandTotal - a.grandTotal);
    const highestEligible = eligibleScorers[0] ?? null;

    return {
      totalStudents,
      totalAttendancePct,
      totalExamPct,
      totalFees,
      totalCollected,
      manualCollected,
      autoCollected,
      totalWaived,
      totalOutstanding,
      feeClearedStudents,
      studentsWithDues,
      highestEligible,
    };
  }, [allResults, db.feePayments, currentSession?.id]);

  const classPerformanceData = useMemo(
    () =>
      activeClasses.map((cls) => {
        const res = getClassResults(cls.id);
        const avgExam = res.length > 0 ? res.reduce((s, r) => s + r.exam.examPercentage, 0) / res.length : 0;
        const avgAtt = res.length > 0 ? res.reduce((s, r) => s + r.attendance.attendancePercentage, 0) / res.length : 0;
        const avgGrand = res.length > 0 ? res.reduce((s, r) => s + r.percentage, 0) / res.length : 0;
        return {
          id: cls.id,
          name: cls.name,
          shortName: cls.code,
          students: res.length,
          avgExam: Number(avgExam.toFixed(1)),
          avgAtt: Number(avgAtt.toFixed(1)),
          avgGrand: Number(avgGrand.toFixed(1)),
          eligible: res.filter((r) => r.isRankingEligible).length,
          dues: res.filter((r) => r.fee.outstandingFee > 0).length,
        };
      }),
    [activeClasses, getClassResults]
  );

  const feePieData = [
    { name: 'Collected', value: metrics.totalCollected, color: '#059669' },
    { name: 'Waived', value: metrics.totalWaived, color: '#c99722' },
    { name: 'Outstanding', value: metrics.totalOutstanding, color: '#dc2626' },
  ].filter((d) => d.value > 0);

  return (
    <div className="space-y-6 min-w-0 max-w-full overflow-x-clip">
      {/* Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-navy-900 via-navy-800 to-navy-700 p-6 sm:p-7 text-white shadow-card border border-navy-700/80 relative overflow-hidden">
        <div className="absolute -right-12 -top-12 h-44 w-44 rounded-full bg-gold-500/10 blur-2xl pointer-events-none" />
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="min-w-0">
            <Badge variant="gold" className="mb-3">
              {presentation.showSessionSelector ? presentation.sessionPillText : presentation.scopeSubtitle}
            </Badge>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight break-words">
              {presentation.heroTitle}
            </h2>
            <p className="mt-1 text-sm text-cream-200/80">
              {db.settings.appName} — {presentation.heroSubtitle}
            </p>
          </div>

          {metrics.highestEligible ? (
            <div className="rounded-2xl bg-navy-950/60 border border-gold-500/40 px-5 py-4 min-w-[260px]">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gold-300">
                <Award className="h-4 w-4" />
                Highest Eligible Scorer
              </div>
              <p className="mt-1.5 text-lg font-extrabold text-white">
                {metrics.highestEligible.student.fullName}
              </p>
              <p className="text-xs text-cream-200/80">
                {metrics.highestEligible.className} • {formatNumber(metrics.highestEligible.grandTotal)} /{' '}
                {metrics.highestEligible.grandMaxMarks} ({formatNumber(metrics.highestEligible.percentage)}%) •{' '}
                {ordinalSuffix(metrics.highestEligible.officialRank)}
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-navy-950/50 border border-navy-600/60 px-5 py-4 min-w-[240px]">
              <p className="text-xs font-semibold uppercase tracking-wide text-gold-300">Getting Started</p>
              <p className="mt-1 text-sm text-cream-100">
                Enroll students, add subjects, record attendance & clear fees to generate official rankings.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Quick Actions */}
      <div className="flex flex-wrap gap-2.5">
        <Link to="/students?new=1" className="btn-gold">
          <UserPlus className="h-4 w-4" /> Add Student
        </Link>
        <Link to="/classes?new=1" className="btn-secondary">
          <Plus className="h-4 w-4" /> Add Class
        </Link>
        <Link to="/subjects?new=1" className="btn-secondary">
          <GraduationCap className="h-4 w-4" /> Add Subject
        </Link>
        <Link to="/attendance" className="btn-secondary">
          <CalendarCheck className="h-4 w-4" /> Record Attendance
        </Link>
        <Link to="/fees" className="btn-secondary">
          <Wallet className="h-4 w-4" /> Record Fee Payment
        </Link>
        <Link to="/results" className="btn-primary">
          <Award className="h-4 w-4" /> View Results
        </Link>
        <Link to="/reports" className="btn-secondary">
          <FileBarChart2 className="h-4 w-4" /> Print Reports
        </Link>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Students"
          value={metrics.totalStudents}
          subtitle={`${activeClasses.length} active classes`}
          icon={Users}
          accent="navy"
        />
        <StatCard
          label="Average Attendance"
          value={`${formatNumber(metrics.totalAttendancePct, 1)}%`}
          subtitle="Across configured periods"
          icon={CalendarCheck}
          accent="gold"
        />
        <StatCard
          label="Average Exam Score"
          value={`${formatNumber(metrics.totalExamPct, 1)}%`}
          subtitle="Based on entered marks"
          icon={TrendingUp}
          accent="navy"
        />
        <StatCard
          label="Active Classes"
          value={activeClasses.length}
          subtitle="Separate ranking per class"
          icon={BookOpen}
          accent="gold"
        />
      </div>

      {/* Fee KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label="Total Applicable Fees"
          value={formatCurrency(metrics.totalFees)}
          subtitle={currentSession?.name}
          icon={Wallet}
          accent="navy"
        />
        <StatCard
          label="Total Fees Collected"
          value={formatCurrency(metrics.totalCollected)}
          subtitle={`Manual ${formatCurrency(metrics.manualCollected)} • Auto ${formatCurrency(metrics.autoCollected)}${metrics.totalWaived > 0 ? ` • Waived ${formatCurrency(metrics.totalWaived)}` : ''}`}
          icon={CheckCircle2}
          accent="green"
        />
        <StatCard
          label="Outstanding Fees"
          value={formatCurrency(metrics.totalOutstanding)}
          subtitle="Pending dues balance"
          icon={AlertCircle}
          accent="red"
        />
        <StatCard
          label="Ranking Fee Status"
          value={`${metrics.feeClearedStudents} / ${metrics.totalStudents}`}
          subtitle={`${metrics.studentsWithDues} students with dues`}
          icon={Award}
          accent={metrics.studentsWithDues > 0 ? 'red' : 'green'}
        />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="card p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-navy-900">Class-wise Performance</h3>
              <p className="text-xs text-navy-500">Average examination vs attendance percentage</p>
            </div>
          </div>
          {metrics.totalStudents === 0 ? (
            <EmptyState
              icon={TrendingUp}
              title="No performance data yet"
              description="Enroll students and record attendance or marks to view live class-wise analytics."
              action={
                <Link to="/students?new=1" className="btn-primary">
                  <UserPlus className="h-4 w-4" /> Enroll First Student
                </Link>
              }
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={classPerformanceData} margin={{ top: 10, right: 16, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e3dcc9" />
                  <XAxis dataKey="shortName" tick={{ fontSize: 12, fill: '#334e68' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#334e68' }} />
                  <Tooltip
                    contentStyle={{ borderRadius: 12, borderColor: '#e3dcc9', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="avgExam" name="Avg Exam %" fill="#0b1e33" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="avgAtt" name="Avg Attendance %" fill="#c99722" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="avgGrand" name="Avg Overall %" fill="#059669" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card p-5">
          <div className="mb-4">
            <h3 className="text-base font-bold text-navy-900">Fee Collection Breakdown</h3>
            <p className="text-xs text-navy-500">Collected, waived & outstanding amounts</p>
          </div>
          {feePieData.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No fee accounts yet"
              description="Fee distribution will appear automatically once students are enrolled."
            />
          ) : (
            <div className="h-72 w-full flex flex-col">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={feePieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={56}
                    outerRadius={88}
                    paddingAngle={3}
                  >
                    {feePieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: number) => formatCurrency(val)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Class Summary Table */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-cream-200">
          <div>
            <h3 className="text-base font-bold text-navy-900">Classes Overview</h3>
            <p className="text-xs text-navy-500">Each class maintains independent results and official merit rankings</p>
          </div>
          <Link to="/classes" className="text-xs font-bold text-navy-700 hover:text-gold-600">
            Manage Classes →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="table-header">
              <tr>
                <th className="px-5 py-3">Class</th>
                <th className="px-4 py-3 text-center">Students</th>
                <th className="px-4 py-3 text-center">Avg Attendance</th>
                <th className="px-4 py-3 text-center">Avg Exam</th>
                <th className="px-4 py-3 text-center">Eligible</th>
                <th className="px-4 py-3 text-center">With Dues</th>
                <th className="px-5 py-3 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {classPerformanceData.map((row) => (
                <tr key={row.id} className="hover:bg-cream-50/70">
                  <td className="px-5 py-3.5 font-bold text-navy-900">{row.name}</td>
                  <td className="px-4 py-3.5 text-center">{row.students}</td>
                  <td className="px-4 py-3.5 text-center">{row.avgAtt}%</td>
                  <td className="px-4 py-3.5 text-center">{row.avgExam}%</td>
                  <td className="px-4 py-3.5 text-center">
                    <Badge variant="green">{row.eligible}</Badge>
                  </td>
                  <td className="px-4 py-3.5 text-center">
                    {row.dues > 0 ? <Badge variant="red">{row.dues}</Badge> : <Badge variant="green">0</Badge>}
                  </td>
                  <td className="px-5 py-3.5 text-end">
                    <Link to={`/results?classId=${row.id}`} className="text-xs font-bold text-navy-700 hover:text-gold-600">
                      Results & Merit →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
