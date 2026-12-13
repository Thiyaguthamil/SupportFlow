import mysql from 'mysql2/promise'
import bcrypt from 'bcryptjs'
import { config } from './config'

export interface DbRow {
  [key: string]: unknown
}

export type DbResult = DbRow[]

export function asDbRows(rows: unknown): DbResult {
  return rows as DbResult
}

// ── Pool management (from connection.ts) ────────────────────────────────────

let pool: mysql.Pool | null = null

export function getPool(): mysql.Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      waitForConnections: true,
      connectionLimit: config.db.connectionLimit,
      queueLimit: 0,
      namedPlaceholders: true,
    })
  }
  return pool
}

export async function testConnection(): Promise<boolean> {
  try {
    const pool = getPool()
    const connection = await pool.getConnection()
    connection.release()
    console.log('Database connection established')
    return true
  } catch (error) {
    console.error('Database connection failed:', error)
    return false
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end()
    pool = null
  }
}

// ── Migration SQL (from migrate.ts) ────────────────────────────────────────

const migrations = [
  `CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    role ENUM('customer', 'agent', 'admin') NOT NULL DEFAULT 'customer',
    phone VARCHAR(50),
    avatar_url VARCHAR(500),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at DATETIME,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_email (email),
    INDEX idx_users_role (role)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS tickets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_number VARCHAR(20) NOT NULL UNIQUE,
    customer_id INT NOT NULL,
    category_id INT NOT NULL,
    subject VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    product VARCHAR(100),
    priority ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'medium',
    status ENUM('open', 'assigned', 'in_progress', 'waiting_customer', 'resolved', 'closed') NOT NULL DEFAULT 'open',
    channel ENUM('email', 'phone', 'chat', 'social_media') NOT NULL DEFAULT 'email',
    assigned_agent_id INT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    first_response_at DATETIME,
    resolved_at DATETIME,
    closed_at DATETIME,
    source ENUM('historical_import', 'live') NOT NULL DEFAULT 'live',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_tickets_customer (customer_id),
    INDEX idx_tickets_agent (assigned_agent_id),
    INDEX idx_tickets_status (status),
    INDEX idx_tickets_priority (priority),
    INDEX idx_tickets_category (category_id),
    INDEX idx_tickets_created (created_at),
    INDEX idx_tickets_number (ticket_number),
    FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE RESTRICT,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
    FOREIGN KEY (assigned_agent_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS ticket_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT NOT NULL,
    sender_id INT NOT NULL,
    message TEXT NOT NULL,
    is_internal BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_messages_ticket (ticket_id),
    INDEX idx_messages_sender (sender_id),
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS ticket_assignments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT NOT NULL,
    agent_id INT NOT NULL,
    assigned_by INT NOT NULL,
    assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    unassigned_at DATETIME,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    INDEX idx_assignments_ticket (ticket_id),
    INDEX idx_assignments_agent (agent_id),
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    FOREIGN KEY (agent_id) REFERENCES users(id) ON DELETE RESTRICT,
    FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS feedback (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT NOT NULL,
    customer_id INT NOT NULL,
    rating TINYINT NOT NULL,
    comment TEXT,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_feedback_ticket (ticket_id),
    INDEX idx_feedback_customer (customer_id),
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT chk_rating CHECK (rating >= 1 AND rating <= 5)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS ticket_events (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT NOT NULL,
    user_id INT,
    event_type VARCHAR(50) NOT NULL,
    old_value JSON,
    new_value JSON,
    metadata JSON,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_events_ticket (ticket_id),
    INDEX idx_events_user (user_id),
    INDEX idx_events_type (event_type),
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS ml_predictions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ticket_id INT,
    user_id INT,
    predicted_intent VARCHAR(100) NOT NULL,
    confidence DECIMAL(5,4) NOT NULL,
    suggested_category VARCHAR(100),
    status ENUM('pending', 'accepted', 'rejected') NOT NULL DEFAULT 'pending',
    latency_ms DECIMAL(8,1),
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_ml_pred_ticket (ticket_id),
    INDEX idx_ml_pred_user (user_id),
    INDEX idx_ml_pred_intent (predicted_intent),
    INDEX idx_ml_pred_status (status),
    INDEX idx_ml_pred_created (created_at),
    FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE SET NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

export async function runMigrations(): Promise<void> {
  const pool = getPool()

  for (const migration of migrations) {
    try {
      await pool.execute(migration)
    } catch (error) {
      console.error('Migration failed:', error)
      throw error
    }
  }

  console.log('All migrations completed successfully')
}

export async function seedInitialData(): Promise<void> {
  const pool = getPool()

  const categories = [
    'Refund Request',
    'Technical Issue',
    'Cancellation Request',
    'Product Inquiry',
    'Billing Inquiry',
  ]

  for (const category of categories) {
    try {
      await pool.execute(
        'INSERT IGNORE INTO categories (name) VALUES (?)',
        [category]
      )
    } catch (error) {
      console.error(`Failed to seed category ${category}:`, error)
    }
  }

  console.log('Initial data seeded')
}

export async function verifyMigrations(): Promise<{ tables: string[]; missing: string[] }> {
  const pool = getPool()
  const expected = ['users', 'categories', 'tickets', 'ticket_messages', 'ticket_assignments', 'feedback', 'ticket_events', 'ml_predictions']
  const [rows] = await pool.execute("SHOW TABLES")
  const actual = asDbRows(rows).map(r => Object.values(r)[0] as string)
  const missing = expected.filter((t) => !actual.includes(t))
  return { tables: actual, missing }
}

// ── Production seed (from seedProd.ts) ──────────────────────────────────────

export async function seedProductionData(): Promise<void> {
  const pool = getPool()
  const passwordHash = await bcrypt.hash('password', 12)

  const users = [
    { email: 'admin@supportflow.com', firstName: 'Admin', lastName: 'User', role: 'admin' },
    { email: 'agent@supportflow.com', firstName: 'Agent', lastName: 'User', role: 'agent' },
    { email: 'customer@supportflow.com', firstName: 'Customer', lastName: 'User', role: 'customer' },
  ]

  for (const user of users) {
    await pool.execute(
      `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active)
       VALUES (?, ?, ?, ?, ?, TRUE)
       ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), first_name = VALUES(first_name), last_name = VALUES(last_name), role = VALUES(role), is_active = TRUE`,
      [user.email, passwordHash, user.firstName, user.lastName, user.role]
    )
  }
  console.log('[seed-prod] Production users ensured (admin, agent, customer)')
}

// ── CLI entry points ───────────────────────────────────────────────────────

if (process.argv[1] && process.argv[1].endsWith('db.ts') && !process.argv.includes('--ready') && !process.argv.includes('--prod')) {
  runMigrations()
    .then(() => seedInitialData())
    .then(() => process.exit(0))
    .catch(() => process.exit(1))
}

if (process.argv[1] && process.argv[1].endsWith('db.ts') && process.argv.includes('--prod')) {
  seedProductionData()
    .then(() => process.exit(0))
    .catch(() => process.exit(1))
}
