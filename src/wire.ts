// What the node half answers and the settings page reads. Plain data both ways, because it crosses a
// route and then a worker port.

export const PLUGIN_ID = 'voice'
const BASE = `/v1/p/${PLUGIN_ID}`
export const STATE_PATH = `${BASE}/state`
export const DOWNLOAD_PATH = `${BASE}/download`
export const CANCEL_PATH = `${BASE}/cancel`
export const DELETE_PATH = `${BASE}/delete`
export const RESTART_PATH = `${BASE}/restart`
export const DICTIONARY_PATH = `${BASE}/dictionary`
export const STATUS_CHANNEL = `plugin:${PLUGIN_ID}:status`

/** What the model writes, and what you want instead. */
export type Replacement = { heard: string; write: string }

export type EngineState = 'stopped' | 'loading' | 'ready' | 'failed'

export type VoiceState = {
  model: { name: string; languages: string; licence: string; bytes: number; downloaded: boolean }
  /** Bytes so far and in all, while a download runs. */
  download: { received: number; total: number } | null
  engine: EngineState
  /** One line for the person, such as why the last download or the engine failed. */
  problem: string | null
  dictionary: Replacement[]
}
