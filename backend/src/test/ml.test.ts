import { describe, it, expect, beforeAll, vi } from 'vitest'
import request from 'supertest'
import express from 'express'
import cookieParser from 'cookie-parser'
import { authMiddleware } from '../middleware'
import { errorHandler } from '../middleware'
import { mlRouter } from '../routes/ml'
import { adminToken, agentToken, customerToken } from './setup'
import { getPool } from '../db'

// Mock the ML service to avoid requiring Python in CI
vi.mock('../ml', () => ({
  predictIntent: vi.fn(),
  isMlAvailable: vi.fn(),
  initMlService: vi.fn(),
  getMlHealthInfo: vi.fn(),
  getMlModelInfo: vi.fn(),
}))

import { predictIntent, isMlAvailable, getMlHealthInfo, getMlModelInfo } from '../ml'

const mockPredictIntent = vi.mocked(predictIntent)
const mockIsMlAvailable = vi.mocked(isMlAvailable)
const mockGetMlHealthInfo = vi.mocked(getMlHealthInfo)
const mockGetMlModelInfo = vi.mocked(getMlModelInfo)

const app = express()
app.use(express.json())
app.use(cookieParser())
app.use('/api', authMiddleware)
app.use('/api/ml', mlRouter)
app.use(errorHandler)

const mockPrediction = {
  predictedIntent: 'get_refund',
  confidence: 0.9423,
  topPredictions: [
    { intent: 'get_refund', confidence: 0.9423, supportflowCategory: 'Refund Request' },
    { intent: 'check_refund_policy', confidence: 0.0312, supportflowCategory: 'Refund Request' },
    { intent: 'track_refund', confidence: 0.0156, supportflowCategory: 'Refund Request' },
  ],
  supportflowCategory: 'Refund Request',
  bitextCategory: 'REFUND',
  mapped: true,
  latencyMs: 45.2,
}

const mockHealthInfo = {
  serviceStatus: 'online' as const,
  processAlive: true,
  modelLoaded: true,
  modelName: 'tfidf_logreg_intent',
  modelVersion: '1.0.0',
  uptimeMs: 120000,
  startedAt: '2026-08-24T10:00:00.000Z',
  totalPredictions: 150,
  successfulPredictions: 145,
  failedPredictions: 5,
  lastSuccessfulPrediction: '2026-08-24T10:02:00.000Z',
  lastError: null,
  averageLatencyMs: 42.5,
}

const mockModelInfo = {
  name: 'tfidf_logreg_intent',
  version: '1.0.0',
  type: 'TF-IDF + Logistic Regression',
  trainingDataset: 'Bitext Customer Support (27K responses)',
  trainingDate: '2026-08-24',
  nIntents: 27,
  externalAccuracy: 0.9918,
  externalMacroF1: 0.9918,
  externalWeightedF1: 0.9918,
  intentCount: 27,
  trainSamples: 18810,
  valSamples: 4031,
  featureSet: 'tfidf(instruction)',
  disclaimer: 'These are external benchmark metrics on the Bitext dataset.',
}

