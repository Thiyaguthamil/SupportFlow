import { describe, it, expect, beforeEach } from 'vitest'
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
import { authMiddleware } from '../middleware'
import { errorHandler } from '../middleware'
import {
  adminToken, agentToken, customerToken,
  testCustomerId, testAgentId, testCategoryId,
  otherCustomerId, otherCustomerToken
} from './setup'

const app = express()
app.use(express.json())
app.use(cookieParser())
app.use('/api/auth', authRouter)
app.use('/api', authMiddleware)
app.use('/api/tickets', ticketsRouter)
app.use('/api/users', usersRouter)
app.use('/api/categories', categoriesRouter)
app.use(errorHandler)

describe('Authentication', () => {
  describe('POST /api/auth/login', () => {
    it('should login admin successfully', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@supportflow.com', password: 'password' })
        .expect(200)

      expect(res.body.token).toBeDefined()
      expect(res.body.user.role).toBe('admin')
      expect(res.body.user.email).toBe('admin@supportflow.com')
    })

    it('should login agent successfully', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'agent@supportflow.com', password: 'password' })
        .expect(200)

      expect(res.body.token).toBeDefined()
      expect(res.body.user.role).toBe('agent')
    })

    it('should login customer successfully', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: 'customer@supportflow.com', password: 'password' })
        .expect(200)

      expect(res.body.token).toBeDefined()
      expect(res.body.user.role).toBe('customer')
    })

    it('should reject invalid credentials', async () => {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@supportflow.com', password: 'wrong' })
        .expect(401)
    })

    it('should reject non-existent user', async () => {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'nonexistent@example.com', password: 'password' })
        .expect(401)
    })

    it('should reject missing credentials', async () => {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@supportflow.com' })
        .expect(400)
    })
  })

  describe('GET /api/auth/me', () => {
    it('should return current user for valid token', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(res.body.id).toBeDefined()
      expect(res.body.role).toBe('admin')
    })

    it('should reject request without token', async () => {
      await request(app)
        .get('/api/auth/me')
        .expect(401)
    })

    it('should reject invalid token', async () => {
      await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.token.here')
        .expect(401)
    })
  })
})

