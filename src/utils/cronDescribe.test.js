import { describe, expect, it } from 'vitest'
import { describeCron } from './cronDescribe.js'

describe('describeCron', () => {
  it('describes a cron expression', () => {
    expect(describeCron('0 3 * * *')).toBe('At 03:00 AM')
    expect(describeCron('*/5 * * * *')).toBe('Every 5 minutes')
  })
  it('throws for an invalid expression, as cronstrue does', () => {
    expect(() => describeCron('99 * * * *')).toThrow()
  })
})
