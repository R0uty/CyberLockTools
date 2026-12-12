import { getAllCategories, getPayloadsByCategory } from '../../utils/xssGenerator.js'
import { payloadBlocks } from './payloadList.js'

const CATEGORIES = getAllCategories()

export default {
  slug: 'xss',
  fields: [{ name: 'category', label: 'Attack Type', kind: 'select', options: CATEGORIES }],
  defaults: { category: 'Stored XSS' },
  run({ category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}"` }
    const variants = getPayloadsByCategory(category).flatMap(([, entry]) => entry.payloads)
    return { output: payloadBlocks(variants, 'code') }
  },
}
