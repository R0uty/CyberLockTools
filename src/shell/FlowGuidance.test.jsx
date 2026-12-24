/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import FlowGuidance from './FlowGuidance.jsx'
import SidePane from './SidePane.jsx'
import { stageLines } from '../flows/flowStage.js'
import { FLOW_GUIDANCE } from '../data/flowGuidance.js'
import { FLOWS } from '../data/flowMapConfig.js'
import { createNote } from '../vault/note.js'

afterEach(cleanup)

const labelOf = (flowKey, id) => FLOWS[flowKey].nodes.find((n) => n.id === id)?.label ?? id
const checklist = (flowKey) =>
  FLOWS[flowKey].stages.filter((s) => s !== 'start').map((s) => `- [ ] ${labelOf(flowKey, s)}`).join('\n')
const bodyOf = (flowKey) => `Summary\n\n## Checklist\n\n${checklist(flowKey)}\n`

describe('FlowGuidance', () => {
  it('shows the stage under the cursor with its outcomes as buttons', async () => {
    const body = bodyOf('decode')
    const lines = stageLines(body, 'decode')
    const g = FLOW_GUIDANCE.decode.decode
    const onGoTo = vi.fn()
    render(<FlowGuidance flowKey="decode" body={body} cursor={{ line: lines.get('decode').line, text: '- [ ] Decode' }} onGoTo={onGoTo} />)
    expect(await screen.findByRole('heading', { name: 'Flow guidance' })).toBeTruthy()
    expect(screen.getByText('Decode', { selector: '.rb-side__guidance-stage' })).toBeTruthy()
    expect(screen.getByText(g.text)).toBeTruthy()
    expect(screen.getByText('Why this matters')).toBeTruthy()
    expect(screen.getByText('A real signal')).toBeTruthy()
    const button = screen.getByRole('button', { name: `Go to ${labelOf('decode', g.outcomes[0].next)}` })
    fireEvent.click(button)
    expect(onGoTo).toHaveBeenCalledWith(lines.get(g.outcomes[0].next))
  })

  it('shows each outcome condition beside its target button', async () => {
    const body = bodyOf('decode')
    const lines = stageLines(body, 'decode')
    const onGoTo = vi.fn()
    render(<FlowGuidance flowKey="decode" body={body} cursor={{ line: lines.get('result').line, text: '- [ ] Result' }} onGoTo={onGoTo} />)
    expect(await screen.findByText('Readable text')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Go to Success' }))
    expect(onGoTo).toHaveBeenCalledWith(lines.get('success'))
  })

  it('shows the overview with a button per stage when the cursor is off a checklist item', async () => {
    const body = bodyOf('decode')
    const lines = stageLines(body, 'decode')
    const onGoTo = vi.fn()
    render(<FlowGuidance flowKey="decode" body={body} cursor={{ line: 1, text: 'Summary' }} onGoTo={onGoTo} />)
    expect(await screen.findByText(FLOWS.decode.summary)).toBeTruthy()
    expect(screen.getByText('Put the cursor on a checklist item to see its guidance.')).toBeTruthy()
    for (const [id, target] of lines) {
      fireEvent.click(screen.getByRole('button', { name: `Go to ${labelOf('decode', id)}` }))
      expect(onGoTo).toHaveBeenLastCalledWith(target)
    }
    expect(screen.getAllByRole('button')).toHaveLength(lines.size)
  })

  it('shows the overview when there is no cursor', async () => {
    render(<FlowGuidance flowKey="decode" body={bodyOf('decode')} cursor={null} onGoTo={() => {}} />)
    expect(await screen.findByText('Put the cursor on a checklist item to see its guidance.')).toBeTruthy()
  })

  it('renders an outcome whose target has no line as plain text', async () => {
    const body = bodyOf('decode').replace('- [ ] Success\n', '').replace('- [ ] Success', '')
    const lines = stageLines(body, 'decode')
    expect(lines.has('success')).toBe(false)
    render(<FlowGuidance flowKey="decode" body={body} cursor={{ line: lines.get('result').line, text: '- [ ] Result' }} onGoTo={() => {}} />)
    expect(await screen.findByText('Readable text')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Go to Success' })).toBeNull()
    expect(screen.getByText('Success')).toBeTruthy()
  })

  it('offers a new note from the suggested flow for an outcome that leads to another flow', async () => {
    const body = bodyOf('login')
    const lines = stageLines(body, 'login')
    const onNewFlowNote = vi.fn()
    render(<FlowGuidance flowKey="login" body={body} cursor={{ line: lines.get('next-step').line, text: '- [ ] Next Step' }} onGoTo={() => {}} onNewFlowNote={onNewFlowNote} />)
    expect(await screen.findByText('Continue to authorization testing')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Create a new note from Authorization Testing Flow' })
    expect(button.textContent).toBe('New note from flow: Authorization Testing Flow')
    fireEvent.click(button)
    expect(onNewFlowNote).toHaveBeenCalledWith('authz')
    const flows = FLOW_GUIDANCE.login['next-step'].outcomes.map((o) => o.flow)
    expect(screen.getAllByRole('button', { name: /^Create a new note from / })).toHaveLength(flows.length)
  })

  it('renders an outcome whose flow is unknown as plain text', async () => {
    const entry = FLOW_GUIDANCE.login['next-step']
    const saved = entry.outcomes
    entry.outcomes = [{ when: 'Continue somewhere', flow: 'nope' }]
    try {
      const body = bodyOf('login')
      const lines = stageLines(body, 'login')
      render(<FlowGuidance flowKey="login" body={body} cursor={{ line: lines.get('next-step').line, text: '- [ ] Next Step' }} onGoTo={() => {}} />)
      expect(await screen.findByText('Continue somewhere')).toBeTruthy()
      expect(screen.queryByRole('button', { name: /^Create a new note from / })).toBeNull()
    } finally {
      entry.outcomes = saved
    }
  })

  it('renders nothing for an unknown flow key', () => {
    const { container } = render(<FlowGuidance flowKey="nope" body="" cursor={null} onGoTo={() => {}} />)
    expect(container.textContent).toBe('')
  })
})

const mk = (body) => createNote({ vaultId: 'v', path: 'F.md', body, id: 'F.md' })

describe('SidePane flow guidance', () => {
  it('shows the section first for a known flow and forwards the jump with the note id', async () => {
    const body = `---\nflow: decode\n---\n${bodyOf('decode')}`
    const note = mk(body)
    const onGoToLine = vi.fn()
    render(<SidePane note={note} notes={[note]} cursor={null} onGoToLine={onGoToLine} />)
    expect(await screen.findByRole('heading', { name: 'Flow guidance' })).toBeTruthy()
    const headings = screen.getAllByRole('heading').map((h) => h.textContent)
    expect(headings[0]).toBe('Flow guidance')
    fireEvent.click(screen.getByRole('button', { name: 'Go to Decode' }))
    expect(onGoToLine).toHaveBeenCalledWith('F.md', expect.objectContaining({ line: expect.any(Number), from: expect.any(Number), to: expect.any(Number) }))
  })

  it('forwards a new note from another flow', async () => {
    const body = `---\nflow: login\n---\n${bodyOf('login')}`
    const note = mk(body)
    const lines = stageLines(note.body, 'login')
    const onNewFlowNote = vi.fn()
    render(<SidePane note={note} notes={[note]} cursor={{ line: lines.get('next-step').line, text: '- [ ] Next Step' }} onNewFlowNote={onNewFlowNote} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Create a new note from Session Testing Flow' }))
    expect(onNewFlowNote).toHaveBeenCalledWith('session')
  })

  it.each([
    ['unknown key', '---\nflow: nope\n---\nx'],
    ['a number', '---\nflow: 3\n---\nx'],
    ['broken yaml', '---\nflow: [unclosed\n: :\n---\nx'],
    ['no flow property', '---\ntitle: a\n---\nx'],
    ['no frontmatter', 'x']
  ])('shows no section for %s', async (_name, body) => {
    const note = mk(body)
    render(<SidePane note={note} notes={[note]} cursor={null} />)
    await screen.findByRole('heading', { name: 'Properties' })
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole('heading', { name: 'Flow guidance' })).toBeNull()
  })
})
