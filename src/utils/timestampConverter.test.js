import { describe, expect, it } from 'vitest'
import {
  dateDifference,
  dateToTimestamp,
  formatTimestamp,
  getCurrentTimestamp,
  timestampToDate,
} from './timestampConverter'

describe('timestampConverter utilities', () => {
  it('converts a seconds timestamp to a date', () => {
    const result = timestampToDate(1700000000)
    expect(result.success).toBe(true)
    expect(result.date.toISOString()).toBe(new Date(1700000000000).toISOString())
  })

  it('detects millisecond timestamps', () => {
    const result = timestampToDate(1700000000000)
    expect(result.success).toBe(true)
    expect(result.date.toISOString()).toBe(new Date(1700000000000).toISOString())
  })

  it('rejects invalid timestamps', () => {
    expect(timestampToDate('nope').success).toBe(false)
    expect(timestampToDate(null).success).toBe(false)
  })

  it('converts a date string to a timestamp', () => {
    const result = dateToTimestamp('2024-01-15')
    expect(result.success).toBe(true)
    expect(result.timestampMs).toBe(new Date('2024-01-15T00:00:00Z').getTime())
    expect(result.timestampS).toBe(Math.floor(result.timestampMs / 1000))
  })

  it('returns millisecond timestamps when requested', () => {
    const result = dateToTimestamp('2024-01-15', true)
    expect(result.timestamp).toBe(result.timestampMs)
  })

  it('rejects invalid date strings', () => {
    expect(dateToTimestamp('not-a-date').success).toBe(false)
    expect(dateToTimestamp('').success).toBe(false)
  })

  it('returns the current timestamp', () => {
    const result = getCurrentTimestamp()
    expect(result.timestampS).toBe(Math.floor(result.timestampMs / 1000))
    expect(result.timestamp).toBe(result.timestampS)
  })

  it('computes a date difference', () => {
    const result = dateDifference('2024-01-01', '2024-01-03')
    expect(result.success).toBe(true)
    expect(result.days).toBe(2)
    expect(result.seconds).toBe(2 * 24 * 60 * 60)
  })

  it('formats a timestamp with a custom pattern', () => {
    const ts = new Date('2024-01-05T10:30:45Z').getTime() / 1000
    const formatted = formatTimestamp(ts, 'YYYY-MM-DD HH:mm:ss')
    expect(formatted).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })
})