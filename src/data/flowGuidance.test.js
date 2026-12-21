import { describe, expect, it } from 'vitest'
import { FLOWS } from './flowMapConfig'
import { FLOW_GUIDANCE } from './flowGuidance'

describe('FLOW_GUIDANCE', () => {
  it('covers decode, jwt and xxe', () => {
    const keys = Object.keys(FLOW_GUIDANCE)
    expect(keys).toEqual(expect.arrayContaining(['decode', 'jwt', 'xxe']))
  })

  it.each(Object.keys(FLOW_GUIDANCE))('%s only describes real stages with full guidance', (key) => {
    expect(FLOWS[key], `${key} is a flow`).toBeDefined()
    const stages = FLOWS[key].stages

    for (const [stageId, entry] of Object.entries(FLOW_GUIDANCE[key])) {
      expect(stages, `${key}/${stageId} is a stage`).toContain(stageId)
      expect(stageId).not.toBe('start')

      for (const field of ['text', 'why', 'signal']) {
        expect(typeof entry[field], `${key}/${stageId}.${field}`).toBe('string')
        expect(entry[field].trim().length, `${key}/${stageId}.${field}`).toBeGreaterThan(0)
      }

      expect(Array.isArray(entry.outcomes), `${key}/${stageId}.outcomes`).toBe(true)
      for (const outcome of entry.outcomes) {
        if (outcome.next !== undefined) {
          expect(stages, `${key}/${stageId} outcome next`).toContain(outcome.next)
          expect(outcome.next).not.toBe('start')
        }
        if (outcome.flow !== undefined) {
          expect(Object.hasOwn(FLOWS, outcome.flow), `${key}/${stageId} outcome flow ${outcome.flow}`).toBe(true)
          expect(outcome.flow, `${key}/${stageId} outcome flow is another flow`).not.toBe(key)
          expect(outcome.next, `${key}/${stageId} outcome has flow or next, not both`).toBeUndefined()
        }
      }
    }
  })

  it('gives every "Continue to" outcome a flow to start a note from', () => {
    const outcomes = Object.values(FLOW_GUIDANCE).flatMap((stages) => Object.values(stages).flatMap((entry) => entry.outcomes))
    const continues = outcomes.filter((outcome) => /^Continue to /.test(outcome.when ?? ''))
    expect(continues).toHaveLength(28)
    const expected = {
      'api testing': 'api',
      'authorization testing': 'authz',
      'decode flow': 'decode',
      'discovery': 'discovery',
      'exploitation': 'exploitation',
      'input testing': 'input',
      'login testing': 'login',
      'request tampering': 'request',
      'response analysis': 'response',
      'session testing': 'session'
    }
    for (const outcome of continues) {
      expect(outcome.flow, outcome.when).toBe(expected[outcome.when.replace(/^Continue to /, '').toLowerCase()])
    }
  })

  it('has an entry for every non-start stage of each flow it covers', () => {
    for (const key of Object.keys(FLOW_GUIDANCE)) {
      const expected = FLOWS[key].stages.filter((stage) => stage !== 'start')
      expect(Object.keys(FLOW_GUIDANCE[key]).sort()).toEqual([...expected].sort())
    }
  })

  it('covers every stage of every flow', () => {
    const missing = []
    for (const [key, flow] of Object.entries(FLOWS)) {
      for (const stage of flow.stages.filter((id) => id !== 'start')) {
        if (!FLOW_GUIDANCE[key]?.[stage]) missing.push(`${key}/${stage}`)
      }
    }
    const flows = [...new Set(missing.map((entry) => entry.split('/')[0]))]
    expect(flows, `flows with missing guidance: ${missing.join(', ')}`).toEqual([])
  })
})
