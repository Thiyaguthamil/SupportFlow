import { Ticket } from './types'

export function getStatusBadge(status: Ticket['status']): string {
  const badges: Record<string, string> = {
    open: 'badge-gray',
    assigned: 'badge-primary',
    in_progress: 'badge-warning',
    waiting_customer: 'badge-warning',
    resolved: 'badge-success',
    closed: 'badge-gray',
  }
  return badges[status] || 'badge-gray'
}

export function formatStatus(status: Ticket['status']): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
}

export function getPriorityBadge(priority: Ticket['priority']): string {
  const badges: Record<string, string> = {
    low: 'badge-gray',
    medium: 'badge-warning',
    high: 'badge-danger',
    critical: 'badge-danger',
  }
  return badges[priority] || 'badge-gray'
}

export function formatDate(dateStr: string): string {
  try {
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
  } catch {
    return '—'
  }
}

export function formatDateTime(dateStr: string | undefined | null): string {
  if (!dateStr) return '—'
  try {
    return new Date(dateStr).toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

export function formatIntent(intent: string): string {
  return intent.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
}

export interface ConfidenceBand {
  confidenceBand: string
  predictionCount: number
  acceptedCount: number
  rejectedCount: number
  acceptanceRate: number
}
