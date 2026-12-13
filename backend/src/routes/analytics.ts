import { Router, Response } from 'express'
import { z } from 'zod'
import { getPool, asDbRows } from '../db'
import { asyncHandler, AuthRequest, requireRole } from '../middleware'

export const analyticsRouter = Router()

const dateRangeSchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  period: z.enum(['7d', '30d', '90d', 'all']).optional(),
  includeHistorical: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
})

function getDateRange(query: z.infer<typeof dateRangeSchema>): { start: Date; end: Date } {
  const end = query.endDate ? new Date(query.endDate) : new Date()
  let start: Date

  if (query.startDate) {
    start = new Date(query.startDate)
  } else if (query.period) {
    start = new Date()
    switch (query.period) {
      case '7d':
        start.setDate(start.getDate() - 7)
        break
      case '30d':
        start.setDate(start.getDate() - 30)
        break
      case '90d':
        start.setDate(start.getDate() - 90)
        break
      case 'all':
        start = new Date(0)
        break
    }
  } else {
    start = new Date(0)
  }

  return { start, end }
}

function getSourceFilter(query: z.infer<typeof dateRangeSchema>): string {
  // For recent periods (7d, 30d, 90d), exclude historical_import by default
  // unless explicitly requested. For 'all' period, include all sources.
  if (query.includeHistorical === true) {
    return '' // no filter
  }
  if (query.period === 'all') {
    return '' // include all for all-time
  }
  // For recent periods, exclude historical_import by default
  return ' AND t.source = "live"'
}

analyticsRouter.get(
  '/overview',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)
    const sourceFilter = getSourceFilter(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    const [totalTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [openTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE status = "open" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [inProgressTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE status = "in_progress" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [waitingTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE status = "waiting_customer" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [resolvedTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE status = "resolved" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [closedTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE status = "closed" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [unassignedTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE assigned_agent_id IS NULL AND status != "closed" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [highPriorityTickets] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE priority IN ("high", "critical") AND status != "closed" AND created_at BETWEEN ? AND ?${sourceFilter}`,
      [startStr, endStr]
    )

    const [totalCustomers] = await pool.execute(
      'SELECT COUNT(*) as count FROM users WHERE role = "customer"'
    )

    const [totalAgents] = await pool.execute(
      'SELECT COUNT(*) as count FROM users WHERE role = "agent"'
    )

    res.json({
      totalTickets: asDbRows(totalTickets)[0].count as number,
      openTickets: asDbRows(openTickets)[0].count as number,
      inProgressTickets: asDbRows(inProgressTickets)[0].count as number,
      waitingCustomerTickets: asDbRows(waitingTickets)[0].count as number,
      resolvedTickets: asDbRows(resolvedTickets)[0].count as number,
      closedTickets: asDbRows(closedTickets)[0].count as number,
      unassignedTickets: asDbRows(unassignedTickets)[0].count as number,
      highPriorityTickets: asDbRows(highPriorityTickets)[0].count as number,
      totalCustomers: asDbRows(totalCustomers)[0].count as number,
      totalAgents: asDbRows(totalAgents)[0].count as number,
      dateRange: { start: start.toISOString(), end: end.toISOString() },
      includeHistorical: dateRange.includeHistorical === true,
    })
  })
)

analyticsRouter.get(
  '/status',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)
    const sourceFilter = getSourceFilter(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    const [rows] = await pool.execute(
      `SELECT status, COUNT(*) as count
       FROM tickets
       WHERE created_at BETWEEN ? AND ?${sourceFilter}
       GROUP BY status
       ORDER BY count DESC`,
      [startStr, endStr]
    )

    res.json(asDbRows(rows))
  })
)

analyticsRouter.get(
  '/priority',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)
    const sourceFilter = getSourceFilter(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    const [rows] = await pool.execute(
      `SELECT priority, COUNT(*) as count
       FROM tickets
       WHERE created_at BETWEEN ? AND ?${sourceFilter}
       GROUP BY priority
       ORDER BY
         CASE priority
           WHEN 'critical' THEN 1
           WHEN 'high' THEN 2
           WHEN 'medium' THEN 3
           WHEN 'low' THEN 4
         END`,
      [startStr, endStr]
    )

    res.json(asDbRows(rows))
  })
)

analyticsRouter.get(
  '/trends',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    const [rows] = await pool.execute(
      `SELECT DATE(created_at) as date, COUNT(*) as count
       FROM tickets
       WHERE created_at BETWEEN ? AND ? AND source = "live"
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [startStr, endStr]
    )

    res.json(asDbRows(rows))
  })
)

analyticsRouter.get(
  '/resolution',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    // Resolution metrics use resolved_at/closed_at for time filtering
    // but we should still respect source filter for the tickets themselves
    const [resolvedToday] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE status = "resolved"
       AND resolved_at IS NOT NULL
       AND DATE(resolved_at) = DATE(?)
       AND source = "live"`,
      [endStr]
    )

    const [resolvedInPeriod] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE status = "resolved"
       AND resolved_at IS NOT NULL
       AND resolved_at BETWEEN ? AND ?
       AND source = "live"`,
      [startStr, endStr]
    )

    const [closedInPeriod] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE status = "closed"
       AND closed_at IS NOT NULL
       AND closed_at BETWEEN ? AND ?
       AND source = "live"`,
      [startStr, endStr]
    )

    const [avgResolutionTime] = await pool.execute(
      `SELECT AVG(TIMESTAMPDIFF(HOUR, created_at, resolved_at)) as avg_hours
       FROM tickets
       WHERE status = "resolved"
       AND resolved_at IS NOT NULL
       AND resolved_at BETWEEN ? AND ?
       AND source = "live"`,
      [startStr, endStr]
    )

    const [resolutionByDay] = await pool.execute(
      `SELECT DATE(resolved_at) as date, COUNT(*) as count
       FROM tickets
       WHERE status = "resolved"
       AND resolved_at IS NOT NULL
       AND resolved_at BETWEEN ? AND ?
       AND source = "live"
       GROUP BY DATE(resolved_at)
       ORDER BY date ASC`,
      [startStr, endStr]
    )

    // Resolution rate: of tickets created in period (live), how many are resolved/closed
    const [createdInPeriod] = await pool.execute(
      `SELECT COUNT(*) as count FROM tickets WHERE created_at BETWEEN ? AND ? AND source = "live"`,
      [startStr, endStr]
    )
    const [resolvedOrClosedInPeriod] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE (status = "resolved" OR status = "closed")
       AND (resolved_at BETWEEN ? AND ? OR closed_at BETWEEN ? AND ?)
       AND source = "live"`,
      [startStr, endStr, startStr, endStr]
    )

    const createdCount = asDbRows(createdInPeriod)[0].count as number
    const resolvedClosedCount = asDbRows(resolvedOrClosedInPeriod)[0].count as number
    const resolutionRate = createdCount > 0 ? (resolvedClosedCount / createdCount * 100).toFixed(1) : '0.0'

    res.json({
      resolvedToday: asDbRows(resolvedToday)[0].count as number,
      resolvedInPeriod: asDbRows(resolvedInPeriod)[0].count as number,
      closedInPeriod: asDbRows(closedInPeriod)[0].count as number,
      avgResolutionHours: (asDbRows(avgResolutionTime)[0].avg_hours as number) || 0,
      resolutionByDay: asDbRows(resolutionByDay),
      resolutionRate: parseFloat(resolutionRate),
      createdInPeriod: createdCount,
    })
  })
)

