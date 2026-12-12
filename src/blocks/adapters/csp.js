import { analyzeCspPolicy, parseCspPolicy } from '../../utils/cspGenerator.js'

export default {
  slug: 'csp',
  fields: [{ name: 'text', label: 'Paste Existing CSP', kind: 'textarea' }],
  defaults: { text: '' },
  run({ text }) {
    const policy = String(text ?? '')
    if (!policy.trim()) return { output: '' }
    try {
      const { directives, flags } = parseCspPolicy(policy)
      const directiveLines = [
        ...Object.entries(directives).map(([name, sources]) => `${name} ${sources}`),
        ...flags,
      ]
      const { warnings, positives } = analyzeCspPolicy(policy)
      const findingLines = [
        ...warnings.map((message) => `warning: ${message}`),
        ...positives.map((message) => `good: ${message}`),
      ]
      return {
        output: [
          ['Directives', ...(directiveLines.length ? directiveLines : ['None'])].join('\n'),
          ['Findings', ...(findingLines.length ? findingLines : ['None'])].join('\n'),
        ].join('\n\n'),
      }
    } catch (err) {
      return { error: err?.message ?? 'Unable to analyze policy.' }
    }
  },
}
