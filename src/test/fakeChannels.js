// An in-memory BroadcastChannel, so tests never reach other test workers.
// Like the real one, a channel never receives its own messages.
export function fakeChannels() {
  const open = new Set()
  class FakeChannel {
    constructor(name) {
      this.name = name
      this.onmessage = null
      open.add(this)
    }
    postMessage(data) {
      for (const other of open) {
        if (other !== this && other.name === this.name) other.onmessage?.({ data: structuredClone(data) })
      }
    }
    close() {
      open.delete(this)
    }
  }
  return { FakeChannel, open }
}
