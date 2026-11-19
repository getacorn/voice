import { describe, expect, it } from 'vitest'
import { applyDictionary, parseDictionary } from './dictionary.ts'

describe('the dictionary', () => {
  it('replaces whole words only, ignoring case', () => {
    const dictionary = [
      { heard: 'tori', write: 'Tauri' },
      { heard: 'status root', write: 'status route' },
    ]
    expect(applyDictionary('Start the Tori app. Check the status root. Victoria stays.', dictionary)).toBe(
      'Start the Tauri app. Check the status route. Victoria stays.',
    )
  })

  it('skips a row with nothing to write, so a half-typed row deletes nothing', () => {
    expect(applyDictionary('the status root', [{ heard: 'root', write: '' }])).toBe('the status root')
  })

  it('treats the words it is given as text, not a pattern', () => {
    expect(applyDictionary('a.b and axb', [{ heard: 'a.b', write: 'X' }])).toBe('X and axb')
  })

  it('accepts only a short list of short pairs, dropping blank rows', () => {
    expect(parseDictionary([{ heard: ' tori ', write: 'Tauri' }, { heard: '', write: '' }])).toEqual([
      { heard: 'tori', write: 'Tauri' },
    ])
    expect(parseDictionary({ heard: 'x' })).toBeNull()
    expect(parseDictionary([{ heard: 'x'.repeat(101), write: 'y' }])).toBeNull()
  })
})
