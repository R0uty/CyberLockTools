/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import ThemeSwitch from './ThemeSwitch.jsx'

describe('ThemeSwitch', () => {
  beforeEach(() => {
    window.localStorage.clear()
    delete document.documentElement.dataset.theme
  })
  afterEach(() => {
    cleanup()
    delete window.matchMedia
  })

  // A stand-in for the system colour setting that can be flipped while mounted.
  function systemScheme(dark) {
    const listeners = new Set()
    const query = {
      get matches() {
        return dark
      },
      media: '(prefers-color-scheme: dark)',
      addEventListener: (_type, fn) => listeners.add(fn),
      removeEventListener: (_type, fn) => listeners.delete(fn),
    }
    window.matchMedia = (q) => (q === '(prefers-color-scheme: dark)' ? query : { matches: false, media: q, addEventListener() {}, removeEventListener() {} })
    return {
      set(next) {
        dark = next
        act(() => listeners.forEach((fn) => fn({ matches: next })))
      },
      listeners,
    }
  }

  it('shows the label and three buttons with System pressed by default', () => {
    render(<ThemeSwitch />)
    expect(screen.getAllByText('Reading light').length).toBeGreaterThan(0)
    expect(screen.getByRole('group', { name: 'Reading light' })).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Light', 'System', 'Lamplight'])
    expect(screen.getByRole('button', { name: 'System' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('says under the switch which theme System follows, and updates when the system changes', () => {
    const system = systemScheme(true)
    render(<ThemeSwitch />)
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Light', 'System', 'Lamplight'])
    const note = screen.getByText('System follows this computer: Lamplight.')
    expect(screen.getByRole('button', { name: 'System' }).getAttribute('aria-describedby')).toBe(note.id)
    system.set(false)
    expect(screen.getByText('System follows this computer: Light.')).toBeTruthy()
  })

  it('says nothing about System where the browser cannot tell', () => {
    render(<ThemeSwitch />)
    expect(screen.queryByText(/System follows/)).toBeNull()
    expect(screen.getByRole('button', { name: 'System' }).hasAttribute('aria-describedby')).toBe(false)
  })

  it('stops listening to the system when unmounted', () => {
    const system = systemScheme(false)
    render(<ThemeSwitch />)
    expect(system.listeners.size).toBe(1)
    cleanup()
    expect(system.listeners.size).toBe(0)
  })

  it('Lamplight sets data-theme=dark', () => {
    render(<ThemeSwitch />)
    fireEvent.click(screen.getByRole('button', { name: 'Lamplight' }))
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(screen.getByRole('button', { name: 'Lamplight' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('follows a storage event from another tab', () => {
    render(<ThemeSwitch />)
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'rootbook.theme', newValue: 'light' }))
    })
    expect(screen.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('falls back to System when another tab clears storage', () => {
    render(<ThemeSwitch />)
    fireEvent.click(screen.getByRole('button', { name: 'Lamplight' }))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
    })
    expect(screen.getByRole('button', { name: 'System' }).getAttribute('aria-pressed')).toBe('true')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })
})
