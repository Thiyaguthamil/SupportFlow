import { beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { getPool } from '../db'
import { config } from '../config'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'

// Global test data
export let adminToken: string
export let agentToken: string
export let customerToken: string
export let testCustomerId: number
export let testAgentId: number
export let testCategoryId: number
export let otherCustomerId: number
export let otherCustomerToken: string

async function login(email: string, password: string = 'password') {
  const pool = getPool()
  console.log('[setup] Attempting login for:', email)
  const [rows] = await pool.execute(
    'SELECT id, email, password_hash, first_name, last_name, role FROM users WHERE email = ? AND is_active = TRUE',
    [email]
  )
  console.log('[setup] Query result:', rows)
  const users = rows as Array<{
    id: number
    email: string
    password_hash: string
    first_name: string
    last_name: string
    role: string
  }>
  if (users.length === 0) {
    throw new Error('User not found')
  }
  const user = users[0]
  const valid = await bcrypt.compare(password, user.password_hash)
  console.log('[setup] Password valid:', valid)
  if (!valid) {
    throw new Error('Invalid password')
  }
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    config.jwt.secret,
    { expiresIn: config.jwt.expiresIn as import('jsonwebtoken').SignOptions['expiresIn'] }
  )
}

beforeAll(async () => {
  console.log('[setup] Waiting for database...')
  // Wait for database to be ready
  let retries = 10
  while (retries > 0) {
    try {
      const pool = getPool()
      await pool.execute('SELECT 1')
      break
    } catch {
      retries--
      if (retries === 0) throw new Error('Database not available')
      await new Promise(r => setTimeout(r, 1000))
    }
  }
  console.log('[setup] Database ready, setting up test data...')

  // Login as seeded users
  adminToken = await login('admin@supportflow.com')
  agentToken = await login('agent@supportflow.com')
  customerToken = await login('customer@supportflow.com')

  // Get user IDs
  const pool = getPool()
  const [adminRows] = await pool.execute('SELECT id FROM users WHERE email = ?', ['admin@supportflow.com'])
  const [agentRows] = await pool.execute('SELECT id FROM users WHERE email = ?', ['agent@supportflow.com'])
  const [customerRows] = await pool.execute('SELECT id FROM users WHERE email = ?', ['customer@supportflow.com'])
  testCustomerId = (customerRows as any[])[0].id
  testAgentId = (agentRows as any[])[0].id

  // Create another customer for testing cross-access
  const passwordHash = await bcrypt.hash('password', 10)
  console.log('[setup] Creating/updating test-other user...')
  await pool.execute(
    `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active)
     VALUES (?, ?, ?, ?, 'customer', TRUE)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), first_name = VALUES(first_name), last_name = VALUES(last_name), role = VALUES(role), is_active = TRUE`,
    ['test-other@example.com', passwordHash, 'Other', 'Customer']
  )
  const [otherRows] = await pool.execute('SELECT id, is_active FROM users WHERE email = ?', ['test-other@example.com'])
  console.log('[setup] Other rows after upsert:', otherRows)
  otherCustomerId = (otherRows as any[])[0].id
  otherCustomerToken = await login('test-other@example.com')

  // Create a category for tests
  const [catResult] = await pool.execute('SELECT id FROM categories WHERE is_active = TRUE LIMIT 1')
  testCategoryId = (catResult as any[])[0].id

  console.log('[setup] Test data ready')
})

afterAll(async () => {
  const pool = getPool()
  await pool.end()
})

beforeEach(async () => {
  const pool = getPool()
  // Clean up test tickets between tests (but keep seed users and test users)
  await pool.execute('DELETE FROM ticket_messages WHERE ticket_id IN (SELECT id FROM tickets WHERE source = "live")')
  await pool.execute('DELETE FROM ticket_events WHERE ticket_id IN (SELECT id FROM tickets WHERE source = "live")')
  await pool.execute('DELETE FROM ticket_assignments WHERE ticket_id IN (SELECT id FROM tickets WHERE source = "live")')
  await pool.execute('DELETE FROM feedback WHERE ticket_id IN (SELECT id FROM tickets WHERE source = "live")')
  await pool.execute('DELETE FROM tickets WHERE source = "live"')
  await pool.execute('DELETE FROM ml_predictions WHERE user_id IN (SELECT id FROM users WHERE email LIKE "%test%" OR email = "admin@supportflow.com")')
})
