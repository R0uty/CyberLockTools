import { createJWT } from '../../utils/jwtEncoder.js'

export default {
  slug: 'jwt-encode',
  fields: [
    { name: 'header', label: 'Header (JSON)', kind: 'textarea' },
    { name: 'payload', label: 'Payload (JSON)', kind: 'textarea' },
    { name: 'algorithm', label: 'Algorithm', kind: 'select', options: ['HS256', 'HS512'] },
    { name: 'secret', label: 'Secret', kind: 'text', secret: true },
  ],
  defaults: { header: '{"alg":"HS256","typ":"JWT"}', payload: '{}', algorithm: 'HS256', secret: '' },
  run({ header, payload, algorithm, secret }) {
    const key = String(secret)
    if (!key.trim()) return { output: '' }
    let parsedHeader
    let parsedPayload
    try {
      parsedHeader = JSON.parse(String(header).trim() || '{}')
    } catch {
      return { error: 'Invalid header JSON' }
    }
    try {
      parsedPayload = JSON.parse(String(payload).trim() || '{}')
    } catch {
      return { error: 'Invalid payload JSON' }
    }
    const result = createJWT(parsedHeader, parsedPayload, key, algorithm)
    return result.success ? { output: result.token } : { error: result.error }
  },
}
