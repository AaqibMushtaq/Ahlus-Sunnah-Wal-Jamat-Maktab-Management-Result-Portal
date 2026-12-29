import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { LanguageProvider } from '@/context/LanguageContext';
import { PortalProvider } from '@/context/PortalContext';
import { AuthGate } from '@/components/auth/AuthGate';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { AppLayout } from '@/components/layout/AppLayout';
import { DashboardPage } from '@/pages/DashboardPage';
import { ClassesPage } from '@/pages/ClassesPage';
import { StudentsPage } from '@/pages/StudentsPage';
import { AttendancePage } from '@/pages/AttendancePage';
import { SubjectsExamsPage } from '@/pages/SubjectsExamsPage';
import { FeesPage } from '@/pages/FeesPage';
import { ResultsPage } from '@/pages/ResultsPage';
import { StudentResultPage } from '@/pages/StudentResultPage';
import { MeritListPage } from '@/pages/MeritListPage';
import { ReportsPage } from '@/pages/ReportsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { SuperAdminPage } from '@/pages/SuperAdminPage';
import { ClassDetailPage } from '@/pages/ClassDetailPage';
import { StudentProfilePage } from '@/pages/StudentProfilePage';
import { ExpensesPage } from '@/pages/ExpensesPage';

export function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <AuthGate>
          <PortalProvider>
            <BrowserRouter>
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/dashboard" element={<Navigate to="/" replace />} />
                <Route path="/classes" element={<ClassesPage />} />
                <Route path="/classes/:classId" element={<ClassDetailPage />} />
                <Route path="/students" element={<StudentsPage />} />
                <Route path="/students/:studentId" element={<StudentProfilePage />} />
                <Route path="/attendance" element={<AttendancePage />} />
                <Route path="/subjects" element={<SubjectsExamsPage />} />
                <Route path="/fees" element={<FeesPage />} />
                <Route path="/expenses" element={<ExpensesPage />} />
                <Route path="/results" element={<ResultsPage />} />
                <Route path="/results/:studentId" element={<StudentResultPage />} />
                <Route path="/merit-list" element={<MeritListPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route
                  path="/super-admin"
                  element={
                    <ProtectedRoute requireSuperAdmin>
                      <SuperAdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </PortalProvider>
      </AuthGate>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

export default App;
