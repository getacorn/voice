import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { NodePlugin, PluginAuditRegistry, PluginRequestContext } from 'acorn-plugin-types'
import { PLUGIN_ID, STATUS_CHANNEL, type Replacement, type VoiceState } from '../wire.ts'
import { ENGINE_VERSION, enginePackage, MODEL, MODEL_BYTES } from './catalog.ts'
import { applyDictionary, parseDictionary } from './dictionary.ts'
import { downloadFile } from './download.ts'
import { createEngine, type Engine } from './engine.ts'

// The node half: the speech engine acorn's composer posts dictation to, the model download the person
// agreed to in Settings, and the dictionary. Everything it keeps lives in `ctx.dataFolder`:
//
//   engine/<version>/package/   sherpa-onnx's Node addon for this platform, from npm
//   models/<model id>/          the speech model's files
//   settings.json               the dictionary
//
// The words are never logged or kept, and neither is the audio (docs/agent-tools/speech-engines.md in
// the acorn repository).

const HELPER = fileURLToPath(new URL('./helper.js', import.meta.url))
const MAX_AUDIO_BYTES = 10 * 1024 * 1024
const run = promisify(execFile)

const fail = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status })
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createHandler(deps: {
  folder: string
  engine: (config: () => ReturnType<typeof engineConfig>) => Engine
  audit: Pick<PluginAuditRegistry, 'record'>
  send: (frame: { channel: string } & Record<string, unknown>) => void
  download?: typeof downloadFile
}) {
  const { folder, audit } = deps
  const engineDir = join(folder, 'engine', ENGINE_VERSION, 'package')
  const modelDir = join(folder, 'models', MODEL.id)
  const settingsFile = join(folder, 'settings.json')
  const fetchFile = deps.download ?? downloadFile

  let download: { received: number; total: number; abort: AbortController } | null = null
  let problem: string | null = null
  let dictionary: Replacement[] = []
  let lastSent = 0

  const engineReady = () => existsSync(join(engineDir, 'sherpa-onnx.node'))
  const modelReady = () => MODEL.files.every((file) => existsSync(join(modelDir, file.name)))
  const changed = (force = true) => {
    const now = Date.now()
    if (!force && now - lastSent < 250) return
    lastSent = now
    deps.send({ channel: STATUS_CHANNEL })
  }
  const engine = deps.engine(() => engineConfig(engineDir, modelDir))

  const loadSettings = (async () => {
    try {
      dictionary = parseDictionary(JSON.parse(await readFile(settingsFile, 'utf8')).dictionary) ?? []
    } catch {
      dictionary = []
    }
  })()

  const state = (): VoiceState => ({
    model: { name: MODEL.name, languages: MODEL.languages, licence: MODEL.licence, bytes: MODEL_BYTES, downloaded: engineReady() && modelReady() },
    download: download && { received: download.received, total: download.total },
    engine: engine.state(),
    problem: problem ?? engine.problem(),
    dictionary,
  })

  /** The engine package, then each model file. Only the person's press on Download starts this. */
  const fetchAll = async (abort: AbortController) => {
    const pack = enginePackage()
    if (!pack) throw new Error(`There is no speech engine for ${process.platform} ${process.arch}.`)
    const missing = MODEL.files.filter((file) => !existsSync(join(modelDir, file.name)))
    const total = (engineReady() ? 0 : pack.bytes) + missing.reduce((sum, file) => sum + file.bytes, 0)
    download = { received: 0, total, abort }
    changed()
    const onBytes = (count: number) => {
      download!.received += count
      changed(false)
    }
    if (!engineReady()) {
      const unpacked = join(folder, 'engine', ENGINE_VERSION)
      const archive = join(folder, 'engine', `${ENGINE_VERSION}.tgz`)
      await rm(unpacked, { recursive: true, force: true })
      await mkdir(unpacked, { recursive: true })
      const [algorithm, digest] = pack.integrity.split('-') as ['sha512', string]
      await fetchFile({ url: pack.url, target: archive, checksum: { algorithm, digest, encoding: 'base64' }, signal: abort.signal, onBytes })
      // The tarball's own `package/` folder becomes engineDir.
      await run('tar', ['-xzf', archive, '-C', unpacked])
      await rm(archive, { force: true })
    }
    await mkdir(modelDir, { recursive: true })
    for (const file of missing)
      await fetchFile({
        url: file.url,
        target: join(modelDir, file.name),
        checksum: { algorithm: 'sha256', digest: file.sha256, encoding: 'hex' },
        signal: abort.signal,
        onBytes,
      })
  }

  return async (request: Request, context: PluginRequestContext): Promise<Response> => {
    const { pathname } = new URL(request.url)
    const route = `${request.method} ${pathname}`
    await loadSettings

    // acorn's own speech routes call these two as the Node. Agents can't reach them: the host reserves
    // a speech engine's routes.
    if (route === 'GET /status') {
      if (download) return Response.json({ state: 'needs-setup', detail: 'The speech model is downloading.' })
      if (!engineReady() || !modelReady())
        return Response.json({ state: 'needs-setup', detail: 'Download the speech model in Settings, under Voice input.' })
      if (engine.state() === 'failed') return Response.json({ state: 'failed', detail: engine.problem() })
      if (engine.state() === 'ready') return Response.json({ state: 'ready' })
      // Load it now, so it's ready by the time someone speaks. The composer records meanwhile, and
      // shows a loader until this answers `ready`.
      void engine.ensure().catch(() => {})
      return Response.json({ state: 'preparing', detail: 'Loading the speech model.' })
    }
    if (route === 'POST /transcribe') {
      if (!engineReady() || !modelReady()) return fail(409, 'needs_setup', 'Download the speech model in Settings first.')
      const audio = new Uint8Array(await request.arrayBuffer())
      if (audio.byteLength > MAX_AUDIO_BYTES) return fail(413, 'too_large', 'The recording is longer than 5 minutes.')
      try {
        return Response.json({ text: applyDictionary(await engine.transcribe(audio), dictionary) })
      } catch (error) {
        return fail(502, 'engine_failed', message(error))
      }
    }

    // The settings page. A model download and the dictionary are a person's choices.
    if (context.principal.kind !== 'device') return fail(403, 'forbidden', 'Only a paired device can change voice input.')

    if (route === 'GET /state') return Response.json(state())

    if (route === 'POST /download') {
      if (download) return fail(409, 'busy', 'The speech model is already downloading.')
      problem = null
      const abort = new AbortController()
      void fetchAll(abort)
        .then(() => audit.record('download', { details: { model: MODEL.name, bytes: MODEL_BYTES } }))
        .catch((error: unknown) => {
          problem = abort.signal.aborted ? 'The download was cancelled.' : message(error)
        })
        .finally(() => {
          download = null
          changed()
        })
      return Response.json(state(), { status: 202 })
    }

    if (route === 'POST /cancel') {
      download?.abort.abort()
      return Response.json(state())
    }

    if (route === 'POST /delete') {
      if (download) return fail(409, 'busy', 'Cancel the download first.')
      engine.stop()
      await rm(modelDir, { recursive: true, force: true })
      audit.record('delete', { details: { model: MODEL.name } })
      changed()
      return Response.json(state())
    }

    if (route === 'POST /restart') {
      engine.reset()
      problem = null
      changed()
      return Response.json(state())
    }

    if (route === 'PUT /dictionary') {
      const next = parseDictionary(await request.json().catch(() => null))
      if (!next) return fail(400, 'bad_request', 'Send a list of { heard, write }, at most 200, each under 100 characters.')
      const temporary = `${settingsFile}.tmp`
      await writeFile(temporary, JSON.stringify({ dictionary: next }), { mode: 0o600 })
      await rename(temporary, settingsFile)
      dictionary = next
      return Response.json(state())
    }

    return fail(404, 'not_found', 'Not found')
  }
}