analyticsRouter.get(
  '/agents',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    // Agent workload based on ticket_assignments table
    // This tracks actual assignment periods, not ticket creation dates
    const [rows] = await pool.execute(
      `SELECT
         u.id,
         u.first_name,
         u.last_name,
         u.email,
         -- Currently active assignments (is_active = TRUE, unassigned_at IS NULL)
         COUNT(CASE WHEN ta.is_active = TRUE AND ta.unassigned_at IS NULL THEN t.id END) as currentlyAssigned,
         -- Assignments that started during the period
         COUNT(CASE WHEN ta.assigned_at BETWEEN ? AND ? THEN t.id END) as assignedInPeriod,
         -- Current workload breakdown by status
         SUM(CASE WHEN ta.is_active = TRUE AND ta.unassigned_at IS NULL AND t.status = "open" THEN 1 ELSE 0 END) as openTickets,
         SUM(CASE WHEN ta.is_active = TRUE AND ta.unassigned_at IS NULL AND t.status = "assigned" THEN 1 ELSE 0 END) as assignedTickets,
         SUM(CASE WHEN ta.is_active = TRUE AND ta.unassigned_at IS NULL AND t.status = "in_progress" THEN 1 ELSE 0 END) as inProgressTickets,
         SUM(CASE WHEN ta.is_active = TRUE AND ta.unassigned_at IS NULL AND t.status = "waiting_customer" THEN 1 ELSE 0 END) as waitingCustomerTickets,
         -- Resolved during period (based on resolved_at)
         SUM(CASE WHEN t.status = "resolved" AND t.resolved_at BETWEEN ? AND ? THEN 1 ELSE 0 END) as resolvedInPeriod
       FROM users u
       LEFT JOIN ticket_assignments ta ON u.id = ta.agent_id
       LEFT JOIN tickets t ON ta.ticket_id = t.id
       WHERE u.role = "agent" AND u.is_active = TRUE
       GROUP BY u.id, u.first_name, u.last_name, u.email
       ORDER BY currentlyAssigned DESC`,
      [startStr, endStr, startStr, endStr]
    )

    // Backward compatibility: map new field names to expected response
    const mappedRows = asDbRows(rows).map(row => ({
      id: row.id as number,
      firstName: row.first_name as string,
      lastName: row.last_name as string,
      email: row.email as string,
      totalAssigned: row.currentlyAssigned as number,
      openTickets: row.openTickets as number,
      assignedTickets: row.assignedTickets as number,
      inProgressTickets: row.inProgressTickets as number,
      waitingCustomerTickets: row.waitingCustomerTickets as number,
      resolvedInPeriod: row.resolvedInPeriod as number,
    }))

    res.json(mappedRows)
  })
)

