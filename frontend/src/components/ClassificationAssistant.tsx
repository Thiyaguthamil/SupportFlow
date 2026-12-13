import { useState, useEffect, useCallback } from 'react'
import { api } from '../api'
import { formatIntent } from '../utils'

interface Prediction {
  predictionId: number | null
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
  lowConfidence: boolean
  confidenceThreshold: number
  latencyMs: number
  disclaimer: string
}

interface ClassificationAssistantProps {
  ticketId: number
  ticketSubject: string
  ticketDescription: string
  currentCategoryName?: string | null
  onAcceptSuggestion?: (categoryId: number, categoryName: string) => void
  onRejectSuggestion?: () => void
}

function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`
}

export function ClassificationAssistant({
  ticketId,
  ticketSubject,
  ticketDescription,
  currentCategoryName,
  onAcceptSuggestion,
  onRejectSuggestion,
}: ClassificationAssistantProps) {
  const [prediction, setPrediction] = useState<Prediction | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [rejected, setRejected] = useState(false)

  const fetchPrediction = useCallback(async () => {
    const text = `${ticketSubject}\n\n${ticketDescription}`.trim()
    if (!text || text.length < 5) return

    try {
      setIsLoading(true)
      setError(null)
      const result = await api.predictIntent(text, ticketId)
      setPrediction(result)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Classification unavailable'
      setError(message)
    } finally {
      setIsLoading(false)
    }
  }, [ticketId, ticketSubject, ticketDescription])

  useEffect(() => {
    fetchPrediction()
  }, [fetchPrediction])

  const handleAccept = async () => {
    if (!prediction?.supportflowCategory || !onAcceptSuggestion) return

    try {
      const categories = await api.getCategories()
      const matchingCategory = categories.find(
        (c) => c.name === prediction.supportflowCategory
      )

      if (matchingCategory) {
        onAcceptSuggestion(matchingCategory.id, matchingCategory.name)
        setAccepted(true)
        setRejected(false)

        if (prediction.predictionId) {
          await api.submitMlFeedback(prediction.predictionId, 'accepted')
        }
      }
    } catch {
      // Silently fail audit logging — don't block the user
    }
  }

  const handleReject = async () => {
    setRejected(true)
    setAccepted(false)
    onRejectSuggestion?.()

    if (prediction?.predictionId) {
      try {
        await api.submitMlFeedback(prediction.predictionId, 'rejected')
      } catch {
        // Silently fail audit logging
      }
    }
  }

  return (
    <div className="card p-6">
      <h2 className="text-lg font-semibold text-gray-900 mb-4">
        Classification Assistant
      </h2>

      {isLoading && (
        <div className="flex items-center gap-2 text-sm text-gray-500 py-4">
          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-primary-600"></div>
          Analyzing ticket...
        </div>
      )}

      {error && (
        <div className="text-sm text-gray-500 py-4">
          <p>Classification unavailable</p>
          <p className="text-xs text-gray-400 mt-1">{error}</p>
        </div>
      )}

      {prediction && !isLoading && (
        <div className="space-y-4">
          <div>
            <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Predicted Intent
            </div>
            <div className="text-sm font-medium text-gray-900">
              {formatIntent(prediction.predictedIntent)}
            </div>
          </div>

          <div>
            <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">
              Model Confidence
            </div>
            <div className="flex items-center gap-2">
              <div className="text-sm font-medium text-gray-900">
                {formatConfidence(prediction.confidence)}
              </div>
              {prediction.lowConfidence && (
                <span className="badge badge-warning text-xs">Low</span>
              )}
            </div>
            <div className="text-xs text-gray-400 mt-0.5">
              Threshold: {formatConfidence(prediction.confidenceThreshold)}
            </div>
          </div>

          {prediction.supportflowCategory && (
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">
                Suggested Category
              </div>
              <div className="text-sm font-medium text-gray-900">
                {prediction.supportflowCategory}
              </div>
              {currentCategoryName && (
                <div className="text-xs text-gray-400 mt-0.5">
                  Current: {currentCategoryName}
                </div>
              )}
            </div>
          )}

          {!prediction.mapped && prediction.supportflowCategory === null && (
            <div className="text-xs text-gray-500 bg-gray-50 p-2 rounded">
              No SupportFlow category mapping available for this intent.
            </div>
          )}

          {prediction.topPredictions.length > 1 && (
            <div>
              <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">
                Top Predictions
              </div>
              <div className="space-y-1">
                {prediction.topPredictions.map((p, i) => (
                  <div key={i} className="flex justify-between text-xs">
                    <span className="text-gray-700">{formatIntent(p.intent)}</span>
                    <span className="text-gray-500">{formatConfidence(p.confidence)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {prediction.lowConfidence && (
            <div className="text-xs text-amber-600 bg-amber-50 p-2 rounded">
              Low confidence — manual review recommended.
            </div>
          )}

          {prediction.supportflowCategory && !accepted && !rejected && (
            <div className="flex gap-2 pt-2">
              <button
                onClick={handleAccept}
                className="btn-primary text-xs px-3 py-1.5"
              >
                Accept Suggestion
              </button>
              <button
                onClick={handleReject}
                className="btn-secondary text-xs px-3 py-1.5"
              >
                Ignore
              </button>
            </div>
          )}

          {accepted && (
            <div className="text-xs text-green-600 bg-green-50 p-2 rounded">
              Suggestion accepted. Category updated.
            </div>
          )}

          {rejected && (
            <div className="text-xs text-gray-500 bg-gray-50 p-2 rounded">
              Suggestion ignored. Ticket unchanged.
            </div>
          )}

          <div className="text-xs text-gray-400 pt-2 border-t border-gray-100">
            Advisory prediction only. Does not make autonomous ticket decisions.
          </div>
        </div>
      )}
    </div>
  )
}
