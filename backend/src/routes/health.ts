import { Router, Response } from 'express'
import { getPool } from '../db'
import { isMlAvailable, getMlHealthInfo } from '../ml'
import { verifyMigrations } from '../db'

export const healthRouter = Router()

const startTime = Date.now()

healthRouter.get('/', (_req, res: Response) => {
  const mem = process.memoryUsage()
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptimeMs: Date.now() - startTime,
    uptime: Math.floor((Date.now() - startTime) / 1000),
    memory: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
    },
    nodeVersion: process.version,
    pid: process.pid,
  })
})

healthRouter.get('/db', async (_req, res: Response) => {
  try {
    const pool = getPool()
    const start = Date.now()
    await pool.execute('SELECT 1')
    const latencyMs = Date.now() - start

    const poolStats = pool.pool ? (pool.pool as { _allConnections?: { length: number } })._allConnections?.length ?? 'unknown' : 'unknown'
    res.json({
      status: 'ok',
      database: 'connected',
      latencyMs,
      poolConnections: poolStats,
    })
  } catch {
    res.status(503).json({ status: 'error', database: 'disconnected' })
  }
})

healthRouter.get('/ml', (_req, res: Response) => {
  const available = isMlAvailable()
  const health = getMlHealthInfo()
  res.json({
    status: available ? 'ok' : 'degraded',
    available,
    ...health,
  })
})

healthRouter.get('/live', async (_req, res: Response) => {
  const checks: Record<string, { status: string; latencyMs?: number }> = {}
  let overallStatus: 'ok' | 'degraded' = 'ok'

  // DB check
  try {
    const pool = getPool()
    const start = Date.now()
    await pool.execute('SELECT 1')
    checks.database = { status: 'ok', latencyMs: Date.now() - start }
  } catch {
    checks.database = { status: 'error' }
    overallStatus = 'degraded'
  }

  // ML check
  const mlAvailable = isMlAvailable()
  checks.ml = { status: mlAvailable ? 'ok' : 'degraded' }
  if (!mlAvailable) overallStatus = 'degraded'

  res.status(overallStatus === 'ok' ? 200 : 503).json({
    status: overallStatus,
    checks,
    timestamp: new Date().toISOString(),
  })
})

healthRouter.get('/verify', async (_req, res: Response) => {
  try {
    const { tables, missing } = await verifyMigrations()
    res.json({
      status: missing.length === 0 ? 'ok' : 'incomplete',
      expected: 8,
      found: tables.length,
      missing,
      tables,
    })
  } catch (err) {
    res.status(500).json({ status: 'error', error: (err as Error).message })
  }
})
