import { describe, expect, it } from 'vitest'
import {
  DUNDER_MEMBER,
  PORTABLE_RESERVED_WORDS,
  RESERVED_BINDING_WORDS,
  RESERVED_BINDING_GLOBALS,
  RESERVED_ERROR_MEMBERS,
} from '@deepseek-ai/dsh-ptc-runtime'

describe('runtime binding exclusions', () => {
  it('reserves runtime output and backend bootstrap globals', () => {
    expect([...RESERVED_BINDING_GLOBALS]).toEqual([
      'console', 'inspect', 'Image', '__dsh_main__', '__builtins__', '__name__', '__debug__',
    ])
  })

  it('reserves JavaScript and Python error presentation fields', () => {
    expect([...RESERVED_ERROR_MEMBERS]).toEqual([
      'name', 'message', 'stack', 'args', 'with_traceback', 'add_note',
    ])
    expect(DUNDER_MEMBER.test('__dict__')).toBe(true)
    expect(DUNDER_MEMBER.test('_private')).toBe(false)
  })

  it('distinguishes TypeScript words from the portable target-language union', () => {
    for (const name of ['function', 'class', 'await', 'eval', 'arguments']) {
      expect(RESERVED_BINDING_WORDS.has(name)).toBe(true)
      expect(PORTABLE_RESERVED_WORDS.has(name)).toBe(true)
    }
    for (const name of ['lambda', 'nonlocal', 'type', '_']) {
      expect(RESERVED_BINDING_WORDS.has(name)).toBe(false)
      expect(PORTABLE_RESERVED_WORDS.has(name)).toBe(true)
    }
    expect(PORTABLE_RESERVED_WORDS.has('tools')).toBe(false)
  })
})
