import { fillXxePayload, getAllCategories, getPayloadsByCategory } from '../../utils/xxeGenerator.js'
import { payloadBlocks } from './payloadList.js'

const CATEGORIES = getAllCategories()

export default {
  slug: 'xxe',
  fields: [
    { name: 'targetFile', label: 'Target File / Path', kind: 'text' },
    { name: 'attackerHost', label: 'Your callback address', kind: 'text' },
    { name: 'category', label: 'Attack Type', kind: 'select', options: CATEGORIES },
  ],
  defaults: { targetFile: '/etc/passwd', attackerHost: '', category: 'Information Disclosure' },
  run({ targetFile, attackerHost, category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}"` }
    const variants = getPayloadsByCategory(category).flatMap(([, entry]) => entry.payloads)
    return { output: payloadBlocks(variants, 'code', (text) => fillXxePayload(text, { targetFile, callbackHost: attackerHost })) }
  },
}
