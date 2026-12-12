import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadAdapter } from '../adapters.js'
import { isValidUUID } from '../../utils/uuidGenerator.js'

const SLUGS = ['uuid', 'password', 'qr', 'cron', 'regex', 'diff', 'subnet']
const A = {}
const run = (slug, input) => A[slug].run({ ...A[slug].defaults, ...input })

beforeAll(async () => {
  for (const slug of SLUGS) A[slug] = await loadAdapter(slug)
})

describe('uuid', () => {
  it('generates one v4 UUID by default', () => {
    const { output } = run('uuid', {})
    expect(output.split('\n')).toHaveLength(1)
    expect(isValidUUID(output)).toBe(true)
  })
  it('generates count UUIDs, one per line, fresh on each run', () => {
    const first = run('uuid', { count: 5 }).output.split('\n')
    expect(first).toHaveLength(5)
    for (const id of first) expect(isValidUUID(id)).toBe(true)
    expect(run('uuid', { count: 5 }).output).not.toBe(first.join('\n'))
  })
  it('wraps v4 UUIDs in braces', () => {
    const lines = run('uuid', { format: 'v4-braces', count: 3 }).output.split('\n')
    expect(lines).toHaveLength(3)
    for (const line of lines) {
      expect(line).toMatch(/^\{.*\}$/)
      expect(isValidUUID(line.slice(1, -1))).toBe(true)
    }
  })
  it('generates v1 UUIDs', () => {
    const lines = run('uuid', { format: 'v1', count: 2 }).output.split('\n')
    expect(lines).toHaveLength(2)
    for (const line of lines) expect(isValidUUID(line)).toBe(true)
  })
  it('rejects a count outside 1..100', () => {
    expect(run('uuid', { count: 0 }).error).toBe('Count must be between 1 and 100')
    expect(run('uuid', { count: 101 }).error).toBe('Count must be between 1 and 100')
  })
  it('fields follow the page', () => {
    expect(A.uuid.fields.find((f) => f.name === 'format').options).toEqual(['v4', 'v1', 'v4-braces'])
    expect(A.uuid.fields.find((f) => f.name === 'count')).toMatchObject({ kind: 'number', min: 1, max: 100 })
    expect(A.uuid.defaults).toEqual({ format: 'v4', count: 1 })
  })
})

describe('password', () => {
  it('generates one 16-character password with a strength line by default', () => {
    const lines = run('password', {}).output.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toHaveLength(16)
    expect(lines[1]).toMatch(/^Strength: (Weak|Fair|Strong|Very Strong)$/)
  })
  it('generates count passwords without a strength line', () => {
    const lines = run('password', { count: 4, length: 8 }).output.split('\n')
    expect(lines).toHaveLength(4)
    for (const line of lines) expect(line).toHaveLength(8)
    expect(lines.some((l) => l.startsWith('Strength:'))).toBe(false)
  })
  it('honours the character classes', () => {
    const [pwd] = run('password', {
      length: 64, includeUppercase: false, includeLowercase: false, includeSymbols: false,
    }).output.split('\n')
    expect(pwd).toMatch(/^[0-9]{64}$/)
    const [noAmbiguous] = run('password', {
      length: 128, includeUppercase: false, includeLowercase: false, includeSymbols: false, excludeAmbiguous: true,
    }).output.split('\n')
    expect(noAmbiguous).toMatch(/^[2-9]{128}$/)
  })
  it('errors when no character class is selected', () => {
    expect(run('password', {
      includeUppercase: false, includeLowercase: false, includeNumbers: false, includeSymbols: false,
    })).toEqual({ error: 'At least one character type must be selected' })
  })
  it('rejects out-of-range length and count', () => {
    expect(run('password', { length: 3 }).error).toBe('Length must be between 4 and 128')
    expect(run('password', { length: 129 }).error).toBe('Length must be between 4 and 128')
    expect(run('password', { count: 51 }).error).toBe('Count must be between 1 and 50')
  })
  it('fields follow the page', () => {
    expect(A.password.fields.find((f) => f.name === 'length')).toMatchObject({ kind: 'number', min: 4, max: 128 })
    expect(A.password.fields.find((f) => f.name === 'count')).toMatchObject({ kind: 'number', min: 1, max: 50 })
    expect(A.password.defaults).toEqual({
      length: 16, includeUppercase: true, includeLowercase: true, includeNumbers: true,
      includeSymbols: true, excludeAmbiguous: false, count: 1,
    })
  })
})

describe('qr', () => {
  it('outputs the encoded text unchanged', () => {
    expect(run('qr', { text: 'WIFI:T:WPA;S:NetworkName;P:Password;;' })).toEqual({
      output: 'WIFI:T:WPA;S:NetworkName;P:Password;;',
    })
  })
  it('blank gives empty output', () => {
    expect(run('qr', { text: '  \n' })).toEqual({ output: '' })
  })
  it('has a preview and the page options', () => {
    expect(A.qr.Preview).toBeTruthy()
    expect(A.qr.fields.find((f) => f.name === 'level').options).toEqual(['L', 'M', 'Q', 'H'])
    expect(A.qr.fields.find((f) => f.name === 'size')).toMatchObject({ kind: 'number', min: 100, max: 500 })
    expect(A.qr.defaults).toEqual({ text: '', size: 200, level: 'H' })
  })
})

