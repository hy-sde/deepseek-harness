// @vitest-environment jsdom
/** ReferenceChip visual face: icon selection per appearance, trigger marker fallback, invalid styling. */
import { afterEach, describe, expect, it } from 'vitest'
import { ReferenceChip } from '../src/client/input/editor/ReferenceChip.ts'
import { mountNative, type NativeMount } from './native-harness.ts'

const mounts: NativeMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0)) await mount.dispose()
  document.body.replaceChildren()
})

async function chip(props: Parameters<typeof ReferenceChip>[1]['props']) {
  const mount = await mountNative(ReferenceChip, { ...props })
  mounts.push(mount)
  return mount
}

describe('ReferenceChip', () => {
  it('renders the domain icon and the label', async () => {
    const mount = await chip({ label: 'Research notes', appearance: 'session', invalid: false })
    const root = mount.container.firstElementChild!
    expect(root.getAttribute('title')).toBe('Research notes')
    expect(root.querySelector('svg')).not.toBeNull()
    expect(root.textContent).toBe('Research notes')
  })

  it('falls back to the trigger marker without an appearance', async () => {
    const mount = await chip({ label: 'commit-helper', appearance: undefined, invalid: false })
    const root = mount.container.firstElementChild!
    expect(root.querySelector('svg')).toBeNull()
    expect(root.textContent).toBe('@commit-helper')
  })

  it('applies the invalid styling bit', async () => {
    const mount = await chip({ label: 'gone', appearance: 'folder', invalid: true })
    const root = mount.container.firstElementChild!
    expect([...root.classList].some(name => name.includes('invalid'))).toBe(true)
  })
})
