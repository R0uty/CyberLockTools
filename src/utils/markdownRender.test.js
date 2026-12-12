/* @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdownRender.js'

describe('renderMarkdown', () => {
  it('renders a heading as h1', () => {
    expect(renderMarkdown('# Title')).toMatch(/^<h1[^>]*>Title<\/h1>/)
  })

  it('strips a script', () => {
    const html = renderMarkdown('before\n\n<script>alert(1)</script>\n\nafter')
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toContain('alert(1)')
    expect(html).toContain('before')
    expect(html).toContain('after')
  })
})
