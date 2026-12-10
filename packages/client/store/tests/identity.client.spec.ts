/** Reference equality for values carrying renderer-unreadable graphs. */
import { Equal, Hash } from 'effect'
import { describe, expect, it } from 'vitest'
import { identityEqual, identityValue } from '../src/identity.ts'

/** A value whose fields fail the test if a structural walk reads them. */
function opaque(): { readonly opened: never } {
  return {
    get opened(): never {
      throw new Error('a structural walk read the value')
    },
  }
}

describe('identity equality', () => {
  it('answers equality and hashing without reading the marked value', () => {
    const first = identityEqual(opaque())
    const second = identityEqual(opaque())
    expect(Equal.equals(first, first)).toBe(true)
    expect(Equal.equals(first, second)).toBe(false)
    expect(Hash.hash(first)).not.toBe(Hash.hash(second))
  })

  it('keeps one hash for a value it already marked', () => {
    const value = identityEqual({ field: 1 })
    const hash = Hash.hash(value)
    expect(identityEqual(value)).toBe(value)
    expect(Hash.hash(value)).toBe(hash)
  })

  it('marks an owner value but leaves primitives and marked values alone', () => {
    const plain = { field: 1 }
    expect(identityValue(plain)).toBe(plain)
    expect(Equal.equals(plain, { field: 1 })).toBe(false)
    expect(identityValue('text')).toBe('text')
    expect(identityValue(null)).toBe(null)
    const marked = identityEqual({ field: 2 })
    expect(identityValue(marked)).toBe(marked)
  })
})
