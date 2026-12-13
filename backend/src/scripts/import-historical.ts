import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { parse } from 'csv-parse/sync'
import mysql from 'mysql2/promise'
import { getPool, asDbRows } from '../db'
import { config } from '../config'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

interface CsvRow {
  'Ticket ID': string
  'Customer Name': string
  'Customer Email': string
  'Customer Age': string
  'Customer Gender': string
  'Product Purchased': string
  'Date of Purchase': string
  'Ticket Type': string
  'Ticket Subject': string
  'Ticket Description': string
  'Ticket Status': string
  'Resolution': string
  'Ticket Priority': string
  'Ticket Channel': string
  'First Response Time': string
  'Time to Resolution': string
  'Customer Satisfaction Rating': string
  [key: string]: string
}

interface ImportStats {
  totalRows: number
  validRows: number
  invalidRows: number
  ticketsCreated: number
  ticketsSkipped: number
  customersCreated: number
  customersReused: number
  categoriesCreated: number
  categoriesReused: number
  feedbackCreated: number
  errors: Array<{ row: number; ticketId: string; error: string }>
}

const CSV_PATH = path.resolve(__dirname, '../../../customer_support_tickets.csv/customer_support_tickets.csv')

const REQUIRED_COLUMNS = [
  'Ticket ID',
  'Customer Name',
  'Customer Email',
  'Product Purchased',
  'Ticket Type',
  'Ticket Subject',
  'Ticket Description',
  'Ticket Status',
  'Ticket Priority',
  'Ticket Channel',
]

const STATUS_MAP: Record<string, string> = {
  'Open': 'open',
  'Pending Customer Response': 'waiting_customer',
  'Closed': 'closed',
}

const PRIORITY_MAP: Record<string, string> = {
  'Low': 'low',
  'Medium': 'medium',
  'High': 'high',
  'Critical': 'critical',
}

const CHANNEL_MAP: Record<string, string> = {
  'Email': 'email',
  'Phone': 'phone',
  'Chat': 'chat',
  'Social media': 'social_media',
}

const CATEGORY_MAP: Record<string, string> = {
  'Refund request': 'Refund Request',
  'Technical issue': 'Technical Issue',
  'Cancellation request': 'Cancellation Request',
  'Product inquiry': 'Product Inquiry',
  'Billing inquiry': 'Billing Inquiry',
}

function validateRow(row: CsvRow, _rowNum: number): string | null {
  for (const col of REQUIRED_COLUMNS) {
    if (!row[col] || row[col].trim() === '') {
      return `Missing required column: ${col}`
    }
  }

  const email = row['Customer Email'].trim()
  if (!email.includes('@')) {
    return `Invalid email: ${email}`
  }

  if (!STATUS_MAP[row['Ticket Status']]) {
    return `Invalid status: ${row['Ticket Status']}`
  }

  if (!PRIORITY_MAP[row['Ticket Priority']]) {
    return `Invalid priority: ${row['Ticket Priority']}`
  }

  if (!CHANNEL_MAP[row['Ticket Channel']]) {
    return `Invalid channel: ${row['Ticket Channel']}`
  }

  if (!CATEGORY_MAP[row['Ticket Type']]) {
    return `Invalid ticket type: ${row['Ticket Type']}`
  }

  return null
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/)
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '' }
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  }
}

function generateTicketNumber(originalId: string): string {
  return `HIST-${originalId.padStart(6, '0')}`
}

async function getOrCreateCustomer(pool: mysql.Pool, email: string, fullName: string): Promise<{ id: number; created: boolean }> {
  const [existing] = await pool.execute(
    'SELECT id FROM users WHERE email = ?',
    [email]
  )

  if (asDbRows(existing).length > 0) {
    return { id: asDbRows(existing)[0].id as number, created: false }
  }

  const { firstName, lastName } = splitName(fullName)
  const passwordHash = '$2a$10$dummyhashforhistoricalimport'

  const [result] = await pool.execute(
    `INSERT INTO users (email, password_hash, first_name, last_name, role, is_active)
     VALUES (?, ?, ?, ?, 'customer', TRUE)`,
    [email, passwordHash, firstName, lastName || 'Unknown']
  )

  return { id: (result as { insertId: number }).insertId, created: true }
}

async function getOrCreateCategory(pool: mysql.Pool, csvCategory: string): Promise<{ id: number; created: boolean }> {
  const normalizedCategory = CATEGORY_MAP[csvCategory]
  if (!normalizedCategory) {
    throw new Error(`Unknown category: ${csvCategory}`)
  }

  const [existing] = await pool.execute(
    'SELECT id FROM categories WHERE name = ?',
    [normalizedCategory]
  )

  if (asDbRows(existing).length > 0) {
    return { id: asDbRows(existing)[0].id as number, created: false }
  }

  const [result] = await pool.execute(
    'INSERT INTO categories (name, is_active) VALUES (?, TRUE)',
    [normalizedCategory]
  )

  return { id: (result as { insertId: number }).insertId, created: true }
}

