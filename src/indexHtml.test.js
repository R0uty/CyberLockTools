import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('index.html security policy', () => {
  const html = readFileSync('index.html', 'utf8')
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? ''
  const directive = (name) => policy.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `))

  it('loads images only from the app itself, data: and blob:', () => {
    expect(directive('img-src')).toBe("img-src 'self' data: blob:")
  })

  it('connects to no other site', () => {
    expect(directive('connect-src')).toBe("connect-src 'self'")
    expect(directive('default-src')).toBe("default-src 'self'")
  })
})
