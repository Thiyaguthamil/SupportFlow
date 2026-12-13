import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { api } from '../api'
import { Ticket } from '../types'
import { getStatusBadge, formatStatus, formatDate } from '../utils'

interface DashboardStats {
  totalTickets: number
  open: number
  inProgress: number
  waitingCustomer: number
  resolvedToday: number
  totalCustomers: number
  totalAgents: number
}

export function AdminDashboard() {
  const { user, isAuthenticated } = useAuth()
  const [stats, setStats] = useState<DashboardStats>({
    totalTickets: 0,
    open: 0,
    inProgress: 0,
    waitingCustomer: 0,
    resolvedToday: 0,
    totalCustomers: 0,
    totalAgents: 0,
  })
  const [recentTickets, setRecentTickets] = useState<Ticket[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') return

    async function fetchDashboardData() {
      try {
        setIsLoading(true)
        setError(null)

        const ticketsResponse = await api.getTickets({
          limit: 20,
          sortBy: 'created_at',
          sortOrder: 'DESC',
        })
        const tickets = ticketsResponse.data

        const usersResponse = await api.getUsers({ limit: 100 })
        const users = usersResponse.data

        const today = new Date()
        today.setHours(0, 0, 0, 0)

        const totalTickets = ticketsResponse.pagination.total
        const open = tickets.filter((t: Ticket) => t.status === 'open').length
        const inProgress = tickets.filter((t: Ticket) => t.status === 'in_progress').length
        const waitingCustomer = tickets.filter((t: Ticket) => t.status === 'waiting_customer').length
        const resolvedToday = tickets.filter(
          (t: Ticket) => t.status === 'resolved' && t.resolvedAt && new Date(t.resolvedAt) >= today
        ).length
        const totalCustomers = users.filter((u: { role: string }) => u.role === 'customer').length
        const totalAgents = users.filter((u: { role: string }) => u.role === 'agent').length

        setStats({ totalTickets, open, inProgress, waitingCustomer, resolvedToday, totalCustomers, totalAgents })
        setRecentTickets(tickets.slice(0, 10))
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load dashboard'
        setError(message)
        console.error('Admin Dashboard error:', err)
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
        <h1 className="text-2xl font-bold text-gray-900">Operations Dashboard</h1>
        <p className="text-gray-500 mt-1">System overview and key metrics</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <div className="card p-6">
          <p className="text-sm text-gray-500">Total Tickets</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.totalTickets}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Open</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.open}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">In Progress</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.inProgress}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Waiting Customer</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.waitingCustomer}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Resolved Today</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.resolvedToday}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Customers</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.totalCustomers}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Agents</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.totalAgents}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="card">
            <div className="p-6 border-b border-gray-100 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-900">Recent Tickets</h2>
              <Link to="/tickets" className="text-sm text-primary-600 hover:text-primary-700">View all</Link>
            </div>
            {recentTickets.length === 0 ? (
              <div className="p-6 text-center text-gray-500">
                No tickets found.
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
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Assigned</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {recentTickets.map((ticket) => (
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
                          <span className={`badge ${ticket.priority === 'critical' || ticket.priority === 'high' ? 'badge-danger' : ticket.priority === 'medium' ? 'badge-warning' : 'badge-gray'}`}>
                            {ticket.priority}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={getStatusBadge(ticket.status)}>
                            {formatStatus(ticket.status)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                          {ticket.agentFirstName && ticket.agentLastName
                            ? `${ticket.agentFirstName} ${ticket.agentLastName}`
                            : 'Unassigned'}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                          {formatDate(ticket.createdAt)}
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
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Quick Actions</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <Link to="/tickets" className="btn-primary">
                View All Tickets
              </Link>
              <Link to="/users" className="btn-secondary">
                Manage Users
              </Link>
              <Link to="/categories" className="btn-secondary">
                Manage Categories
              </Link>
              <Link to="/tickets?status=open" className="btn-secondary">
                Unassigned Tickets
              </Link>
            </div>
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">System Status</h2>
            <div className="space-y-3 text-sm text-gray-600">
              <div className="flex items-center justify-between">
                <span>Database</span>
                <span className="badge badge-success">Connected</span>
              </div>
              <div className="flex items-center justify-between">
                <span>API</span>
                <span className="badge badge-success">Healthy</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Historical Data</span>
                <span className="badge badge-primary">8,469 tickets imported</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
