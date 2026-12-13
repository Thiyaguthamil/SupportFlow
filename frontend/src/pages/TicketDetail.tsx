import { useEffect, useState, useCallback } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useAuth } from '../auth'
import { api } from '../api'
import { Ticket, TicketMessage, TicketEvent } from '../types'
import { ClassificationAssistant } from '../components/ClassificationAssistant'
import { formatStatus, getStatusBadge, getPriorityBadge, formatDateTime } from '../utils'

export function TicketDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [messages, setMessages] = useState<TicketMessage[]>([])
  const [events, setEvents] = useState<TicketEvent[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [newMessage, setNewMessage] = useState('')
  const [isSending, setIsSending] = useState(false)

  const fetchTicket = useCallback(async () => {
    if (!id) return
    try {
      setIsLoading(true)
      setError(null)
      const data = await api.getTicket(Number(id))
      setTicket(data)
      setMessages(data.messages || [])
      setEvents(data.events || [])
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load ticket'
      setError(message)
    } finally {
      setIsLoading(false)
    }
  }, [id])

  useEffect(() => {
    fetchTicket()
  }, [fetchTicket])

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newMessage.trim() || !id) return

    try {
      setIsSending(true)
      const message = await api.addMessage(Number(id), { message: newMessage.trim() })
      setMessages((prev) => [...prev, message])
      setNewMessage('')
      // Refresh ticket to get updated status
      const updatedTicket = await api.getTicket(Number(id))
      setTicket(updatedTicket)
      setMessages(updatedTicket.messages || [])
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send message'
      alert(message)
    } finally {
      setIsSending(false)
    }
  }

  const handleStatusChange = async (newStatus: Ticket['status']) => {
    if (!ticket) return
    try {
      const updated = await api.updateTicket(ticket.id, { status: newStatus })
      setTicket(updated)
      fetchTicket()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update status'
      alert(message)
    }
  }

  const handlePriorityChange = async (newPriority: Ticket['priority']) => {
    if (!ticket) return
    try {
      const updated = await api.updateTicket(ticket.id, { priority: newPriority })
      setTicket(updated)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update priority'
      alert(message)
    }
  }

  const handleAcceptSuggestion = async (categoryId: number) => {
    if (!ticket) return
    try {
      const updated = await api.updateTicket(ticket.id, { categoryId })
      setTicket(updated)
      fetchTicket()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update category'
      alert(message)
    }
  }

  const canEdit = user && (
    (user.role === 'admin') ||
    (user.role === 'agent' && ticket?.assignedAgentId === user.id) ||
    (user.role === 'customer' && ticket?.customerId === user.id)
  )

  const canChangeStatus = user && (
    (user.role === 'admin') ||
    (user.role === 'agent' && ticket?.assignedAgentId === user.id)
  )

  const canChangePriority = user && (
    (user.role === 'admin') ||
    (user.role === 'agent' && ticket?.assignedAgentId === user.id)
  )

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
          <p className="font-medium">Failed to load ticket</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    )
  }

  if (!ticket) {
    return (
      <div className="card p-6 text-center text-gray-500">
        Ticket not found
      </div>
    )
  }

  const isCustomer = user?.role === 'customer'
  const isAgent = user?.role === 'agent' || user?.role === 'admin'

  const validStatusTransitions: Record<Ticket['status'], Ticket['status'][]> = {
    open: ['assigned', 'in_progress', 'waiting_customer', 'closed'],
    assigned: ['in_progress', 'waiting_customer', 'open', 'closed'],
    in_progress: ['waiting_customer', 'resolved', 'closed'],
    waiting_customer: ['in_progress', 'resolved', 'closed'],
    resolved: ['closed', 'waiting_customer'],
    closed: [],
  }

  const availableStatuses = validStatusTransitions[ticket.status] || []

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <Link to="/tickets" className="text-sm text-gray-500 hover:text-gray-700 mb-2 inline-block">
            ← Back to Tickets
          </Link>
          <h1 className="text-2xl font-bold text-gray-900">Ticket {ticket.ticketNumber}</h1>
        </div>
        <div className="flex gap-2">
          {canEdit && (
            <button className="btn-secondary">Edit Details</button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          <div className="card p-6">
            <div className="flex items-start justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Details</h2>
              <div className="flex gap-2">
                {canChangeStatus && (
                  <select
                    value={ticket.status}
                    onChange={(e) => handleStatusChange(e.target.value as Ticket['status'])}
                    className="input w-auto text-sm"
                  >
                    {availableStatuses.map((s) => (
                      <option key={s} value={s}>{formatStatus(s)}</option>
                    ))}
                  </select>
                )}
                {canChangePriority && (
                  <select
                    value={ticket.priority}
                    onChange={(e) => handlePriorityChange(e.target.value as Ticket['priority'])}
                    className="input w-auto text-sm"
                  >
                    {['low', 'medium', 'high', 'critical'].map((p) => (
                      <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-gray-500">Subject</dt>
                <dd className="mt-1 text-sm text-gray-900 font-medium">{ticket.subject}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Category</dt>
                <dd className="mt-1 text-sm text-gray-900">{ticket.categoryName}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Priority</dt>
                <dd className="mt-1">
                  <span className={`badge ${getPriorityBadge(ticket.priority)}`}>
                    {ticket.priority.charAt(0).toUpperCase() + ticket.priority.slice(1)}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Status</dt>
                <dd className="mt-1">
                  <span className={getStatusBadge(ticket.status)}>
                    {formatStatus(ticket.status)}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Channel</dt>
                <dd className="mt-1 text-sm text-gray-900">{ticket.channel.replace('_', ' ')}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Assigned Agent</dt>
                <dd className="mt-1 text-sm text-gray-900">
                  {ticket.agentFirstName && ticket.agentLastName
                    ? `${ticket.agentFirstName} ${ticket.agentLastName}`
                    : 'Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Created</dt>
                <dd className="mt-1 text-sm text-gray-900">{formatDateTime(ticket.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Last Updated</dt>
                <dd className="mt-1 text-sm text-gray-900">{formatDateTime(ticket.updatedAt)}</dd>
              </div>
              {ticket.firstResponseAt && (
                <div>
                  <dt className="text-sm text-gray-500">First Response</dt>
                  <dd className="mt-1 text-sm text-gray-900">{formatDateTime(ticket.firstResponseAt)}</dd>
                </div>
              )}
              {ticket.resolvedAt && (
                <div>
                  <dt className="text-sm text-gray-500">Resolved</dt>
                  <dd className="mt-1 text-sm text-gray-900">{formatDateTime(ticket.resolvedAt)}</dd>
                </div>
              )}
              {ticket.closedAt && (
                <div>
                  <dt className="text-sm text-gray-500">Closed</dt>
                  <dd className="mt-1 text-sm text-gray-900">{formatDateTime(ticket.closedAt)}</dd>
                </div>
              )}
            </dl>
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Description</h2>
            <p className="text-sm text-gray-600 whitespace-pre-wrap">{ticket.description}</p>
          </div>

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Conversation</h2>
            {messages.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-8">No messages yet.</p>
            ) : (
              <div className="space-y-6">
                {messages.map((msg) => (
                  <div key={msg.id} className={`flex ${msg.role === 'customer' ? 'justify-start' : 'justify-end'}`}>
                    <div
                      className={`max-w-3xl rounded-2xl px-4 py-3 ${
                        msg.role === 'customer'
                          ? 'bg-primary-50 text-gray-900 rounded-tl-sm'
                          : 'bg-gray-100 text-gray-900 rounded-tr-sm'
                      } ${msg.isInternal ? 'bg-yellow-50 border border-yellow-200' : ''}`}
                    >
                      <div className="flex items-center gap-2 text-xs text-gray-500 mb-1">
                        <span className="font-medium">{msg.firstName} {msg.lastName}</span>
                        <span>({msg.role})</span>
                        {msg.isInternal && <span className="badge badge-warning">Internal</span>}
                        <span>{formatDateTime(msg.createdAt)}</span>
                      </div>
                      <p className="text-sm whitespace-pre-wrap">{msg.message}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {(isCustomer || isAgent) && (
              <form onSubmit={handleSendMessage} className="mt-6">
                <div className="flex gap-3">
                  <textarea
                    value={newMessage}
                    onChange={(e) => setNewMessage(e.target.value)}
                    placeholder={isCustomer ? 'Type your response...' : 'Type your response (internal messages not shown to customer)...'}
                    rows={3}
                    className="input flex-1 resize-none"
                    disabled={isSending}
                  />
                  <button type="submit" className="btn-primary self-end" disabled={isSending || !newMessage.trim()}>
                    {isSending ? 'Sending...' : 'Send'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Customer Info</h2>
            <dl className="space-y-3">
              <div>
                <dt className="text-sm text-gray-500">Name</dt>
                <dd className="mt-1 text-sm text-gray-900">{ticket.customerFirstName} {ticket.customerLastName}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Email</dt>
                <dd className="mt-1 text-sm text-gray-900">{ticket.customerEmail}</dd>
              </div>
              <div>
                <dt className="text-sm text-gray-500">Phone</dt>
                <dd className="mt-1 text-sm text-gray-900">—</dd>
              </div>
            </dl>
          </div>

          {isAgent && (
            <ClassificationAssistant
              ticketId={ticket.id}
              ticketSubject={ticket.subject}
              ticketDescription={ticket.description}
              currentCategoryName={ticket.categoryName}
              onAcceptSuggestion={handleAcceptSuggestion}
            />
          )}

          <div className="card p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Timeline</h2>
            {events.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">No events yet.</p>
            ) : (
              <div className="space-y-4">
                {events.map((evt) => (
                  <div key={evt.id} className="flex gap-3 text-sm">
                    <div className="flex-shrink-0 w-8 text-right text-gray-400 pt-0.5">
                      {formatDateTime(evt.createdAt).split(', ')[1]}
                    </div>
                    <div className="flex-1 border-l-2 border-gray-200 pl-3">
                      <p className="font-medium text-gray-900">{evt.eventType.replace(/_/g, ' ')}</p>
                      {evt.firstName && (
                        <p className="text-gray-500">by {evt.firstName} {evt.lastName}</p>
                      )}
                      {evt.newValue && (
                        <details className="mt-1">
                          <summary className="text-xs text-gray-400 cursor-pointer">Show details</summary>
                          <pre className="mt-1 text-xs bg-gray-50 p-2 rounded overflow-auto">{JSON.stringify(evt.newValue, null, 2)}</pre>
                        </details>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
