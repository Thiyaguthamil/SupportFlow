import { Router, Response } from 'express'
import { z } from 'zod'
import { getPool, asDbRows } from '../db'
import { AppError, asyncHandler, AuthRequest, requireRole } from '../middleware'

export const categoriesRouter = Router()

const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional(),
})

const updateCategorySchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
})

categoriesRouter.get(
  '/',
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()
    const [rows] = await pool.execute(
      'SELECT * FROM categories WHERE is_active = TRUE ORDER BY name'
    )
    res.json(asDbRows(rows))
  })
)

categoriesRouter.get(
  '/all',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()
    const [rows] = await pool.execute(
      'SELECT * FROM categories ORDER BY name'
    )
    res.json(asDbRows(rows))
  })
)

categoriesRouter.post(
  '/',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = createCategorySchema.parse(req.body)

    const pool = getPool()

    const [existing] = await pool.execute(
      'SELECT id FROM categories WHERE name = ?',
      [data.name]
    )
    if (asDbRows(existing).length > 0) {
      throw new AppError(409, 'Category already exists', 'DUPLICATE_CATEGORY')
    }

    const [result] = await pool.execute(
      'INSERT INTO categories (name, description) VALUES (?, ?)',
      [data.name, data.description || null]
    )

    const insertResult = result as { insertId: number }
    const [category] = await pool.execute(
      'SELECT * FROM categories WHERE id = ?',
      [insertResult.insertId]
    )

    res.status(201).json(asDbRows(category)[0])
  })
)

categoriesRouter.patch(
  '/:id',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = updateCategorySchema.parse(req.body)

    const pool = getPool()

    const [existing] = await pool.execute(
      'SELECT * FROM categories WHERE id = ?',
      [req.params.id]
    )
    const categories = asDbRows(existing)
    if (categories.length === 0) {
      throw new AppError(404, 'Category not found', 'NOT_FOUND')
    }

    if (data.name && data.name !== categories[0].name) {
      const [dup] = await pool.execute(
        'SELECT id FROM categories WHERE name = ? AND id != ?',
        [data.name, req.params.id]
      )
      if (asDbRows(dup).length > 0) {
        throw new AppError(409, 'Category name already exists', 'DUPLICATE_CATEGORY')
      }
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
        `UPDATE categories SET ${updates.join(', ')} WHERE id = ?`,
        params
      )
    }

    const [updated] = await pool.execute(
      'SELECT * FROM categories WHERE id = ?',
      [req.params.id]
    )

    res.json(asDbRows(updated)[0])
  })
)

categoriesRouter.delete(
  '/:id',
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const pool = getPool()

    const [tickets] = await pool.execute(
      'SELECT id FROM tickets WHERE category_id = ? LIMIT 1',
      [req.params.id]
    )
    if (asDbRows(tickets).length > 0) {
      throw new AppError(400, 'Cannot delete category with existing tickets', 'CATEGORY_IN_USE')
    }

    await pool.execute('DELETE FROM categories WHERE id = ?', [req.params.id])
    res.status(204).send()
  })
)
