import { app } from './app'
import { config } from './config'
import { testConnection, closePool } from './db'
import { stopMlProcess } from './ml'

process.on('unhandledRejection', (reason, _promise) => {
  console.error(JSON.stringify({
    timestamp: new Date().toISOString(),
    event: 'unhandled_rejection',
    reason: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack : undefined,
  }))
})

process.on('uncaughtException', (err) => {
  console.error(JSON.stringify({
    timestamp: new Date().toISOString(),
    event: 'uncaught_exception',
    message: err.message,
    stack: err.stack,
  }))
  process.exit(1)
})

async function startServer(): Promise<void> {
  const connected = await testConnection()
  if (!connected) {
    console.error(JSON.stringify({ timestamp: new Date().toISOString(), event: 'startup_failed', reason: 'database_connection' }))
    process.exit(1)
  }

  const server = app.listen(config.port, () => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'server_started',
      port: config.port,
      env: config.nodeEnv,
      pid: process.pid,
    }))
  })

  server.on('error', (err) => {
    console.error(JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'server_error',
      message: err.message,
    }))
  })

  const shutdown = async (signal: string) => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      event: 'shutdown_started',
      signal,
    }))

    // Stop accepting new connections
    server.close(async () => {
      console.log(JSON.stringify({ timestamp: new Date().toISOString(), event: 'http_server_closed' }))

      // Stop ML process
      try {
        stopMlProcess()
        console.log(JSON.stringify({ timestamp: new Date().toISOString(), event: 'ml_stopped' }))
      } catch (err) {
        console.error(JSON.stringify({ timestamp: new Date().toISOString(), event: 'ml_stop_error', error: (err as Error).message }))
      }

      // Close DB pool
      try {
        await closePool()
        console.log(JSON.stringify({ timestamp: new Date().toISOString(), event: 'db_pool_closed' }))
      } catch (err) {
        console.error(JSON.stringify({ timestamp: new Date().toISOString(), event: 'db_pool_close_error', error: (err as Error).message }))
      }

      console.log(JSON.stringify({ timestamp: new Date().toISOString(), event: 'shutdown_complete' }))
      process.exit(0)
    })
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

startServer()
