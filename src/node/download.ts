import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rename, rm } from 'node:fs/promises'

// One file from the internet into the data folder, checked before it is kept. A host-scoped `net`
// grant returns a redirect rather than following it, and Hugging Face sends every model file to a
// separate file host, so this follows `Location` itself and the manifest names both hosts.

const MAX_REDIRECTS = 5

async function follow(url: string, signal: AbortSignal): Promise<Response> {
  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current, { redirect: 'manual', signal })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || !location) return response
    await response.body?.cancel()
    current = new URL(location, current).href
  }
  throw new Error(`Gave up after ${MAX_REDIRECTS} redirects from ${new URL(url).host}.`)
}

export type Checksum = { algorithm: 'sha256' | 'sha512'; digest: string; encoding: 'hex' | 'base64' }

/** Download `url` to `target`, or throw and leave nothing behind. `onBytes` gets each chunk's size. */
export async function downloadFile(options: {
  url: string
  target: string
  checksum: Checksum
  signal: AbortSignal
  onBytes: (count: number) => void
}): Promise<void> {
  const { url, target, checksum, signal } = options
  const response = await follow(url, signal)
  if (!response.ok || !response.body)
    throw new Error(`${new URL(url).host} answered ${response.status} for ${target.split('/').pop()}.`)
  const partial = `${target}.part`
  const hash = createHash(checksum.algorithm)
  const file = createWriteStream(partial, { mode: 0o600 })
  try {
    const reader = response.body.getReader()
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      hash.update(chunk.value)
      if (!file.write(chunk.value)) await new Promise((resolve) => file.once('drain', resolve))
      options.onBytes(chunk.value.byteLength)
    }
    await new Promise<void>((resolve, reject) => file.end((error?: Error | null) => (error ? reject(error) : resolve())))
    if (hash.digest(checksum.encoding) !== checksum.digest)
      throw new Error(`${target.split('/').pop()} didn't match its checksum, so it was thrown away.`)
    await rename(partial, target)
  } catch (error) {
    file.destroy()
    await rm(partial, { force: true })
    throw error
  }
}
