// Snake case to camelCase conversion utility
function toCamelCase(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())
}

function snakeToCamel<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    const camelKey = toCamelCase(key)
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      result[camelKey] = snakeToCamel(value as Record<string, unknown>)
    } else if (Array.isArray(value)) {
      result[camelKey] = value.map((item) =>
        item && typeof item === 'object' ? snakeToCamel(item as Record<string, unknown>) : item
      )
    } else {
      result[camelKey] = value
    }
  }
  return result
}

function snakeToCamelArray<T extends Record<string, unknown>>(arr: T[]): Record<string, unknown>[] {
  return arr.map((item) => snakeToCamel(item))
}

import {
  User,
  Category,
  Ticket,
  TicketMessage,
  TicketEvent,
  PaginatedResponse,
  AnalyticsOverview,
  AnalyticsStatusItem,
  AnalyticsPriorityItem,
  AnalyticsTrendItem,
  AnalyticsResolution,
  AnalyticsAgent,
  AnalyticsCategory,
  AnalyticsInsights,
} from './types'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000/api'

function transformTicketData<T extends Record<string, unknown>>(data: T): T {
  return snakeToCamel(data) as T
}

function transformTicketArray<T extends Record<string, unknown>>(data: T[]): T[] {
  return snakeToCamelArray(data) as T[]
}

class ApiClient {
  private token: string | null = null

  setToken(token: string | null) {
    this.token = token
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      ...options.headers,
    }