describe('cron', () => {
  it('describes an expression', () => {
    expect(run('cron', { expression: '0 3 * * *' })).toEqual({ output: 'At 03:00 AM' })
  })
  it('blank gives empty output', () => {
    expect(run('cron', { expression: ' ' })).toEqual({ output: '' })
  })
  it('invalid expression gives an error', () => {
    expect(run('cron', { expression: '99 * * * *' })).toEqual({
      error: 'Invalid cron expression: minutes part must be >= 0 and <= 59',
    })
    expect(run('cron', { expression: 'a b' }).error).toBe(
      'Invalid cron expression: Expression has only 2 parts. At least 5 parts are required.',
    )
  })
})

describe('regex', () => {
  const added = []
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    for (const key of added.splice(0)) delete URL[key]
  })

  it('lists matches by string offset and the replaced text', async () => {
    expect(await run('regex', { pattern: '\\d+', testString: 'a1 b22 c333', replacement: '#' })).toEqual({
      output: 'Matches\n1: 1\n4: 22\n8: 333\n\nReplaced\na# b# c#',
    })
  })
  it('omits Replaced when replacement is empty, and honours flags', async () => {
    expect(await run('regex', { pattern: 'ab', testString: 'AB ab', g: false, i: true })).toEqual({
      output: 'Matches\n0: AB',
    })
  })
  it('says when nothing matches', async () => {
    expect(await run('regex', { pattern: 'z', testString: 'abc' })).toEqual({ output: 'Matches\nNo matches' })
  })
  it('notes when the match limit is reached', async () => {
    const { output } = await run('regex', { pattern: 'a', testString: 'a'.repeat(2500) })
    const lines = output.split('\n')
    expect(lines.filter((l) => /^\d+: a$/.test(l))).toHaveLength(2000)
    expect(lines.at(-1)).toBe('Match limit reached')
  })
  it('blank pattern or test string gives empty output', async () => {
    expect(await run('regex', { pattern: '', testString: 'abc' })).toEqual({ output: '' })
    expect(await run('regex', { pattern: 'a', testString: ' \n' })).toEqual({ output: '' })
  })
  it('an invalid pattern gives the engine error', async () => {
    expect((await run('regex', { pattern: '(', testString: 'abc' })).error).toMatch(/Invalid regular expression/)
  })
  it('stops a pattern whose worker never answers', async () => {
    vi.useFakeTimers()
    const terminate = vi.fn()
    vi.stubGlobal('Worker', class {
      postMessage() {}
      terminate() { terminate() }
    })
    for (const key of ['createObjectURL', 'revokeObjectURL']) {
      if (!URL[key]) {
        URL[key] = () => {}
        added.push(key)
      }
    }
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:stub')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

    const pending = run('regex', { pattern: '(a+)+$', testString: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa!' })
    await vi.advanceTimersByTimeAsync(450)
    expect(await pending).toEqual({ error: 'Regex timed out after 450ms. Simplify the pattern or input.' })
    expect(terminate).toHaveBeenCalled()
  })
})

describe('diff', () => {
  it('prints stats then prefixed rows', () => {
    expect(run('diff', { left: 'a\nb', right: 'a\nc' })).toEqual({ output: '+1 -1\n  a\n- b\n+ c' })
  })
  it('identical sides give unchanged rows', () => {
    expect(run('diff', { left: 'x\ny', right: 'x\ny' })).toEqual({ output: '+0 -0\n  x\n  y' })
  })
  it('normalises JSON in json mode', () => {
    expect(run('diff', { left: '{"a":1}', right: '{"a":2}', mode: 'json' })).toEqual({
      output: '+1 -1\n  {\n-   "a": 1\n+   "a": 2\n  }',
    })
  })
  it('blank sides give empty output', () => {
    expect(run('diff', { left: ' ', right: '\n' })).toEqual({ output: '' })
  })
  it('invalid JSON gives an error', () => {
    expect(run('diff', { left: '{', right: '{}', mode: 'json' }).error).toMatch(/^Unable to compare JSON: /)
  })
})

describe('subnet', () => {
  it('lists every field of the calculation', () => {
    expect(run('subnet', { cidr: ' 192.168.1.10/24 ' })).toEqual({
      output: [
        'Input IP: 192.168.1.10',
        'Prefix Length: /24',
        'Network Address: 192.168.1.0',
        'Broadcast Address: 192.168.1.255',
        'Subnet Mask: 255.255.255.0',
        'Wildcard Mask: 0.0.0.255',
        'First Usable Host: 192.168.1.1',
        'Last Usable Host: 192.168.1.254',
        'Total Addresses: 256',
        'Usable Hosts: 254',
        'IP Class: C',
        'Private Range: Yes (RFC 1918 / Loopback)',
        'Binary Mask: 11111111.11111111.11111111.00000000',
        'Binary IP: 11000000.10101000.00000001.00001010',
      ].join('\n'),
    })
  })
  it('blank gives empty output', () => {
    expect(run('subnet', { cidr: '  ' })).toEqual({ output: '' })
  })
  it('invalid CIDR gives the calculator error', () => {
    expect(run('subnet', { cidr: '10.0.0.0/33' })).toEqual({ error: 'Prefix length must be between 0 and 32.' })
  })
})
