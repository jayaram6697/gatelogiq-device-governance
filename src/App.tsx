import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import './App.css'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/authContext'
import { Layout } from './components/Layout'
import { DashboardPage } from './pages/DashboardPage'
import { DevicesPage } from './pages/DevicesPage'
import { DeviceDetailsPage } from './pages/DeviceDetailsPage'
import { ApprovalsPage } from './pages/ApprovalsPage'
import { PoliciesPage } from './pages/PoliciesPage'
import { AuditReportsPage } from './pages/AuditReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { LoginPage } from './pages/LoginPage'
import { AdminAccessPage } from './pages/AdminAccessPage'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return user ? children : <Navigate to="/login" replace />
}

function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { user } = useAuth()
  return user?.role.permissions.includes(permission) ? children : <Navigate to="/" replace />
}

function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return user?.role.id === 'role-platform-admin' ? children : <Navigate to="/" replace />
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="login" element={<LoginPage />} />
          <Route element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<DashboardPage />} />
            <Route path="devices" element={<DevicesPage />} />
            <Route path="devices/:id" element={<DeviceDetailsPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="policies" element={<PoliciesPage />} />
            <Route path="audit" element={<AuditReportsPage />} />
            <Route path="alerts" element={<Navigate to="/audit?tab=alerts" replace />} />
            <Route path="settings" element={<RequirePermission permission="settings.manage"><SettingsPage /></RequirePermission>} />
            <Route path="settings/admin-access" element={<RequirePlatformAdmin><AdminAccessPage /></RequirePlatformAdmin>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
