import { getAllCategories, getPayloadsByCategory } from '../../utils/ssrfGenerator.js'
import { payloadBlocks } from './payloadList.js'

const CATEGORIES = getAllCategories()

export default {
  slug: 'ssrf',
  fields: [
    { name: 'callbackHost', label: 'OOB Callback Host (for DNS/OOB payloads)', kind: 'text' },
    { name: 'category', label: 'Category', kind: 'select', options: CATEGORIES },
  ],
  defaults: { callbackHost: 'attacker.com', category: CATEGORIES[0] },
  run({ callbackHost, category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}"` }
    // Same substitution as the page; a blank host leaves {CALLBACK_HOST} unfilled.
    const host = String(callbackHost ?? '').trim()
    const fill = (text) => (host ? text.replace(/\{CALLBACK_HOST\}/g, () => host) : text)
    const entries = getPayloadsByCategory(category).flatMap(([, group]) => group.payloads)
    return { output: payloadBlocks(entries, 'code', fill) }
  },
}
