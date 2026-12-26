// Asks for a password in the terminal without showing it. Without a terminal, reads one line.
import process from 'node:process'

let rest = ''

export function askHidden(question) {
  const { stdin, stdout } = process
  stdout.write(question)
  stdin.setEncoding('utf8')
  if (stdin.isTTY) stdin.setRawMode(true)
  return new Promise((resolve, reject) => {
    let typed = ''
    const finish = (error) => {
      stdin.off('data', read)
      stdin.off('end', ended)
      if (stdin.isTTY) stdin.setRawMode(false)
      stdin.pause()
      stdout.write('\n')
      if (error) reject(error)
      else resolve(typed)
    }
    const ended = () => finish(new Error('Nothing was typed.'))
    const read = (chunk) => {
      const chars = [...chunk]
      while (chars.length > 0) {
        const char = chars.shift()
        if (char === '\r' || char === '\n') {
          if (char === '\r' && chars[0] === '\n') chars.shift()
          rest = chars.join('')
          return finish()
        }
        if (char === '\u0003' || char === '\u0004') return finish(new Error('Cancelled.'))
        if (char === '\u007f' || char === '\b') typed = [...typed].slice(0, -1).join('')
        else if (char >= ' ') typed += char
      }
    }
    stdin.on('data', read)
    stdin.on('end', ended)
    stdin.resume()
    if (rest) {
      const waiting = rest
      rest = ''
      read(waiting)
    }
  })
}
