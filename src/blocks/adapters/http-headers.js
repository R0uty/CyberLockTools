import { parseHttpHeaders, toHeadersJson } from '../../utils/httpHeadersParser.js'

const asText = (out) => (typeof out === 'string' ? out : JSON.stringify(out, null, 2))

export default {
  slug: 'http-headers',
  fields: [{ name: 'text', label: 'HTTP Headers Input', kind: 'textarea' }],
  defaults: { text: '' },
  run({ text }) {
    const raw = String(text ?? '')
    if (!raw.trim()) return { output: '' }
    try {
      return { output: asText(toHeadersJson(parseHttpHeaders(raw))) }
    } catch (err) {
      return { error: err?.message ?? 'Unable to parse headers.' }
    }
  },
}