analyticsRouter.get(
  '/categories',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)
    const sourceFilter = getSourceFilter(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    const [rows] = await pool.execute(
      `SELECT
         c.id,
         c.name,
         COUNT(t.id) as ticketCount
       FROM categories c
       LEFT JOIN tickets t ON c.id = t.category_id AND t.created_at BETWEEN ? AND ?${sourceFilter}
       GROUP BY c.id, c.name
       ORDER BY ticketCount DESC`,
      [startStr, endStr]
    )

    res.json(asDbRows(rows))
  })
)

analyticsRouter.get(
  '/insights',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const dateRange = dateRangeSchema.parse(req.query)
    const { start, end } = getDateRange(dateRange)
    const sourceFilter = getSourceFilter(dateRange)

    const startStr = start.toISOString().slice(0, 19).replace('T', ' ')
    const endStr = end.toISOString().slice(0, 19).replace('T', ' ')

    const insights: string[] = []

    const [highPriorityOpen] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE priority IN ("high", "critical")
       AND status NOT IN ("resolved", "closed")
       AND source = "live"`,
      [startStr, endStr]
    )
    if (asDbRows(highPriorityOpen)[0].count as number > 0) {
      insights.push(`${asDbRows(highPriorityOpen)[0].count} high-priority tickets are currently open.`)
    }

    const [unassigned] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE assigned_agent_id IS NULL
       AND status NOT IN ("resolved", "closed")
       AND source = "live"`,
      [startStr, endStr]
    )
    if (asDbRows(unassigned)[0].count as number > 0) {
      insights.push(`${asDbRows(unassigned)[0].count} tickets are currently unassigned.`)
    }

    const [topCategory] = await pool.execute(
      `SELECT c.name, COUNT(*) as count
       FROM tickets t
       JOIN categories c ON t.category_id = c.id
       WHERE t.source = "live"
       AND t.created_at BETWEEN ? AND ?${sourceFilter}
       GROUP BY c.id, c.name
       ORDER BY count DESC
       LIMIT 1`,
      [startStr, endStr]
    )
    if (asDbRows(topCategory).length > 0) {
      const tc = asDbRows(topCategory)[0]
      insights.push(`${tc.name as string} represents the largest ticket category (${tc.count as number} tickets).`)
    }

    const [topAgent] = await pool.execute(
      `SELECT u.first_name, u.last_name, COUNT(*) as count
       FROM ticket_assignments ta
       JOIN users u ON ta.agent_id = u.id
       WHERE ta.is_active = TRUE AND ta.unassigned_at IS NULL
       GROUP BY u.id, u.first_name, u.last_name
       ORDER BY count DESC
       LIMIT 1`,
      [startStr, endStr]
    )
    if (asDbRows(topAgent).length > 0) {
      const ta = asDbRows(topAgent)[0]
      insights.push(`Agent ${ta.first_name as string} ${ta.last_name as string} has the highest current workload (${ta.count as number} tickets).`)
    }

    const [staleTickets] = await pool.execute(
      `SELECT COUNT(*) as count
       FROM tickets
       WHERE status IN ("open", "assigned", "in_progress")
       AND updated_at < DATE_SUB(?, INTERVAL 3 DAY)
       AND source = "live"`,
      [endStr]
    )
    if (asDbRows(staleTickets)[0].count as number > 0) {
      insights.push(`${asDbRows(staleTickets)[0].count} tickets have not been updated in 3+ days.`)
    }

    res.json({ insights })
  })
)
