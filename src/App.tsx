import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PortalProvider } from '@/context/PortalContext';
import { AuthGate } from '@/components/auth/AuthGate';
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

export function App() {
  return (
    <AuthGate>
      <PortalProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/classes" element={<ClassesPage />} />
              <Route path="/students" element={<StudentsPage />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route path="/subjects" element={<SubjectsExamsPage />} />
              <Route path="/fees" element={<FeesPage />} />
              <Route path="/results" element={<ResultsPage />} />
              <Route path="/results/:studentId" element={<StudentResultPage />} />
              <Route path="/merit-list" element={<MeritListPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/super-admin" element={<SuperAdminPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </PortalProvider>
    </AuthGate>
  );
}

export default App;
