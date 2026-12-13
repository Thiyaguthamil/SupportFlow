import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import request from 'supertest'
import express from 'express'
import cookieParser from 'cookie-parser'
import { getPool } from '../db'
import { config } from '../config'
import { authRouter } from '../routes/auth'
import { ticketsRouter } from '../routes/tickets'
import { usersRouter } from '../routes/users'
import { categoriesRouter } from '../routes/categories'
import { mlRouter } from '../routes/ml'
import { healthRouter } from '../routes/health'
import { authMiddleware, requireRole } from '../middleware'
import { errorHandler } from '../middleware'
import { adminToken, agentToken, customerToken, testCustomerId, testAgentId, testCategoryId, otherCustomerId, otherCustomerToken } from './setup'
import { vi } from 'vitest'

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
app.use('/api/health', healthRouter)
app.use('/api/auth', authRouter)
app.use('/api', authMiddleware)
app.use('/api/tickets', ticketsRouter)
app.use('/api/users', usersRouter)
app.use('/api/categories', categoriesRouter)
app.use('/api/ml', mlRouter)
app.use(errorHandler)

beforeAll(() => {
  mockIsMlAvailable.mockReturnValue(true)
  mockPredictIntent.mockResolvedValue({
    predictedIntent: 'get_refund',
    confidence: 0.94,
    topPredictions: [],
    supportflowCategory: 'Refund',
    bitextCategory: 'REFUND',
    mapped: true,
    latencyMs: 45,
  })
  mockGetMlHealthInfo.mockReturnValue({
    serviceStatus: 'online' as const,
    processAlive: true,
    modelLoaded: true,
    modelName: 'test',
    modelVersion: '1.0.0',
    uptimeMs: 1000,
    startedAt: new Date().toISOString(),
    totalPredictions: 0,
    successfulPredictions: 0,
    failedPredictions: 0,
    lastSuccessfulPrediction: null,
    lastError: null,
    averageLatencyMs: 0,
  })
  mockGetMlModelInfo.mockReturnValue({
    name: 'test',
    version: '1.0.0',
    type: 'test',
    trainingDataset: 'test',
    trainingDate: '2026-01-01',
    nIntents: 5,
    externalAccuracy: 0.9,
    externalMacroF1: 0.9,
    externalWeightedF1: 0.9,
    intentCount: 5,
    trainSamples: 100,
    valSamples: 20,
    featureSet: 'test',
    disclaimer: 'test',
  })
})

describe('Security - Authentication', () => {
  it('should reject login with empty password', async () => {
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@supportflow.com', password: '' })
      .expect(400)
  })

  it('should reject login with missing email', async () => {
    await request(app)
      .post('/api/auth/login')
      .send({ password: 'password' })
      .expect(400)
  })

  it('should not reveal whether email exists on failed login', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nonexistent@unknown.com', password: 'password' })
      .expect(401)

    expect(res.body.error).toBe('Invalid credentials')
  })

  it('should reject token with wrong secret', async () => {
    const fakeToken = jwt.sign(
      { id: 1, email: 'test@test.com', role: 'admin' },
      'wrong-secret',
      { expiresIn: '1h' }
    )

    await request(app)
      .get('/api/tickets')
      .set('Authorization', `Bearer ${fakeToken}`)
      .expect(401)
  })

  it('should reject token with invalid structure', async () => {
    await request(app)
      .get('/api/tickets')
      .set('Authorization', 'Bearer not-a-jwt')
      .expect(401)
  })

  it('should reject empty bearer token', async () => {
    await request(app)
      .get('/api/tickets')
      .set('Authorization', 'Bearer ')
      .expect(401)
  })

  it('should reject non-bearer auth scheme', async () => {
    await request(app)
      .get('/api/tickets')
      .set('Authorization', 'Basic dXNlcjpwYXNz')
      .expect(401)
  })

  it('should not return password_hash in login response', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@supportflow.com', password: 'password' })
      .expect(200)

    expect(res.body.user.password_hash).toBeUndefined()
    expect(res.body.user.password).toBeUndefined()
  })

  it('should not return password_hash in /me response', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    expect(res.body.password_hash).toBeUndefined()
    expect(res.body.password).toBeUndefined()
  })
})

describe('Security - Registration Role Restriction', () => {
  it('should not allow self-registration as admin', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({
        email: `admin-test-${Date.now()}@example.com`,
        password: 'securePassword123',
        firstName: 'Test',
        lastName: 'Admin',
        role: 'admin',
      })
      .expect(400)
  })

  it('should not allow self-registration as agent', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({
        email: `agent-test-${Date.now()}@example.com`,
        password: 'securePassword123',
        firstName: 'Test',
        lastName: 'Agent',
        role: 'agent',
      })
      .expect(400)
  })

  it('should reject registration with short password', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({
        email: `short-${Date.now()}@example.com`,
        password: 'short',
        firstName: 'Test',
        lastName: 'User',
      })
      .expect(400)
  })

  it('should reject registration with invalid email', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({
        email: 'not-an-email',
        password: 'securePassword123',
        firstName: 'Test',
        lastName: 'User',
      })
      .expect(400)
  })
})

