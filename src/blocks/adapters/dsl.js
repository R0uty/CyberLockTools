import { convertTextToDSL } from '../../utils/textToDSL.js'

export default {
  slug: 'dsl',
  fields: [{ name: 'input', label: 'Input Text', kind: 'textarea' }],
  defaults: { input: '' },
  run({ input }) {
    const text = String(input)
    if (!text.trim()) return { output: '' }
    try {
      return { output: convertTextToDSL(text) }
    } catch (err) {
      return { error: err.message }
    }
  },
}
