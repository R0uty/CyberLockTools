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

  it('renders [[target|alias]] as a link element without href', () => {
    const doc = new DOMParser().parseFromString(renderPreview('see [[Recon|r]] now'), 'text/html')
    const a = doc.querySelector('a.rb-wikilink[data-link="Recon"]')
    expect(a.textContent).toBe('r')
    expect(a.hasAttribute('href')).toBe(false)
    expect(a.getAttribute('role')).toBe('link')
    expect(a.getAttribute('tabindex')).toBe('0')
    expect(a.classList.contains('rb-wikilink--missing')).toBe(false)
  })

  it('shows the raw text between the brackets when there is no alias', () => {
    const doc = new DOMParser().parseFromString(renderPreview('[[web/Login#Auth]]'), 'text/html')
    const a = doc.querySelector('a.rb-wikilink')
    expect(a.dataset.link).toBe('web/Login')
    expect(a.textContent).toBe('web/Login#Auth')
  })

  it('marks links as missing when resolve says they do not exist', () => {
    const seen = []
    const html = renderPreview('[[Ghost]] [[Here]]', { resolve: (t) => { seen.push(t); return t === 'Here' } })
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelector('[data-link="Ghost"]').classList.contains('rb-wikilink--missing')).toBe(true)
    expect(doc.querySelector('[data-link="Here"]').classList.contains('rb-wikilink--missing')).toBe(false)
    expect(seen).toEqual(['Ghost', 'Here'])
  })

  it('leaves links in code blocks and inline code as literal text', () => {
    const html = renderPreview('```\n[[Recon]]\n```\n\n`[[Recon]]`')
    expect(html).not.toContain('rb-wikilink')
    expect(html).toContain('[[Recon]]')
  })

  it('does not link an embed', () => {
    expect(renderPreview('![[Recon]]')).not.toContain('rb-wikilink')
  })

  it('never turns link text into markup', () => {
    const doc = new DOMParser().parseFromString(renderPreview('[[<img src=x onerror=alert(1)>]]'), 'text/html')
    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelector('[onerror]')).toBeNull()
    expect(doc.querySelector('a.rb-wikilink').textContent).toBe('<img src=x onerror=alert(1)>')
    const doc2 = new DOMParser().parseFromString(renderPreview('[[a&lt;b>c]]'), 'text/html')
    expect(doc2.querySelector('b')).toBeNull()
  })

  it('keeps link-like text literal in an indented code block', () => {
    const doc = new DOMParser().parseFromString(renderPreview('para\n\n    [[a<b>_c]]\n'), 'text/html')
    expect(doc.querySelector('pre code').textContent).toContain('[[a<b>_c]]')
    expect(doc.querySelector('a.rb-wikilink')).toBeNull()
  })

  it('keeps a 4-backtick fence containing ``` and a link literal', () => {
    const doc = new DOMParser().parseFromString(renderPreview('````\n```\n[[a<b>]]\n````'), 'text/html')
    expect(doc.querySelector('pre code').textContent).toContain('[[a<b>]]')
    expect(doc.querySelector('a.rb-wikilink')).toBeNull()
  })

  it('does not let a backtick in a link change how later text is parsed', () => {
    const doc = new DOMParser().parseFromString(renderPreview('x [[a`b]] y\n<img src=x onerror=alert(1)>`'), 'text/html')
    expect(doc.querySelector('img')).toBeNull()
    expect(doc.querySelector('[onerror]')).toBeNull()
  })

  it('does not let pasted HTML forge a wiki link', () => {
    const html = renderPreview('<a class="rb-wikilink rb-wikilink--missing x" data-link="X">t</a> <span data-link="Y" class="rb-wikilink">u</span> [[Real]]')
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect([...doc.querySelectorAll('.rb-wikilink')].map((el) => el.textContent)).toEqual(['Real'])
    expect([...doc.querySelectorAll('[data-link]')].map((el) => el.getAttribute('data-link'))).toEqual(['Real'])
    expect(doc.querySelector('a.x').textContent).toBe('t')
    expect(doc.querySelector('[class*="rb-wikilink--"]')).toBeNull()
  })

  describe('task checkboxes', () => {
    const boxes = (html) => [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('input')]

    it('shows task state as disabled checkboxes', () => {
      const found = boxes(renderPreview('- [ ] a\n- [x] b'))
      expect(found).toHaveLength(2)
      for (const box of found) {
        expect(box.getAttribute('type')).toBe('checkbox')
        expect(box.hasAttribute('disabled')).toBe(true)
      }
      expect(found.map((b) => b.hasAttribute('checked'))).toEqual([false, true])
    })

    it('keeps no on* attribute from a pasted checkbox', () => {
      const html = renderPreview('x\n\n<input type="checkbox" onclick="alert(1)">')
      expect(html).not.toMatch(/onclick/i)
      expect(boxes(html)).toHaveLength(0)
    })

    it('rebuilds a pasted task marker span as one bare checkbox', () => {
      const found = boxes(renderPreview('x\n\n<span data-rb-task="done" onclick="x" class="q" data-x="1"></span>'))
      expect(found).toHaveLength(1)
      expect(found[0].matches('input[type=checkbox][disabled][checked]')).toBe(true)
      expect([...found[0].attributes].map((a) => a.name).sort()).toEqual(['checked', 'disabled', 'type'])
    })

    it('renders no checkbox for a task inside a fenced block', () => {
      expect(boxes(renderPreview('```\n- [ ] a\n```'))).toHaveLength(0)
    })

    it('never leaves a pasted input enabled', () => {
      const html = renderPreview('x\n\n<input type="checkbox" checked>\n\n<input type="text" value="a">\n\n<input type="checkbox" disabled checked>')
      expect(boxes(html)).toHaveLength(0)
    })
  })
})
