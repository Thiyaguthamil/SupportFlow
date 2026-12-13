import { getPool } from './src/db/connection.js'

async function check() {
  const pool = getPool()
  const [rows] = await pool.execute('SELECT id, email, password_hash, first_name, last_name, role FROM users WHERE email = ? AND is_active = TRUE', ['admin@supportflow.com'])
  console.log('Query result:', JSON.stringify(rows, null, 2))
  await pool.end()
}

check().catch(console.error)