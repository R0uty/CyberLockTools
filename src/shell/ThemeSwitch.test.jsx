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
  afterEach(cleanup)

  it('shows the label and three buttons with System pressed by default', () => {
    render(<ThemeSwitch />)
    expect(screen.getAllByText('Reading light').length).toBeGreaterThan(0)
    expect(screen.getByRole('group', { name: 'Reading light' })).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Light', 'System', 'Lamplight'])
    expect(screen.getByRole('button', { name: 'System' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Light' }).getAttribute('aria-pressed')).toBe('false')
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
