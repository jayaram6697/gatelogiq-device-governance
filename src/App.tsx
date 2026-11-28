import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import './App.css'
import { Layout } from './components/Layout'
import { PlaceholderPage } from './pages/PlaceholderPage'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<PlaceholderPage title="Dashboard" actionLabel="Create report" description="Dashboard content will appear here." />} />
          <Route path="devices" element={<PlaceholderPage title="Devices" actionLabel="Add device" description="No devices to show." />} />
          <Route path="devices/:id" element={<PlaceholderPage title="Device" actionLabel="Run action" description="Device details will appear here." />} />
          <Route path="approvals" element={<PlaceholderPage title="Approvals" actionLabel="Review all" description="No approvals need attention." />} />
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
