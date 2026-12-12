// ROT47 rotates all printable ASCII characters (33–126) by 47 positions.
// It is its own inverse, so encode and decode are the same operation.
export const rot47 = (text) =>
  text
    .split('')
    .map(char => {
      const code = char.charCodeAt(0)
      if (code >= 33 && code <= 126) {
        return String.fromCharCode(((code - 33 + 47) % 94) + 33)
      }
      return char
    })
    .join('')

export const rotCaesar = (text, shiftAmount, isEncode) => {
  const actualShift = isEncode ? shiftAmount : (26 - shiftAmount) % 26
  return text
    .split('')
    .map(char => {
      if (char.match(/[a-z]/i)) {
        const code = char.charCodeAt(0)
        const isUpperCase = code <= 90
        const start = isUpperCase ? 65 : 97
        return String.fromCharCode(((code - start + actualShift) % 26) + start)
      }
      return char
    })
    .join('')
}
