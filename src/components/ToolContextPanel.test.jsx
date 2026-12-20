/* @vitest-environment jsdom */

import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ToolContextPanel from './ToolContextPanel'

describe('ToolContextPanel', () => {
  const flows = [
    { flowKey: 'decode', label: 'Decode Flow' },
    { flowKey: 'response', label: 'Response Flow' },
  ]

  it('renders related guides and new-note-from-flow buttons and triggers callbacks', () => {
    const onOpenGuide = vi.fn()
    const onNewFlowNote = vi.fn()

    render(
      <ToolContextPanel
        toolTitle="Base64"
        relatedGuides={['Browser DevTools']}
        relatedFlows={flows}
        onOpenGuide={onOpenGuide}
        onNewFlowNote={onNewFlowNote}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Browser DevTools' }))
    expect(onOpenGuide).toHaveBeenCalledWith('Browser DevTools')

    expect(screen.getAllByRole('button', { name: /^New note from flow:/ })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'New note from flow: Response Flow' }))
    expect(onNewFlowNote).toHaveBeenCalledWith('response')
  })

  it('shows no Resume flow section', () => {
    render(<ToolContextPanel toolTitle="Base64" relatedGuides={[]} relatedFlows={flows} />)
    expect(screen.queryByText(/resume flow/i)).toBeNull()
  })

  it('says so when no flow is mapped', () => {
    render(<ToolContextPanel toolTitle="Base64" relatedGuides={[]} relatedFlows={[]} />)
    expect(screen.getByText(/No mapped flow yet/)).toBeTruthy()
  })
})
