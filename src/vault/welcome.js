// The first note of a new vault. Where the notes are kept decides what it says.
const LIBRARY = '- **The Library holds every tool.** Open the Tools, guides and skills from the Library list in the left pane.\n'

const intro = (where) => `# Welcome to Rootbook

Rootbook is a workbook for security notes. A few things to know:

${where}
${LIBRARY}`

export const WELCOME_BROWSER = intro('- **Your notes stay in this browser.** They are stored on this device and are never sent anywhere. Clearing site data removes them.')

export const WELCOME_SERVER = intro('- **These notes are kept on your home server.** Every device that signs in sees them. They are not encrypted there, nor on their way over your home network.')
