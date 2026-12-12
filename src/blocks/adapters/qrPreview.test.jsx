/* @vitest-environment jsdom */
import React, { Suspense } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import QrPreview from './qrPreview.jsx'
import qr from './qr.js'

// jsdom has no canvas backend; QRCodeCanvas skips drawing when getContext returns null.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('qr preview', () => {
  it('renders nothing for blank text', () => {
    const { container } = render(<QrPreview input={{ text: '  ' }} output="" />)
    expect(container.innerHTML).toBe('')
  })
  it('renders a canvas for non-blank text through the lazy Preview', async () => {
    const { Preview } = qr
    const { container } = render(
      <Suspense fallback={null}>
        <Preview input={{ text: 'https://example.com', size: 120, level: 'M' }} output="https://example.com" />
      </Suspense>,
    )
    await waitFor(() => expect(container.querySelector('canvas')).not.toBeNull())
  })
})