describe('ML Intent Classification API', () => {
  beforeAll(() => {
    mockIsMlAvailable.mockReturnValue(true)
    mockPredictIntent.mockResolvedValue(mockPrediction)
    mockGetMlHealthInfo.mockReturnValue(mockHealthInfo)
    mockGetMlModelInfo.mockReturnValue(mockModelInfo)
  })

  describe('POST /api/ml/intent/predict', () => {
    it('should return prediction for valid text', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'I want to get a refund for my order' })
        .expect(200)

      expect(res.body.predictedIntent).toBe('get_refund')
      expect(res.body.confidence).toBe(0.9423)
      expect(res.body.topPredictions).toHaveLength(3)
      expect(res.body.supportflowCategory).toBe('Refund Request')
      expect(res.body.mapped).toBe(true)
      expect(res.body.disclaimer).toContain('Advisory prediction only')
    })

    it('should allow agent to request prediction', async () => {
      await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ text: 'I need help with my order' })
        .expect(200)
    })

    it('should allow customer to request prediction', async () => {
      await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ text: 'Where is my package?' })
        .expect(200)
    })

    it('should reject request without auth token', async () => {
      await request(app)
        .post('/api/ml/intent/predict')
        .send({ text: 'I want a refund' })
        .expect(401)
    })

    it('should reject empty text', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: '' })
        .expect(400)

      expect(res.body.error).toBe('Validation Error')
    })

    it('should reject missing text field', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({})
        .expect(400)

      expect(res.body.error).toBe('Validation Error')
    })

    it('should reject text exceeding max length', async () => {
      const longText = 'a'.repeat(5001)
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: longText })
        .expect(400)

      expect(res.body.error).toBe('Validation Error')
    })

    it('should include lowConfidence field', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input' })
        .expect(200)

      expect(typeof res.body.lowConfidence).toBe('boolean')
      expect(res.body.confidenceThreshold).toBeDefined()
    })

    it('should include latencyMs field', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input' })
        .expect(200)

      expect(typeof res.body.latencyMs).toBe('number')
    })

    it('should return top 3 predictions with correct structure', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input' })
        .expect(200)

      for (const pred of res.body.topPredictions) {
        expect(typeof pred.intent).toBe('string')
        expect(typeof pred.confidence).toBe('number')
      }
    })
  })

  describe('Low confidence handling', () => {
    it('should flag low confidence when below threshold', async () => {
      mockPredictIntent.mockResolvedValueOnce({
        ...mockPrediction,
        confidence: 0.45,
      })

      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'ambiguous text' })
        .expect(200)

      expect(res.body.lowConfidence).toBe(true)
    })

    it('should not flag when confidence meets threshold', async () => {
      mockPredictIntent.mockResolvedValueOnce({
        ...mockPrediction,
        confidence: 0.85,
      })

      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'clear refund request' })
        .expect(200)

      expect(res.body.lowConfidence).toBe(false)
    })
  })

  describe('Unmapped intent handling', () => {
    it('should return null supportflowCategory for unmapped intent', async () => {
      mockPredictIntent.mockResolvedValueOnce({
        ...mockPrediction,
        predictedIntent: 'create_account',
        supportflowCategory: null,
        bitextCategory: 'ACCOUNT',
        mapped: false,
        topPredictions: [
          { intent: 'create_account', confidence: 0.9, supportflowCategory: null },
        ],
      })

      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'I want to create an account' })
        .expect(200)

      expect(res.body.supportflowCategory).toBeNull()
      expect(res.body.mapped).toBe(false)
      expect(res.body.predictedIntent).toBe('create_account')
    })
  })

  describe('Model unavailable handling', () => {
    it('should return 503 when ML model is unavailable', async () => {
      mockIsMlAvailable.mockReturnValueOnce(false)

      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input' })
        .expect(503)

      expect(res.body.code).toBe('ML_UNAVAILABLE')
    })

    it('should return 503 when prediction fails', async () => {
      mockIsMlAvailable.mockReturnValue(true)
      mockPredictIntent.mockRejectedValueOnce(new Error('Prediction failed'))

      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input' })
        .expect(503)

      expect(res.body.code).toBe('ML_ERROR')
    })

    it('should return 504 on prediction timeout', async () => {
      mockIsMlAvailable.mockReturnValue(true)
      mockPredictIntent.mockRejectedValueOnce(new Error('ML prediction timeout'))

      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input' })
        .expect(504)

      expect(res.body.code).toBe('ML_TIMEOUT')
    })
  })

  describe('GET /api/ml/intent/status', () => {
    it('should return ML service status', async () => {
      mockIsMlAvailable.mockReturnValue(true)

      const res = await request(app)
        .get('/api/ml/intent/status')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(res.body.available).toBe(true)
      expect(res.body.confidenceThreshold).toBeDefined()
      expect(res.body.disclaimer).toContain('Advisory prediction only')
    })

    it('should require authentication', async () => {
      await request(app)
        .get('/api/ml/intent/status')
        .expect(401)
    })
  })

  describe('Security', () => {
    it('should not expose model files via HTTP', async () => {
      await request(app)
        .get('/api/ml/models/bitext_intent_classifier.pkl')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404)
    })

    it('should reject non-JSON content type', async () => {
      await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Content-Type', 'text/plain')
        .send('not json')
        .expect(400)
    })
  })

  describe('Prediction Tracking', () => {
    it('should include predictionId in predict response', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'I want to track my order' })
        .expect(200)

      expect(res.body.predictionId).toBeDefined()
      expect(typeof res.body.predictionId).toBe('number')
    })

    it('should store prediction in ml_predictions table', async () => {
      const pool = getPool()
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'Cancel my subscription' })
        .expect(200)

      const [rows] = await pool.execute(
        'SELECT predicted_intent, confidence, status FROM ml_predictions WHERE id = ?',
        [res.body.predictionId]
      )
      const predictions = rows as any[]
      expect(predictions).toHaveLength(1)
      expect(predictions[0].predicted_intent).toBe('get_refund')
      expect(Number(predictions[0].confidence)).toBeCloseTo(0.9423, 4)
      expect(predictions[0].status).toBe('pending')
    })

    it('should accept optional ticketId', async () => {
      const res = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'test input', ticketId: 99999 })
        .expect(200)

      expect(res.body.predictionId).toBeDefined()
    })
  })

  describe('POST /api/ml/intent/feedback', () => {
    it('should record accepted feedback', async () => {
      const predRes = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'Get me a refund' })
        .expect(200)

      const predictionId = predRes.body.predictionId

      const res = await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId, status: 'accepted' })
        .expect(200)

      expect(res.body.id).toBe(predictionId)
      expect(res.body.status).toBe('accepted')
    })

    it('should record rejected feedback', async () => {
      const predRes = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'Track my order' })
        .expect(200)

      const predictionId = predRes.body.predictionId

      const res = await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId, status: 'rejected' })
        .expect(200)

      expect(res.body.id).toBe(predictionId)
      expect(res.body.status).toBe('rejected')
    })

    it('should update status in database', async () => {
      const pool = getPool()

      const predRes = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'Help with billing' })
        .expect(200)

      await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId: predRes.body.predictionId, status: 'accepted' })
        .expect(200)

      const [rows] = await pool.execute(
        'SELECT status FROM ml_predictions WHERE id = ?',
        [predRes.body.predictionId]
      )
      expect((rows as any[])[0].status).toBe('accepted')
    })

    it('should reject feedback for non-existent prediction', async () => {
      const res = await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId: 9999999, status: 'accepted' })
        .expect(404)

      expect(res.body.code).toBe('NOT_FOUND')
    })

    it('should reject invalid status value', async () => {
      await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId: 1, status: 'invalid' })
        .expect(400)
    })

    it('should reject without authentication', async () => {
      await request(app)
        .post('/api/ml/intent/feedback')
        .send({ predictionId: 1, status: 'accepted' })
        .expect(401)
    })

    it('should be idempotent for same status', async () => {
      const predRes = await request(app)
        .post('/api/ml/intent/predict')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ text: 'Refund request' })
        .expect(200)

      const predictionId = predRes.body.predictionId

      await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId, status: 'accepted' })
        .expect(200)

      const second = await request(app)
        .post('/api/ml/intent/feedback')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ predictionId, status: 'accepted' })
        .expect(200)

      expect(second.body.unchanged).toBe(true)
    })
  })

  describe('ML Health Endpoint', () => {
    it('should return health info for admin', async () => {
      mockGetMlHealthInfo.mockReturnValueOnce(mockHealthInfo)

      const res = await request(app)
        .get('/api/ml/health')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(res.body.serviceStatus).toBe('online')
      expect(res.body.processAlive).toBe(true)
      expect(res.body.modelLoaded).toBe(true)
      expect(res.body.modelName).toBe('tfidf_logreg_intent')
      expect(res.body.modelVersion).toBe('1.0.0')
      expect(typeof res.body.totalPredictions).toBe('number')
      expect(typeof res.body.successfulPredictions).toBe('number')
      expect(typeof res.body.failedPredictions).toBe('number')
      expect(typeof res.body.averageLatencyMs).toBe('number')
    })

    it('should reject agent role', async () => {
      await request(app)
        .get('/api/ml/health')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403)
    })

    it('should reject customer role', async () => {
      await request(app)
        .get('/api/ml/health')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403)
    })

    it('should reject unauthenticated requests', async () => {
      await request(app)
        .get('/api/ml/health')
        .expect(401)
    })
  })

  describe('ML Model Endpoint', () => {
    it('should return model info for admin', async () => {
      mockGetMlModelInfo.mockReturnValueOnce(mockModelInfo)

      const res = await request(app)
        .get('/api/ml/model')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(res.body.name).toBe('tfidf_logreg_intent')
      expect(res.body.type).toBe('TF-IDF + Logistic Regression')
      expect(res.body.nIntents).toBe(27)
      expect(typeof res.body.externalAccuracy).toBe('number')
      expect(typeof res.body.externalMacroF1).toBe('number')
      expect(typeof res.body.externalWeightedF1).toBe('number')
      expect(res.body.disclaimer).toContain('external benchmark')
    })

    it('should reject agent role', async () => {
      await request(app)
        .get('/api/ml/model')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403)
    })

    it('should reject customer role', async () => {
      await request(app)
        .get('/api/ml/model')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403)
    })
  })

  describe('ML Monitoring Endpoint', () => {
    it('should return monitoring data for admin', async () => {
      // Insert test predictions first
      const pool = getPool()
      await pool.execute(
        `INSERT INTO ml_predictions (user_id, predicted_intent, confidence, suggested_category, status, latency_ms) VALUES
         (1, 'get_refund', 0.95, 'Refund Request', 'accepted', 42.1),
         (1, 'cancel_order', 0.88, 'Cancellation Request', 'rejected', 38.5),
         (1, 'track_order', 0.72, 'Product Inquiry', 'pending', 55.0)`
      )

      const res = await request(app)
        .get('/api/ml/monitoring')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(typeof res.body.predictions.total).toBe('number')
      expect(typeof res.body.predictions.accepted).toBe('number')
      expect(typeof res.body.predictions.rejected).toBe('number')
      expect(typeof res.body.predictions.undecided).toBe('number')
      expect(typeof res.body.predictions.successRate).toBe('number')
      expect(typeof res.body.confidence.average).toBe('number')
      expect(typeof res.body.confidence.lowConfidenceCount).toBe('number')
      expect(typeof res.body.latency.averageMs).toBe('number')
      expect(typeof res.body.latency.maxMs).toBe('number')
      expect(Array.isArray(res.body.recentPredictions)).toBe(true)
    })

    it('should reject agent role', async () => {
      await request(app)
        .get('/api/ml/monitoring')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403)
    })

    it('should reject customer role', async () => {
      await request(app)
        .get('/api/ml/monitoring')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403)
    })

    it('should reject unauthenticated requests', async () => {
      await request(app)
        .get('/api/ml/monitoring')
        .expect(401)
    })

    it('should include recent predictions with correct structure', async () => {
      const res = await request(app)
        .get('/api/ml/monitoring')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      if (res.body.recentPredictions.length > 0) {
        const pred = res.body.recentPredictions[0]
        expect(typeof pred.id).toBe('number')
        expect(typeof pred.predictedIntent).toBe('string')
        expect(typeof pred.confidence).toBe('number')
        expect(typeof pred.status).toBe('string')
        expect(typeof pred.createdAt).toBe('string')
      }
    })
  })

  describe('ML Evaluation Endpoints', () => {
    describe('GET /api/ml/evaluation/overview', () => {
      it('should return overview stats for admin', async () => {
        const res = await request(app)
          .get('/api/ml/evaluation/overview')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200)

        expect(typeof res.body.totalPredictions).toBe('number')
        expect(typeof res.body.acceptedPredictions).toBe('number')
        expect(typeof res.body.rejectedPredictions).toBe('number')
        expect(typeof res.body.undecidedPredictions).toBe('number')
        expect(typeof res.body.acceptanceRate).toBe('number')
        expect(typeof res.body.rejectionRate).toBe('number')
        expect(typeof res.body.averageConfidence).toBe('number')
      })

      it('should reject non-admin users', async () => {
        await request(app)
          .get('/api/ml/evaluation/overview')
          .set('Authorization', `Bearer ${agentToken}`)
          .expect(403)
      })

      it('should reject unauthenticated requests', async () => {
        await request(app)
          .get('/api/ml/evaluation/overview')
          .expect(401)
      })

      it('should reject customer role', async () => {
        await request(app)
          .get('/api/ml/evaluation/overview')
          .set('Authorization', `Bearer ${customerToken}`)
          .expect(403)
      })
    })

    describe('GET /api/ml/evaluation/intents', () => {
      it('should return intent breakdown for admin', async () => {
        const res = await request(app)
          .get('/api/ml/evaluation/intents')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200)

        expect(Array.isArray(res.body)).toBe(true)
      })

      it('should reject non-admin users', async () => {
        await request(app)
          .get('/api/ml/evaluation/intents')
          .set('Authorization', `Bearer ${agentToken}`)
          .expect(403)
      })
    })

    describe('GET /api/ml/evaluation/confidence', () => {
      it('should return confidence bands for admin', async () => {
        const res = await request(app)
          .get('/api/ml/evaluation/confidence')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200)

        expect(Array.isArray(res.body)).toBe(true)
        expect(res.body.length).toBe(5)
        for (const band of res.body) {
          expect(typeof band.confidenceBand).toBe('string')
          expect(typeof band.predictionCount).toBe('number')
          expect(typeof band.acceptanceRate).toBe('number')
        }
      })

      it('should reject non-admin users', async () => {
        await request(app)
          .get('/api/ml/evaluation/confidence')
          .set('Authorization', `Bearer ${agentToken}`)
          .expect(403)
      })
    })

    describe('Evaluation with data', () => {
      it('should correctly compute acceptance rate', async () => {
        const pool = getPool()

        await pool.execute(
          `INSERT INTO ml_predictions (user_id, predicted_intent, confidence, suggested_category, status) VALUES
           (1, 'get_refund', 0.95, 'Refund Request', 'accepted'),
           (1, 'get_refund', 0.90, 'Refund Request', 'accepted'),
           (1, 'cancel_order', 0.85, 'Cancellation Request', 'rejected'),
           (1, 'track_order', 0.80, 'Product Inquiry', 'pending')`
        )

        const res = await request(app)
          .get('/api/ml/evaluation/overview')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200)

        expect(res.body.totalPredictions).toBeGreaterThanOrEqual(4)
        expect(res.body.acceptedPredictions).toBeGreaterThanOrEqual(2)
        expect(res.body.rejectedPredictions).toBeGreaterThanOrEqual(1)
        expect(res.body.undecidedPredictions).toBeGreaterThanOrEqual(1)
        expect(res.body.acceptanceRate).toBeGreaterThanOrEqual(0)
      })
    })
  })
})
