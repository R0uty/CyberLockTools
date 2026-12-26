// Reads a scan file into notes ready to be stored: `{ kind, notes, summary, warning, leftOut }`.
import { parseBurp } from './burp.js'
import { parseNmap } from './nmap.js'

export const MAX_SCAN_BYTES = 100 * 1024 * 1024

const UNKNOWN = 'This is not an Nmap XML file (-oX) or a Burp issues report in XML.'

export function parseScan(text) {
  // Neither tool declares entities; a file that does could expand without end.
  // Only outside CDATA: a request in a Burp report may hold an XXE payload, which is just text.
  if (/<!ENTITY/i.test(text.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, ''))) throw new Error('This file declares XML entities, so Rootbook will not read it.')
  const doc = new DOMParser().parseFromString(text.replace(/^\ufeff/, ''), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error(/<nmaprun[\s>]/.test(text)
      ? 'This Nmap file is incomplete or damaged. Did the scan finish?'
      : /<issues[\s>]/.test(text) ? 'This Burp report is incomplete or damaged. Export it again, with requests and responses encoded as Base64.' : UNKNOWN)
  }
  const root = doc.documentElement
  if (root.tagName === 'nmaprun') return parseNmap(root)
  if (root.tagName === 'issues') return parseBurp(root)
  if (root.tagName === 'items') throw new Error('This file holds saved requests, not issues. In Burp, select the issues and choose “Report selected issues”, then XML.')
  throw new Error(UNKNOWN)
}

export async function readScan(file) {
  if (file.size > MAX_SCAN_BYTES) throw new Error('This file is too large to import (over 100 MB).')
  return parseScan(await file.text())
}
