export interface User {
  id: number
  email: string
  firstName: string
  lastName: string
  role: 'customer' | 'agent' | 'admin'
  phone?: string | null
  avatarUrl?: string | null
  createdAt: string
}

export interface Category {
  id: number
  name: string
  description?: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface Ticket {
  id: number
  ticketNumber: string
  customerId: number
  categoryId: number
  subject: string
  description: string
  product?: string | null
  priority: 'low' | 'medium' | 'high' | 'critical'
  status: 'open' | 'assigned' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed'
  channel: 'email' | 'phone' | 'chat' | 'social_media'
  assignedAgentId?: number | null
  createdAt: string
  firstResponseAt?: string | null
  resolvedAt?: string | null
  closedAt?: string | null
  source: 'historical_import' | 'live'
  updatedAt: string
  categoryName?: string
  customerFirstName?: string
  customerLastName?: string
  customerEmail?: string
  agentFirstName?: string | null
  agentLastName?: string | null
}

export interface TicketMessage {
  id: number
  ticketId: number
  senderId: number
  message: string
  isInternal: boolean
  createdAt: string
  firstName: string
  lastName: string
  role: string
}

export interface TicketEvent {
  id: number
  ticketId: number
  userId?: number | null
  eventType: string
  oldValue?: Record<string, unknown> | null
  newValue?: Record<string, unknown> | null
  metadata?: Record<string, unknown> | null
  createdAt: string
  firstName?: string | null
  lastName?: string | null
}

export interface PaginatedResponse<T> {
  data: T[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

export interface AnalyticsOverview {
  totalTickets: number
  openTickets: number
  inProgressTickets: number
  waitingCustomerTickets: number
  resolvedTickets: number
  closedTickets: number
  unassignedTickets: number
  highPriorityTickets: number
  totalCustomers: number
  totalAgents: number
  dateRange: { start: string; end: string }
  includeHistorical: boolean
}

export interface AnalyticsStatusItem {
  status: string
  count: number
}

export interface AnalyticsPriorityItem {
  priority: string
  count: number
}

export interface AnalyticsTrendItem {
  date: string
  count: number
}

export interface AnalyticsResolution {
  resolvedToday: number
  resolvedInPeriod: number
  closedInPeriod: number
  avgResolutionHours: number
  resolutionByDay: Array<{ date: string; count: number }>
  resolutionRate: number
  createdInPeriod: number
}

export interface AnalyticsAgent {
  id: number
  firstName: string
  lastName: string
  email: string
  totalAssigned: number
  openTickets: number
  assignedTickets: number
  inProgressTickets: number
  waitingCustomerTickets: number
  resolvedInPeriod: number
}

export interface AnalyticsCategory {
  id: number
  name: string
  ticketCount: number
}

export interface AnalyticsInsights {
  insights: string[]
}
