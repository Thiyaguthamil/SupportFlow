import { Router, Response } from 'express'
import { z } from 'zod'
import { getPool, asDbRows } from '../db'
import { AppError, asyncHandler, AuthRequest } from '../middleware'

export const ticketsRouter = Router()

const createTicketSchema = z.object({
  categoryId: z.number().int().positive(),
  subject: z.string().min(5).max(255),
  description: z.string().min(10),
  product: z.string().max(100).optional(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
  channel: z.enum(['email', 'phone', 'chat', 'social_media']).default('email'),
})

const updateTicketSchema = z.object({
  subject: z.string().min(5).max(255).optional(),
  description: z.string().min(10).optional(),
  product: z.string().max(100).optional().nullable(),
  priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  status: z.enum(['open', 'assigned', 'in_progress', 'waiting_customer', 'resolved', 'closed']).optional(),
  categoryId: z.number().int().positive().optional(),
  assignedAgentId: z.number().int().positive().optional().nullable(),
})

function generateTicketNumber(): string {
  const date = new Date()
  const year = date.getFullYear().toString().slice(-2)
  const month = (date.getMonth() + 1).toString().padStart(2, '0')
  const day = date.getDate().toString().padStart(2, '0')
  const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0')
  return `SF-${year}${month}${day}-${random}`
}

ticketsRouter.get(
  '/',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const {
      status,
      priority,
      categoryId,
      assignedAgentId,
      customerId,
      page = '1',
      limit = '20',
      sortBy = 'created_at',
      sortOrder = 'DESC',
    } = req.query

    const pageNum = Math.max(1, Number(page) || 1)
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20))

    const pool = getPool()
    let where = 'WHERE 1=1'
    const params: Array<string | number> = []

    if (req.user!.role === 'customer') {
      where += ' AND t.customer_id = ?'
      params.push(req.user!.id)
    } else if (req.user!.role === 'agent') {
      where += ' AND (t.assigned_agent_id = ? OR t.status = "open")'
      params.push(req.user!.id)
    }

    if (status) {
      where += ' AND t.status = ?'
      params.push(status as string)
    }
    if (priority) {
      where += ' AND t.priority = ?'
      params.push(priority as string)
    }
    if (categoryId) {
      where += ' AND t.category_id = ?'
      params.push(Number(categoryId))
    }
    if (assignedAgentId) {
      where += ' AND t.assigned_agent_id = ?'
      params.push(Number(assignedAgentId))
    }
    if (customerId && req.user!.role === 'admin') {
      where += ' AND t.customer_id = ?'
      params.push(Number(customerId))
    }

    const allowedSort = ['created_at', 'updated_at', 'priority', 'status', 'subject']
    const sortColumn = allowedSort.includes(sortBy as string) ? sortBy : 'created_at'
    const order = sortOrder === 'ASC' ? 'ASC' : 'DESC'

    const offset = (pageNum - 1) * limitNum

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) as total FROM tickets t ${where}`,
      params
    )
    const total = asDbRows(countRows)[0].total as number

    const [rows] = await pool.execute(
      `SELECT t.*, c.name as category_name,
              cu.first_name as customer_first, cu.last_name as customer_last, cu.email as customer_email,
              au.first_name as agent_first, au.last_name as agent_last
       FROM tickets t
       JOIN categories c ON t.category_id = c.id
       JOIN users cu ON t.customer_id = cu.id
       LEFT JOIN users au ON t.assigned_agent_id = au.id
       ${where}
       ORDER BY t.${sortColumn} ${order}
       LIMIT ? OFFSET ?`,
      [...params, limitNum, offset]
    )

    res.json({
      data: asDbRows(rows),
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    })
  })
)

ticketsRouter.get(
  '/:id',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const [rows] = await pool.execute(
      `SELECT t.*, c.name as category_name,
              cu.first_name as customer_first, cu.last_name as customer_last, cu.email as customer_email, cu.phone as customer_phone,
              au.first_name as agent_first, au.last_name as agent_last, au.email as agent_email
       FROM tickets t
       JOIN categories c ON t.category_id = c.id
       JOIN users cu ON t.customer_id = cu.id
       LEFT JOIN users au ON t.assigned_agent_id = au.id
       WHERE t.id = ?`,
      [req.params.id]
    )

    const tickets = asDbRows(rows)
    if (tickets.length === 0) {
      throw new AppError(404, 'Ticket not found', 'NOT_FOUND')
    }

    const ticket = tickets[0]

    if (req.user!.role === 'customer' && ticket.customer_id !== req.user!.id) {
      throw new AppError(403, 'Access denied', 'FORBIDDEN')
    }
    if (req.user!.role === 'agent' && ticket.assigned_agent_id !== req.user!.id && ticket.status !== 'open') {
      throw new AppError(403, 'Access denied', 'FORBIDDEN')
    }

    const [messages] = await pool.execute(
      `SELECT tm.*, u.first_name, u.last_name, u.role
       FROM ticket_messages tm
       JOIN users u ON tm.sender_id = u.id
       WHERE tm.ticket_id = ?
       ORDER BY tm.created_at ASC`,
      [req.params.id]
    )

    const [events] = await pool.execute(
      `SELECT te.*, u.first_name, u.last_name
       FROM ticket_events te
       LEFT JOIN users u ON te.user_id = u.id
       WHERE te.ticket_id = ?
       ORDER BY te.created_at DESC`,
      [req.params.id]
    )

    res.json({ ...ticket, messages, events })
  })
)

ticketsRouter.post(
  '/',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    if (req.user!.role !== 'customer') {
      throw new AppError(403, 'Only customers can create tickets', 'FORBIDDEN')
    }
    const data = createTicketSchema.parse(req.body)

    const pool = getPool()

    const [categoryRows] = await pool.execute(
      'SELECT id FROM categories WHERE id = ? AND is_active = TRUE',
      [data.categoryId]
    )
    if (asDbRows(categoryRows).length === 0) {
      throw new AppError(400, 'Invalid category', 'INVALID_CATEGORY')
    }

    let ticketNumber = ''
    let exists = true
    while (exists) {
      ticketNumber = generateTicketNumber()
      const [check] = await pool.execute(
        'SELECT id FROM tickets WHERE ticket_number = ?',
        [ticketNumber]
      )
      exists = asDbRows(check).length > 0
    }

    const [result] = await pool.execute(
      `INSERT INTO tickets (ticket_number, customer_id, category_id, subject, description, product, priority, channel, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live')`,
      [ticketNumber, req.user!.id, data.categoryId, data.subject, data.description, data.product || null, data.priority, data.channel]
    )

    const insertResult = result as { insertId: number }

    await pool.execute(
      `INSERT INTO ticket_events (ticket_id, user_id, event_type, new_value)
       VALUES (?, ?, 'created', ?)`,
      [insertResult.insertId, req.user!.id, JSON.stringify({ status: 'open', priority: data.priority })]
    )

    const [newTicket] = await pool.execute(
      `SELECT t.*, c.name as category_name
       FROM tickets t
       JOIN categories c ON t.category_id = c.id
       WHERE t.id = ?`,
      [insertResult.insertId]
    )

    res.status(201).json(asDbRows(newTicket)[0])
  })
)