async function importHistoricalData(): Promise<ImportStats> {
  const stats: ImportStats = {
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    ticketsCreated: 0,
    ticketsSkipped: 0,
    customersCreated: 0,
    customersReused: 0,
    categoriesCreated: 0,
    categoriesReused: 0,
    feedbackCreated: 0,
    errors: [],
  }

  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`CSV file not found at: ${CSV_PATH}`)
  }

  console.log(`Reading CSV from: ${CSV_PATH}`)
  const csvContent = fs.readFileSync(CSV_PATH, 'utf-8')
  const records = parse(csvContent, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  }) as CsvRow[]

  console.log(`Parsed ${records.length} rows from CSV`)

  const pool = getPool()

  const customerCache = new Map<string, number>()
  const categoryCache = new Map<string, number>()
  const ticketNumberCache = new Set<string>()

  for (let i = 0; i < records.length; i++) {
    const row = records[i]
    const rowNum = i + 2 // +1 for header, +1 for 1-based

    stats.totalRows++

    const validationError = validateRow(row, rowNum)
    if (validationError) {
      stats.invalidRows++
      stats.errors.push({ row: rowNum, ticketId: row['Ticket ID'] || 'unknown', error: validationError })
      continue
    }

    stats.validRows++

    const originalTicketId = row['Ticket ID'].trim()
    const ticketNumber = generateTicketNumber(originalTicketId)

    if (ticketNumberCache.has(ticketNumber)) {
      stats.ticketsSkipped++
      stats.errors.push({ row: rowNum, ticketId: originalTicketId, error: 'Duplicate ticket number' })
      continue
    }

    const [existingTicket] = await pool.execute(
      'SELECT id FROM tickets WHERE ticket_number = ?',
      [ticketNumber]
    )
    if (asDbRows(existingTicket).length > 0) {
      stats.ticketsSkipped++
      stats.errors.push({ row: rowNum, ticketId: originalTicketId, error: 'Ticket already exists in database' })
      continue
    }

    const email = row['Customer Email'].trim()
    let customerId: number

    if (customerCache.has(email)) {
      customerId = customerCache.get(email)!
      stats.customersReused++
    } else {
      const customer = await getOrCreateCustomer(pool, email, row['Customer Name'])
      customerId = customer.id
      customerCache.set(email, customerId)
      if (customer.created) stats.customersCreated++
      else stats.customersReused++
    }

    const csvCategory = row['Ticket Type'].trim()
    let categoryId: number

    if (categoryCache.has(csvCategory)) {
      categoryId = categoryCache.get(csvCategory)!
      stats.categoriesReused++
    } else {
      const category = await getOrCreateCategory(pool, csvCategory)
      categoryId = category.id
      categoryCache.set(csvCategory, categoryId)
      if (category.created) stats.categoriesCreated++
      else stats.categoriesReused++
    }

    const status = STATUS_MAP[row['Ticket Status']]
    const priority = PRIORITY_MAP[row['Ticket Priority']]
    const channel = CHANNEL_MAP[row['Ticket Channel']]

    const firstResponseTime = row['First Response Time'].trim()
    const timeToResolution = row['Time to Resolution'].trim()

    let firstResponseAt: string | null = null
    if (firstResponseTime && firstResponseTime !== '') {
      firstResponseAt = firstResponseTime
    }

    let resolvedAt: string | null = null
    let closedAt: string | null = null

    if (status === 'closed' && timeToResolution && timeToResolution !== '') {
      resolvedAt = timeToResolution
      closedAt = timeToResolution
    }

    const [result] = await pool.execute(
      `INSERT INTO tickets (
        ticket_number, customer_id, category_id, subject, description, product,
        priority, status, channel, source, first_response_at, resolved_at, closed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'historical_import', ?, ?, ?)`,
      [
        ticketNumber,
        customerId,
        categoryId,
        row['Ticket Subject'].trim(),
        row['Ticket Description'].trim(),
        row['Product Purchased'].trim() || null,
        priority,
        status,
        channel,
        firstResponseAt,
        resolvedAt,
        closedAt,
      ]
    )

    const ticketId = (result as { insertId: number }).insertId
    ticketNumberCache.add(ticketNumber)
    stats.ticketsCreated++

    await pool.execute(
      `INSERT INTO ticket_events (ticket_id, event_type, new_value)
       VALUES (?, 'created', ?)`,
      [ticketId, JSON.stringify({ status, priority, source: 'historical_import' })]
    )

    const satisfactionRating = row['Customer Satisfaction Rating'].trim()
    if (satisfactionRating && satisfactionRating !== '') {
      const rating = parseFloat(satisfactionRating)
      if (!isNaN(rating) && rating >= 1 && rating <= 5) {
        await pool.execute(
          `INSERT INTO feedback (ticket_id, customer_id, rating)
           VALUES (?, ?, ?)`,
          [ticketId, customerId, rating]
        )
        stats.feedbackCreated++
      }
    }

    if (stats.ticketsCreated % 500 === 0) {
      console.log(`Progress: ${stats.ticketsCreated} tickets imported...`)
    }
  }

  return stats
}

