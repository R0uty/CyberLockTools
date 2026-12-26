import { localIsoDate } from '../vault/engagement.js'
import { escapeText, fence, inlineCode } from './text.js'

const children = (el, tag) => [...(el?.children ?? [])].filter((child) => child.tagName === tag)
const child = (el, tag) => children(el, tag)[0]
const attr = (el, name) => el?.getAttribute(name) ?? ''
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const scripts = (el) => children(el, 'script').filter((s) => attr(s, 'output').trim())

function readHost(el) {
  const addresses = children(el, 'address')
  const ip = addresses.find((a) => attr(a, 'addrtype') !== 'mac') ?? addresses[0]
  const names = children(child(el, 'hostnames'), 'hostname').map((h) => attr(h, 'name')).filter(Boolean)
  const ports = children(child(el, 'ports'), 'port').map((p) => ({ el: p, state: attr(child(p, 'state'), 'state') }))
  return {
    up: attr(child(el, 'status'), 'state') !== 'down',
    address: attr(ip, 'addr') || 'Unknown host',
    mac: addresses.find((a) => attr(a, 'addrtype') === 'mac'),
    names: [...new Set(names)],
    os: attr(child(child(el, 'os'), 'osmatch'), 'name'),
    open: ports.filter((p) => p.state.startsWith('open')),
    scripts: scripts(child(el, 'hostscript')),
  }
}

function portRow({ el, state }) {
  const service = child(el, 'service')
  const name = [attr(service, 'tunnel') && `${attr(service, 'tunnel')}/`, attr(service, 'name')].join('')
  const version = [attr(service, 'product'), attr(service, 'version'), attr(service, 'extrainfo') && `(${attr(service, 'extrainfo')})`].filter(Boolean).join(' ')
  return `| ${escapeText(attr(el, 'portid'))}/${escapeText(attr(el, 'protocol'))} | ${escapeText(state)} | ${escapeText(name)} | ${escapeText(version)} |`
}

function hostSection(host) {
  const facts = [
    host.names.length > 0 && `- Names: ${host.names.map(escapeText).join(', ')}`,
    host.mac && `- MAC: ${escapeText(`${attr(host.mac, 'addr')} ${attr(host.mac, 'vendor')}`)}`,
    host.os && `- Likely system: ${escapeText(host.os)}`,
  ].filter(Boolean)
  const outputs = [
    ...host.open.flatMap(({ el }) => scripts(el).map((s) => [`Port ${attr(el, 'portid')}/${attr(el, 'protocol')}: ${attr(s, 'id')}`, s])),
    ...host.scripts.map((s) => [attr(s, 'id'), s]),
  ].map(([label, s]) => `${escapeText(label)}\n\n${fence(attr(s, 'output'))}`)
  return [
    `## ${escapeText(host.address)}`,
    facts.join('\n'),
    host.open.length > 0 && ['| Port | State | Service | Version |', '| --- | --- | --- | --- |', ...host.open.map(portRow)].join('\n'),
    ...outputs,
  ].filter(Boolean).join('\n\n')
}

/** One note for the whole scan. */
export function parseNmap(root) {
  const hosts = children(root, 'host').map(readHost).filter((host) => host.up)
  const shown = hosts.filter((host) => host.open.length > 0 || host.scripts.length > 0)
  const quiet = hosts.filter((host) => !shown.includes(host))
  const ports = hosts.reduce((sum, host) => sum + host.open.length, 0)
  const seconds = Number(attr(root, 'start'))
  const day = seconds > 0 ? localIsoDate(new Date(seconds * 1000)) : ''
  const finished = attr(child(child(root, 'runstats'), 'finished'), 'timestr')
  const body = [
    [
      attr(root, 'args') && `- Command: ${inlineCode(attr(root, 'args'))}`,
      attr(root, 'startstr') && `- Started: ${escapeText(attr(root, 'startstr'))}`,
      finished && `- Finished: ${escapeText(finished)}`,
      `- Result: ${plural(hosts.length, 'host')} up, ${plural(ports, 'open port')}`,
    ].filter(Boolean).join('\n'),
    ...shown.map(hostSection),
    quiet.length > 0 && `## Up, with no open ports found\n\n${quiet.map((h) => `- ${escapeText([h.address, h.names[0] && `(${h.names[0]})`].filter(Boolean).join(' '))}`).join('\n')}`,
  ].filter(Boolean).join('\n\n')
  return {
    kind: 'nmap',
    notes: [{ name: `Nmap scan ${day}`.trim(), body: `${body}\n` }],
    summary: `An Nmap scan: ${plural(hosts.length, 'host')} up, ${plural(ports, 'open port')}. It becomes one note.`,
  }
}
