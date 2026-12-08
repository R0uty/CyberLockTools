import { createMemoryStore } from './store.js'
import { runStoreContract } from './storeContract.js'

runStoreContract('memory', async () => createMemoryStore())