describe('Security - Authorization Boundaries', () => {
  let customerTicketId: number
  let otherTicketId: number

  beforeEach(async () => {
    const pool = getPool()
    const [result] = await pool.execute(
      `INSERT INTO tickets (ticket_number, customer_id, category_id, subject, description, product, priority, channel, source, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 'open')`,
      [`SEC-001-${Date.now()}`, testCustomerId, testCategoryId, 'Security Test Ticket', 'Test description for security', 'Test', 'medium', 'email']
    )
    customerTicketId = (result as any).insertId

    const [otherResult] = await pool.execute(
      `INSERT INTO tickets (ticket_number, customer_id, category_id, subject, description, product, priority, channel, source, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 'open')`,
      [`SEC-002-${Date.now()}`, otherCustomerId, testCategoryId, 'Other Customer Ticket', 'Other customer description', 'Test', 'medium', 'email']
    )
    otherTicketId = (otherResult as any).insertId
  })

  it('should deny customer accessing another customer ticket', async () => {
    await request(app)
      .get(`/api/tickets/${otherTicketId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403)
  })

  it('should deny customer updating another customer ticket', async () => {
    await request(app)
      .patch(`/api/tickets/${otherTicketId}`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ subject: 'Hacked' })
      .expect(403)
  })

  it('should deny customer messaging on another customer ticket', async () => {
    await request(app)
      .post(`/api/tickets/${otherTicketId}/messages`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ message: 'Unauthorized' })
      .expect(403)
  })

  it('should deny customer accessing admin users endpoint', async () => {
    await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403)
  })

  it('should deny agent accessing admin users endpoint', async () => {
    await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(403)
  })

  it('should deny customer accessing ML health endpoint', async () => {
    await request(app)
      .get('/api/ml/health')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403)
  })

  it('should deny agent accessing ML health endpoint', async () => {
    await request(app)
      .get('/api/ml/health')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(403)
  })

  it('should deny customer accessing ML evaluation', async () => {
    await request(app)
      .get('/api/ml/evaluation/overview')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403)
  })

  it('should deny customer accessing ML monitoring', async () => {
    await request(app)
      .get('/api/ml/monitoring')
      .set('Authorization', `Bearer ${customerToken}`)
      .expect(403)
  })

  it('should deny agent from creating tickets', async () => {
    await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        categoryId: testCategoryId,
        subject: 'Agent Created Ticket',
        description: 'Agents should not create tickets',
        priority: 'medium',
        channel: 'email',
      })
      .expect(403)
  })

  it('should deny agent from creating categories', async () => {
    await request(app)
      .post('/api/categories')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ name: 'Agent Category' })
      .expect(403)
  })

  it('should deny customer from creating categories', async () => {
    await request(app)
      .post('/api/categories')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ name: 'Customer Category' })
      .expect(403)
  })
})

describe('Security - Input Validation', () => {
  it('should reject ticket with empty subject', async () => {
    await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        categoryId: testCategoryId,
        subject: '',
        description: 'Valid description here',
        priority: 'medium',
      })
      .expect(400)
  })

  it('should reject ticket with invalid priority', async () => {
    await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        categoryId: testCategoryId,
        subject: 'Valid Subject',
        description: 'Valid description here',
        priority: 'invalid_priority',
      })
      .expect(400)
  })

  it('should reject ticket with invalid category', async () => {
    await request(app)
      .post('/api/tickets')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        categoryId: 999999,
        subject: 'Valid Subject',
        description: 'Valid description here',
        priority: 'medium',
      })
      .expect(400)
  })

  it('should reject ML prediction with empty text', async () => {
    await request(app)
      .post('/api/ml/intent/predict')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: '' })
      .expect(400)
  })

  it('should reject ML prediction with excessively long text', async () => {
    await request(app)
      .post('/api/ml/intent/predict')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ text: 'a'.repeat(5001) })
      .expect(400)
  })

  it('should reject ML feedback with invalid status', async () => {
    await request(app)
      .post('/api/ml/intent/feedback')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ predictionId: 1, status: 'invalid' })
      .expect(400)
  })

  it('should reject user update with invalid role', async () => {
    await request(app)
      .patch(`/api/users/${testCustomerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ role: 'superadmin' })
      .expect(400)
  })
})

describe('Security - SQL Injection Resistance', () => {
  it('should handle SQL injection in ticket status filter', async () => {
    const res = await request(app)
      .get('/api/tickets?status=open%27%20OR%201%3D1--')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    expect(res.body.data).toBeDefined()
  })

  it('should handle SQL injection in search parameter', async () => {
    const res = await request(app)
      .get('/api/users?search=%27%20OR%201%3D1--')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    expect(res.body.data).toBeDefined()
  })

  it('should handle SQL injection in sort parameter', async () => {
    const res = await request(app)
      .get('/api/tickets?sortBy=created_at%27%20OR%201%3D1--')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    expect(res.body.data).toBeDefined()
  })

  it('should handle SQL injection in category filter', async () => {
    const res = await request(app)
      .get('/api/tickets?categoryId=1%20OR%201%3D1')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    expect(res.body.data).toBeDefined()
  })
})

describe('Security - Unauthenticated Access', () => {
  it('should require auth for ticket list', async () => {
    await request(app).get('/api/tickets').expect(401)
  })

  it('should require auth for ticket detail', async () => {
    await request(app).get('/api/tickets/1').expect(401)
  })

  it('should require auth for user list', async () => {
    await request(app).get('/api/users').expect(401)
  })

  it('should require auth for ML predict', async () => {
    await request(app)
      .post('/api/ml/intent/predict')
      .send({ text: 'test' })
      .expect(401)
  })

  it('should require auth for ML health', async () => {
    await request(app).get('/api/ml/health').expect(401)
  })

  it('should not require auth for health check', async () => {
    await request(app).get('/api/health').expect(200)
  })
})
