import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { api } from '../api'
import { Ticket } from '../types'
import { formatStatus, getStatusBadge, getPriorityBadge, formatDate } from '../utils'

interface DashboardStats {
  assigned: number
  needingResponse: number
  waitingCustomer: number
  resolvedThisWeek: number
}

export function AgentDashboard() {
  const { user, isAuthenticated } = useAuth()
  const [stats, setStats] = useState<DashboardStats>({
    assigned: 0,
    needingResponse: 0,
    waitingCustomer: 0,
    resolvedThisWeek: 0,
  })
  const [recentTickets, setRecentTickets] = useState<Ticket[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'agent') return

    async function fetchDashboardData() {
      try {
        setIsLoading(true)
        setError(null)

        const response = await api.getTickets({
          limit: 50,
          sortBy: 'created_at',
          sortOrder: 'DESC',
        })
        const tickets = response.data

        const now = new Date()
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)

        const assigned = tickets.filter((t: Ticket) => t.assignedAgentId === user?.id).length
        const needingResponse = tickets.filter(
          (t: Ticket) => t.assignedAgentId === user?.id && (t.status === 'open' || t.status === 'assigned')
        ).length
        const waitingCustomer = tickets.filter(
          (t: Ticket) => t.assignedAgentId === user?.id && t.status === 'waiting_customer'
        ).length
        const resolvedThisWeek = tickets.filter(
          (t: Ticket) => t.assignedAgentId === user?.id && t.status === 'resolved' && t.resolvedAt && new Date(t.resolvedAt) >= weekAgo
        ).length

        setStats({ assigned, needingResponse, waitingCustomer, resolvedThisWeek })

        const assignedTickets = tickets
          .filter((t: Ticket) => t.assignedAgentId === user?.id)
          .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())

        setRecentTickets(assignedTickets.slice(0, 10))
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load dashboard'
        setError(message)
        console.error('Agent Dashboard error:', err)
      } finally {
        setIsLoading(false)
      }
    }

    fetchDashboardData()
  }, [isAuthenticated, user])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="card p-6">
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
          <p className="font-medium">Failed to load dashboard</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Agent Queue</h1>
        <p className="text-gray-500 mt-1">Manage your assigned tickets and queue</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <Link to="/tickets?assignment=assigned" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Assigned to Me</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.assigned}</p>
        </Link>
        <Link to="/tickets?status=open&status=assigned" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Needing Response</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.needingResponse}</p>
        </Link>
        <Link to="/tickets?status=waiting_customer" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Waiting for Customer</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.waitingCustomer}</p>
        </Link>
        <Link to="/tickets?status=resolved" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Resolved This Week</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.resolvedThisWeek}</p>
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="card">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">My Assigned Tickets</h2>
              <Link to="/tickets?assignment=assigned" className="text-sm text-primary-600 hover:text-primary-700">View all</Link>
            </div>
            {recentTickets.length === 0 ? (
              <div className="p-6 text-center text-gray-500">
                <p className="text-lg">No assigned tickets</p>
                <p className="text-sm mt-1">Tickets assigned to you will appear here</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Ticket #</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Subject</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Priority</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {recentTickets.slice(0, 8).map((ticket) => (
                      <tr key={ticket.id} className="hover:bg-gray-50">
                        <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                          <Link to={`/tickets/${ticket.id}`} className="text-primary-600 hover:text-primary-900">
                            {ticket.ticketNumber}
                          </Link>
                        </td>
                        <td className="px-6 py-4 text-sm text-gray-900 max-w-xs truncate">
                          <Link to={`/tickets/${ticket.id}`} className="hover:text-primary-600">
                            {ticket.subject}
                          </Link>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                          {ticket.customerFirstName} {ticket.customerLastName}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={`badge ${getPriorityBadge(ticket.priority)}`}>
                            {ticket.priority.charAt(0).toUpperCase() + ticket.priority.slice(1)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={getStatusBadge(ticket.status)}>
                            {formatStatus(ticket.status)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                          {formatDate(ticket.updatedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Queue Actions</h2>
            <div className="space-y-3">
              <Link to="/tickets?status=open" className="btn-primary w-full block text-center">
                View Open Tickets
              </Link>
              <Link to="/tickets?status=waiting_customer" className="btn-secondary w-full block text-center">
                Check Waiting for Customer
              </Link>
              <Link to="/tickets" className="btn-secondary w-full block text-center">
                View All Tickets
              </Link>
            </div>
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Priority Guide</h2>
            <div className="space-y-2 text-sm text-gray-600">
              <div className="flex items-center gap-2">
                <span className="badge badge-danger">Critical</span>
                <span>Immediate attention required</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="badge badge-danger">High</span>
                <span>Respond within 4 hours</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="badge badge-warning">Medium</span>
                <span>Respond within 24 hours</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="badge badge-gray">Low</span>
                <span>Respond within 72 hours</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
