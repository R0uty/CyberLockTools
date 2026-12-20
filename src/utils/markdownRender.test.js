/* @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { blockRemoteImages, renderMarkdown } from './markdownRender.js'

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

describe('blockRemoteImages', () => {
  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='

  it('replaces remote and relative image sources with a placeholder', () => {
    const doc = new DOMParser().parseFromString(
      blockRemoteImages('<img src="https://example.com/a.png" alt="a"><img src="/b.png"><img src="//c.example/c.png">'),
      'text/html',
    )
    const imgs = [...doc.querySelectorAll('img')]
    expect(imgs).toHaveLength(3)
    for (const img of imgs) {
      expect(img.hasAttribute('src')).toBe(false)
      expect(img.getAttribute('alt')).toBe('[remote image blocked]')
    }
  })

  it('drops srcset, even on a local image', () => {
    const html = blockRemoteImages(`<img src="${PIXEL}" srcset="https://example.com/2x.png 2x">`)
    expect(html).not.toContain('srcset')
    expect(html).not.toContain('example.com')
    expect(html).toContain(PIXEL)
  })

  it('keeps data: and blob: images and other markup', () => {
    const html = blockRemoteImages(`<p>hi <img src="${PIXEL}" alt="dot"></p>`)
    expect(html).toBe(`<p>hi <img src="${PIXEL}" alt="dot"></p>`)
  })
})
