import { calculatePasswordStrength, generateMultiplePasswords } from '../../utils/passwordGenerator.js'

export default {
  slug: 'password',
  fields: [
    { name: 'length', label: 'Password Length', kind: 'number', min: 4, max: 128 },
    { name: 'includeUppercase', label: 'Uppercase (A-Z)', kind: 'checkbox' },
    { name: 'includeLowercase', label: 'Lowercase (a-z)', kind: 'checkbox' },
    { name: 'includeNumbers', label: 'Numbers (0-9)', kind: 'checkbox' },
    { name: 'includeSymbols', label: 'Symbols (!@#$%...)', kind: 'checkbox' },
    { name: 'excludeAmbiguous', label: 'Exclude Ambiguous (i, l, 1, L, o, 0, O)', kind: 'checkbox' },
    { name: 'count', label: 'Number of Passwords', kind: 'number', min: 1, max: 50 },
  ],
  defaults: {
    length: 16,
    includeUppercase: true,
    includeLowercase: true,
    includeNumbers: true,
    includeSymbols: true,
    excludeAmbiguous: false,
    count: 1,
  },
  // Generates fresh passwords on every run, one per line; a single password also gets its strength.
  run({ length, count, includeUppercase, includeLowercase, includeNumbers, includeSymbols, excludeAmbiguous }) {
    const len = Number(length)
    const n = Number(count)
    if (!Number.isInteger(len) || len < 4 || len > 128) return { error: 'Length must be between 4 and 128' }
    if (!Number.isInteger(n) || n < 1 || n > 50) return { error: 'Count must be between 1 and 50' }
    const options = {
      length: len,
      includeUppercase: Boolean(includeUppercase),
      includeLowercase: Boolean(includeLowercase),
      includeNumbers: Boolean(includeNumbers),
      includeSymbols: Boolean(includeSymbols),
      excludeAmbiguous: Boolean(excludeAmbiguous),
    }
    try {
      const passwords = generateMultiplePasswords(n, options)
      if (n === 1) passwords.push(`Strength: ${calculatePasswordStrength(passwords[0]).strength}`)
      return { output: passwords.join('\n') }
    } catch (err) {
      return { error: err.message }
    }
  },
}