    if (this.token) {
      ;(headers as Record<string, string>)['Authorization'] = `Bearer ${this.token}`
    }

    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
    })

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}))
      const error = new Error(errorData.error || `HTTP ${response.status}`) as Error & {
        status: number
        code?: string
        details?: Array<{ field: string; message: string }>
      }
      error.status = response.status
      error.code = errorData.code
      error.details = errorData.details
      throw error
    }

    if (response.status === 204) {
      return undefined as T
    }

    return response.json()
  }

  // Auth
  async login(email: string, password: string) {
    return this.request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
  }

  // Tickets
  async getTickets(params?: {
    status?: string
    priority?: string
    categoryId?: string
    assignedAgentId?: string
    customerId?: string
    page?: number
    limit?: number
    sortBy?: string
    sortOrder?: 'ASC' | 'DESC'
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    const response = await this.request<PaginatedResponse<Record<string, unknown>>>(`/tickets${query}`)
    return {
      ...response,
      data: transformTicketArray(response.data) as unknown as Ticket[],
    }
  }

  async getTicket(id: number) {
    const response = await this.request<Record<string, unknown>>(`/tickets/${id}`)
    const transformed = transformTicketData(response)
    return transformed as unknown as Ticket & { messages: TicketMessage[]; events: TicketEvent[] }
  }

  async createTicket(data: {
    categoryId: number
    subject: string
    description: string
    product?: string
    priority?: 'low' | 'medium' | 'high' | 'critical'
    channel?: 'email' | 'phone' | 'chat' | 'social_media'
  }) {
    const response = await this.request<Record<string, unknown>>('/tickets', {
      method: 'POST',
      body: JSON.stringify(data),
    })
    return transformTicketData(response) as unknown as Ticket
  }

  async updateTicket(
    id: number,
    data: Partial<{
      subject: string
      description: string
      product: string | null
      priority: 'low' | 'medium' | 'high' | 'critical'
      status: 'open' | 'assigned' | 'in_progress' | 'waiting_customer' | 'resolved' | 'closed'
      categoryId: number
      assignedAgentId: number | null
    }>
  ) {
    const response = await this.request<Record<string, unknown>>(`/tickets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    })
    return transformTicketData(response) as unknown as Ticket
  }

  async addMessage(
    ticketId: number,
    data: { message: string; isInternal?: boolean }
  ) {
    return this.request<TicketMessage>(`/tickets/${ticketId}/messages`, {
      method: 'POST',
      body: JSON.stringify(data),
    })
  }

  // Users
  async getUsers(params?: {
    role?: string
    isActive?: boolean
    page?: number
    limit?: number
    search?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    const response = await this.request<PaginatedResponse<Record<string, unknown>>>(`/users${query}`)
    return {
      ...response,
      data: transformTicketArray(response.data) as unknown as User[],
    }
  }

  // Categories
  async getCategories() {
    const response = await this.request<Record<string, unknown>[]>('/categories')
    return transformTicketArray(response) as unknown as Category[]
  }

  // Analytics
  async getAnalyticsOverview(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsOverview>(`/analytics/overview${query}`)
  }

  async getAnalyticsStatus(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsStatusItem[]>(`/analytics/status${query}`)
  }

  async getAnalyticsPriority(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsPriorityItem[]>(`/analytics/priority${query}`)
  }

  async getAnalyticsTrends(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsTrendItem[]>(`/analytics/trends${query}`)
  }

  async getAnalyticsResolution(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsResolution>(`/analytics/resolution${query}`)
  }

  async getAnalyticsAgents(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsAgent[]>(`/analytics/agents${query}`)
  }

  async getAnalyticsCategories(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsCategory[]>(`/analytics/categories${query}`)
  }

  async getAnalyticsInsights(params?: {
    period?: '7d' | '30d' | '90d' | 'all'
    startDate?: string
    endDate?: string
  }) {
    const searchParams = new URLSearchParams()
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.set(key, String(value))
        }
      })
    }
    const query = searchParams.toString() ? `?${searchParams.toString()}` : ''
    return this.request<AnalyticsInsights>(`/analytics/insights${query}`)
  }

  // ML Intent Classification
  async predictIntent(text: string, ticketId?: number) {
    return this.request<{
      predictionId: number | null
      predictedIntent: string
      confidence: number
      topPredictions: Array<{
        intent: string
        confidence: number
        supportflowCategory: string | null
      }>
      supportflowCategory: string | null
      bitextCategory: string | null
      mapped: boolean
      lowConfidence: boolean
      confidenceThreshold: number
      latencyMs: number
      disclaimer: string
    }>('/ml/intent/predict', {
      method: 'POST',
      body: JSON.stringify({ text, ticketId }),
    })
  }

  async submitMlFeedback(predictionId: number, status: 'accepted' | 'rejected') {
    return this.request<{ id: number; status: string }>('/ml/intent/feedback', {
      method: 'POST',
      body: JSON.stringify({ predictionId, status }),
    })
  }

  // ML Evaluation (admin only)
  async getMlEvaluationOverview() {
    return this.request<{
      totalPredictions: number
      acceptedPredictions: number
      rejectedPredictions: number
      undecidedPredictions: number
      acceptanceRate: number
      rejectionRate: number
      averageConfidence: number
    }>('/ml/evaluation/overview')
  }

  async getMlEvaluationIntents() {
    return this.request<Array<{
      intent: string
      predictionCount: number
      acceptedCount: number
      rejectedCount: number
      acceptanceRate: number
      averageConfidence: number
    }>>('/ml/evaluation/intents')
  }

  async getMlEvaluationConfidence() {
    return this.request<Array<{
      confidenceBand: string
      predictionCount: number
      acceptedCount: number
      rejectedCount: number
      acceptanceRate: number
    }>>('/ml/evaluation/confidence')
  }

  // ML Monitoring (admin only)
  async getMlHealth() {
    return this.request<{
      serviceStatus: 'online' | 'offline' | 'starting'
      processAlive: boolean
      modelLoaded: boolean
      modelName: string
      modelVersion: string
      uptimeMs: number | null
      startedAt: string | null
      totalPredictions: number
      successfulPredictions: number
      failedPredictions: number
      lastSuccessfulPrediction: string | null
      lastError: string | null
      averageLatencyMs: number
    }>('/ml/health')
  }

  async getMlModelInfo() {
    return this.request<{
      name: string
      version: string
      type: string
      trainingDataset: string
      trainingDate: string
      nIntents: number
      externalAccuracy: number
      externalMacroF1: number
      externalWeightedF1: number
      intentCount: number
      trainSamples: number
      valSamples: number
      featureSet: string
      disclaimer: string
    }>('/ml/model')
  }

  async getMlMonitoring() {
    return this.request<{
      predictions: {
        total: number
        accepted: number
        rejected: number
        undecided: number
        successRate: number
      }
      confidence: {
        average: number
        lowConfidenceCount: number
        lowConfidenceRate: number
      }
      latency: {
        averageMs: number
        maxMs: number
      }
      recentPredictions: Array<{
        id: number
        predictedIntent: string
        confidence: number
        suggestedCategory: string | null
        status: string
        latencyMs: number | null
        createdAt: string
      }>
    }>('/ml/monitoring')
  }
}

export const api = new ApiClient()
