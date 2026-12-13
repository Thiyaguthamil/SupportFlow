import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { api } from '../api'
import { Ticket } from '../types'
import { getStatusBadge, formatStatus, formatDate } from '../utils'

interface DashboardStats {
  myTickets: number
  open: number
  waitingResponse: number
  resolved: number
}

export function CustomerDashboard() {
  const { user, isAuthenticated } = useAuth()
  const [stats, setStats] = useState<DashboardStats>({
    myTickets: 0,
    open: 0,
    waitingResponse: 0,
    resolved: 0,
  })
  const [recentTickets, setRecentTickets] = useState<Ticket[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'customer') return

    async function fetchDashboardData() {
      try {
        setIsLoading(true)
        setError(null)

        const response = await api.getTickets({
          limit: 20,
          sortBy: 'created_at',
          sortOrder: 'DESC',
        })
        const tickets = response.data

        const myTickets = tickets.length
        const open = tickets.filter((t: Ticket) => t.status === 'open').length
        const waitingResponse = tickets.filter((t: Ticket) => t.status === 'waiting_customer').length
        const resolved = tickets.filter((t: Ticket) => t.status === 'resolved').length

        setStats({ myTickets, open, waitingResponse, resolved })
        setRecentTickets(tickets.slice(0, 10))
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load dashboard'
        setError(message)
        console.error('Customer Dashboard error:', err)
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
        <h1 className="text-2xl font-bold text-gray-900">Welcome back, {user?.firstName}</h1>
        <p className="text-gray-500 mt-1">Here's an overview of your support tickets</p>
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <Link to="/tickets" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">My Tickets</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.myTickets}</p>
        </Link>
        <Link to="/tickets?status=open" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Open</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.open}</p>
        </Link>
        <Link to="/tickets?status=waiting_customer" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Waiting for Response</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.waitingResponse}</p>
        </Link>
        <Link to="/tickets?status=resolved" className="card p-6 hover:shadow-md transition-shadow block">
          <p className="text-sm text-gray-500">Resolved</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{stats.resolved}</p>
        </Link>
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
                <p className="text-lg">No tickets yet</p>
                <p className="text-sm mt-1">Create your first ticket to get started</p>
                <Link to="/tickets/new" className="mt-3 inline-block btn-primary">
                  Create Ticket
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Ticket #</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Subject</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {recentTickets.slice(0, 5).map((ticket) => (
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
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className={getStatusBadge(ticket.status)}>
                            {formatStatus(ticket.status)}
                          </span>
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
            <div className="space-y-3">
              <Link to="/tickets/new" className="btn-primary w-full block text-center">
                Create New Ticket
              </Link>
              <Link to="/tickets" className="btn-secondary w-full block text-center">
                View All My Tickets
              </Link>
            </div>
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Need Help?</h2>
            <div className="space-y-3 text-sm text-gray-600">
              <p>• Tickets are typically responded to within 24 hours</p>
              <p>• You'll receive email notifications for updates</p>
              <p>• Check "Waiting for Response" for tickets needing your input</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
