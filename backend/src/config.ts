import dotenv from 'dotenv'
dotenv.config()

const isProduction = (process.env.NODE_ENV || 'development') === 'production'

if (isProduction) {
  const required = ['JWT_SECRET', 'DB_PASSWORD', 'CORS_ORIGIN']
  const missing = required.filter((key) => !process.env[key])
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables for production: ${missing.join(', ')}`)
  }
}

export const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'supportflow',
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '10', 10),
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'dev-secret-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },

  cors: {
    origin: (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:5174').split(','),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  },

  ml: {
    pythonPath: process.env.ML_PYTHON_PATH || 'python',
    confidenceThreshold: parseFloat(process.env.ML_CONFIDENCE_THRESHOLD || '0.70'),
    timeoutMs: parseInt(process.env.ML_TIMEOUT_MS || '10000', 10),
  },
}
