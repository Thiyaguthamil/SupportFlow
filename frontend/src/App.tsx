import { Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from './auth'
import { ProtectedRoute } from './components/ProtectedRoute'
import { Layout } from './components/Layout'
import { CustomerDashboard } from './pages/CustomerDashboard'
import { AgentDashboard } from './pages/AgentDashboard'
import { AdminDashboard } from './pages/AdminDashboard'
import { AdminAnalyticsDashboard } from './pages/AdminAnalyticsDashboard'
import { MLEvaluation } from './pages/MLEvaluation'
import { MLMonitoring } from './pages/MLMonitoring'
import { TicketsList } from './pages/TicketsList'
import { TicketDetail } from './pages/TicketDetail'
import { CreateTicket } from './pages/CreateTicket'
import { Login } from './pages/Login'

function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            {/* Root redirect */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            {/* Customer routes */}
            <Route element={<ProtectedRoute allowedRoles={['customer']} />}>
              <Route path="/dashboard" element={<CustomerDashboard />} />
              <Route path="/tickets/new" element={<CreateTicket />} />
            </Route>
            {/* Agent routes */}
            <Route element={<ProtectedRoute allowedRoles={['agent', 'admin']} />}>
              <Route path="/dashboard" element={<AgentDashboard />} />
              <Route path="/tickets" element={<TicketsList />} />
            </Route>
            {/* Admin routes */}
            <Route element={<ProtectedRoute allowedRoles={['admin']} />}>
              <Route path="/dashboard" element={<AdminDashboard />} />
              <Route path="/analytics" element={<AdminAnalyticsDashboard />} />
              <Route path="/ml-evaluation" element={<MLEvaluation />} />
              <Route path="/ml-monitoring" element={<MLMonitoring />} />
              <Route path="/users" element={<div className="card p-6"><h2 className="text-lg font-semibold mb-4">Users Management</h2><p className="text-gray-500">Coming soon</p></div>} />
              <Route path="/categories" element={<div className="card p-6"><h2 className="text-lg font-semibold mb-4">Categories Management</h2><p className="text-gray-500">Coming soon</p></div>} />
            </Route>
            {/* Shared routes accessible by agent and admin */}
            <Route element={<ProtectedRoute allowedRoles={['agent', 'admin']} />}>
              <Route path="/tickets/:id" element={<TicketDetail />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </AuthProvider>
  )
}

export default App
