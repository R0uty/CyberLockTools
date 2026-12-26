import { getAllCategories, getPayloadsByCategory } from '../../utils/httpParameterPollutionGenerator.js'
import { fillCallbackHost } from '../../utils/payloadText.js'
import { payloadBlocks } from './payloadList.js'

const KEYS = getAllCategories().map(({ key }) => key)

export default {
  slug: 'hpp',
  fields: [
    { name: 'callbackHost', label: 'Your callback address', kind: 'text' },
    { name: 'category', label: 'Attack Category', kind: 'select', options: KEYS },
  ],
  defaults: { callbackHost: '', category: KEYS[0] },
  run({ callbackHost, category }) {
    if (!KEYS.includes(category)) return { error: `Unknown category "${category}"` }
    return { output: payloadBlocks(getPayloadsByCategory(category), 'payload', (text) => fillCallbackHost(text, callbackHost)) }
  },
}
