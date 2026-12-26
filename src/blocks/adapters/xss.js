import { getAllCategories, getPayloadsByCategory } from '../../utils/xssGenerator.js'
import { fillCallbackHost } from '../../utils/payloadText.js'
import { payloadBlocks } from './payloadList.js'

const CATEGORIES = getAllCategories()

export default {
  slug: 'xss',
  fields: [
    { name: 'callbackHost', label: 'Your callback address', kind: 'text' },
    { name: 'category', label: 'Attack Type', kind: 'select', options: CATEGORIES },
  ],
  defaults: { callbackHost: '', category: 'Stored XSS' },
  run({ callbackHost, category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}"` }
    const variants = getPayloadsByCategory(category).flatMap(([, entry]) => entry.payloads)
    return { output: payloadBlocks(variants, 'code', (text) => fillCallbackHost(text, callbackHost)) }
  },
}