describe('Authorization - Customer Permissions', () => {
  let testTicketId: number
  let otherTicketId: number

  beforeEach(async () => {
    const pool = getPool()

    // Create a ticket owned by testCustomerId
    const [result] = await pool.execute(
      `INSERT INTO tickets (ticket_number, customer_id, category_id, subject, description, product, priority, channel, source, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 'open')`,
      ['TEST-001', testCustomerId, testCategoryId, 'Test Ticket', 'Test description', 'Test Product', 'medium', 'email']
    )
    testTicketId = (result as any).insertId

    // Create a ticket owned by otherCustomerId
    const [otherResult] = await pool.execute(
      `INSERT INTO tickets (ticket_number, customer_id, category_id, subject, description, product, priority, channel, source, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 'open')`,
      ['TEST-002', otherCustomerId, testCategoryId, 'Other Customer Ticket', 'Other description', 'Test Product', 'medium', 'email']
    )
    otherTicketId = (otherResult as any).insertId
  })

  describe('GET /api/tickets', () => {
    it('should allow customer to see only their own tickets', async () => {
      const res = await request(app)
        .get('/api/tickets')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200)

      expect(res.body.data).toBeDefined()
      for (const ticket of res.body.data) {
        expect(ticket.customer_id).toBe(testCustomerId)
      }
    })

    it('should allow agent to see assigned and open tickets', async () => {
      const res = await request(app)
        .get('/api/tickets')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(200)

      expect(res.body.data).toBeDefined()
    })

    it('should allow admin to see all tickets', async () => {
      const res = await request(app)
        .get('/api/tickets')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(res.body.data).toBeDefined()
      expect(res.body.data.length).toBeGreaterThanOrEqual(1)
    })
  })

  describe('GET /api/tickets/:id', () => {
    it('should allow customer to view their own ticket', async () => {
      const res = await request(app)
        .get(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200)

      expect(res.body.id).toBe(testTicketId)
      expect(res.body.customer_id).toBe(testCustomerId)
    })

    it('should deny customer access to another customer\'s ticket', async () => {
      await request(app)
        .get(`/api/tickets/${otherTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403)
    })

    it('should allow agent to view assigned tickets', async () => {
      const pool = getPool()
      await pool.execute(
        'UPDATE tickets SET assigned_agent_id = ?, status = "assigned" WHERE id = ?',
        [testAgentId, testTicketId]
      )

      await request(app)
        .get(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(200)
    })

    it('should deny agent access to unassigned closed tickets', async () => {
      const pool = getPool()
      await pool.execute(
        'UPDATE tickets SET assigned_agent_id = NULL, status = "closed" WHERE id = ?',
        [testTicketId]
      )

      await request(app)
        .get(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403)
    })

    it('should allow admin to view any ticket', async () => {
      await request(app)
        .get(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
    })
  })

  describe('POST /api/tickets', () => {
    it('should allow customer to create ticket', async () => {
      const res = await request(app)
        .post('/api/tickets')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          categoryId: testCategoryId,
          subject: 'New Test Ticket',
          description: 'This is a test ticket description',
          product: 'Test Product',
          priority: 'medium',
          channel: 'email'
        })
        .expect(201)

      expect(res.body.id).toBeDefined()
      expect(res.body.customer_id).toBe(testCustomerId)
      expect(res.body.subject).toBe('New Test Ticket')
    })

    it('should deny agent from creating tickets', async () => {
      await request(app)
        .post('/api/tickets')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({
          categoryId: testCategoryId,
          subject: 'Agent Ticket',
          description: 'Agent trying to create ticket',
          priority: 'medium',
          channel: 'email'
        })
        .expect(403)
    })
  })

  describe('PATCH /api/tickets/:id', () => {
    it('should allow customer to update their own ticket', async () => {
      const res = await request(app)
        .patch(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ subject: 'Updated Subject' })
        .expect(200)

      expect(res.body.subject).toBe('Updated Subject')
    })

    it('should deny customer updating another customer\'s ticket', async () => {
      await request(app)
        .patch(`/api/tickets/${otherTicketId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ subject: 'Hacked' })
        .expect(403)
    })

    it('should allow agent to update assigned ticket', async () => {
      const pool = getPool()
      await pool.execute(
        'UPDATE tickets SET assigned_agent_id = ? WHERE id = ?',
        [testAgentId, testTicketId]
      )

      const res = await request(app)
        .patch(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ priority: 'high' })
        .expect(200)

      expect(res.body.priority).toBe('high')
    })

    it('should deny agent updating unassigned ticket', async () => {
      const pool = getPool()
      await pool.execute('UPDATE tickets SET assigned_agent_id = NULL WHERE id = ?', [testTicketId])

      await request(app)
        .patch(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ priority: 'high' })
        .expect(403)
    })

    it('should allow admin to update any ticket', async () => {
      const res = await request(app)
        .patch(`/api/tickets/${testTicketId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'in_progress' })
        .expect(200)

      expect(res.body.status).toBe('in_progress')
    })
  })

  describe('POST /api/tickets/:id/messages', () => {
    it('should allow customer to send message on their ticket', async () => {
      const res = await request(app)
        .post(`/api/tickets/${testTicketId}/messages`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ message: 'Customer message' })
        .expect(201)

      expect(res.body.message).toBe('Customer message')
      expect(res.body.sender_id).toBe(testCustomerId)
    })

    it('should deny customer sending message on another customer\'s ticket', async () => {
      await request(app)
        .post(`/api/tickets/${otherTicketId}/messages`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ message: 'Unauthorized message' })
        .expect(403)
    })

    it('should allow agent to send message on assigned ticket', async () => {
      const pool = getPool()
      await pool.execute('UPDATE tickets SET assigned_agent_id = ? WHERE id = ?', [testAgentId, testTicketId])

      const res = await request(app)
        .post(`/api/tickets/${testTicketId}/messages`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ message: 'Agent response' })
        .expect(201)

      expect(res.body.message).toBe('Agent response')
    })

    it('should deny customer sending internal messages', async () => {
      await request(app)
        .post(`/api/tickets/${testTicketId}/messages`)
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ message: 'Internal note', isInternal: true })
        .expect(403)
    })
  })
})

describe('Authorization - Agent Permissions', () => {
  let agentTicketId: number

  beforeEach(async () => {
    const pool = getPool()
    const [result] = await pool.execute(
      `INSERT INTO tickets (ticket_number, customer_id, category_id, subject, description, product, priority, channel, source, status, assigned_agent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'live', 'assigned', ?)`,
      ['TEST-AGENT-001', testCustomerId, testCategoryId, 'Agent Ticket', 'For agent testing', 'Test Product', 'medium', 'email', testAgentId]
    )
    agentTicketId = (result as any).insertId
  })

  describe('GET /api/users/agents', () => {
    it('should allow agent to list agents', async () => {
      const res = await request(app)
        .get('/api/users/agents')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(200)

      expect(Array.isArray(res.body)).toBe(true)
    })

    it('should deny customer from listing agents', async () => {
      await request(app)
        .get('/api/users/agents')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403)
    })
  })

  describe('PATCH /api/tickets/:id - agent status updates', () => {
    it('should allow agent to update status to in_progress', async () => {
      const res = await request(app)
        .patch(`/api/tickets/${agentTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ status: 'in_progress' })
        .expect(200)

      expect(res.body.status).toBe('in_progress')
    })

    it('should allow agent to update status to waiting_customer', async () => {
      const res = await request(app)
        .patch(`/api/tickets/${agentTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ status: 'waiting_customer' })
        .expect(200)

      expect(res.body.status).toBe('waiting_customer')
    })

    it('should allow agent to resolve ticket', async () => {
      const res = await request(app)
        .patch(`/api/tickets/${agentTicketId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ status: 'resolved' })
        .expect(200)

      expect(res.body.status).toBe('resolved')
      expect(res.body.resolved_at).toBeDefined()
    })
  })
})

