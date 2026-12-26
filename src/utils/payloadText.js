// Text helpers shared by the payload tools and their note blocks.

export const CALLBACK_TOKEN = '{CALLBACK_HOST}'

// Earlier versions filled this address in by default, and notes saved it. It belongs to someone
// else, so a saved copy counts as "not set".
const OLD_DEFAULT_HOST = 'attacker.com'

// The person's own listener, or '' when none is set.
export function callbackHostOf(value) {
  const host = String(value ?? '').trim()
  return host.toLowerCase() === OLD_DEFAULT_HOST ? '' : host
}

// Puts the host into the text. Without a host the placeholder stays, so nothing points anywhere.
export function fillCallbackHost(text, value) {
  const host = callbackHostOf(value)
  return host ? text.replaceAll(CALLBACK_TOKEN, () => host) : text
}
