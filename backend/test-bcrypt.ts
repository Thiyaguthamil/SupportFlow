import bcrypt from 'bcryptjs'

async function test() {
  const hash = '$2a$10$l3H2IrR1.WRsGlpmI0rbUeo...'
  // Let's get the full hash
  const pool = (await import('./src/db/connection.js')).getPool()
  const [rows] = await pool.execute('SELECT password_hash FROM users WHERE email = ?', ['admin@supportflow.com'])
  const hash2 = (rows as any[])[0].password_hash
  console.log('Full hash:', hash2)
  const result = await bcrypt.compare('password', hash2)
  console.log('Password match:', result)
  await pool.end()
}

test().catch(console.error)