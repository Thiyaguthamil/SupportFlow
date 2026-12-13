import { useState, useEffect, ChangeEvent } from 'react'

export type DateRangePeriod = '7d' | '30d' | '90d' | 'all'

export interface DateRangeSelectorProps {
  selectedPeriod: DateRangePeriod
  onPeriodChange: (period: DateRangePeriod) => void
  customStartDate?: string
  customEndDate?: string
  onCustomDateChange?: (start: string, end: string) => void
  disabled?: boolean
}

export function DateRangeSelector({
  selectedPeriod,
  onPeriodChange,
  customStartDate,
  customEndDate,
  onCustomDateChange,
  disabled = false,
}: DateRangeSelectorProps) {
  const [showCustom, setShowCustom] = useState(false)
  const [startDate, setStartDate] = useState(customStartDate || '')
  const [endDate, setEndDate] = useState(customEndDate || '')

  useEffect(() => {
    if (customStartDate) setStartDate(customStartDate)
    if (customEndDate) setEndDate(customEndDate)
  }, [customStartDate, customEndDate])

  const handlePeriodChange = (period: DateRangePeriod) => {
    onPeriodChange(period)
    if (period !== 'all') {
      setShowCustom(false)
    }
  }

  const handleCustomDateChange = (field: 'start' | 'end', value: string) => {
    if (field === 'start') setStartDate(value)
    else setEndDate(value)
  }

  const handleApplyCustom = () => {
    if (startDate && endDate && onCustomDateChange) {
      onCustomDateChange(startDate, endDate)
    }
  }

  const periods: { value: DateRangePeriod; label: string }[] = [
    { value: '7d', label: 'Last 7 days' },
    { value: '30d', label: 'Last 30 days' },
    { value: '90d', label: 'Last 90 days' },
    { value: 'all', label: 'All time' },
  ]

  return (
    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
      <div className="flex items-center gap-2">
        <label htmlFor="period" className="text-sm font-medium text-gray-700">
          Period:
        </label>
        <select
          id="period"
          value={selectedPeriod}
          onChange={(e: ChangeEvent<HTMLSelectElement>) =>
            handlePeriodChange(e.target.value as DateRangePeriod)
          }
          disabled={disabled}
          className="input w-auto"
        >
          {periods.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      {selectedPeriod === 'all' && (
        <button
          type="button"
          onClick={() => setShowCustom(true)}
          disabled={disabled}
          className="btn-secondary text-sm"
        >
          Custom range
        </button>
      )}

      {showCustom && (
        <div className="flex items-center gap-2 flex-wrap">
          <div>
            <label htmlFor="custom-start" className="text-sm font-medium text-gray-700">
              From
            </label>
            <input
              id="custom-start"
              type="date"
              value={startDate}
              onChange={(e) => handleCustomDateChange('start', e.target.value)}
              disabled={disabled}
              className="input w-auto"
              max={new Date().toISOString().split('T')[0]}
            />
          </div>
          <div>
            <label htmlFor="custom-end" className="text-sm font-medium text-gray-700">
              To
            </label>
            <input
              id="custom-end"
              type="date"
              value={endDate}
              onChange={(e) => handleCustomDateChange('end', e.target.value)}
              disabled={disabled}
              className="input w-auto"
              max={new Date().toISOString().split('T')[0]}
            />
          </div>
          <button
            onClick={handleApplyCustom}
            disabled={disabled || !startDate || !endDate}
            className="btn-primary self-end"
          >
            Apply
          </button>
          <button
            onClick={() => setShowCustom(false)}
            disabled={disabled}
            className="btn-secondary text-sm"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  )
}