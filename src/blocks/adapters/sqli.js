import { getAllCategories, getPayloadsByCategory } from '../../utils/sqlInjectionGenerator.js'
import { payloadBlocks } from './payloadList.js'

const KEYS = getAllCategories().map(({ key }) => key)

export default {
  slug: 'sqli',
  fields: [{ name: 'category', label: 'Category', kind: 'select', options: KEYS }],
  defaults: { category: KEYS[0] },
  run({ category }) {
    if (!KEYS.includes(category)) return { error: `Unknown category "${category}"` }
    return { output: payloadBlocks(getPayloadsByCategory(category), 'payload') }
  },
}
