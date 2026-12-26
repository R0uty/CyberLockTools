/* @vitest-environment jsdom */

import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import Skills from './Skills'

afterEach(cleanup)

it('shows steps and the warning, and starts a note from a skill', () => {
  const onCreateNote = vi.fn()
  render(<Skills onCreateNote={onCreateNote} />)
  const card = screen.getByRole('heading', { name: 'Password Spraying' }).closest('article')
  expect(card.querySelector('.payload-warning').textContent).toContain('lock real people out')
  expect(card.querySelectorAll('ol li').length).toBeGreaterThan(2)

  fireEvent.click(screen.getByRole('button', { name: 'New note from Password Spraying' }))
  const note = onCreateNote.mock.calls[0][0]
  expect(note.name).toBe('Password Spraying')
  expect(note.body).toContain('> **Warning:** Can lock real people out')
  expect(note.body).toContain('- [ ] Get approval')
})

it('copies steps and warning in the JSON', async () => {
  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  render(<Skills />)
  expect(screen.queryByRole('button', { name: /^New note/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Copy Password Spraying as JSON' }))
  await vi.waitFor(() => expect(writeText).toHaveBeenCalled())
  const json = JSON.parse(writeText.mock.calls[0][0])
  expect(json.warning).toBeTruthy()
  expect(json.steps.length).toBeGreaterThan(2)
})
