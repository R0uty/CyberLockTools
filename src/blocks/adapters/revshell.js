import { REVERSE_SHELL_WARNING, generatePayload, listenerCommands, reverseShellPayloads } from '../../utils/reverseShellGenerator.js'

// Catalog order: categories in object order, payloads in list order.
const PAYLOADS = Object.values(reverseShellPayloads).flatMap((category) => category.payloads)
const PAYLOAD_NAMES = PAYLOADS.map((payload) => payload.name)
const LISTENERS = Object.keys(listenerCommands)

// 'bash' was offered as a listener by mistake: bash cannot listen. Notes that saved it get netcat.
const listenerKey = (listener) => (listener === 'bash' ? 'netcat' : listener)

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
    const key = listenerKey(listener)
    const command = Object.hasOwn(listenerCommands, key) ? listenerCommands[key] : null
    if (!command) return { error: `Unknown listener "${listener}"` }
    return {
      output: `WARNING: ${REVERSE_SHELL_WARNING}\n${generatePayload(template.code, host, port)}\n\nListener\n${generatePayload(command.command, host, port)}`,
    }
  },
}
