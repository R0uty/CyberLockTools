import { describe, expect, it } from 'vitest'
import { FLOWS } from '../data/flowMapConfig.js'
import { checklistItemText, stageAtLine, stageLines } from './flowStage.js'
import { flowTemplate } from './flowTemplates.js'

describe('flowStage', () => {
  it('reads checklist item text in its usual and hand-edited forms', () => {
    for (const line of ['- [ ] Decode', '- [x] Decode', '* [X] Decode', '+ [ ] Decode', '-  [ ] Decode  ', '- [ ]Decode', '  - [ ] Decode']) {
      expect(checklistItemText(line)).toBe('Decode')
    }
    for (const line of ['Decode', '- Decode', '## Decode', '- [] Decode', '']) expect(checklistItemText(line)).toBeNull()
  })
  it('finds the stage by label, ignoring case', () => {
    expect(stageAtLine('decode', '- [ ] Decode')).toBe('decode')
    expect(stageAtLine('decode', '- [x] DECODE')).toBe('decode')
    expect(stageAtLine('decode', '- [ ] Something else')).toBeNull()
    expect(stageAtLine('no-such-flow', '- [ ] Decode')).toBeNull()
    expect(stageAtLine('decode', 'Decode')).toBeNull()
  })
  it('maps every template checklist line back to its stage', () => {
    for (const key of Object.keys(FLOWS)) {
      const body = flowTemplate(key).body
      const items = body.split('\n').filter((line) => line.startsWith('- [ ]'))
      for (const line of items) expect(stageAtLine(key, line), `${key}: ${line}`).not.toBeNull()
      const stages = FLOWS[key].stages.filter((stage) => stage !== 'start')
      expect(stageLines(body, key).size, key).toBe(stages.length)
    }
  })
  it('lists the first line per stage and skips fenced code', () => {
    const body = '---\nflow: decode\n---\n```\n- [ ] Decode\n```\n- [ ] Decode\n- [ ] Decode\n'
    const lines = stageLines(body, 'decode')
    expect(lines.get('decode').line).toBe(7)
    expect(body.slice(lines.get('decode').from, lines.get('decode').to)).toBe('Decode')
  })
})