describe('Authorization - Admin Permissions', () => {
  describe('GET /api/users', () => {
    it('should allow admin to list all users', async () => {
      const res = await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      expect(res.body.data).toBeDefined()
      expect(res.body.data.length).toBeGreaterThanOrEqual(3)
    })

    it('should deny agent from listing users', async () => {
      await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${agentToken}`)
        .expect(403)
    })

    it('should deny customer from listing users', async () => {
      await request(app)
        .get('/api/users')
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(403)
    })
  })

  describe('PATCH /api/users/:id', () => {
    it('should allow admin to update user role', async () => {
      const res = await request(app)
        .patch(`/api/users/${otherCustomerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: 'agent' })
        .expect(200)

      expect(res.body.role).toBe('agent')
    })

    it('should allow admin to deactivate user', async () => {
      const res = await request(app)
        .patch(`/api/users/${otherCustomerId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200)

      expect(res.body.is_active).toBe(0)
    })

    it('should deny agent from updating users', async () => {
      await request(app)
        .patch(`/api/users/${testCustomerId}`)
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ role: 'admin' })
        .expect(403)
    })
  })

  describe('POST /api/categories', () => {
    it('should allow admin to create category', async () => {
      const uniqueName = `Test Category ${Date.now()}`
      const res = await request(app)
        .post('/api/categories')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: uniqueName, description: 'Test description' })
        .expect(201)

      expect(res.body.name).toBe(uniqueName)
    })

    it('should deny agent from creating category', async () => {
      await request(app)
        .post('/api/categories')
        .set('Authorization', `Bearer ${agentToken}`)
        .send({ name: 'Agent Category' })
        .expect(403)
    })
  })

  describe('PATCH /api/categories/:id', () => {
    it('should allow admin to update category', async () => {
      const pool = getPool()
      const uniqueName = `Temp Category ${Date.now()}`
      const [result] = await pool.execute('INSERT INTO categories (name, is_active) VALUES (?, TRUE)', [uniqueName])
      const catId = (result as any).insertId

      const newName = `Updated Category ${Date.now()}`
      const res = await request(app)
        .patch(`/api/categories/${catId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: newName })
        .expect(200)

      expect(res.body.name).toBe(newName)
    })
  })

  describe('DELETE /api/categories/:id', () => {
    it('should allow admin to delete unused category', async () => {
      const pool = getPool()
      const uniqueName = `Deletable Category ${Date.now()}`
      const [result] = await pool.execute('INSERT INTO categories (name, is_active) VALUES (?, TRUE)', [uniqueName])
      const catId = (result as any).insertId

      await request(app)
        .delete(`/api/categories/${catId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204)
    })

    it('should deny deleting category with tickets', async () => {
      await request(app)
        .delete(`/api/categories/${testCategoryId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400)
    })
  })
})

describe('Unauthorized API Requests', () => {
  it('should reject requests without Authorization header', async () => {
    await request(app)
      .get('/api/tickets')
      .expect(401)
  })

  it('should reject requests with malformed Authorization header', async () => {
    await request(app)
      .get('/api/tickets')
      .set('Authorization', 'Basic invalid')
      .expect(401)
  })

  it('should reject requests with expired token', async () => {
    const expiredToken = jwt.sign(
      { id: 999, email: 'expired@example.com', role: 'admin' },
      config.jwt.secret,
      { expiresIn: '-1h' }
    )

    await request(app)
      .get('/api/tickets')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401)
  })

  it('should reject requests with tampered token', async () => {
    const tamperedToken = adminToken.slice(0, -5) + 'xxxxx'

    await request(app)
      .get('/api/tickets')
      .set('Authorization', `Bearer ${tamperedToken}`)
      .expect(401)
  })
})
