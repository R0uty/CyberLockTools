// Shared by the payload generator adapters: one block per payload, the name line, a warning line
// where the payload has one, then the payload text. Blocks are separated by a blank line, in
// catalog order.
export function payloadBlocks(entries, textKey, fill = (text) => text) {
  return entries
    .map((entry, index) => {
      const name = entry.name || entry.title || entry.description || `Payload ${index + 1}`
      const lines = [name]
      if (entry.warning) lines.push(`WARNING: ${entry.warning}`)
      lines.push(fill(String(entry[textKey] ?? '')))
      return lines.join('\n')
    })
    .join('\n\n')
}
