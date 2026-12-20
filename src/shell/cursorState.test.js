import { describe, expect, it } from 'vitest'
import { nextCursor } from './cursorState.js'

describe('nextCursor', () => {
  it('starts from nothing', () => {
    expect(nextCursor(null, 'n1', 1, 'abc')).toEqual({ noteId: 'n1', line: 1, item: null, text: 'abc' })
  })

  it('keeps the same state while typing on a non-checklist line', () => {
    const a = nextCursor(null, 'n1', 3, 'abc')
    expect(nextCursor(a, 'n1', 3, 'abcd')).toBe(a)
  })

  it('keeps the same state when only the checkbox or spacing changes', () => {
    const a = nextCursor(null, 'n1', 3, '- [ ] Decode')
    expect(nextCursor(a, 'n1', 3, '- [x] Decode')).toBe(a)
  })

  it('produces a new state when a checklist item text is edited', () => {
    const a = nextCursor(null, 'n1', 3, '- [ ] Decode')
    const b = nextCursor(a, 'n1', 3, '- [ ] Decod')
    expect(b).not.toBe(a)
    expect(b.item).toBe('Decod')
  })

  it('produces a new state for another line or note', () => {
    const a = nextCursor(null, 'n1', 3, 'abc')
    expect(nextCursor(a, 'n1', 4, 'abc')).not.toBe(a)
    expect(nextCursor(a, 'n2', 3, 'abc')).not.toBe(a)
  })
})
