import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, request } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHandler, isHomeAddress } from './server.js'

const PAGE = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; frame-ancestors 'none'" />`
let root
let server
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'rb-deploy-'))
  mkdirSync(join(root, 'dist/assets'), { recursive: true })
  writeFileSync(join(root, 'secret.txt'), 'secret')
  writeFileSync(join(root, 'dist/index.html'), PAGE)
  writeFileSync(join(root, 'dist/assets/a-1.js'), 'export {}')
  server = createServer(createHandler(join(root, 'dist')))
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve) })
})
afterAll(() => {
  server.close()
  rmSync(root, { recursive: true })
})

// Not fetch, which would tidy the path before sending it.
const get = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
  request({ port: server.address().port, host: '127.0.0.1', path, method, headers }, (res) => {
    let body = ''
    res.on('data', (chunk) => { body += chunk })
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
  }).on('error', reject).end()
})

describe('home server', () => {
  it('serves the app with its policy as a real header, and nothing about HTTPS', async () => {
    const page = await get('/?x=1')
    expect(page.status).toBe(200)
    expect(page.body).toBe(PAGE)
    expect(page.headers['content-security-policy']).toBe("default-src 'self'; frame-ancestors 'none'")
    expect(page.headers['x-frame-options']).toBe('DENY')
    expect(page.headers['cache-control']).toBe('no-cache')
    expect(page.headers['strict-transport-security']).toBeUndefined()
    const script = await get('/assets/a-1.js', { headers: { 'accept-encoding': 'gzip' } })
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8')
    expect(script.headers['content-encoding']).toBe('gzip')
    expect(script.headers['cache-control']).toContain('immutable')
  })

  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/nothing'])('has nothing at %s', async (path) => {
    const res = await get(path)
    expect(res.status).toBe(404)
    expect(res.body).not.toContain('secret')
  })

  it('only reads', async () => {
    expect((await get('/', { method: 'POST' })).status).toBe(405)
    expect((await get('/', { method: 'HEAD' })).body).toBe('')
  })

  it('answers home addresses only', () => {
    for (const ip of ['192.168.0.7', '10.1.2.3', '172.18.0.1', '::ffff:192.168.0.7', '127.0.0.1', '::1', 'fd00::1', 'fe80::1']) expect(isHomeAddress(ip), ip).toBe(true)
    for (const ip of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '::ffff:8.8.8.8', '2001:db8::1', '', undefined]) expect(isHomeAddress(ip), ip).toBe(false)
  })
})