ticketsRouter.patch(
  '/:id',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = updateTicketSchema.parse(req.body)

    const pool = getPool()

    const [existing] = await pool.execute(
      'SELECT * FROM tickets WHERE id = ?',
      [req.params.id]
    )
    const tickets = asDbRows(existing)
    if (tickets.length === 0) {
      throw new AppError(404, 'Ticket not found', 'NOT_FOUND')
    }
    const ticket = tickets[0]

    if (req.user!.role === 'customer' && ticket.customer_id !== req.user!.id) {
      throw new AppError(403, 'Access denied', 'FORBIDDEN')
    }
    if (req.user!.role === 'agent' && ticket.assigned_agent_id !== req.user!.id) {
      throw new AppError(403, 'Access denied', 'FORBIDDEN')
    }

    const updates: string[] = []
    const params: Array<string | number | null> = []
    const oldValues: Record<string, unknown> = {}
    const newValues: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        const dbKey = key.replace(/([A-Z])/g, '_$1').toLowerCase()
        const ticketValue = ticket[dbKey]
        if (ticketValue !== value) {
          oldValues[dbKey] = ticketValue
          newValues[dbKey] = value
          updates.push(`${dbKey} = ?`)
          params.push(value)
        }
      }
    }

    if (updates.length === 0) {
      res.json(ticket)
      return
    }

    if (data.status === 'resolved' && ticket.status !== 'resolved') {
      updates.push('resolved_at = CURRENT_TIMESTAMP')
    }
    if (data.status === 'closed' && ticket.status !== 'closed') {
      updates.push('closed_at = CURRENT_TIMESTAMP')
    }
    if (data.status === 'assigned' && ticket.status === 'open' && data.assignedAgentId) {
      updates.push('first_response_at = COALESCE(first_response_at, CURRENT_TIMESTAMP)')
    }

    params.push(Number(req.params.id))
    await pool.execute(
      `UPDATE tickets SET ${updates.join(', ')} WHERE id = ?`,
      params
    )

    await pool.execute(
      `INSERT INTO ticket_events (ticket_id, user_id, event_type, old_value, new_value)
       VALUES (?, ?, 'updated', ?, ?)`,
      [req.params.id, req.user!.id, JSON.stringify(oldValues), JSON.stringify(newValues)]
    )

    if (data.assignedAgentId !== undefined && data.assignedAgentId !== ticket.assigned_agent_id) {
      if (ticket.assigned_agent_id) {
        await pool.execute(
          'UPDATE ticket_assignments SET is_active = FALSE, unassigned_at = CURRENT_TIMESTAMP WHERE ticket_id = ? AND agent_id = ? AND is_active = TRUE',
          [Number(req.params.id), ticket.assigned_agent_id] as Array<number>
        )
      }
      if (data.assignedAgentId) {
        await pool.execute(
          `INSERT INTO ticket_assignments (ticket_id, agent_id, assigned_by)
           VALUES (?, ?, ?)`,
          [Number(req.params.id), data.assignedAgentId, req.user!.id] as Array<number>
        )
      }
    }

    const [updated] = await pool.execute(
      `SELECT t.*, c.name as category_name
       FROM tickets t
       JOIN categories c ON t.category_id = c.id
       WHERE t.id = ?`,
      [req.params.id]
    )

    res.json(asDbRows(updated)[0])
  })
)

