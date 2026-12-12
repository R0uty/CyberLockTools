import { analyzeCorsResponse, toCorsAnalysisJson } from '../../utils/corsAnalyzer.js'

const asText = (out) => (typeof out === 'string' ? out : JSON.stringify(out, null, 2))

export default {
  slug: 'cors',
  fields: [
    { name: 'rawHeaders', label: 'Response Headers', kind: 'textarea' },
    { name: 'requestOrigin', label: 'Test Origin', kind: 'text' },
    { name: 'requestMethod', label: 'Requested Method', kind: 'text' },
    { name: 'requestHeaders', label: 'Requested Headers', kind: 'text' },
    {
      name: 'credentialsRequested',
      label: 'Credentials requested (cookies / Authorization / TLS client certs)',
      kind: 'checkbox',
    },
  ],
  defaults: {
    rawHeaders: '',
    requestOrigin: 'https://evil.example',
    requestMethod: 'GET',
    requestHeaders: '',
    credentialsRequested: true,
  },
  run({ rawHeaders, requestOrigin, requestMethod, requestHeaders, credentialsRequested }) {
    const raw = String(rawHeaders ?? '')
    if (!raw.trim()) return { output: '' }
    try {
      const result = analyzeCorsResponse({
        rawHeaders: raw,
        requestOrigin: String(requestOrigin ?? ''),
        credentialsRequested: Boolean(credentialsRequested),
        requestMethod: String(requestMethod ?? ''),
        requestHeaders: String(requestHeaders ?? ''),
      })
      return { output: asText(toCorsAnalysisJson(result)) }
    } catch (err) {
      return { error: err?.message ?? 'Unable to analyze headers.' }
    }
  },
}
