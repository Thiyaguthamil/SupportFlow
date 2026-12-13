import { getPool, closePool, runMigrations, seedInitialData } from './db'

async function verifyDbReady(): Promise<boolean> {
  const pool = getPool()
  const retries = 15
  const delayMs = 2000

  for (let i = 1; i <= retries; i++) {
    try {
      await pool.execute('SELECT 1')
      console.log(`[db-check] Connected on attempt ${i}`)
      return true
    } catch {
      console.log(`[db-check] Attempt ${i}/${retries} failed, retrying in ${delayMs}ms...`)
      await new Promise((r) => setTimeout(r, delayMs))
    }
  }
  return false
}

async function main(): Promise<void> {
  console.log('[deploy] Starting production database setup...')

  const connected = await verifyDbReady()
  if (!connected) {
    console.error('[deploy] FATAL: Could not connect to database after retries')
    process.exit(1)
  }

  try {
    console.log('[deploy] Running migrations...')
    await runMigrations()
    console.log('[deploy] Migrations complete')
  } catch (err) {
    console.error('[deploy] Migration failed:', (err as Error).message)
    process.exit(1)
  }

  try {
    console.log('[deploy] Seeding initial categories...')
    await seedInitialData()
    console.log('[deploy] Seed complete')
  } catch (err) {
    console.error('[deploy] Seed failed:', (err as Error).message)
    // Seed failures are non-fatal
  }

  await closePool()
  console.log('[deploy] Database ready for production startup')
}

if (process.argv[1] && process.argv[1].endsWith('dbReady.ts')) {
  main()
}
