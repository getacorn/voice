// Everything the plugin downloads, pinned. A file whose checksum doesn't match is thrown away.

/** sherpa-onnx's Node addon, one npm package per platform. Its native libraries sit beside it. */
export const ENGINE_VERSION = '2.0.1'
const ENGINE_PACKAGES: Record<string, { url: string; integrity: string; bytes: number }> = {
  'darwin-arm64': {
    url: 'https://registry.npmjs.org/sherpa-onnx-darwin-arm64/-/sherpa-onnx-darwin-arm64-2.0.1.tgz',
    integrity: 'sha512-agXmbbwiVPUSMViMhWhYAt59iG21ui7x6HxQFU35XzHOfQe9x6Pg9V160Pzak/66x0ePMjixsLUtMaaUrLfCwQ==',
    bytes: 34_070_681,
  },
  'darwin-x64': {
    url: 'https://registry.npmjs.org/sherpa-onnx-darwin-x64/-/sherpa-onnx-darwin-x64-2.0.1.tgz',
    integrity: 'sha512-SBnHa3LDOSI/5/rpBHGxKQDFq+yIdxowYY0InLzfojTUx+yGgqu7cYBrRxjzvHOiOKi0O4rmlFVZboyhIqpDgA==',
    bytes: 37_658_229,
  },
  'linux-x64': {
    url: 'https://registry.npmjs.org/sherpa-onnx-linux-x64/-/sherpa-onnx-linux-x64-2.0.1.tgz',
    integrity: 'sha512-w5mRRrIvPvcNWac7rQ8AN/t/cwElPGoRpH+ceCRBV7XfjCIQ9Rcr3Ig/kXcJLNOxgK4bGmef+Y47lIWiesDODw==',
    bytes: 33_196_612,
  },
  'linux-arm64': {
    url: 'https://registry.npmjs.org/sherpa-onnx-linux-arm64/-/sherpa-onnx-linux-arm64-2.0.1.tgz',
    integrity: 'sha512-5CJvLjFYIg23oELCsT7l07fMLT3PdquZ3tqh7KZK3Pzi+c2YiPKRe1DDUxoNdtCaw3ZiS4aQSQPBblB9JStuDA==',
    bytes: 40_205_239,
  },
}

export const enginePackage = (platform = process.platform, arch = process.arch) => ENGINE_PACKAGES[`${platform}-${arch}`]

/** Parakeet TDT 0.6B v2, int8, as sherpa-onnx exports it. Pinned to one commit of the repository. */
const MODEL_BASE =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/84b478d541cdbf0c296a7ab5f1e20a6f8f998114'
export const MODEL = {
  id: 'parakeet-tdt-0.6b-v2-int8',
  name: 'Parakeet TDT 0.6B v2',
  languages: 'English',
  licence: 'CC-BY-4.0, by NVIDIA',
  files: [
    { name: 'encoder.int8.onnx', sha256: '92a10bd9c23936ea0566c29f963bc57c2a5df4261b6a8921c39abea66557ca8b', bytes: 652_282_309 },
    { name: 'decoder.int8.onnx', sha256: '4d097bae3bac5c96018d5293ba39f1b657296102b142affda40378f38b020f41', bytes: 7_257_753 },
    { name: 'joiner.int8.onnx', sha256: '77a29f3e5ac7d37074e0af465391b80f314015d5b97f0f90c6c7767f1d56f428', bytes: 1_739_080 },
    { name: 'tokens.txt', sha256: 'ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d', bytes: 9_384 },
  ].map((file) => ({ ...file, url: `${MODEL_BASE}/${file.name}` })),
}
export const MODEL_BYTES = MODEL.files.reduce((total, file) => total + file.bytes, 0)
