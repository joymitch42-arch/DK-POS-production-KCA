/**
 * Business Day Utility
 * 
 * A "business day" is the operational period that can span across calendar days.
 * The start hour is configurable in settings to support different business types.
 * 
 * Examples (with 6 AM start):
 *   - Feb 19 at 7:00 AM  → business day is Feb 19
 *   - Feb 19 at 11:00 PM → business day is Feb 19
 *   - Feb 20 at 3:00 AM  → business day is Feb 19 (still before 6 AM cutoff)
 *   - Feb 20 at 6:00 AM  → business day is Feb 20 (new day starts)
 * 
 * Examples (with 7 AM start for clubs):
 *   - March 6 at 4:00 AM → business day is March 5 (before 7 AM cutoff)
 *   - March 6 at 9:00 AM → business day is March 6 (after 7 AM cutoff)
 */

import { BUSINESS_DAY_SETTINGS } from '../lib/settings'

/**
 * Get the configured business day start hour.
 * This allows the business day logic to adapt to different business types.
 * @returns {number} - Hour (0-23) when the business day starts
 */
function getBusinessDayStartHour() {
  return BUSINESS_DAY_SETTINGS?.startHour ?? 6 // Default to 6 AM if not configured
}

/**
 * Get the start of the current business day.
 * @param {Date} [referenceDate] - Optional date to use instead of now
 * @returns {Date} - The start of the current business day
 */
export function getBusinessDayStart(referenceDate) {
  const now = referenceDate ? new Date(referenceDate) : new Date()
  const cutoff = new Date(now)
  cutoff.setHours(getBusinessDayStartHour(), 0, 0, 0)

  if (now < cutoff) {
    // Before cutoff hour — the business day started yesterday at the cutoff hour
    cutoff.setDate(cutoff.getDate() - 1)
  }

  return cutoff
}

/**
 * Get the end of the current business day.
 * @param {Date} [referenceDate] - Optional date to use instead of now
 * @returns {Date} - The end of the current business day (start of next business day)
 */
export function getBusinessDayEnd(referenceDate) {
  const start = getBusinessDayStart(referenceDate)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return end
}

/**
 * Get the business day cutoff timestamp (milliseconds since epoch).
 * Same as getBusinessDayStart() but returns a number for faster comparisons.
 * @param {Date} [referenceDate] - Optional date to use instead of now
 * @returns {number} - Milliseconds since epoch for the cutoff
 */
export function getBusinessDayCutoff(referenceDate) {
  return getBusinessDayStart(referenceDate).getTime()
}

/**
 * Get the YYYY-MM-DD date string for the current business day.
 * If it's before the cutoff hour, returns the previous calendar date.
 * @param {Date} [referenceDate] - Optional date to use instead of now
 * @returns {string} - Date string in YYYY-MM-DD format
 */
export function getBusinessDayDateString(referenceDate) {
  const start = getBusinessDayStart(referenceDate)
  const year = start.getFullYear()
  const month = String(start.getMonth() + 1).padStart(2, '0')
  const day = String(start.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Get the business day date string for "yesterday" (the previous business day).
 * @param {Date} [referenceDate] - Optional date to use instead of now
 * @returns {string} - Date string in YYYY-MM-DD format
 */
export function getYesterdayBusinessDayDateString(referenceDate) {
  const start = getBusinessDayStart(referenceDate)
  start.setDate(start.getDate() - 1)
  const year = start.getFullYear()
  const month = String(start.getMonth() + 1).padStart(2, '0')
  const day = String(start.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * Get the business day that a given timestamp belongs to, as a YYYY-MM-DD string.
 * This is used for grouping transactions by business day in reports/charts.
 * @param {string|Date|number} timestamp - The timestamp to classify
 * @returns {string} - YYYY-MM-DD date string of the business day
 */
export function getBusinessDayForTimestamp(timestamp) {
  const date = new Date(timestamp)
  return getBusinessDayDateString(date)
}

/**
 * Check if a transaction timestamp falls within a specific business day (YYYY-MM-DD).
 * @param {string|Date|number} timestamp - The transaction timestamp
 * @param {string} dateString - The business day date string (YYYY-MM-DD)
 * @returns {boolean}
 */
export function isInBusinessDay(timestamp, dateString) {
  const txDate = new Date(timestamp)
  const txBusinessDay = getBusinessDayDateString(txDate)
  return txBusinessDay === dateString
}

/**
 * Get the start and end timestamps for a specific business day (YYYY-MM-DD).
 * Useful for date range filtering.
 * @param {string} dateString - The business day date string (YYYY-MM-DD)
 * @returns {{ start: Date, end: Date }} - Start and end of the business day
 */
export function getBusinessDayRange(dateString) {
  const [year, month, day] = dateString.split('-').map(Number)
  const start = new Date(year, month - 1, day, getBusinessDayStartHour(), 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return { start, end }
}

/**
 * Get the start of business day for date range filters.
 * @param {string} rangeType - 'today', 'week', 'month', 'custom', 'all'
 * @param {string} [customStartDate] - YYYY-MM-DD for custom range
 * @returns {Date}
 */
export function getDateRangeStart(rangeType, customStartDate) {
  const now = new Date()

  switch (rangeType) {
    case 'today':
      return getBusinessDayStart(now)
    case 'week': {
      const d = new Date(now)
      d.setDate(d.getDate() - 7)
      d.setHours(getBusinessDayStartHour(), 0, 0, 0)
      return d
    }
    case 'month': {
      const d = new Date(now)
      d.setMonth(d.getMonth() - 1)
      d.setHours(getBusinessDayStartHour(), 0, 0, 0)
      return d
    }
    case 'custom':
      if (customStartDate) {
        const [y, m, d] = customStartDate.split('-').map(Number)
        return new Date(y, m - 1, d, getBusinessDayStartHour(), 0, 0, 0)
      }
      return getBusinessDayStart(now)
    case 'all':
    default:
      return new Date('2020-01-01T06:00:00')
  }
}

/**
 * Get the end of business day for date range filters.
 * @param {string} [customEndDate] - YYYY-MM-DD for custom range. If omitted, uses current business day end.
 * @returns {Date}
 */
export function getDateRangeEnd(customEndDate) {
  if (customEndDate) {
    const [y, m, d] = customEndDate.split('-').map(Number)
    // End of that business day = start hour the next calendar day
    return new Date(y, m - 1, d + 1, getBusinessDayStartHour(), 0, 0, 0)
  }
  return getBusinessDayEnd()
}

/**
 * Export the business day start hour for display purposes.
 * @returns {number} - The configured business day start hour (0-23)
 */
export function getBusinessDayStartHourForDisplay() {
  return getBusinessDayStartHour()
}

/**
 * Export the business day description for UI display.
 * @returns {string} - Human-readable description of business day
 */
export function getBusinessDayDescription() {
  return BUSINESS_DAY_SETTINGS?.description ?? `Business day runs from ${getBusinessDayStartHour()}:00 AM`
}
