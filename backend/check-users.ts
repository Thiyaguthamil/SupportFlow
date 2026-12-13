import { getPool } from './src/db/connection.js'

async function check() {
  const pool = getPool()
  const [rows] = await pool.execute('SELECT id, email, password_hash, first_name, last_name, role FROM users WHERE email IN (?, ?, ?)', ['admin@supportflow.com', 'agent@supportflow.com', 'customer@supportflow.com'])
  console.log('Users found:', (rows as any[]).length)
  for (const r of rows as any[]) {
    console.log(r.email, r.role, r.password_hash.substring(0, 30) + '...')
  }
  await pool.end()
}

check().catch(console.error)