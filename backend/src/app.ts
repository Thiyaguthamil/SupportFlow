import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import crypto from 'crypto'
import { config } from './config'
import { errorHandler } from './middleware'
import { authMiddleware } from './middleware'
import { healthRouter } from './routes/health'
import { authRouter } from './routes/auth'
import { ticketsRouter } from './routes/tickets'
import { usersRouter } from './routes/users'
import { categoriesRouter } from './routes/categories'
import { analyticsRouter } from './routes/analytics'
import { mlRouter } from './routes/ml'
import { initMlService } from './ml'

const app = express()

// Correlation ID middleware — every request gets a unique ID
app.use((req: express.Request, _res: express.Response, next: express.NextFunction) => {
  const rawId = req.headers['x-request-id'] as string | undefined
  req.id = rawId || crypto.randomUUID()
  next()
})

// Request logging middleware
app.use((req: express.Request, _res: express.Response, next: express.NextFunction) => {
  const start = Date.now()
  _res.on('finish', () => {
    const duration = Date.now() - start
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'http_request',
      method: req.method,
      url: req.originalUrl,
      status: _res.statusCode,
      durationMs: duration,
      requestId: req.id,
    }))
  })
  next()
})

app.use(helmet())
app.use(cors(config.cors))
app.use(express.json({ limit: '1mb' }))
app.use(cookieParser())

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
})

const mlLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many ML requests, please try again later' },
})

app.use('/api/health', healthRouter)
app.use('/api/auth', authLimiter, authRouter)

app.use('/api', authMiddleware)
app.use('/api/tickets', ticketsRouter)
app.use('/api/users', usersRouter)
app.use('/api/categories', categoriesRouter)
app.use('/api/analytics', analyticsRouter)
app.use('/api/ml', mlLimiter, mlRouter)

app.use(errorHandler)

initMlService()

export { app }
