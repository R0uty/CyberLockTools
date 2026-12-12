import cronstrue from 'cronstrue'

// A human-readable description of a cron expression. Throws, as cronstrue does, when it is invalid.
export function describeCron(expression) {
  return cronstrue.toString(expression)
}
