import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadAdapter } from './adapters.js'

const PAYLOAD_SLUGS = ['xss', 'xxe', 'ssrf', 'sqli', 'nosqli', 'graphql', 'ssti', 'cmdi', 'hpp', 'ldapi', 'path-traversal', 'revshell']

// Every output a payload block can give: each choice of each select, the rest on its defaults.
async function outputsOf(slug) {
  const adapter = await loadAdapter(slug)
  const base = { ...adapter.defaults, ...(slug === 'revshell' ? { lhost: '10.0.0.5', lport: '4444' } : {}) }
  const outputs = []
  for (const field of adapter.fields.filter((f) => f.kind === 'select')) {
    for (const option of field.options) {
      const result = adapter.run({ ...base, [field.name]: option })
      expect(result.error, `${slug} ${option}`).toBeUndefined()
      outputs.push(result.output)
    }
  }
  return outputs
}

// Real addresses the app may name, and why. Anything else must be a placeholder such as
// {CALLBACK_HOST} or a name reserved for examples.
const REAL_HOSTS = {
  'management.azure.com': 'the resource name Azure needs in a token request',
  'schemas.xmlsoap.org': 'the SOAP namespace',
  'www.w3.org': 'the SVG and XInclude namespaces',
  'fonts.googleapis.com': 'CSP preset for a provider',
  'fonts.gstatic.com': 'CSP preset for a provider',
  'cdn.jsdelivr.net': 'CSP preset for a provider',
  'www.youtube.com': 'CSP preset for a provider',
  'yaml.org': 'the YAML tag namespace',
}
const HOST = /\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|co|app|cloud|site|xyz|info|biz|me|ru|uk|de|us|ly|gg|ai|tv|tk|ninja|live|online|zone|network|pro)\b/gi
// Look like addresses but are names of software.
const NOT_HOSTS = ['asp.net', 'system.net']
const RESERVED = /(^|\.)example\.(com|org|net)$/i

// Addresses that stay on the machine or network, or are reserved for documentation.
const LOCAL_IP = /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|192\.0\.2|198\.51\.100|203\.0\.113|255)\./
const OCTAL = /^0\d/
// An SNMP object number, written like an address.
const NOT_IPS = ['1.3.6.1']

function strangers(text) {
  const ips = (text.match(/(?<![\d.])(?:\d{1,4}\.){3}\d{1,4}(?!\d)/g) ?? []).filter((ip) => !LOCAL_IP.test(ip) && !OCTAL.test(ip) && !NOT_IPS.includes(ip))
  return [...ips, ...new Set(text.match(HOST) ?? [])].filter((host) => !RESERVED.test(host) && !NOT_HOSTS.includes(host.toLowerCase()) && !Object.hasOwn(REAL_HOSTS, host.toLowerCase()))
}

function sources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.jsx?$/.test(name) && !/\.test\.jsx?$/.test(name) ? [path] : []
  })
}