const engineConfig = (engineDir: string, modelDir: string) => ({
  addon: join(engineDir, 'sherpa-onnx.node'),
  model: {
    encoder: join(modelDir, 'encoder.int8.onnx'),
    decoder: join(modelDir, 'decoder.int8.onnx'),
    joiner: join(modelDir, 'joiner.int8.onnx'),
    tokens: join(modelDir, 'tokens.txt'),
  },
  threads: Math.max(1, Math.min(4, availableParallelism() - 1)),
})

let running: Engine | undefined

const plugin: NodePlugin = {
  name: PLUGIN_ID,
  init(ctx) {
    // shortcut: acorn-plugin-types in ../acorn predates `ctx.dataFolder`; drop the cast once it ships.
    const folder = (ctx as typeof ctx & { dataFolder?: string }).dataFolder
    if (!folder) throw new Error('Voice input needs permissions.node.dataFolder.')
    const send = (frame: { channel: string } & Record<string, unknown>) => ctx.events.send(frame)
    ctx.routes.fetch(
      createHandler({
        folder,
        audit: ctx.audit,
        send,
        engine: (config) => {
          running = createEngine({ helper: HELPER, config, changed: () => send({ channel: STATUS_CHANNEL }) })
          return running
        },
      }),
    )
  },
  dispose() {
    running?.stop()
    running = undefined
  },
}

export default plugin
