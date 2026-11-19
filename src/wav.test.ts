import { expect, it } from 'vitest'
import { readWav } from './wav.ts'

const wav = (channels: number, samples: number[]) => {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string) => [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)))
  text(0, 'RIFF')
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, 16_000, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, sample, true))
  return bytes
}

it('reads 16-bit PCM and mixes stereo down to one channel', () => {
  expect(readWav(wav(1, [0, 16384]))).toEqual({ samples: new Float32Array([0, 0.5]), sampleRate: 16_000 })
  expect(readWav(wav(2, [16384, 0])).samples).toEqual(new Float32Array([0.25]))
})

it('refuses something that is not a WAV file', () => {
  expect(() => readWav(new TextEncoder().encode('not audio at all'))).toThrow('not a WAV file')
})
