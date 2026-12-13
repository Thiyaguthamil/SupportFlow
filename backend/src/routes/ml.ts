import { Router, Response } from 'express'
import { z } from 'zod'
import { getPool, asDbRows } from '../db'
import { asyncHandler, AppError, AuthRequest, requireRole } from '../middleware'
import {
  predictIntent,
  isMlAvailable,
  getMlHealthInfo,
  getMlModelInfo,
  MlPrediction,
} from '../ml'
import { config } from '../config'

export const mlRouter = Router()

const predictIntentSchema = z.object({
  text: z.string().min(1, 'Text is required').max(5000, 'Text too long'),
  ticketId: z.number().int().positive().optional(),
})

const feedbackSchema = z.object({
  predictionId: z.number().int().positive(),
  status: z.enum(['accepted', 'rejected']),
})

// POST /api/ml/intent/predict — classify text and track prediction
mlRouter.post(
  '/intent/predict',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    if (!isMlAvailable()) {
      throw new AppError(
        503,
        'ML classification service is temporarily unavailable',
        'ML_UNAVAILABLE'
      )
    }

    const data = predictIntentSchema.parse(req.body)
    const text = data.text.trim()

    if (text.length === 0) {
      throw new AppError(400, 'Text must not be empty', 'INVALID_INPUT')
    }

    let prediction: MlPrediction
    try {
      prediction = await predictIntent(text, config.ml.timeoutMs)
    } catch (err) {
      const message = (err as Error).message
      if (message === 'ML prediction timeout') {
        throw new AppError(504, 'ML prediction timed out', 'ML_TIMEOUT')
      }
      throw new AppError(503, 'ML prediction failed', 'ML_ERROR')
    }

    const lowConfidence = prediction.confidence < config.ml.confidenceThreshold

    // Track prediction in ml_predictions table
    let predictionId: number | null = null
    try {
      const pool = getPool()
      const [result] = await pool.execute(
        `INSERT INTO ml_predictions (ticket_id, user_id, predicted_intent, confidence, suggested_category, latency_ms)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          data.ticketId || null,
          req.user!.id,
          prediction.predictedIntent,
          prediction.confidence,
          prediction.supportflowCategory,
          prediction.latencyMs,
        ]
      )
      predictionId = (result as { insertId: number }).insertId
    } catch {
      // Don't fail the request if tracking fails — prediction is still valid
    }

    res.json({
      predictionId,
      predictedIntent: prediction.predictedIntent,
      confidence: prediction.confidence,
      topPredictions: prediction.topPredictions,
      supportflowCategory: prediction.supportflowCategory,
      bitextCategory: prediction.bitextCategory,
      mapped: prediction.mapped,
      lowConfidence,
      confidenceThreshold: config.ml.confidenceThreshold,
      latencyMs: prediction.latencyMs,
      disclaimer: 'Advisory prediction only. Does not make autonomous ticket decisions.',
    })
  })
)

// POST /api/ml/intent/feedback — record accept/reject decision
mlRouter.post(
  '/intent/feedback',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = feedbackSchema.parse(req.body)
    const pool = getPool()

    const [rows] = await pool.execute(
      'SELECT id, status FROM ml_predictions WHERE id = ?',
      [data.predictionId]
    )
    const predictions = asDbRows(rows)
    if (predictions.length === 0) {
      throw new AppError(404, 'Prediction not found', 'NOT_FOUND')
    }

    const prediction = predictions[0]
    if (prediction.status !== 'pending') {
      // Already decided — update if changing decision
      if (prediction.status === data.status) {
        res.json({ id: prediction.id, status: prediction.status, unchanged: true })
        return
      }
    }

    await pool.execute(
      'UPDATE ml_predictions SET status = ? WHERE id = ?',
      [data.status, data.predictionId]
    )

    // Also log to ticket_events if this prediction has a ticket_id
    const [predRows] = await pool.execute(
      'SELECT ticket_id, predicted_intent, confidence, suggested_category FROM ml_predictions WHERE id = ?',
      [data.predictionId]
    )
    const pred = asDbRows(predRows)[0] as { ticket_id: number; predicted_intent: string; confidence: number; suggested_category: string | null } | undefined
    if (pred && pred.ticket_id) {
      const eventType = data.status === 'accepted' ? 'ml_suggestion_accepted' : 'ml_suggestion_rejected'
      await pool.execute(
        `INSERT INTO ticket_events (ticket_id, user_id, event_type, metadata)
         VALUES (?, ?, ?, ?)`,
        [
          pred.ticket_id,
          req.user!.id,
          eventType,
          JSON.stringify({
            predictionId: data.predictionId,
            predictedIntent: pred.predicted_intent,
            confidence: pred.confidence,
            suggestedCategory: pred.suggested_category,
          }),
        ]
      )
    }

    res.json({ id: data.predictionId, status: data.status })
  })
)

// GET /api/ml/intent/status — ML service health check (all authenticated users)
mlRouter.get(
  '/intent/status',
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    res.json({
      available: isMlAvailable(),
      confidenceThreshold: config.ml.confidenceThreshold,
      timeoutMs: config.ml.timeoutMs,
      disclaimer: 'Advisory prediction only. Does not make autonomous ticket decisions.',
    })
  })
)

// ── Admin-only health & monitoring endpoints ─────────────────────────────────

// GET /api/ml/health — service health for admins
mlRouter.get(
  '/health',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const health = getMlHealthInfo()
    res.json(health)
  })
)

// GET /api/ml/model — model metadata for admins
mlRouter.get(
  '/model',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const modelInfo = getMlModelInfo()
    res.json(modelInfo)
  })
)

// GET /api/ml/monitoring — prediction statistics for admins
mlRouter.get(
  '/monitoring',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()

    // Total predictions
    const [totalRows] = await pool.execute('SELECT COUNT(*) as count FROM ml_predictions')
    const total = asDbRows(totalRows)[0].count as number

    // Status breakdown
    const [statusRows] = await pool.execute(
      `SELECT status, COUNT(*) as count FROM ml_predictions GROUP BY status`
    )
    const statusMap: Record<string, number> = { pending: 0, accepted: 0, rejected: 0 }
    for (const row of asDbRows(statusRows)) {
      statusMap[row.status as string] = row.count as number
    }

    // Average confidence
    const [avgConfRows] = await pool.execute('SELECT AVG(confidence) as avg FROM ml_predictions')
    const avgConfidence = (asDbRows(avgConfRows)[0].avg as number) || 0

    // Average latency
    const [avgLatRows] = await pool.execute(
      'SELECT AVG(latency_ms) as avg, MAX(latency_ms) as max FROM ml_predictions WHERE latency_ms IS NOT NULL'
    )
    const avgLatency = (asDbRows(avgLatRows)[0].avg as number) || 0
    const maxLatency = (asDbRows(avgLatRows)[0].max as number) || 0

    // Low-confidence count (below threshold)
    const [lowConfRows] = await pool.execute(
      'SELECT COUNT(*) as count FROM ml_predictions WHERE confidence < ?',
      [config.ml.confidenceThreshold]
    )
    const lowConfidence = asDbRows(lowConfRows)[0].count as number

    // Recent predictions (last 10)
    const [recentRows] = await pool.execute(
      `SELECT id, predicted_intent, confidence, suggested_category, status, latency_ms, created_at
       FROM ml_predictions
       ORDER BY created_at DESC
       LIMIT 10`
    )

    res.json({
      predictions: {
        total,
        accepted: statusMap.accepted || 0,
        rejected: statusMap.rejected || 0,
        undecided: statusMap.pending || 0,
        successRate: total > 0 ? parseFloat((((total - (statusMap.pending || 0)) / total) * 100).toFixed(1)) : 0,
      },
      confidence: {
        average: parseFloat(Number(avgConfidence).toFixed(4)),
        lowConfidenceCount: lowConfidence,
        lowConfidenceRate: total > 0 ? parseFloat(((lowConfidence / total) * 100).toFixed(1)) : 0,
      },
      latency: {
        averageMs: parseFloat(Number(avgLatency).toFixed(1)),
        maxMs: parseFloat(Number(maxLatency).toFixed(1)),
      },
      recentPredictions: asDbRows(recentRows).map((row) => ({
        id: row.id as number,
        predictedIntent: row.predicted_intent as string,
        confidence: Number(row.confidence),
        suggestedCategory: row.suggested_category as string | null,
        status: row.status as string,
        latencyMs: row.latency_ms ? Number(row.latency_ms) : null,
        createdAt: row.created_at as string,
      })),
    })
  })
)

// ── Admin-only evaluation endpoints ──────────────────────────────────────────

// GET /api/ml/evaluation/overview — aggregate prediction stats
mlRouter.get(
  '/evaluation/overview',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()

    const [totalRows] = await pool.execute(
      'SELECT COUNT(*) as count FROM ml_predictions'
    )
    const total = asDbRows(totalRows)[0].count as number

    const [acceptedRows] = await pool.execute(
      "SELECT COUNT(*) as count FROM ml_predictions WHERE status = 'accepted'"
    )
    const accepted = asDbRows(acceptedRows)[0].count as number

    const [rejectedRows] = await pool.execute(
      "SELECT COUNT(*) as count FROM ml_predictions WHERE status = 'rejected'"
    )
    const rejected = asDbRows(rejectedRows)[0].count as number

    const [avgRows] = await pool.execute(
      'SELECT AVG(confidence) as avg_confidence FROM ml_predictions'
    )
    const avgConfidence = (asDbRows(avgRows)[0].avg_confidence as number) || 0

    const undecided = total - accepted - rejected
    const acceptanceRate = total > 0 ? ((accepted / total) * 100).toFixed(1) : '0.0'
    const rejectionRate = total > 0 ? ((rejected / total) * 100).toFixed(1) : '0.0'

    res.json({
      totalPredictions: total,
      acceptedPredictions: accepted,
      rejectedPredictions: rejected,
      undecidedPredictions: undecided,
      acceptanceRate: parseFloat(acceptanceRate),
      rejectionRate: parseFloat(rejectionRate),
      averageConfidence: parseFloat(Number(avgConfidence).toFixed(4)),
    })
  })
)

// GET /api/ml/evaluation/intents — per-intent breakdown
mlRouter.get(
  '/evaluation/intents',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()

    const [rows] = await pool.execute(
      `SELECT
         predicted_intent as intent,
         COUNT(*) as predictionCount,
         SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as acceptedCount,
         SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejectedCount,
         AVG(confidence) as avgConfidence
       FROM ml_predictions
       GROUP BY predicted_intent
       ORDER BY predictionCount DESC`
    )

    const intents = asDbRows(rows).map((row) => {
      const predictionCount = row.predictionCount as number
      const acceptedCount = row.acceptedCount as number
      return {
        intent: row.intent as string,
        predictionCount,
        acceptedCount,
        rejectedCount: row.rejectedCount as number,
        acceptanceRate: predictionCount > 0
          ? parseFloat(((acceptedCount / predictionCount) * 100).toFixed(1))
          : 0,
        averageConfidence: parseFloat(Number(row.avgConfidence).toFixed(4)),
      }
    })

    res.json(intents)
  })
)

// GET /api/ml/evaluation/confidence — confidence band breakdown
mlRouter.get(
  '/evaluation/confidence',
  requireRole('admin'),
  asyncHandler(async (_req: AuthRequest, res: Response) => {
    const pool = getPool()

    const bands = [
      { label: '0–49%', min: 0, max: 0.4999 },
      { label: '50–69%', min: 0.5, max: 0.6999 },
      { label: '70–79%', min: 0.7, max: 0.7999 },
      { label: '80–89%', min: 0.8, max: 0.8999 },
      { label: '90–100%', min: 0.9, max: 1.0 },
    ]

    const result = []
    for (const band of bands) {
      const [rows] = await pool.execute(
        `SELECT
           COUNT(*) as predictionCount,
           SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as acceptedCount,
           SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejectedCount
         FROM ml_predictions
         WHERE confidence >= ? AND confidence <= ?`,
        [band.min, band.max]
      )
      const row = asDbRows(rows)[0]
      result.push({
        confidenceBand: band.label,
        predictionCount: row.predictionCount as number,
        acceptedCount: row.acceptedCount as number,
        rejectedCount: row.rejectedCount as number,
        acceptanceRate: (row.predictionCount as number) > 0
          ? parseFloat((((row.acceptedCount as number) / (row.predictionCount as number)) * 100).toFixed(1))
          : 0,
      })
    }

    res.json(result)
  })
)
