import { spawn, ChildProcess } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'
import { config } from './config'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export interface MlPrediction {
  predictedIntent: string
  confidence: number
  topPredictions: Array<{
    intent: string
    confidence: number
    supportflowCategory: string | null
  }>
  supportflowCategory: string | null
  bitextCategory: string | null
  mapped: boolean
  latencyMs: number
}

export interface MlHealthInfo {
  serviceStatus: 'online' | 'offline' | 'starting'
  processAlive: boolean
  modelLoaded: boolean
  modelName: string
  modelVersion: string
  uptimeMs: number | null
  startedAt: string | null
  totalPredictions: number
  successfulPredictions: number
  failedPredictions: number
  lastSuccessfulPrediction: string | null
  lastError: string | null
  averageLatencyMs: number
}

export interface MlModelInfo {
  name: string
  version: string
  type: string
  trainingDataset: string
  trainingDate: string
  nIntents: number
  externalAccuracy: number
  externalMacroF1: number
  externalWeightedF1: number
  intentCount: number
  trainSamples: number
  valSamples: number
  featureSet: string
  disclaimer: string
}

interface PendingRequest {
  resolve: (result: MlPrediction) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

let mlProcess: ChildProcess | null = null
const pendingRequests = new Map<string, PendingRequest>()
let requestIdCounter = 0
let isStarting = false
let isReady = false

// Health tracking
let processStartedAt: Date | null = null
let totalPredictions = 0
let successfulPredictions = 0
let failedPredictions = 0
let lastSuccessfulPrediction: Date | null = null
let lastError: string | null = null
let lastLatencies: number[] = []
const MAX_LATENCY_HISTORY = 100

function getPythonPath(): string {
  return config.ml.pythonPath
}

function getScriptPath(): string {
  return path.resolve(__dirname, '../../../analytics/scripts/ml_predict.py')
}

function getMetadataPath(): string {
  return path.resolve(__dirname, '../../../analytics/models/bitext_intent_classifier_metadata.json')
}

function getTrainingReportPath(): string {
  return path.resolve(__dirname, '../../../analytics/models/bitext_intent_training_report.json')
}

function logMl(msg: string): void {
  const timestamp = new Date().toISOString()
  console.log(`[ML Service] [${timestamp}] ${msg}`)
}

function logMlError(msg: string): void {
  const timestamp = new Date().toISOString()
  console.error(`[ML Service] [${timestamp}] ERROR: ${msg}`)
}

function logStructured(event: string, data?: Record<string, unknown>): void {
  const entry = {
    timestamp: new Date().toISOString(),
    event,
    ...data,
  }
  console.log(JSON.stringify(entry))
}

function cleanupPendingRequests(error: Error): void {
  for (const [id, pending] of pendingRequests) {
    clearTimeout(pending.timer)
    pending.reject(error)
    pendingRequests.delete(id)
  }
}

function trackLatency(latencyMs: number): void {
  lastLatencies.push(latencyMs)
  if (lastLatencies.length > MAX_LATENCY_HISTORY) {
    lastLatencies = lastLatencies.slice(-MAX_LATENCY_HISTORY)
  }
}

export function startMlProcess(): void {
  if (mlProcess || isStarting) return
  isStarting = true

  const pythonPath = getPythonPath()
  const scriptPath = getScriptPath()

  logMl(`Starting Python ML process: ${pythonPath} ${scriptPath}`)
  logStructured('ml_process_starting', { pythonPath, scriptPath })

  mlProcess = spawn(pythonPath, [scriptPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
    cwd: path.resolve(__dirname, '../../../analytics'),
  })

  processStartedAt = new Date()

  mlProcess.stdout?.on('data', (data: Buffer) => {
    const lines = data.toString().split('\n').filter(Boolean)
    for (const line of lines) {
      try {
        const response = JSON.parse(line)
        const id = response.id
        const pending = pendingRequests.get(id)

        if (pending) {
          clearTimeout(pending.timer)
          pendingRequests.delete(id)

          if (response.error) {
            failedPredictions++
            lastError = response.error
            logMlError(`Prediction error for ${id}: ${response.error}`)
            pending.reject(new Error(response.error))
          } else {
            successfulPredictions++
            lastSuccessfulPrediction = new Date()
            if (response.latencyMs) {
              trackLatency(response.latencyMs)
            }
            pending.resolve(response as MlPrediction)
          }
          totalPredictions++
        }
      } catch {
        logMlError(`Failed to parse ML response: ${line.substring(0, 200)}`)
      }
    }
  })

  mlProcess.stderr?.on('data', (data: Buffer) => {
    const msg = data.toString().trim()
    if (msg) {
      logMl(`Python: ${msg}`)
    }
  })

  mlProcess.on('error', (err) => {
    logMlError(`Process error: ${err.message}`)
    logStructured('ml_process_error', { error: err.message })
    lastError = `Process error: ${err.message}`
    mlProcess = null
    isReady = false
    isStarting = false
    processStartedAt = null
    cleanupPendingRequests(new Error('ML process crashed'))
  })

  mlProcess.on('exit', (code) => {
    logMl(`Process exited with code ${code}`)
    logStructured('ml_process_exit', { exitCode: code })
    mlProcess = null
    isReady = false
    isStarting = false
    processStartedAt = null
    cleanupPendingRequests(new Error('ML process exited'))
  })

  // Wait for Python process to load model before marking ready
  setTimeout(() => {
    isReady = true
    isStarting = false
    logMl('ML process ready')
    logStructured('ml_process_ready', { uptimeMs: processStartedAt ? Date.now() - processStartedAt.getTime() : 0 })
  }, 3000)
}

export function stopMlProcess(): void {
  if (mlProcess) {
    logMl('Stopping ML process')
    logStructured('ml_process_stopping')
    cleanupPendingRequests(new Error('ML service shutting down'))
    mlProcess.kill()
    mlProcess = null
    isReady = false
    isStarting = false
    processStartedAt = null
  }
}

export function isMlAvailable(): boolean {
  return mlProcess !== null && isReady
}

export function getMlHealthInfo(): MlHealthInfo {
  const uptimeMs = processStartedAt ? Date.now() - processStartedAt.getTime() : null
  const avgLatency = lastLatencies.length > 0
    ? lastLatencies.reduce((a, b) => a + b, 0) / lastLatencies.length
    : 0

  return {
    serviceStatus: isReady ? 'online' : isStarting ? 'starting' : 'offline',
    processAlive: mlProcess !== null,
    modelLoaded: isReady,
    modelName: 'tfidf_logreg_intent',
    modelVersion: '1.0.0',
    uptimeMs,
    startedAt: processStartedAt ? processStartedAt.toISOString() : null,
    totalPredictions,
    successfulPredictions,
    failedPredictions,
    lastSuccessfulPrediction: lastSuccessfulPrediction ? lastSuccessfulPrediction.toISOString() : null,
    lastError,
    averageLatencyMs: Math.round(avgLatency * 10) / 10,
  }
}

export function getMlModelInfo(): MlModelInfo {
  try {
    const metadataPath = getMetadataPath()
    const reportPath = getTrainingReportPath()

    let metadata: Record<string, unknown> = {}
    let report: Record<string, unknown> = {}

    if (fs.existsSync(metadataPath)) {
      metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'))
    }
    if (fs.existsSync(reportPath)) {
      report = JSON.parse(fs.readFileSync(reportPath, 'utf-8'))
    }

    const metrics = (metadata.metrics as Record<string, unknown>) || {}
    const dataset = (report.dataset as Record<string, unknown>) || {}

    return {
      name: (metadata.model_name as string) || 'tfidf_logreg_intent',
      version: '1.0.0',
      type: 'TF-IDF + Logistic Regression',
      trainingDataset: 'Bitext Customer Support (27K responses)',
      trainingDate: (report.timestamp as string) ? new Date(report.timestamp as string).toISOString().split('T')[0] : 'Unknown',
      nIntents: (metadata.n_intents as number) || 27,
      externalAccuracy: (metrics.accuracy as number) || 0,
      externalMacroF1: (metrics.macro_f1 as number) || 0,
      externalWeightedF1: (metrics.weighted_f1 as number) || 0,
      intentCount: (metadata.n_intents as number) || 27,
      trainSamples: (dataset.train_samples as number) || (metadata.train_samples as number) || 0,
      valSamples: (dataset.val_samples as number) || (metadata.val_samples as number) || 0,
      featureSet: (metadata.feature_set as string) || 'tfidf(instruction)',
      disclaimer: 'These are external benchmark metrics on the Bitext dataset. They do not represent real-world SupportFlow production accuracy.',
    }
  } catch {
    return {
      name: 'tfidf_logreg_intent',
      version: '1.0.0',
      type: 'TF-IDF + Logistic Regression',
      trainingDataset: 'Bitext Customer Support (27K responses)',
      trainingDate: 'Unknown',
      nIntents: 27,
      externalAccuracy: 0,
      externalMacroF1: 0,
      externalWeightedF1: 0,
      intentCount: 27,
      trainSamples: 0,
      valSamples: 0,
      featureSet: 'tfidf(instruction)',
      disclaimer: 'These are external benchmark metrics on the Bitext dataset. They do not represent real-world SupportFlow production accuracy.',
    }
  }
}

export function predictIntent(
  text: string,
  timeoutMs: number = config.ml.timeoutMs
): Promise<MlPrediction> {
  return new Promise((resolve, reject) => {
    if (!mlProcess || !mlProcess.stdin || !isReady) {
      reject(new Error('ML service unavailable'))
      return
    }

    const id = `req-${++requestIdCounter}`

    const timer = setTimeout(() => {
      pendingRequests.delete(id)
      failedPredictions++
      totalPredictions++
      lastError = `Prediction timeout after ${timeoutMs}ms`
      logMlError(`Prediction timeout for ${id} after ${timeoutMs}ms`)
      logStructured('ml_prediction_timeout', { requestId: id, timeoutMs })
      reject(new Error('ML prediction timeout'))
    }, timeoutMs)

    pendingRequests.set(id, { resolve, reject, timer })

    const request = JSON.stringify({ id, text }) + '\n'

    try {
      mlProcess.stdin.write(request)
    } catch (err) {
      clearTimeout(timer)
      pendingRequests.delete(id)
      failedPredictions++
      totalPredictions++
      lastError = `Failed to write to ML process: ${(err as Error).message}`
      logMlError(`Failed to write to ML process: ${(err as Error).message}`)
      reject(new Error(`Failed to write to ML process: ${(err as Error).message}`))
    }
  })
}

// Auto-start on import (will be called when the server starts)
export function initMlService(): void {
  startMlProcess()
}
