// Permanent slugs for the catalog tools. Notes store these in `tool:<slug>`
// blocks, so a slug is never renamed or reused once shipped.
const SLUG_BY_TITLE = {
  ROT: 'rot',
  Base64: 'base64',
  'URL Encoder': 'url',
  'HTML Encoder': 'html-entities',
  'Hash Generator': 'hash',
  'JWT Debugger': 'jwt',
  'JWT Encoder': 'jwt-encode',
  'JSON Formatter': 'json',
  'YAML Formatter': 'yaml',
  'Markdown Preview': 'markdown',
  'XML Formatter': 'xml',
  'SQL Formatter': 'sql-format',
  'CSV Formatter': 'csv',
  'Color Converter': 'color',
  'CSS Beautifier': 'css',
  'Number Base Converter': 'number-base',
  'UUID Generator': 'uuid',
  'Password Generator': 'password',
  'QR Code Generator': 'qr',
  'Cron Parser': 'cron',
  'Regex Tester': 'regex',
  'Text / JSON Diff Viewer': 'diff',
  'HTTP Headers Parser': 'http-headers',
  'Timestamp Converter': 'timestamp',
  'CSP Generator & Analyzer': 'csp',
  'CORS Analyzer': 'cors',
  'Reverse Shell Generator': 'revshell',
  'XXE Generator': 'xxe',
  'XSS Generator': 'xss',
  'SQL Injection Generator': 'sqli',
  'NoSQL Injection Generator': 'nosqli',
  'GraphQL Injection Generator': 'graphql',
  'SSTI Generator & Analyzer': 'ssti',
  'HTTP Parameter Pollution Generator': 'hpp',
  'SSRF Generator': 'ssrf',
  'Command Injection Generator': 'cmdi',
  'LDAP Injection Generator': 'ldapi',
  'Path Traversal Generator': 'path-traversal',
  'IP Subnet Calculator': 'subnet',
  'Text to DSL': 'dsl',
}

export const TOOL_SLUGS = Object.freeze(SLUG_BY_TITLE)

const TITLE_BY_SLUG = Object.freeze(
  Object.fromEntries(Object.entries(SLUG_BY_TITLE).map(([title, slug]) => [slug, title]))
)

export function slugForTitle(title) {
  return Object.hasOwn(SLUG_BY_TITLE, title) ? SLUG_BY_TITLE[title] : null
}

export function titleForSlug(slug) {
  return Object.hasOwn(TITLE_BY_SLUG, slug) ? TITLE_BY_SLUG[slug] : null
}
