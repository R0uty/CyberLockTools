import { expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { createIndexedDbStore, openVaultStore } from './indexedDbStore.js'
import { runStoreContract } from './storeContract.js'

runStoreContract('indexeddb', () =>
  createIndexedDbStore({ dbName: `t-${crypto.randomUUID()}`, indexedDB: new IDBFactory() }),
)

it('persists across reopen', async () => {
  const factory = new IDBFactory()
  const s1 = await createIndexedDbStore({ dbName: 'p', indexedDB: factory })
  const v = await s1.createVault({ name: 'a', kind: 'personal' })
  const s2 = await createIndexedDbStore({ dbName: 'p', indexedDB: factory })
  expect((await s2.listVaults())[0].id).toBe(v.id)
})

it('openVaultStore falls back to memory', async () => {
  const broken = {
    open() {
      throw new DOMException('denied', 'SecurityError')
    },
  }
  expect((await openVaultStore({ indexedDB: broken })).kind).toBe('memory')
  expect((await openVaultStore({ indexedDB: undefined })).kind).toBe('memory')
})
