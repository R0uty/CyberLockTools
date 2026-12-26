// Serves the passkey test page over HTTPS. Keeps everything in memory: a restart forgets it all.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import process from 'node:process'
import { createApp } from './app.js'

const { ORIGIN = 'https://rootbook.home.arpa:8443', CERT_DIR = '/certs', PORT = '8443' } = process.env

const server = createServer(
  { cert: readFileSync(`${CERT_DIR}/server.crt`), key: readFileSync(`${CERT_DIR}/server.key`) },
  createApp({ origin: ORIGIN, log: (text) => process.stdout.write(`${text}\n`) }),
)
server.listen(Number(PORT), () => process.stdout.write(`Passkey test page: ${ORIGIN}\n`))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
    server.closeAllConnections()
  })
}