// What must never be offered without a warning, wherever it appears.
const DESTRUCTIVE = /FLUSH(%20)?(ALL|DB)|\b(DROP\s+(TABLE|DATABASE|PROCEDURE)|DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|TRUNCATE\s|CREATE\s+USER|rm\s+-rf|state\s+off|SLEEP\(|WAITFOR\s+DELAY|RECEIVE_MESSAGE)|\$(set|unset|inc|rename)"|\b(create|update|delete)(User|Post)\(|\/dev\/tcp\/|\/etc\/shadow|\/config\/SAM|\\config\\SAM|id_rsa|system\(|popen\(|shell_exec|getRuntime\(\)|expect:\/\/|security-credentials/i

describe('payload safety', () => {
  it.each(PAYLOAD_SLUGS)('%s names no address that belongs to someone else', async (slug) => {
    for (const output of await outputsOf(slug)) expect(strangers(output)).toEqual([])
  })

  it('no source file names one either', () => {
    const found = {}
    for (const file of sources(join(import.meta.dirname, '..'))) {
      // payloadText.js names the old default in order to ignore it.
      if (file.endsWith('payloadText.js')) continue
      const hosts = strangers(readFileSync(file, 'utf8'))
      if (hosts.length) found[file] = hosts
    }
    expect(found).toEqual({})
  })

  it.each(PAYLOAD_SLUGS)('%s warns above every destructive payload', async (slug) => {
    for (const output of await outputsOf(slug)) {
      // The listener part of a reverse shell runs on the tester's own machine.
      const text = output.split('\n\nListener\n')[0]
      const match = DESTRUCTIVE.exec(text)
      if (!match) continue
      for (const block of text.split('\n\n')) {
        if (DESTRUCTIVE.test(block)) expect(block).toMatch(/^WARNING: \S/m)
      }
    }
  })

  it('finds the kinds of payload it is meant to find', () => {
    for (const bad of ["'; DROP TABLE users;--", 'rm -rf /', 'gopher://x/_FLUSHALL', '{"$unset": {}}', "' AND SLEEP(5)-- -"]) expect(bad).toMatch(DESTRUCTIVE)
    expect(strangers('http://attacker.com/ http://a.example.com/ {CALLBACK_HOST}')).toEqual(['attacker.com'])
    expect(strangers('http://localtest.me/ http://8.8.8.8/ http://127.0.0.1/ http://203.0.113.5/')).toEqual(['8.8.8.8', 'localtest.me'])
  })
})

describe('notes saved by earlier versions', () => {
  it.each([
    ['ssrf', { callbackHost: 'attacker.com', category: 'DNS / OOB' }],
    ['xxe', { targetFile: '/etc/passwd', attackerHost: 'attacker.com', category: 'Blind Exploitation' }],
    ['cmdi', { category: 'OOB' }],
    ['hpp', { category: 'HEADER_INJECTION' }],
    ['xss', { category: 'Stored XSS' }],
  ])('%s runs again and points nowhere until an address is set', async (slug, saved) => {
    const adapter = await loadAdapter(slug)
    const { output } = adapter.run({ ...adapter.defaults, ...saved })
    expect(output).toContain('{CALLBACK_HOST}')
    expect(output).not.toContain('attacker.com')
  })

  // A saved value that stops being accepted would empty the block's output on the next run.
  it.each([
    ['xss', 'category', ['Attribute Injection', 'Bypass Techniques', 'Context-Specific', 'DOM-based XSS', 'Event Handlers', 'Protocol Handlers', 'Reflected XSS', 'Stored XSS', 'SVG Vectors']],
    ['xxe', 'category', ['Advanced', 'Blind Exploitation', 'Bypass Techniques', 'Code Execution', 'Information Disclosure', 'SSRF', 'Web Services']],
    ['ssrf', 'category', ['Cloud Metadata', 'Internal Services', 'File Read', 'IP Bypasses', 'Protocols', 'DNS / OOB']],
    ['cmdi', 'category', ['BASIC', 'BLIND', 'FILTER_BYPASS', 'WINDOWS', 'LINUX', 'DATA_EXFILTRATION', 'OOB']],
    ['sqli', 'category', ['UNION_BASED', 'BOOLEAN_BLIND', 'TIME_BASED_BLIND', 'ERROR_BASED', 'STACKED_QUERIES', 'NOSQL', 'SECOND_ORDER', 'WAF_BYPASS']],
    ['hpp', 'category', ['GET_POLLUTION', 'POST_POLLUTION', 'COOKIE_POLLUTION', 'HEADER_INJECTION', 'PARSING_CONFUSION', 'WAF_BYPASS', 'CACHE_POISONING', 'FILTER_EVASION']],
    ['graphql', 'category', ['INTROSPECTION', 'FIELD_ENUMERATION', 'MUTATION_ABUSE', 'BATCHING_ATTACKS', 'FRAGMENT_EXPLOITATION', 'DIRECTIVE_INJECTION', 'DOS_ATTACKS', 'AUTH_BYPASS']],
    ['revshell', 'payload', ['Bash TCP (simple)', 'Bash with exec', 'Bash with heredoc', 'Python socket', 'Python 3', 'PHP exec', 'PHP system', 'PHP socket', 'Perl socket', 'Ruby socket', 'Netcat with /bin/sh', 'Netcat with bash', 'Netcat mkfifo (Linux)', 'nc with pipe', 'Java Runtime.exec', 'PowerShell socket', 'cURL download and execute', 'wget download and execute']],
    ['revshell', 'listener', ['netcat', 'ncat', 'socat', 'bash']],
  ])('%s still accepts every saved %s', async (slug, field, values) => {
    const adapter = await loadAdapter(slug)
    for (const value of values) {
      const result = adapter.run({ ...adapter.defaults, lhost: '10.0.0.5', lport: '4444', [field]: value })
      expect(result.output, value).toBeTruthy()
    }
  })
})
