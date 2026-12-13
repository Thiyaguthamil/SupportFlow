import express from 'express'
import cookieParser from 'cookie-parser'
import request from 'supertest'
import { authRouter } from './src/routes/auth.js'
import { authMiddleware } from './src/middleware/auth.js'
import { errorHandler } from './src/middleware/errorHandler.js'

const app = express()
app.use(express.json())
app.use(cookieParser())
app.use('/api/auth', authRouter)
app.use('/api', authMiddleware)
app.use(errorHandler)

async function test() {
  try {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@supportflow.com', password: 'password' })
      .expect(200)
    console.log('Login successful:', res.body)
  } catch (err) {
    console.error('Login failed:', err.message)
    if (err.response) {
      console.error('Response:', err.response.body)
    }
  }
}

test()