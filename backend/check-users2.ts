import { getPool } from './src/db/connection.js'

async function check() {
  const pool = getPool()
  const [rows] = await pool.execute('SELECT email, password_hash, is_active FROM users WHERE email IN (?, ?, ?)', ['admin@supportflow.com', 'agent@supportflow.com', 'customer@supportflow.com'])
  console.log('Users:', JSON.stringify(rows, null, 2))
  await pool.end()
}

check().catch(console.error)