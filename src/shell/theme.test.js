/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { applyTheme, readTheme, setTheme, THEME_KEY } from './theme.js'

describe('theme', () => {
  beforeEach(() => {
    window.localStorage.clear()
    delete document.documentElement.dataset.theme
  })
  afterEach(() => vi.restoreAllMocks())

  it('reads system for missing, unknown and unreadable values', () => {
    expect(readTheme()).toBe('system')
    window.localStorage.setItem(THEME_KEY, 'sepia')
    expect(readTheme()).toBe('system')
    window.localStorage.setItem(THEME_KEY, 'dark')
    expect(readTheme()).toBe('dark')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readTheme()).toBe('system')
  })

  it('applyTheme sets or removes data-theme', () => {
    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    applyTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    applyTheme('system')
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  it('setTheme stores, applies and announces a valid choice', () => {
    const heard = vi.fn()
    window.addEventListener('rootbook:theme', heard)
    setTheme('light')
    window.removeEventListener('rootbook:theme', heard)
    expect(window.localStorage.getItem(THEME_KEY)).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('setTheme ignores an unknown choice', () => {
    setTheme('sepia')
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull()
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
  })

  describe('public/theme-init.js', () => {
    const run = () => new Function(readFileSync('public/theme-init.js', 'utf8'))()
    const attr = () => document.documentElement.getAttribute('data-theme')

    it.each([['dark', 'dark'], ['light', 'light'], ['system', null], ['sepia', null]])(
      'stored %s gives data-theme %s',
      (stored, expected) => {
        window.localStorage.setItem(THEME_KEY, stored)
        run()
        expect(attr()).toBe(expected)
      },
    )

    it('leaves data-theme off when nothing is stored', () => {
      run()
      expect(attr()).toBeNull()
    })

    it('does not throw or set anything when storage is blocked', () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('blocked')
      })
      expect(run).not.toThrow()
      expect(attr()).toBeNull()
    })
  })

  it('index.html applies the saved theme before the app script', () => {
    const html = readFileSync('index.html', 'utf8')
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'))
    const init = head.indexOf('<script src="/theme-init.js"></script>')
    expect(init).toBeGreaterThan(-1)
    expect(html.indexOf('type="module"')).toBeGreaterThan(init)
    expect(html.match(/<script(?![^>]*\bsrc=)[^>]*>/g)).toBeNull()
  })
})
