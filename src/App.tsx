import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './App.css'
import { Layout } from './components/Layout'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { DashboardPage } from './pages/DashboardPage'
import { DevicesPage } from './pages/DevicesPage'
import { DeviceDetailsPage } from './pages/DeviceDetailsPage'
import { ApprovalsPage } from './pages/ApprovalsPage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="devices" element={<DevicesPage />} />
          <Route path="devices/:id" element={<DeviceDetailsPage />} />
          <Route path="approvals" element={<ApprovalsPage />} />
          <Route path="policies" element={<PlaceholderPage title="Policies" actionLabel="Create policy" description="No policies to show." />} />
          <Route path="audit" element={<PlaceholderPage title="Audit & reports" actionLabel="Create report" description="No reports to show." />} />
          <Route path="settings" element={<PlaceholderPage title="Settings" actionLabel="Save changes" description="Settings content will appear here." />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
