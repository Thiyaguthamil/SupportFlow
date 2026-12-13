import { useEffect, useState, useMemo } from 'react'
import { useAuth } from '../auth'
import { api } from '../api'
import { DateRangeSelector, DateRangePeriod } from '../components/DateRangeSelector'
import {
  AnalyticsOverview,
  AnalyticsStatusItem,
  AnalyticsPriorityItem,
  AnalyticsTrendItem,
  AnalyticsResolution,
  AnalyticsAgent,
  AnalyticsCategory,
} from '../types'

export function AdminAnalyticsDashboard() {
  const { user, isAuthenticated } = useAuth()
  const [period, setPeriod] = useState<DateRangePeriod>('30d')
  const [customStart, setCustomStart] = useState<string | undefined>(undefined)
  const [customEnd, setCustomEnd] = useState<string | undefined>(undefined)

  const [overview, setOverview] = useState<AnalyticsOverview | null>(null)
  const [statusData, setStatusData] = useState<AnalyticsStatusItem[]>([])
  const [priorityData, setPriorityData] = useState<AnalyticsPriorityItem[]>([])
  const [trendData, setTrendData] = useState<AnalyticsTrendItem[]>([])
  const [resolutionData, setResolutionData] = useState<AnalyticsResolution | null>(null)
  const [agentData, setAgentData] = useState<AnalyticsAgent[]>([])
  const [categoryData, setCategoryData] = useState<AnalyticsCategory[]>([])
  const [insights, setInsights] = useState<string[]>([])

  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchAllAnalytics = useMemo(
    () => async () => {
      if (!isAuthenticated || user?.role !== 'admin') return

      try {
        setIsLoading(true)
        setError(null)

        const params = { period, includeHistorical: true as const }
        if (period === 'all') {
          params.period = 'all'
        }

        const [
          overviewRes,
          statusRes,
          priorityRes,
          trendRes,
          resolutionRes,
          agentRes,
          categoryRes,
          insightsRes,
        ] = await Promise.all([
          api.getAnalyticsOverview(params),
          api.getAnalyticsStatus(params),
          api.getAnalyticsPriority(params),
          api.getAnalyticsTrends(params),
          api.getAnalyticsResolution(params),
          api.getAnalyticsAgents(params),
          api.getAnalyticsCategories(params),
          api.getAnalyticsInsights(params),
        ])

        setOverview(overviewRes)
        setStatusData(statusRes)
        setPriorityData(priorityRes)
        setTrendData(trendRes)
        setResolutionData(resolutionRes)
        setAgentData(agentRes)
        setCategoryData(categoryRes)
        setInsights(insightsRes.insights)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load analytics'
        setError(message)
        console.error('Analytics error:', err)
      } finally {
        setIsLoading(false)
      }
    },
    [isAuthenticated, user, period]
  )

  useEffect(() => {
    fetchAllAnalytics()
  }, [fetchAllAnalytics])

  const handlePeriodChange = (newPeriod: DateRangePeriod) => {
    setPeriod(newPeriod)
  }

  const formatNumber = (num: number) => {
    if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
    if (num >= 1000) return `${(num / 1000).toFixed(1)}K`
    return num.toString()
  }

  const formatStatus = (status: string) => {
    return status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
  }

  const statusColors = [
    'hsl(214, 84%, 56%)',
    'hsl(142, 71%, 45%)',
    'hsl(43, 96%, 56%)',
    'hsl(204, 94%, 54%)',
    'hsl(0, 84%, 60%)',
    'hsl(262, 83%, 58%)',
  ]

  const priorityColors = [
    'hsl(0, 84%, 60%)',
    'hsl(27, 96%, 50%)',
    'hsl(43, 96%, 56%)',
    'hsl(204, 94%, 54%)',
  ]

  interface ChartDataPoint {
    label: string
    value: number
  }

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
          <p className="font-medium">Failed to load analytics</p>
          <p className="text-sm mt-1">{error}</p>
        </div>
      </div>
    )
  }

  if (!overview) {
    return (
      <div className="card p-6 text-center text-gray-500">
        No analytics data available.
      </div>
    )
  }

  const statusChartData: ChartDataPoint[] = statusData.map((item) => ({
    label: formatStatus(item.status),
    value: item.count,
  }))

  const priorityChartData: ChartDataPoint[] = priorityData.map((item) => ({
    label: item.priority.charAt(0).toUpperCase() + item.priority.slice(1),
    value: item.count,
  }))

  const trendChartData: ChartDataPoint[] = trendData.slice(-30).map((item) => ({
    label: new Date(item.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    value: item.count,
  }))

  const resolutionRate = overview.totalTickets > 0
    ? ((overview.resolvedTickets + overview.closedTickets) / overview.totalTickets * 100).toFixed(1)
    : '0.0'

  return (
    <div>
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Analytics Dashboard</h1>
          <p className="text-gray-500 mt-1">Operational insights for the selected period</p>
        </div>
        <DateRangeSelector
          selectedPeriod={period}
          onPeriodChange={handlePeriodChange}
          customStartDate={customStart}
          customEndDate={customEnd}
          onCustomDateChange={(start, end) => {
            setCustomStart(start)
            setCustomEnd(end)
          }}
        />
      </div>

      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4 mb-8">
        <div className="card p-6">
          <p className="text-sm text-gray-500">Total Tickets</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.totalTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Open</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.openTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">In Progress</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.inProgressTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Waiting Customer</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.waitingCustomerTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Resolved</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.resolvedTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Closed</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.closedTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">Unassigned</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.unassignedTickets)}</p>
        </div>
        <div className="card p-6">
          <p className="text-sm text-gray-500">High/Critical</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{formatNumber(overview.highPriorityTickets)}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 mb-8">
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Ticket Status Distribution</h2>
          <div className="h-64 flex items-end justify-around gap-4">
            {statusChartData.map((item, index) => (
              <div key={item.label} className="flex flex-col items-center flex-1 min-w-0">
                <div
                  className="w-full bg-gray-200 rounded-t transition-all duration-300 hover:bg-gray-300"
                  style={{
                    height: statusChartData.length > 0 ? `${(item.value / Math.max(...statusChartData.map(d => d.value))) * 100}%` : '0%',
                    backgroundColor: statusColors[index % statusColors.length],
                  }}
                />
                <span className="text-xs text-gray-500 mt-2 text-center whitespace-nowrap">{item.label}</span>
                <span className="text-sm font-medium text-gray-900">{item.value}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Priority Distribution</h2>
          <div className="h-64 flex items-end justify-around gap-4">
            {priorityChartData.map((item, index) => (
              <div key={item.label} className="flex flex-col items-center flex-1 min-w-0">
                <div
                  className="w-full bg-gray-200 rounded-t transition-all duration-300 hover:bg-gray-300"
                  style={{
                    height: priorityChartData.length > 0 ? `${(item.value / Math.max(...priorityChartData.map(d => d.value))) * 100}%` : '0%',
                    backgroundColor: priorityColors[index % priorityColors.length],
                  }}
                />
                <span className="text-xs text-gray-500 mt-2 text-center whitespace-nowrap">{item.label}</span>
                <span className="text-sm font-medium text-gray-900">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 mb-8">
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Ticket Creation Trend (Last 30 Days)</h2>
          <div className="h-64 flex items-end justify-around gap-2">
            {trendChartData.map((item) => (
              <div key={item.label} className="flex flex-col items-center flex-1 min-w-0">
                <div
                  className="w-full bg-gray-200 rounded-t transition-all duration-300 hover:bg-primary-200"
                  style={{
                    height: trendChartData.length > 0 ? `${(item.value / Math.max(...trendChartData.map(d => d.value), 1)) * 100}%` : '0%',
                    backgroundColor: 'hsl(214, 84%, 56%)',
                  }}
                />
                <span className="text-[10px] text-gray-500 mt-1 text-center">{item.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Resolution Activity</h2>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="card bg-gray-50 p-4">
                <p className="text-sm text-gray-500">Resolved Today</p>
                <p className="text-2xl font-bold text-gray-900">{resolutionData?.resolvedToday || 0}</p>
              </div>
              <div className="card bg-gray-50 p-4">
                <p className="text-sm text-gray-500">Resolved in Period</p>
                <p className="text-2xl font-bold text-gray-900">{resolutionData?.resolvedInPeriod || 0}</p>
              </div>
              <div className="card bg-gray-50 p-4">
                <p className="text-sm text-gray-500">Avg Resolution (hrs)</p>
                <p className="text-2xl font-bold text-gray-900">{resolutionData?.avgResolutionHours?.toFixed(1) || '0.0'}</p>
              </div>
            </div>
            <p className="text-sm text-gray-500">
              Resolution Rate: <span className="font-medium">{resolutionRate}%</span> of tickets resolved/closed
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 mb-8">
        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Agent Workload</h2>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Agent</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Assigned</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Open</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">In Progress</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Waiting</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Resolved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {agentData.map((agent) => (
                  <tr key={agent.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">
                      {agent.firstName} {agent.lastName}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-900 text-right">{agent.totalAssigned}</td>
                    <td className="px-4 py-3 text-sm text-gray-500 text-right">{agent.openTickets}</td>
                    <td className="px-4 py-3 text-sm text-gray-500 text-right">{agent.inProgressTickets}</td>
                    <td className="px-4 py-3 text-sm text-gray-500 text-right">{agent.waitingCustomerTickets}</td>
                    <td className="px-4 py-3 text-sm text-green-600 text-right font-medium">{agent.resolvedInPeriod}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {agentData.length === 0 && (
              <div className="text-center text-gray-500 py-8">No agent data available</div>
            )}
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-lg font-semibold text-gray-900 mb-4">Top Categories</h2>
          <div className="space-y-3">
            {categoryData.map((cat) => (
              <div key={cat.id} className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-sm font-medium text-gray-900">{cat.name}</span>
                  <span className="badge badge-primary">{cat.ticketCount}</span>
                </div>
                <div className="w-48 bg-gray-200 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-primary-600 h-full rounded-full transition-all duration-300"
                    style={{
                      width: categoryData.length > 0 ? `${(cat.ticketCount / Math.max(...categoryData.map(c => c.ticketCount))) * 100}%` : '0%',
                    }}
                  />
                </div>
              </div>
            ))}
            {categoryData.length === 0 && (
              <div className="text-center text-gray-500 py-8">No category data available</div>
            )}
          </div>
        </div>
      </div>

      <div className="card p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Operational Insights</h2>
        {insights.length > 0 ? (
          <ul className="space-y-2">
            {insights.map((insight, index) => (
              <li key={index} className="flex items-start gap-3 text-sm text-gray-700">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-xs font-medium">
                  {index + 1}
                </span>
                <span>{insight}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-gray-500">No specific insights for this period.</p>
        )}
      </div>
    </div>
  )
}
