import { describe, expect, it } from 'vitest'
import { conflictPath } from './conflict.js'

const at = new Date(2026, 11, 20, 9, 5)

describe('conflictPath', () => {
  it('names the copy after the note, the local date and time, in the same folder', () => {
    expect(conflictPath('Engagements/Acme/Recon.md', at)).toBe('Engagements/Acme/Recon (conflict 2026-12-20 0905).md')
    expect(conflictPath('Recon.md', at)).toBe('Recon (conflict 2026-12-20 0905).md')
  })
  it('numbers further copies from 2', () => {
    expect(conflictPath('Recon.md', at, 2)).toBe('Recon (conflict 2026-12-20 0905) 2.md')
  })
})
