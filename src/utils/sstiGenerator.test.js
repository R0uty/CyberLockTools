import { describe, expect, it } from 'vitest'
import {
  getAllSstiEngines,
  analyzeSstiProbe,
  fillPayloadTemplate,
  getPayloadGroupsForEngine,
  getSampleForEngine,
} from './sstiGenerator'

describe('sstiGenerator accessors', () => {
  it('lists all supported engines', () => {
    const engines = getAllSstiEngines()
    expect(engines.length).toBeGreaterThan(0)
    expect(engines[0].id.length).toBeGreaterThan(0)
    expect(engines[0].name.length).toBeGreaterThan(0)
  })

  it('returns payload groups for a known engine', () => {
    const engines = getAllSstiEngines()
    expect(getPayloadGroupsForEngine(engines[0].id).length).toBeGreaterThan(0)
    expect(getPayloadGroupsForEngine('missing-engine')).toEqual([])
  })

  it('returns a sample for an engine', () => {
    const sample = getSampleForEngine('jinja2')
    expect(sample).toEqual(expect.objectContaining({ template: expect.any(String) }))
    expect(getSampleForEngine('missing')).toEqual({ template: '', observed: '' })
  })

  it('fills placeholders into a template', () => {
    expect(fillPayloadTemplate('{{ {VALUE} }}', { VALUE: '7*7' })).toBe('{{ 7*7 }}')
    expect(fillPayloadTemplate('{EXPRESSION}')).toBe('7*7')
  })

  it('detects template markers and arithmetic evaluation', () => {
    const result = analyzeSstiProbe({ templateInput: '{{7*7}}', observedInput: '49' })
    expect(result.findings.some((finding) => finding.message.includes('double-curly'))).toBe(true)
    expect(result.findings.some((finding) => finding.severity === 'high')).toBe(true)
  })

  it('produces a generic summary when nothing matches', () => {
    const result = analyzeSstiProbe({ templateInput: 'hello', observedInput: 'world' })
    expect(result.engineMatches).toEqual([])
    expect(result.summary).toContain('generic template behavior')
  })
})