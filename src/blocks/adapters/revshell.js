import { generatePayload, listenerCommands, reverseShellPayloads } from '../../utils/reverseShellGenerator.js'

// Catalog order: categories in object order, payloads in list order.
const PAYLOADS = Object.values(reverseShellPayloads).flatMap((category) => category.payloads)
const PAYLOAD_NAMES = PAYLOADS.map((payload) => payload.name)
const LISTENERS = Object.keys(listenerCommands)

// generatePayload fills the template with String.replace, so a `$` in a value would read as a
// replacement pattern (`$&` inserts the match); `$$` inserts one literal `$`.
const literal = (value) => value.replaceAll('$', '$$$$')

export default {
  slug: 'revshell',
  fields: [
    { name: 'payload', label: 'Payload', kind: 'select', options: PAYLOAD_NAMES },
    { name: 'lhost', label: 'LHOST', kind: 'text' },
    { name: 'lport', label: 'LPORT', kind: 'text' },
    { name: 'listener', label: 'Listener', kind: 'select', options: LISTENERS },
  ],
  defaults: { payload: PAYLOAD_NAMES[0], lhost: '', lport: '', listener: LISTENERS[0] },
  run({ payload, lhost, lport, listener }) {
    const host = String(lhost).trim()
    const port = String(lport).trim()
    if (!host || !port) return { output: '' }
    const template = PAYLOADS.find((entry) => entry.name === payload)
    if (!template) return { error: `Unknown payload "${payload}"` }
    const command = Object.hasOwn(listenerCommands, listener) ? listenerCommands[listener] : null
    if (!command) return { error: `Unknown listener "${listener}"` }
    return {
      output: `${generatePayload(template.code, literal(host), literal(port))}\n\nListener\n${generatePayload(command.command, literal(host), literal(port))}`,
    }
  },
}
