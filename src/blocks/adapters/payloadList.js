// Shared by the payload generator adapters: one block per payload, the name line then the
// payload text, blocks separated by a blank line, in catalog order.
export function payloadBlocks(entries, textKey, fill = (text) => text) {
  return entries
    .map((entry, index) => {
      const name = entry.name || entry.title || entry.description || `Payload ${index + 1}`
      return `${name}\n${fill(String(entry[textKey] ?? ''))}`
    })
    .join('\n\n')
}
