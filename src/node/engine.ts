import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { EngineState } from '../wire.ts'

// The engine process, owned by the node half. Started on demand, kept while the plugin runs, and
// stopped in `dispose`. A crash restarts it once on the next request; a second makes it `failed`
// until someone presses Try again.

export type EngineConfig = {
  addon: string
  model: { encoder: string; decoder: string; joiner: string; tokens: string }
  threads: number
}

type Pending = { resolve: (text: string) => void; reject: (error: Error) => void }

const LOAD_TIMEOUT_MS = 120_000

export function createEngine(options: { helper: string; config: () => EngineConfig; changed: () => void }) {
  let state: EngineState = 'stopped'
  let problem: string | null = null
  let crashes = 0
  let child: ChildProcessWithoutNullStreams | undefined
  let starting: Promise<void> | undefined
  let nextId = 0
  const pending = new Map<number, Pending>()

  const set = (next: EngineState, why: string | null = null) => {
    state = next
    problem = why
    options.changed()
  }

  const start = (): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      set('loading')
      // Under acorn the worker's permission flags reach this process too, and the addon flag is the
      // one it adds. Node refuses that flag without the permission model, as in a test.
      const flags = 'permission' in process ? ['--allow-addons'] : []
      const process_ = spawn(process.execPath, [...flags, options.helper], { stdio: ['pipe', 'pipe', 'pipe'] })
      child = process_
      let stderr = ''
      process_.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-2_000)
      })
      const timer = setTimeout(() => process_.kill(), LOAD_TIMEOUT_MS)
      let loaded = false
      createInterface({ input: process_.stdout }).on('line', (line) => {
        let message: { ready?: boolean; id?: number; text?: string; error?: string }
        try {
          message = JSON.parse(line)
        } catch {
          return
        }
        if (!loaded) {
          clearTimeout(timer)
          if (message.ready) {
            loaded = true
            set('ready')
            resolve()
          } else reject(new Error(message.error ?? 'The speech engine did not start.'))
          return
        }
        const waiting = message.id === undefined ? undefined : pending.get(message.id)
        if (!waiting) return
        pending.delete(message.id!)
        if (message.error) waiting.reject(new Error(message.error))
        else waiting.resolve(message.text ?? '')
      })
      process_.on('exit', (code, signal) => {
        clearTimeout(timer)
        if (child !== process_) return
        child = undefined
        const why = stderr.trim().split('\n').pop() || `The speech engine stopped (${signal ?? `exit ${code}`}).`
        for (const waiting of pending.values()) waiting.reject(new Error(why))
        pending.clear()
        if (!loaded) reject(new Error(why))
        crashes++
        if (crashes > 1) set('failed', why)
        else set('stopped')
      })
      process_.stdin.write(`${JSON.stringify(options.config())}\n`)
    })

  /** Start the engine if it isn't running. Resolves once the model is loaded. */
  const ensure = (): Promise<void> => {
    if (state === 'ready') return Promise.resolve()
    if (state === 'failed') return Promise.reject(new Error(problem ?? 'The speech engine failed.'))
    starting ??= start().finally(() => {
      starting = undefined
    })
    return starting
  }

  const transcribe = async (wav: Uint8Array): Promise<string> => {
    await ensure()
    const id = nextId++
    return new Promise<string>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      child!.stdin.write(`${JSON.stringify({ id, wav: Buffer.from(wav).toString('base64') })}\n`)
    })
  }

  const stop = () => {
    const running = child
    child = undefined
    running?.kill()
    for (const waiting of pending.values()) waiting.reject(new Error('The speech engine stopped.'))
    pending.clear()
    if (state !== 'stopped') set('stopped')
  }

  /** Clear a failure, so the next request starts it again. */
  const reset = () => {
    crashes = 0
    if (state === 'failed') set('stopped')
  }

  return { state: () => state, problem: () => problem, ensure, transcribe, stop, reset }
}

export type Engine = ReturnType<typeof createEngine>
