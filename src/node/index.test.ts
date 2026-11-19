import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginRequestContext } from 'acorn-plugin-types'
import type { VoiceState } from '../wire.ts'
import { createHandler } from './index.ts'
import type { Engine } from './engine.ts'

const DEVICE = { principal: { kind: 'device', userId: 'u1', deviceId: 'd1' } } as unknown as PluginRequestContext
const NODE = { principal: { kind: 'internal', userId: 'u1', scope: 'service' } } as unknown as PluginRequestContext

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'acorn-voice-'))
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

function setUp() {
  const engine: Engine = {
    state: () => 'ready',
    problem: () => null,
    ensure: async () => {},
    transcribe: vi.fn(async () => 'start the tori app'),
    stop: vi.fn(),
    reset: vi.fn(),
  }
  const audit = { record: vi.fn() }
  // Stands in for the network: writes each file where the real download would.
  const download = vi.fn(async ({ target }: { target: string }) => writeFileSync(target, 'bytes'))
  const handle = createHandler({ folder, engine: () => engine, audit, send: () => {}, download })
  const call = async (method: string, path: string, context = DEVICE, body: BodyInit | null = null) =>
    handle(new Request(`http://acorn.test${path}`, { method, body }), context)
  return { call, engine, audit, download }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

describe('the voice plugin', () => {
  it('asks for setup until the person downloads, and downloads only when asked', async () => {
    const { call, audit, download } = setUp()
    expect(await (await call('GET', '/status', NODE)).json()).toMatchObject({ state: 'needs-setup' })
    expect((await call('POST', '/transcribe', NODE, new Uint8Array(4))).status).toBe(409)
    expect(download).not.toHaveBeenCalled()
    // The engine package is a tarball the real code unpacks with tar, so this one starts with it in place.
    mkdirSync(join(folder, 'engine', '2.0.1', 'package'), { recursive: true })
    writeFileSync(join(folder, 'engine', '2.0.1', 'package', 'sherpa-onnx.node'), 'x')

    expect((await call('POST', '/download')).status).toBe(202)
    await settle()
    expect(download.mock.calls.map(([options]) => options.target.split('/').pop())).toEqual([
      'encoder.int8.onnx',
      'decoder.int8.onnx',
      'joiner.int8.onnx',
      'tokens.txt',
    ])
    expect(audit.record).toHaveBeenCalledWith('download', expect.anything())
    expect(await (await call('GET', '/status', NODE)).json()).toEqual({ state: 'ready' })
  })

  it('says it is preparing while the model loads, and starts the load', async () => {
    const { call, engine } = setUp()
    let state: 'stopped' | 'loading' | 'ready' = 'stopped'
    engine.state = () => state
    engine.ensure = vi.fn(async () => {
      state = 'loading'
    })
    for (const name of ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt']) {
      mkdirSync(join(folder, 'models', 'parakeet-tdt-0.6b-v2-int8'), { recursive: true })
      writeFileSync(join(folder, 'models', 'parakeet-tdt-0.6b-v2-int8', name), 'x')
    }
    mkdirSync(join(folder, 'engine', '2.0.1', 'package'), { recursive: true })
    writeFileSync(join(folder, 'engine', '2.0.1', 'package', 'sherpa-onnx.node'), 'x')
    expect(await (await call('GET', '/status', NODE)).json()).toMatchObject({ state: 'preparing' })
    expect(engine.ensure).toHaveBeenCalledTimes(1)
  })

  it('applies the dictionary to what the engine heard', async () => {
    const { call, engine } = setUp()
    const dir = join(folder, 'models', 'parakeet-tdt-0.6b-v2-int8')
    mkdirSync(dir, { recursive: true })
    for (const name of ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'])
      writeFileSync(join(dir, name), 'x')
    mkdirSync(join(folder, 'engine', '2.0.1', 'package'), { recursive: true })
    writeFileSync(join(folder, 'engine', '2.0.1', 'package', 'sherpa-onnx.node'), 'x')
    const saved = (await (
      await call('PUT', '/dictionary', DEVICE, JSON.stringify([{ heard: 'tori', write: 'Tauri' }]))
    ).json()) as VoiceState
    expect(saved.dictionary).toEqual([{ heard: 'tori', write: 'Tauri' }])
    expect(await (await call('GET', '/status', NODE)).json()).toEqual({ state: 'ready' })
    expect(await (await call('POST', '/transcribe', NODE, new Uint8Array(4))).json()).toEqual({ text: 'start the Tauri app' })
    expect(engine.transcribe).toHaveBeenCalledTimes(1)
  })

  it('keeps the settings routes for a person on a device', async () => {
    const { call } = setUp()
    expect((await call('POST', '/download', NODE)).status).toBe(403)
    expect((await call('PUT', '/dictionary', NODE, '[]')).status).toBe(403)
  })
})
