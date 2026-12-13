import { Request, Response, NextFunction } from 'express'
import { ZodError } from 'zod'
import jwt from 'jsonwebtoken'
import { config } from './config'

// ── Error handling (from errorHandler.ts) ───────────────────────────────────

export class AppError extends Error {
  constructor(
    public statusCode: number,
    public message: string,
    public code?: string
  ) {
    super(message)
    Object.setPrototypeOf(this, AppError.prototype)
  }
}

export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.id || 'unknown'

  if (err instanceof ZodError) {
    console.error(JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'validation_error',
      requestId,
      method: req.method,
      url: req.originalUrl,
      details: err.errors.map((e) => ({ field: e.path.join('.'), message: e.message })),
    }))
    res.status(400).json({
      error: 'Validation Error',
      requestId,
      details: err.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      })),
    })
    return
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        event: 'app_error',
        requestId,
        method: req.method,
        url: req.originalUrl,
        statusCode: err.statusCode,
        code: err.code,
        message: err.message,
        stack: err.stack,
      }))
    }
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      requestId,
    })
    return
  }

  console.error(JSON.stringify({
    timestamp: new Date().toISOString(),
    event: 'unhandled_error',
    requestId,
    method: req.method,
    url: req.originalUrl,
    message: err.message,
    stack: err.stack,
  }))

  res.status(500).json({
    error: 'Internal Server Error',
    requestId,
  })
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next)
  }
}

// ── Auth middleware (from auth.ts) ──────────────────────────────────────────

export interface AuthRequest extends Request {
  user?: {
    id: number
    email: string
    role: string
  }
}

export function authMiddleware(
  req: AuthRequest,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization

  if (!authHeader?.startsWith('Bearer ')) {
    throw new AppError(401, 'Authentication required', 'UNAUTHENTICATED')
  }

  const token = authHeader.slice(7)

  try {
    const decoded = jwt.verify(token, config.jwt.secret) as {
      id: number
      email: string
      role: string
    }
    req.user = decoded
    next()
  } catch {
    throw new AppError(401, 'Invalid or expired token', 'INVALID_TOKEN')
  }
}

export function requireRole(...roles: string[]) {
  return (req: AuthRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new AppError(401, 'Authentication required', 'UNAUTHENTICATED')
    }
    if (!roles.includes(req.user.role)) {
      throw new AppError(403, 'Insufficient permissions', 'FORBIDDEN')
    }
    next()
  }
}
