import { getAllCategories, getPayloadsByCategory } from '../../utils/xxeGenerator.js'
import { payloadBlocks } from './payloadList.js'

const CATEGORIES = getAllCategories()

// Same substitutions as the tool page; a blank field leaves the payload unfilled.
function fillXxe(text, targetFile, attackerHost) {
  let out = text
  if (targetFile) {
    out = out.replace(/{TARGET_FILE}/g, () => targetFile).replace(/file:\/\/\/etc\/passwd/g, () => `file://${targetFile}`)
  }
  if (attackerHost) out = out.replace(/attacker\.com/g, () => attackerHost)
  return out
}

export default {
  slug: 'xxe',
  fields: [
    { name: 'targetFile', label: 'Target File / Path', kind: 'text' },
    { name: 'attackerHost', label: 'Attacker Host / Domain', kind: 'text' },
    { name: 'category', label: 'Attack Type', kind: 'select', options: CATEGORIES },
  ],
  defaults: { targetFile: '/etc/passwd', attackerHost: 'attacker.com', category: 'Information Disclosure' },
  run({ targetFile, attackerHost, category }) {
    if (!CATEGORIES.includes(category)) return { error: `Unknown category "${category}"` }
    const target = String(targetFile).trim()
    const host = String(attackerHost).trim()
    const variants = getPayloadsByCategory(category).flatMap(([, entry]) => entry.payloads)
    return { output: payloadBlocks(variants, 'code', (text) => fillXxe(text, target, host)) }
  },
}
