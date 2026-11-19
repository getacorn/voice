import type { Replacement } from '../wire.ts'

const MAX_ENTRIES = 200
const MAX_LENGTH = 100

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Each replacement in turn, whole words only, ignoring case. A row with nothing to write is one
 *  still being typed, so it's skipped rather than allowed to delete the word. */
export function applyDictionary(text: string, dictionary: readonly Replacement[]): string {
  return dictionary.reduce((current, { heard, write }) => {
    if (!write) return current
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(heard)}(?![\\p{L}\\p{N}])`, 'giu')
    return current.replace(pattern, () => write)
  }, text)
}

/** A dictionary from a request body, or null when it isn't one. Blank rows are dropped. */
export function parseDictionary(value: unknown): Replacement[] | null {
  if (!Array.isArray(value) || value.length > MAX_ENTRIES) return null
  const entries: Replacement[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null
    const { heard, write } = entry as Record<string, unknown>
    if (typeof heard !== 'string' || typeof write !== 'string') return null
    if (heard.length > MAX_LENGTH || write.length > MAX_LENGTH) return null
    if (heard.trim()) entries.push({ heard: heard.trim(), write: write.trim() })
  }
  return entries
}
