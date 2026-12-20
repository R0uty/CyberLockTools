/* @vitest-environment jsdom */

import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import LegacyView from './LegacyView'
import { FLOWS } from '../data/flowMapConfig'
import { getRelatedFlowStages } from '../data/toolContext'

describe('LegacyView tool page', () => {
  it('offers one new-note button per related flow and no Resume flow box', async () => {
    const stages = getRelatedFlowStages('Base64')
    const keys = [...new Set(stages.map((s) => s.flowKey))]
    expect(stages.length).toBeGreaterThan(0)
    const onNewFlowNote = vi.fn()
    render(<LegacyView tab={{ kind: 'tool', title: 'Base64' }} onOpenTab={() => {}} onNewFlowNote={onNewFlowNote} />)

    const buttons = await screen.findAllByRole('button', { name: /^New note from flow:/ })
    expect(buttons).toHaveLength(keys.length)
    expect(screen.queryByText(/resume flow/i)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: `New note from flow: ${FLOWS[keys[0]].label}` }))
    expect(onNewFlowNote).toHaveBeenCalledWith(keys[0])
  })
})
