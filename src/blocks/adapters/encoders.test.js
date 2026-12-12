import { beforeAll, describe, expect, it } from 'vitest'
import { loadAdapter } from '../adapters.js'

const SLUGS = ['rot', 'html-entities', 'hash', 'jwt-encode', 'number-base', 'color', 'dsl']
const A = {}
const run = (slug, input) => A[slug].run({ ...A[slug].defaults, ...input })

beforeAll(async () => {
  for (const slug of SLUGS) A[slug] = await loadAdapter(slug)
})

describe('rot', () => {
  it('encodes with the default ROT13 shift', () => {
    expect(run('rot', { input: 'Hello, World!' })).toEqual({ output: 'Uryyb, Jbeyq!' })
  })
  it('decodes and honours the shift', () => {
    expect(run('rot', { input: 'Khoor', shift: 3, mode: 'decode' })).toEqual({ output: 'Hello' })
  })
  it('ROT47 ignores shift and mode', () => {
    expect(run('rot', { input: 'Hello', cipher: 'rot47', shift: 3, mode: 'decode' })).toEqual({ output: 'w6==@' })
  })
  it('gives empty output for blank input', () => {
    expect(run('rot', { input: '  ' })).toEqual({ output: '' })
  })
  it('shift field is a bounded number defaulting to 13', () => {
    const f = A.rot.fields.find((x) => x.name === 'shift')
    expect(f).toMatchObject({ kind: 'number', min: 1, max: 25 })
    expect(A.rot.defaults.shift).toBe(13)
  })
})

describe('html-entities', () => {
  it('encodes standard, encodes all and decodes', () => {
    expect(run('html-entities', { input: '<b> & "', mode: 'encode' })).toEqual({ output: '&lt;b&gt; &amp; &quot;' })
    expect(run('html-entities', { input: 'héllo', mode: 'encode-all' })).toEqual({ output: 'h&#233;llo' })
    expect(run('html-entities', { input: '&lt;b&gt; &#xE9;', mode: 'decode' })).toEqual({ output: '<b> é' })
  })
  it('gives empty output for blank input', () => {
    expect(run('html-entities', { input: '' })).toEqual({ output: '' })
  })
})

describe('hash', () => {
  it('SHA-256 of abc', () => {
    expect(run('hash', { input: 'abc' })).toEqual({
      output: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    })
  })
  it('MD5 of abc', () => {
    expect(run('hash', { input: 'abc', algorithm: 'MD5' })).toEqual({ output: '900150983cd24fb0d6963f7d28e17f72' })
  })
  it('gives empty output for blank input and has no secret field', () => {
    expect(run('hash', { input: ' ' })).toEqual({ output: '' })
    expect(A.hash.fields.some((f) => f.secret)).toBe(false)
  })
})

describe('jwt-encode', () => {
  const TOKEN =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhbGljZSJ9.QKGHeLSXiUT_JTiuHCMYaW_MB16h5tePX8aJbe8BEQA'
  it('signs a token', () => {
    expect(run('jwt-encode', { payload: '{"sub":"alice"}', secret: 'secret-123' })).toEqual({ output: TOKEN })
  })
  it('a blank secret gives empty output', () => {
    expect(run('jwt-encode', { payload: '{"sub":"alice"}', secret: '  ' })).toEqual({ output: '' })
  })
  it('invalid JSON gives an error', () => {
    expect(run('jwt-encode', { payload: '{nope', secret: 'secret-123' }).error).toBe('Invalid payload JSON')
    expect(run('jwt-encode', { header: '{nope', secret: 'secret-123' }).error).toBe('Invalid header JSON')
  })
  it('a non-object payload gives an error', () => {
    expect(run('jwt-encode', { payload: '"text"', secret: 'secret-123' }).error).toBeTruthy()
  })
  it('secret field is marked secret', () => {
    expect(A['jwt-encode'].fields.find((f) => f.name === 'secret').secret).toBe(true)
  })
})

describe('number-base', () => {
  it('lists every base in label order', () => {
    expect(run('number-base', { value: '10' })).toEqual({
      output: 'Binary (Base 2): 1010\nOctal (Base 8): 12\nDecimal (Base 10): 10\nHexadecimal (Base 16): A',
    })
  })
  it('converts from another base', () => {
    expect(run('number-base', { value: 'ff', from: 'Hexadecimal (Base 16)' }).output).toContain('Decimal (Base 10): 255')
  })
  it('blank gives empty and bad characters an error', () => {
    expect(run('number-base', { value: '' })).toEqual({ output: '' })
    expect(run('number-base', { value: '12', from: 'Binary (Base 2)' })).toEqual({
      error: 'Invalid characters for base 2 input.',
    })
  })
})

describe('color', () => {
  const RED = 'HEX: #FF0000\nRGB: rgb(255, 0, 0)\nHSL: hsl(0, 100%, 50%)\nHSV: hsv(0, 100%, 100%)'
  it('converts hex, rgb and hsl input', () => {
    expect(run('color', { color: '#ff0000' })).toEqual({ output: RED })
    expect(run('color', { color: 'ff0000' })).toEqual({ output: RED })
    expect(run('color', { color: 'rgb(255, 0, 0)' })).toEqual({ output: RED })
    expect(run('color', { color: 'hsl(0, 100%, 50%)' })).toEqual({ output: RED })
  })
  it('blank is empty and garbage is an error', () => {
    expect(run('color', { color: ' ' })).toEqual({ output: '' })
    expect(run('color', { color: 'banana' }).error).toBeTruthy()
  })
})

describe('dsl', () => {
  it('converts text to DSL', () => {
    expect(run('dsl', { input: 'scan target 192.168.1.1' })).toEqual({ output: 'SCAN {\n  target: "192.168.1.1"\n}' })
  })
  it('blank is empty and an unknown command is an error', () => {
    expect(run('dsl', { input: '\n ' })).toEqual({ output: '' })
    expect(run('dsl', { input: 'make coffee' }).error).toBeTruthy()
  })
})
