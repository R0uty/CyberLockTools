import { describeCron } from '../../utils/cronDescribe.js'

// cronstrue throws plain strings such as 'Error: minutes part must be >= 0 and <= 59'.
const reason = (err) => String(err?.message ?? err).replace(/^Error: /, '')

export default {
  slug: 'cron',
  fields: [{ name: 'expression', label: 'Raw Cron Expression', kind: 'text' }],
  defaults: { expression: '' },
  run({ expression }) {
    const text = String(expression)
    if (!text.trim()) return { output: '' }
    try {
      return { output: describeCron(text) }
    } catch (err) {
      return { error: `Invalid cron expression: ${reason(err)}` }
    }
  },
}
