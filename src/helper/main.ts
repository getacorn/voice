import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { readWav } from '../wav.ts'

// The engine: one Node process that loads the speech model once and keeps it. The node half starts it
// with `--allow-addons`, because sherpa-onnx is a native addon and the worker's permission flags
// follow it here. It reads one JSON line per request on stdin and writes one per answer on stdout.
//
//   first line:  { addon, model: { encoder, decoder, joiner, tokens }, threads }  ->  { ready: true }
//   then:        { id, wav }, the WAV as base64                                    ->  { id, text }
//
// Any failure answers `{ id?, error }`. Nothing here logs the words.

type Config = {
  addon: string
  model: { encoder: string; decoder: string; joiner: string; tokens: string }
  threads: number
}

type Addon = {
  createOfflineRecognizer(config: unknown): unknown
  createOfflineStream(recognizer: unknown): unknown
  acceptWaveformOffline(stream: unknown, wave: { samples: Float32Array; sampleRate: number }): void
  decodeOfflineStream(recognizer: unknown, stream: unknown): void
  getOfflineStreamResultAsJson(stream: unknown): string
}

const answer = (value: Record<string, unknown>) => process.stdout.write(`${JSON.stringify(value)}\n`)
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

let engine: { addon: Addon; recognizer: unknown } | undefined

function load(config: Config) {
  const addon = createRequire(import.meta.url)(config.addon) as Addon
  const recognizer = addon.createOfflineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: config.model.encoder, decoder: config.model.decoder, joiner: config.model.joiner },
      tokens: config.model.tokens,
      numThreads: config.threads,
      provider: 'cpu',
      debug: 0,
      modelType: 'nemo_transducer',
    },
    decodingMethod: 'greedy_search',
  })
  engine = { addon, recognizer }
}

function transcribe(wav: string): string {
  const { addon, recognizer } = engine!
  const stream = addon.createOfflineStream(recognizer)
  addon.acceptWaveformOffline(stream, readWav(Buffer.from(wav, 'base64')))
  addon.decodeOfflineStream(recognizer, stream)
  return String((JSON.parse(addon.getOfflineStreamResultAsJson(stream)) as { text?: unknown }).text ?? '').trim()
}

createInterface({ input: process.stdin }).on('line', (line) => {
  let request: { id?: unknown; wav?: unknown } & Partial<Config>
  try {
    request = JSON.parse(line)
  } catch {
    answer({ error: 'The engine got a request it could not read.' })
    return
  }
  if (!engine) {
    try {
      load(request as Config)
      answer({ ready: true })
    } catch (error) {
      answer({ error: `The speech model didn't load: ${message(error)}` })
      process.exit(1)
    }
    return
  }
  try {
    answer({ id: request.id, text: transcribe(String(request.wav)) })
  } catch (error) {
    answer({ id: request.id, error: message(error) })
  }
})
