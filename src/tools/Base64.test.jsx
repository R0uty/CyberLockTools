/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Base64 from './Base64.jsx'

afterEach(cleanup)

function convert(text, button) {
  render(<Base64 />)
  fireEvent.change(screen.getByLabelText('Input Text'), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: button }))
  return screen.getByLabelText('Output').value
}

describe('Base64 page', () => {
  it('encodes and decodes any language and emoji as UTF-8', () => {
    expect(convert('Привіт 🔐', 'Encode')).toBe('0J/RgNC40LLRltGCIPCflJA=')
    cleanup()
    expect(convert('0J/RgNC40LLRltGCIPCflJA=', 'Decode')).toBe('Привіт 🔐')
  })

  it('still shows binary data, and says that it is not text', () => {
    expect(convert('rO0ABXQ=', 'Decode')).toBe('\u00ac\u00ed\u0000\u0005t')
    expect(screen.getByRole('status').textContent).toContain('not UTF-8 text')
  })

  it('says when the input is not Base64', () => {
    expect(convert('%%%', 'Decode')).toBe('')
    expect(screen.getByRole('alert').textContent).toContain('Invalid Base64 input')
  })
})
