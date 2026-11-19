/** A 16-bit PCM WAV file as samples in -1..1, mixed down to one channel. Throws on anything else. */
export function readWav(bytes: Uint8Array): { samples: Float32Array; sampleRate: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.byteLength < 12 || text(0) !== 'RIFF' || text(8) !== 'WAVE') throw new Error('The recording is not a WAV file.')
  let channels = 1
  let sampleRate = 0
  let bits = 0
  for (let at = 12; at + 8 <= bytes.byteLength; ) {
    const id = text(at)
    const size = view.getUint32(at + 4, true)
    if (id === 'fmt ') {
      if (view.getUint16(at + 8, true) !== 1) throw new Error('The recording is not plain PCM.')
      channels = view.getUint16(at + 10, true)
      sampleRate = view.getUint32(at + 12, true)
      bits = view.getUint16(at + 22, true)
    }
    if (id === 'data') {
      if (bits !== 16 || !sampleRate || !channels) throw new Error('The recording is not 16-bit PCM.')
      const frames = Math.floor(Math.min(size, bytes.byteLength - at - 8) / (2 * channels))
      const samples = new Float32Array(frames)
      for (let frame = 0; frame < frames; frame++) {
        let sum = 0
        for (let channel = 0; channel < channels; channel++) sum += view.getInt16(at + 8 + (frame * channels + channel) * 2, true)
        samples[frame] = sum / channels / 32768
      }
      return { samples, sampleRate }
    }
    at += 8 + size + (size % 2)
  }
  throw new Error('The recording has no sound in it.')
}
