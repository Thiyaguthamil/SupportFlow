import { useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { api } from '../api'
import { formatIntent, ConfidenceBand } from '../utils'

interface MlHealth {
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

interface MlModelInfo {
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

interface MlMonitoring {
  predictions: {
    total: number
    accepted: number
    rejected: number
    undecided: number
    successRate: number
  }
  confidence: {
    average: number
    lowConfidenceCount: number
    lowConfidenceRate: number
  }
  latency: {
    averageMs: number
    maxMs: number
  }
  recentPredictions: Array<{
    id: number
    predictedIntent: string
    confidence: number
    suggestedCategory: string | null
    status: string
    latencyMs: number | null
    createdAt: string
  }>
}

function formatUptime(ms: number | null): string {
  if (ms === null) return 'N/A'
  const seconds = Math.floor(ms / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  if (minutes > 0) return `${minutes}m ${seconds % 60}s`
  return `${seconds}s`
}

function formatTime(dateStr: string | null): string {
  if (!dateStr) return 'Never'
  return new Date(dateStr).toLocaleString()
}

function StatusDot({ status }: { status: 'online' | 'offline' | 'starting' }) {
  const colors = {
    online: 'bg-green-500',
    offline: 'bg-red-500',
    starting: 'bg-yellow-500',
  }
  return (
    <span className={`inline-block w-2.5 h-2.5 rounded-full ${colors[status]} mr-2`} />
  )
}

export function MLMonitoring() {
  const { user, isAuthenticated } = useAuth()

  const [health, setHealth] = useState<MlHealth | null>(null)
  const [modelInfo, setModelInfo] = useState<MlModelInfo | null>(null)
  const [monitoring, setMonitoring] = useState<MlMonitoring | null>(null)
  const [confidenceBands, setConfidenceBands] = useState<ConfidenceBand[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') return

    const fetchData = async () => {
      try {
        setIsLoading(true)
        setError(null)
        const [healthRes, modelRes, monitoringRes, bandsRes] = await Promise.all([
          api.getMlHealth(),
          api.getMlModelInfo(),
          api.getMlMonitoring(),
          api.getMlEvaluationConfidence(),
        ])
        setHealth(healthRes)
        setModelInfo(modelRes)
        setMonitoring(monitoringRes)
        setConfidenceBands(bandsRes)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load ML monitoring data'
        setError(message)
      } finally {
        setIsLoading(false)
      }
    }

    fetchData()
    const interval = setInterval(fetchData, 30000)
    return () => clearInterval(interval)
  }, [isAuthenticated, user])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="card p-6">
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg">
          <p className="font-medium">Failed to load ML monitoring</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    )
  }

  if (!health || !modelInfo || !monitoring) {
    return (
      <div className="card p-6 text-center text-gray-500">
        No ML monitoring data available.
      </div>
    )
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">ML Monitoring</h1>
        <p className="text-gray-500 mt-1">Service health, prediction statistics, and model information</p>
      </div>

      {/* Service Status */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <div className="card p-6">
          <p className="text-sm text-gray-500">Service Status</p>
          <div className="flex items-center mt-2">
            <StatusDot status={health.serviceStatus} />
            <span className="text-lg font-semibold text-gray-900 capitalize">{health.serviceStatus}</span>
          </div>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Python Process</p>
          <p className="text-lg font-semibold text-gray-900 mt-2">{health.processAlive ? 'Alive' : 'Dead'}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Model Loaded</p>
          <p className="text-lg font-semibold text-gray-900 mt-2">{health.modelLoaded ? 'Yes' : 'No'}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Uptime</p>
          <p className="text-lg font-semibold text-gray-900 mt-2">{formatUptime(health.uptimeMs)}</p>
        </div>
      </div>

      {/* Predictions */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <div className="card p-6">
          <p className="text-sm text-gray-500">Total Predictions</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{monitoring.predictions.total}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Accepted</p>
          <p className="text-3xl font-bold text-green-600 mt-1">{monitoring.predictions.accepted}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Rejected</p>
          <p className="text-3xl font-bold text-red-600 mt-1">{monitoring.predictions.rejected}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Undecided</p>
          <p className="text-3xl font-bold text-yellow-600 mt-1">{monitoring.predictions.undecided}</p>
        </div>
      </div>

      {/* Performance */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <div className="card p-6">
          <p className="text-sm text-gray-500">Avg Latency</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{monitoring.latency.averageMs}ms</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Max Latency</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{monitoring.latency.maxMs}ms</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Avg Confidence</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{(monitoring.confidence.average * 100).toFixed(1)}%</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Low Confidence %</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{monitoring.confidence.lowConfidenceRate}%</p>
        </div>
      </div>

      {/* Confidence Band Analysis */}
      <div className="card p-6 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Confidence Band Analysis</h2>
        <p className="text-sm text-gray-500 mb-4">
          Agent acceptance rate by model confidence level
        </p>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Confidence Band</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Predictions</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Accepted</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Rejected</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Acceptance Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {confidenceBands.map((band) => (
                <tr key={band.confidenceBand} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">{band.confidenceBand}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{band.predictionCount}</td>
                  <td className="px-4 py-3 text-sm text-green-600 text-right">{band.acceptedCount}</td>
                  <td className="px-4 py-3 text-sm text-red-600 text-right">{band.rejectedCount}</td>
                  <td className="px-4 py-3 text-sm text-right">
                    <span className={`font-medium ${band.acceptanceRate >= 70 ? 'text-green-600' : band.acceptanceRate >= 40 ? 'text-yellow-600' : 'text-red-600'}`}>
                      {band.acceptanceRate.toFixed(1)}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {confidenceBands.length === 0 && (
            <div className="text-center text-gray-500 py-8">No confidence data available</div>
          )}
        </div>
      </div>

      {/* Model Information */}
      <div className="card p-6 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Model Information</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm text-gray-500">Model Name</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.name}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Version</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.version}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Type</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.type}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Training Date</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.trainingDate}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Training Dataset</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.trainingDataset}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Feature Set</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.featureSet}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Intents</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.intentCount}</p>
          </div>
          <div>
            <p className="text-sm text-gray-500">Training Samples</p>
            <p className="text-sm font-medium text-gray-900">{modelInfo.trainSamples.toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* External Benchmark Metrics */}
      <div className="card p-6 mb-8 bg-amber-50 border border-amber-200">
        <h2 className="text-lg font-semibold text-amber-800 mb-2">External Benchmark Metrics</h2>
        <p className="text-sm text-amber-700 mb-4">
          {modelInfo.disclaimer}
        </p>
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <p className="text-sm text-amber-600">External Accuracy</p>
            <p className="text-2xl font-bold text-amber-800">{(modelInfo.externalAccuracy * 100).toFixed(1)}%</p>
          </div>
          <div>
            <p className="text-sm text-amber-600">External Macro F1</p>
            <p className="text-2xl font-bold text-amber-800">{(modelInfo.externalMacroF1 * 100).toFixed(1)}%</p>
          </div>
          <div>
            <p className="text-sm text-amber-600">External Weighted F1</p>
            <p className="text-2xl font-bold text-amber-800">{(modelInfo.externalWeightedF1 * 100).toFixed(1)}%</p>
          </div>
        </div>
      </div>

      {/* Recent Predictions */}
      <div className="card p-6 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Predictions</h2>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Intent</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Confidence</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Category</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Latency</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {monitoring.recentPredictions.map((pred) => (
                <tr key={pred.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">{formatIntent(pred.predictedIntent)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{(pred.confidence * 100).toFixed(1)}%</td>
                  <td className="px-4 py-3 text-sm text-gray-500">{pred.suggestedCategory || 'N/A'}</td>
                  <td className="px-4 py-3">
                    <span className={`badge ${pred.status === 'accepted' ? 'badge-primary' : pred.status === 'rejected' ? 'badge-warning' : 'badge-gray'}`}>
                      {pred.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500 text-right">{pred.latencyMs ? `${pred.latencyMs}ms` : 'N/A'}</td>
                  <td className="px-4 py-3 text-sm text-gray-500">{formatTime(pred.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {monitoring.recentPredictions.length === 0 && (
            <div className="text-center text-gray-500 py-8">No recent predictions</div>
          )}
        </div>
      </div>

      {/* Process Info */}
      <div className="card p-6 bg-gray-50">
        <h3 className="text-sm font-medium text-gray-700 mb-2">Process Information</h3>
        <div className="grid gap-2 text-xs text-gray-500">
          <p>Started: {formatTime(health.startedAt)}</p>
          <p>Last Successful Prediction: {formatTime(health.lastSuccessfulPrediction)}</p>
          {health.lastError && <p className="text-red-600">Last Error: {health.lastError}</p>}
          <p>Successful: {health.successfulPredictions} | Failed: {health.failedPredictions}</p>
        </div>
      </div>
    </div>
  )
}
