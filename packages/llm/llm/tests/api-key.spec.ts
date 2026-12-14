import { describe, expect, it } from 'vitest'
import { normalizeApiKey, unusableApiKeyMessage } from '../src/api-key.ts'
import { INVALID_CREDENTIAL_CODE } from '../src/error.ts'

describe('normalizeApiKey', () => {
  it('accepts a printable-ASCII key unchanged', () => {
    expect(normalizeApiKey('sk-0123456789abcdef')).toEqual({ ok: true, value: 'sk-0123456789abcdef' })
  })

  it('trims surrounding whitespace before judging', () => {
    expect(normalizeApiKey('  sk-abc\t\n')).toEqual({ ok: true, value: 'sk-abc' })
  })

  it.each([
    ['an empty string', ''],
    ['spaces only', '   '],
    ['a tab only', '\t'],
  ])('rejects %s as empty', (_label, raw) => {
    expect(normalizeApiKey(raw)).toEqual({ ok: false, reason: 'empty' })
  })

  it.each([
    ['an emoji', 'sk-\u{1F600}abc'],
    ['CJK text', 'sk-你好'],
    ['full-width punctuation', 'sk-abc，'],
    ['an interior space', 'sk-abc def'],
    ['a C0 control character', 'sk-abc\x01'],
    ['a latin-1 character', 'sk-café'],
  ])('rejects %s as illegal characters', (_label, raw) => {
    expect(normalizeApiKey(raw)).toEqual({ ok: false, reason: 'illegalCharacters' })
  })

  it('accepts the printable-ASCII boundary characters', () => {
    expect(normalizeApiKey('!~')).toEqual({ ok: true, value: '!~' })
  })

  it('publishes a code distinct from a missing credential', () => {
    expect(INVALID_CREDENTIAL_CODE).toBe('INVALID_CREDENTIAL')
  })
})

describe('unusableApiKeyMessage', () => {
  it('names the reference to set for a blank credential', () => {
    expect(unusableApiKeyMessage({ ok: false, reason: 'empty' }, 'llm-deepseek', 'DEEPSEEK_API_KEY'))
      .toBe('llm-deepseek: the API key resolved from DEEPSEEK_API_KEY is blank; set DEEPSEEK_API_KEY to the raw key'
        + ' (the web Models page writes it) or export it in the launching environment')
  })

  it('names the refusing consumer and the header constraint for illegal characters', () => {
    expect(unusableApiKeyMessage({ ok: false, reason: 'illegalCharacters' }, 'llm-pi-ai', 'ACME_API_KEY'))
      .toBe('llm-pi-ai: the API key resolved from ACME_API_KEY contains characters no HTTP header can carry;'
        + ' set ACME_API_KEY to the raw key alone (the web Models page writes it)')
  })
})
