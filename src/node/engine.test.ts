import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { createEngine } from './engine.ts'

// The real thing, end to end: the built helper, sherpa-onnx's addon, and the model, from the phase 1
// spike folder. Skipped where that folder or a build isn't there.
const SPIKE = join(homedir(), '.cache', 'acorn-voice-spike')
const HELPER = fileURLToPath(new URL('../../dist/helper.js', import.meta.url))
const ADDON = join(SPIKE, 'node_modules', `sherpa-onnx-${process.platform}-${process.arch}`, 'sherpa-onnx.node')
const present = existsSync(HELPER) && existsSync(ADDON) && existsSync(join(SPIKE, 'model', 'encoder.int8.onnx'))

it.runIf(present)('loads the model once and turns a recording into text', { timeout: 60_000 }, async () => {
  const model = join(SPIKE, 'model')
  const engine = createEngine({
    helper: HELPER,
    changed: () => {},
    config: () => ({
      addon: ADDON,
      model: {
        encoder: join(model, 'encoder.int8.onnx'),
        decoder: join(model, 'decoder.int8.onnx'),
        joiner: join(model, 'joiner.int8.onnx'),
        tokens: join(model, 'tokens.txt'),
      },
      threads: 4,
    }),
  })
  try {
    const text = await engine.transcribe(readFileSync(join(SPIKE, 'clips', 'clip5.wav')))
    expect(text.toLowerCase()).toContain('voice input')
    expect(engine.state()).toBe('ready')
  } finally {
    engine.stop()
  }
})
