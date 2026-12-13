import { useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { api } from '../api'
import { formatIntent, ConfidenceBand } from '../utils'

interface EvaluationOverview {
  totalPredictions: number
  acceptedPredictions: number
  rejectedPredictions: number
  undecidedPredictions: number
  acceptanceRate: number
  rejectionRate: number
  averageConfidence: number
}

interface IntentBreakdown {
  intent: string
  predictionCount: number
  acceptedCount: number
  rejectedCount: number
  acceptanceRate: number
  averageConfidence: number
}

function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`
}

function formatConfidence(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

export function MLEvaluation() {
  const { user, isAuthenticated } = useAuth()

  const [overview, setOverview] = useState<EvaluationOverview | null>(null)
  const [intents, setIntents] = useState<IntentBreakdown[]>([])
  const [confidence, setConfidence] = useState<ConfidenceBand[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAuthenticated || user?.role !== 'admin') return

    const fetchData = async () => {
      try {
        setIsLoading(true)
        setError(null)
        const [overviewRes, intentsRes, confidenceRes] = await Promise.all([
          api.getMlEvaluationOverview(),
          api.getMlEvaluationIntents(),
          api.getMlEvaluationConfidence(),
        ])
        setOverview(overviewRes)
        setIntents(intentsRes)
        setConfidence(confidenceRes)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load ML evaluation data'
        setError(message)
      } finally {
        setIsLoading(false)
      }
    }

    fetchData()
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
          <p className="font-medium">Failed to load ML evaluation</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    )
  }

  if (!overview) {
    return (
      <div className="card p-6 text-center text-gray-500">
        No ML prediction data available yet. Predictions will appear here once agents use the classification assistant.
      </div>
    )
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">ML Evaluation</h1>
        <p className="text-gray-500 mt-1">
          Agent acceptance rate and classification confidence analysis
        </p>
      </div>

      {/* Overview Cards */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <div className="card p-6">
          <p className="text-sm text-gray-500">Total Predictions</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{overview.totalPredictions}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Agent Acceptance Rate</p>
          <p className="text-3xl font-bold text-green-600 mt-1">{formatPercent(overview.acceptanceRate)}</p>
          <p className="text-xs text-gray-400 mt-1">Of agents who used a suggestion</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Rejection Rate</p>
          <p className="text-3xl font-bold text-red-600 mt-1">{formatPercent(overview.rejectionRate)}</p>
          <p className="text-xs text-gray-400 mt-1">Of agents who ignored a suggestion</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Average Confidence</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatConfidence(overview.averageConfidence)}</p>
          <p className="text-xs text-gray-400 mt-1">Across all predictions</p>
        </div>
      </div>

      {/* Intent Performance Table */}
      <div className="card p-6 mb-8">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Intent Performance</h2>
        <p className="text-sm text-gray-500 mb-4">
          Agent acceptance rate by predicted intent
        </p>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Intent</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Predictions</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Accepted</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Rejected</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Acceptance Rate</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Avg Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {intents.map((intent) => (
                <tr key={intent.intent} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">{formatIntent(intent.intent)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{intent.predictionCount}</td>
                  <td className="px-4 py-3 text-sm text-green-600 text-right">{intent.acceptedCount}</td>
                  <td className="px-4 py-3 text-sm text-red-600 text-right">{intent.rejectedCount}</td>
                  <td className="px-4 py-3 text-sm text-right">
                    <span className={`font-medium ${intent.acceptanceRate >= 70 ? 'text-green-600' : intent.acceptanceRate >= 40 ? 'text-yellow-600' : 'text-red-600'}`}>
                      {formatPercent(intent.acceptanceRate)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500 text-right">{formatConfidence(intent.averageConfidence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {intents.length === 0 && (
            <div className="text-center text-gray-500 py-8">No intent data available</div>
          )}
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
              {confidence.map((band) => (
                <tr key={band.confidenceBand} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">{band.confidenceBand}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{band.predictionCount}</td>
                  <td className="px-4 py-3 text-sm text-green-600 text-right">{band.acceptedCount}</td>
                  <td className="px-4 py-3 text-sm text-red-600 text-right">{band.rejectedCount}</td>
                  <td className="px-4 py-3 text-sm text-right">
                    <span className={`font-medium ${band.acceptanceRate >= 70 ? 'text-green-600' : band.acceptanceRate >= 40 ? 'text-yellow-600' : 'text-red-600'}`}>
                      {formatPercent(band.acceptanceRate)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {confidence.length === 0 && (
            <div className="text-center text-gray-500 py-8">No confidence data available</div>
          )}
        </div>
      </div>

      {/* Undecided Predictions Notice */}
      {overview.undecidedPredictions > 0 && (
        <div className="card p-6 bg-amber-50 border border-amber-200">
          <h3 className="text-sm font-medium text-amber-800">Undecided Predictions</h3>
          <p className="text-sm text-amber-700 mt-1">
            {overview.undecidedPredictions} prediction(s) have not yet been accepted or rejected by an agent.
          </p>
        </div>
      )}
    </div>
  )
}