ticketsRouter.post(
  '/:id/messages',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      message: z.string().min(1),
      isInternal: z.boolean().default(false),
    })
    const data = schema.parse(req.body)

    const pool = getPool()

    const [ticketRows] = await pool.execute(
      'SELECT id, status, assigned_agent_id, customer_id FROM tickets WHERE id = ?',
      [req.params.id]
    )
    const tickets = asDbRows(ticketRows)
    if (tickets.length === 0) {
      throw new AppError(404, 'Ticket not found', 'NOT_FOUND')
    }
    const ticket = tickets[0]

    const isAgent = req.user!.role === 'agent' || req.user!.role === 'admin'
    const isCustomer = req.user!.role === 'customer'
    const isAssignedAgent = ticket.assigned_agent_id === req.user!.id
    const isOwner = ticket.customer_id === req.user!.id

    if (!((isAgent && isAssignedAgent) || (isCustomer && isOwner) || req.user!.role === 'admin')) {
      throw new AppError(403, 'Access denied', 'FORBIDDEN')
    }

    if (data.isInternal && isCustomer) {
      throw new AppError(403, 'Customers cannot send internal messages', 'FORBIDDEN')
    }

    const [result] = await pool.execute(
      `INSERT INTO ticket_messages (ticket_id, sender_id, message, is_internal)
       VALUES (?, ?, ?, ?)`,
      [req.params.id, req.user!.id, data.message, data.isInternal]
    )

    const insertResult = result as { insertId: number }

    if (ticket.status === 'open' || ticket.status === 'waiting_customer') {
      const newStatus = isCustomer ? 'waiting_customer' : 'in_progress'
      await pool.execute(
        'UPDATE tickets SET status = ?, first_response_at = COALESCE(first_response_at, CURRENT_TIMESTAMP) WHERE id = ?',
        [newStatus, req.params.id]
      )
      await pool.execute(
        `INSERT INTO ticket_events (ticket_id, user_id, event_type, old_value, new_value)
         VALUES (?, ?, 'status_changed', ?, ?)`,
        [req.params.id, req.user!.id, JSON.stringify({ status: ticket.status }), JSON.stringify({ status: newStatus })]
      )
    }

    const [message] = await pool.execute(
      `SELECT tm.*, u.first_name, u.last_name, u.role
       FROM ticket_messages tm
       JOIN users u ON tm.sender_id = u.id
       WHERE tm.id = ?`,
      [insertResult.insertId]
    )

    res.status(201).json(asDbRows(message)[0])
  })
)
