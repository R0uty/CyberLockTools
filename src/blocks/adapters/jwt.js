import { decodeJWT, formatJSON } from '../../utils/jwtDecoder.js'

export default {
  slug: 'jwt',
  fields: [{ name: 'token', label: 'Token', kind: 'textarea' }],
  defaults: { token: '' },
  run({ token }) {
    if (!String(token).trim()) return { output: '' }
    try {
      const { header, payload } = decodeJWT(String(token))
      return { output: `Header\n${formatJSON(header)}\n\nPayload\n${formatJSON(payload)}` }
    } catch (err) {
      return { error: err.message }
    }
  },
}