function printSummary(stats: ImportStats): void {
  console.log('\n=== IMPORT SUMMARY ===')
  console.log(`Total CSV rows: ${stats.totalRows}`)
  console.log(`Valid rows: ${stats.validRows}`)
  console.log(`Invalid rows: ${stats.invalidRows}`)
  console.log(`Tickets created: ${stats.ticketsCreated}`)
  console.log(`Tickets skipped: ${stats.ticketsSkipped}`)
  console.log(`Customers created: ${stats.customersCreated}`)
  console.log(`Customers reused: ${stats.customersReused}`)
  console.log(`Categories created: ${stats.categoriesCreated}`)
  console.log(`Categories reused: ${stats.categoriesReused}`)
  console.log(`Feedback created: ${stats.feedbackCreated}`)

  if (stats.errors.length > 0) {
    console.log(`\nErrors (${stats.errors.length}):`)
    const errorCounts = new Map<string, number>()
    for (const err of stats.errors) {
      const count = errorCounts.get(err.error) || 0
      errorCounts.set(err.error, count + 1)
    }
    for (const [error, count] of errorCounts) {
      console.log(`  ${error}: ${count}`)
    }
    if (stats.errors.length <= 10) {
      for (const err of stats.errors) {
        console.log(`  Row ${err.row} (Ticket ${err.ticketId}): ${err.error}`)
      }
    }
  }
}

async function verifyImport(): Promise<void> {
  const pool = getPool()

  console.log('\n=== VERIFICATION ===')

  const [ticketCount] = await pool.execute('SELECT COUNT(*) as count FROM tickets WHERE source = "historical_import"')
  console.log(`Historical tickets in DB: ${asDbRows(ticketCount)[0].count}`)

  const [uniqueNumbers] = await pool.execute('SELECT COUNT(DISTINCT ticket_number) as count FROM tickets WHERE source = "historical_import"')
  console.log(`Unique ticket numbers: ${asDbRows(uniqueNumbers)[0].count}`)

  const [customerCount] = await pool.execute('SELECT COUNT(DISTINCT customer_id) as count FROM tickets WHERE source = "historical_import"')
  console.log(`Unique customers: ${asDbRows(customerCount)[0].count}`)

  const [categoryCount] = await pool.execute('SELECT COUNT(DISTINCT category_id) as count FROM tickets WHERE source = "historical_import"')
  console.log(`Categories used: ${asDbRows(categoryCount)[0].count}`)

  const [feedbackCount] = await pool.execute('SELECT COUNT(*) as count FROM feedback f JOIN tickets t ON f.ticket_id = t.id WHERE t.source = "historical_import"')
  console.log(`Feedback records: ${asDbRows(feedbackCount)[0].count}`)

  const [statusDist] = await pool.execute('SELECT status, COUNT(*) as count FROM tickets WHERE source = "historical_import" GROUP BY status ORDER BY count DESC')
  console.log('\nStatus distribution:')
  for (const row of asDbRows(statusDist)) {
    console.log(`  ${row.status}: ${row.count}`)
  }

  const [priorityDist] = await pool.execute('SELECT priority, COUNT(*) as count FROM tickets WHERE source = "historical_import" GROUP BY priority ORDER BY count DESC')
  console.log('\nPriority distribution:')
  for (const row of asDbRows(priorityDist)) {
    console.log(`  ${row.priority}: ${row.count}`)
  }

  const [channelDist] = await pool.execute('SELECT channel, COUNT(*) as count FROM tickets WHERE source = "historical_import" GROUP BY channel ORDER BY count DESC')
  console.log('\nChannel distribution:')
  for (const row of asDbRows(channelDist)) {
    console.log(`  ${row.channel}: ${row.count}`)
  }
}

async function main() {
  try {
    console.log('Starting historical data import...')
    console.log(`Database: ${config.db.host}:${config.db.port}/${config.db.database}`)

    const stats = await importHistoricalData()
    printSummary(stats)
    await verifyImport()

    console.log('\nImport completed successfully!')
    process.exit(0)
  } catch (error) {
    console.error('Import failed:', error)
    process.exit(1)
  }
}

main()
