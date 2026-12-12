/* @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { renderPreview } from './previewHtml.js'

function expectNoRemote(html) {
  expect(html).not.toMatch(/evil\.test/i)
  expect(html).not.toMatch(/<style/i)
}

describe('renderPreview', () => {
  it('renders a tool fence as a plain code block', () => {
    const html = renderPreview('```tool:jwt\ntoken: <img src=x onerror=alert(1)>\n```')
    expect(html).toMatch(/<pre><code[^>]*>/)
    expect(html).toContain('token: &lt;img src=x onerror=alert(1)&gt;')
    expect(html).not.toMatch(/<img/i)
  })

  it('drops a <style> element that follows other content', () => {
    const html = renderPreview('x\n\n<style>body{background:url(https://evil.test/a.png)}</style>')
    expectNoRemote(html)
    expect(html).toContain('x')
  })

  it('strips background attributes on tables', () => {
    const html = renderPreview('x\n\n<table background=https://evil.test/t.png><tr><td background=https://evil.test/d.png>cell</td></tr></table>')
    expectNoRemote(html)
    expect(html).toContain('cell')
  })

  it('removes forms with remote actions', () => {
    const html = renderPreview('x\n\n<form action=https://evil.test><button formaction=https://evil.test/b>go</button></form>')
    expectNoRemote(html)
    expect(html).not.toMatch(/<form/i)
  })

  it('removes stylesheet links', () => {
    const html = renderPreview('x\n\n<link rel=stylesheet href=https://evil.test/c.css>')
    expectNoRemote(html)
    expect(html).not.toMatch(/<link/i)
  })

  it('strips other URL-bearing attributes', () => {
    const html = renderPreview(
      'x\n\n<blockquote cite=https://evil.test/q>q</blockquote>\n\n' +
        '<img src=https://evil.test/i.png srcset="https://evil.test/i2.png 2x" longdesc=https://evil.test/l>\n\n' +
        '<svg><a xlink:href=https://evil.test/s>s</a></svg>\n\n' +
        '<video poster=https://evil.test/v.png></video>\n\n' +
        '<a href="https://example.com" ping=https://evil.test/p style="color:red">ok</a>',
    )
    expectNoRemote(html)
    expect(html).not.toMatch(/style=/i)
    expect(html).toContain('href="https://example.com"')
  })

  it('allows src only on <img>', () => {
    const html = renderPreview('x\n\n<video src="data:video/mp4;base64,AAAA"></video><audio src="blob:abc"></audio><input type=image src="data:image/png;base64,AAAA">')
    expect(html).not.toMatch(/src=/i)
  })

  it('keeps local data: images and safe links', () => {
    const html = renderPreview('![a](data:image/png;base64,AAAA)\n\n[l](https://example.com)')
    expect(html).toContain('src="data:image/png;base64,AAAA"')
    expect(html).toContain('rel="noopener noreferrer"')
  })
})
