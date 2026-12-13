import { Router, Response } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { getPool, asDbRows } from '../db'
import { config } from '../config'
import { AppError, asyncHandler, AuthRequest, authMiddleware } from '../middleware'

export const authRouter = Router()

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  role: z.enum(['customer']).default('customer'),
})

function generateToken(user: { id: number; email: string; role: string }): string {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn as import('jsonwebtoken').SignOptions['expiresIn'] }
  )
}

authRouter.post(
  '/login',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { email, password } = loginSchema.parse(req.body)

    const pool = getPool()
    const [rows] = await pool.execute(
      'SELECT id, email, password_hash, first_name, last_name, role FROM users WHERE email = ? AND is_active = TRUE',
      [email]
    )

    const users = rows as Array<{
      id: number
      email: string
      password_hash: string
      first_name: string
      last_name: string
      role: string
    }>

    if (users.length === 0) {
      throw new AppError(401, 'Invalid credentials', 'INVALID_CREDENTIALS')
    }

    const user = users[0]
    const valid = await bcrypt.compare(password, user.password_hash)

    if (!valid) {
      throw new AppError(401, 'Invalid credentials', 'INVALID_CREDENTIALS')
    }

    await pool.execute(
      'UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = ?',
      [user.id]
    )

    const token = generateToken({ id: user.id, email: user.email, role: user.role })

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
      },
    })
  })
)

authRouter.post(
  '/register',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = registerSchema.parse(req.body)

    const pool = getPool()
    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE email = ?',
      [data.email]
    )

    if (asDbRows(existing).length > 0) {
      throw new AppError(409, 'Email already registered', 'EMAIL_EXISTS')
    }

    const passwordHash = await bcrypt.hash(data.password, 10)

    const [result] = await pool.execute(
      `INSERT INTO users (email, password_hash, first_name, last_name, role)
       VALUES (?, ?, ?, ?, ?)`,
      [data.email, passwordHash, data.firstName, data.lastName, data.role]
    )

    const insertResult = result as { insertId: number }
    const token = generateToken({
      id: insertResult.insertId,
      email: data.email,
      role: data.role,
    })

    res.status(201).json({
      token,
      user: {
        id: insertResult.insertId,
        email: data.email,
        firstName: data.firstName,
        lastName: data.lastName,
        role: data.role,
      },
    })
  })
)

authRouter.get(
  '/me',
  authMiddleware,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    if (!req.user) {
      throw new AppError(401, 'Not authenticated', 'UNAUTHENTICATED')
    }

    const pool = getPool()
    const [rows] = await pool.execute(
      'SELECT id, email, first_name, last_name, role, phone, avatar_url, created_at FROM users WHERE id = ?',
      [req.user.id]
    )

    const users = rows as Array<{
      id: number
      email: string
      first_name: string
      last_name: string
      role: string
      phone: string | null
      avatar_url: string | null
      created_at: Date
    }>

    if (users.length === 0) {
      throw new AppError(404, 'User not found', 'USER_NOT_FOUND')
    }

    const user = users[0]
    res.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      role: user.role,
      phone: user.phone,
      avatarUrl: user.avatar_url,
      createdAt: user.created_at,
    })
  })
)
