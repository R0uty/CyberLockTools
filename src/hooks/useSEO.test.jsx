/* @vitest-environment jsdom */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { useSEO } from './useSEO.js'
import { SeoContext } from './seoContext.js'

function Page(props) {
  useSEO(props)
  return null
}

describe('useSEO', () => {
  beforeEach(() => {
    document.head.innerHTML = '<meta property="og:title" content="Rootbook - a local-first security workbook">'
    document.title = 'Rootbook'
  })

  afterEach(cleanup)

  it('replaces the old brand in title, og:title and description', () => {
    render(
      <Page
        title="About R0uty's Cyber Lab"
        description={'Tools inside the R0uty&apos;s Cyber Lab workspace and R0uty’s Cyber Lab notes.'}
      />,
    )
    expect(document.title).toBe('About Rootbook')
    expect(document.querySelector('meta[property="og:title"]').content).toBe('About Rootbook')
    expect(document.querySelector('meta[name="description"]').content).toBe(
      'Tools inside the Rootbook workspace and Rootbook notes.',
    )
    expect(document.head.innerHTML).not.toMatch(/Cyber Lab/)
  })

  it('suffixes titles with Rootbook', () => {
    render(<Page title="SQL Injection Generator - R0uty's Cyber Lab" description="d" />)
    expect(document.title).toBe('SQL Injection Generator - Rootbook')
    cleanup()
    render(<Page title="JWT Debugger" description="d" />)
    expect(document.title).toBe('JWT Debugger - Rootbook')
    cleanup()
    render(<Page description="d" />)
    expect(document.title).toBe('Rootbook')
  })

  it('useSEO does nothing inside a disabled SeoContext', () => {
    document.title = 'Earlier'
    render(
      <SeoContext.Provider value={{ enabled: false }}>
        <Page title="JWT Debugger" description="d" keywords="k" />
      </SeoContext.Provider>,
    )
    expect(document.title).toBe('Earlier')
    expect(document.querySelector('meta[name="description"]')).toBeNull()
  })
})
