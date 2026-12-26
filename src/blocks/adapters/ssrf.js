import { getAllCategories, getPayloadsByCategory } from '../../utils/ssrfGenerator.js'
import { fillCallbackHost } from '../../utils/payloadText.js'
import { payloadBlocks } from './payloadList.js'

const CATEGORIES = getAllCategories()

export default {
  slug: 'ssrf',
  fields: [
    { name: 'callbackHost', label: 'Your callback address', kind: 'text' },
    { name: 'category', label: 'Category', kind: 'select', options: CATEGORIES },
  ],
  defaults: { callbackHost: '', category: CATEGORIES[0] },
  run({ callbackHost, category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}"` }
    const entries = getPayloadsByCategory(category).flatMap(([, group]) => group.payloads)
    return { output: payloadBlocks(entries, 'code', (text) => fillCallbackHost(text, callbackHost)) }
  },
}
