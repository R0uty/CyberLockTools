// Passphrase rules shared by the vault lock and encrypted backups.

export const MIN_PASSPHRASE = 12
// PBKDF2-SHA256 rounds for new locks and new backups.
export const DEFAULT_ITERATIONS = 600000

export const normalisePassphrase = (s) => String(s).normalize('NFC')

export function passphraseProblem(passphrase, confirm) {
  const pw = typeof passphrase === 'string' ? normalisePassphrase(passphrase) : ''
  if ([...pw].length < MIN_PASSPHRASE) return 'Use at least 12 characters.'
  if (confirm !== undefined && normalisePassphrase(confirm) !== pw) return 'Passphrases do not match.'
  return null
}
