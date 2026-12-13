import { Router, Response } from 'express'
import { z } from 'zod'
import { getPool, asDbRows } from '../db'
import { AppError, asyncHandler, AuthRequest, requireRole } from '../middleware'

export const usersRouter = Router()

usersRouter.get(
  '/',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { role, isActive, page = '1', limit = '20', search } = req.query

    const pool = getPool()
    let where = 'WHERE 1=1'
    const params: Array<string | number | boolean> = []

    if (role) {
      where += ' AND role = ?'
      params.push(role as string)
    }
    if (isActive !== undefined) {
      where += ' AND is_active = ?'
      params.push(isActive === 'true')
    }
    if (search) {
      where += ' AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ?)'
      const term = `%${search}%`
      params.push(term, term, term)
    }

    const pageNum = Math.max(1, Number(page) || 1)
    const limitNum = Math.min(100, Math.max(1, Number(limit) || 20))
    const offset = (pageNum - 1) * limitNum

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) as total FROM users ${where}`,
      params
    )
    const total = asDbRows(countRows)[0].total as number

    const [rows] = await pool.execute(
      `SELECT id, email, first_name, last_name, role, phone, avatar_url, is_active, last_login_at, created_at
       FROM users ${where}
       ORDER BY created_at DESC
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

usersRouter.get(
  '/agents',
  requireRole('admin', 'agent'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()
    const [rows] = await pool.execute(
      `SELECT id, first_name, last_name, email FROM users WHERE role = 'agent' AND is_active = TRUE ORDER BY first_name`
    )
    res.json(asDbRows(rows))
  })
)

usersRouter.get(
  '/:id',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()
    const [rows] = await pool.execute(
      `SELECT id, email, first_name, last_name, role, phone, avatar_url, is_active, last_login_at, created_at
       FROM users WHERE id = ?`,
      [req.params.id]
    )
    const users = asDbRows(rows)
    if (users.length === 0) {
      throw new AppError(404, 'User not found', 'NOT_FOUND')
    }
    res.json(users[0])
  })
)

const updateUserSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  phone: z.string().max(50).optional().nullable(),
  role: z.enum(['customer', 'agent', 'admin']).optional(),
  isActive: z.boolean().optional(),
})

usersRouter.patch(
  '/:id',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = updateUserSchema.parse(req.body)

    const pool = getPool()

    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE id = ?',
      [req.params.id]
    )
    if (asDbRows(existing).length === 0) {
      throw new AppError(404, 'User not found', 'NOT_FOUND')
    }

    const updates: string[] = []
    const params: Array<string | number | boolean | null> = []

    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        const dbKey = key.replace(/([A-Z])/g, '_$1').toLowerCase()
        updates.push(`${dbKey} = ?`)
        params.push(value)
      }
    }

    if (updates.length > 0) {
      params.push(Number(req.params.id))
      await pool.execute(
        `UPDATE users SET ${updates.join(', ')} WHERE id = ?`,
        params
      )
    }

    const [updated] = await pool.execute(
      `SELECT id, email, first_name, last_name, role, phone, avatar_url, is_active, last_login_at, created_at
       FROM users WHERE id = ?`,
      [req.params.id]
    )

    res.json(asDbRows(updated)[0])
  })
)
