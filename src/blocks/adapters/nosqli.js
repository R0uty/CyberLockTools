import {
  BACKEND_INFO,
  fillPayloadTemplate,
  getAllCategories,
  getPayloadsByCategory,
} from '../../utils/nosqlInjectionGenerator.js'
import { payloadBlocks } from './payloadList.js'

const KEYS = getAllCategories().map(({ key }) => key)
// Same order as the tool page: Generic last.
const BACKENDS = Object.keys(BACKEND_INFO).filter((key) => key !== 'Generic').concat('Generic')

// Page field → template placeholder. A blank field leaves its placeholder unfilled.
const PLACEHOLDERS = {
  userField: 'USER_FIELD',
  passField: 'PASS_FIELD',
  filterField: 'FILTER_FIELD',
  value: 'VALUE',
  collection: 'COLLECTION',
  regexPrefix: 'REGEX_PREFIX',
}

export default {
  slug: 'nosqli',
  fields: [
    { name: 'category', label: 'Category', kind: 'select', options: KEYS },
    { name: 'backend', label: 'Backend', kind: 'select', options: BACKENDS },
    { name: 'userField', label: 'User field', kind: 'text' },
    { name: 'passField', label: 'Password field', kind: 'text' },
    { name: 'filterField', label: 'Filter field', kind: 'text' },
    { name: 'value', label: 'Sample value', kind: 'text' },
    { name: 'collection', label: 'Collection / index', kind: 'text' },
    { name: 'regexPrefix', label: 'Regex prefix', kind: 'text' },
  ],
  defaults: {
    category: KEYS[0],
    backend: 'MongoDB',
    userField: 'username',
    passField: 'password',
    filterField: 'email',
    value: 'admin',
    collection: 'users',
    regexPrefix: 'adm',
  },
  run(input) {
    if (!KEYS.includes(input.category)) return { error: `Unknown category "${input.category}"` }
    if (!BACKENDS.includes(input.backend)) return { error: `Unknown backend "${input.backend}"` }
    const replacements = { ITERATIONS: '5000000' }
    for (const [field, key] of Object.entries(PLACEHOLDERS)) {
      const text = String(input[field] ?? '').trim()
      replacements[key] = text || `{${key}}`
    }
    const payloads = getPayloadsByCategory(input.category, input.backend)
    return { output: payloadBlocks(payloads, 'template', (text) => fillPayloadTemplate(text, replacements)) }
  },
}
