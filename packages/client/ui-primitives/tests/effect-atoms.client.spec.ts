// @vitest-environment jsdom
/**
 * Effect-port render equivalence for Pill, StateDot, and ShortcutKeys: each
 * Effect component must render the same DOM shape as its React twin (tag
 * names, CSS-module classes, data attributes) so both engines stay visually
 * identical while the dual runtime stands.
 */
import { describe, expect, it } from 'vitest'
import { EffectRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { StoredEntry } from '@deepseek-ai/dsh-client-ui-slots'
import cssPill from '../src/Pill.module.css'
import cssDot from '../src/StateDot.module.css'
import cssKeys from '../src/ShortcutKeys.module.css'
import { PillEffect } from '../src/Pill.component.ts'
import { StateDotEffect } from '../src/StateDot.component.ts'
import { ShortcutKeysEffect } from '../src/ShortcutKeys.component.ts'

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: StoredEntry = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

/** Mount one component into `container` and wait for the first commit. */
async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('t.effect.atoms', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

describe('PillEffect', () => {
  it('renders an inert span.pill', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PillEffect, { label: 'Beta', interactive: false })
    const pill = container.querySelector(`span.${cssPill.pill}`)
    expect(pill).not.toBeNull()
    expect(pill?.classList.contains(cssPill.interactive!)).toBe(false)
    expect(pill?.textContent).toBe('Beta')
    expect(container.querySelector('button')).toBeNull()
    mount.dispose()
  })

  it('renders an interactive button.pill.interactive', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, PillEffect, { label: 'Beta', interactive: true })
    const pill = container.querySelector(`button.${cssPill.pill}.${cssPill.interactive}`)
    expect(pill).not.toBeNull()
    expect(pill?.getAttribute('type')).toBe('button')
    mount.dispose()
  })

  it('carries the active class only when active', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const inert = await mountEffect(container, PillEffect, { label: 'x', active: true })
    expect(container.querySelector(`span.${cssPill.pill}`)?.classList.contains(cssPill.active!)).toBe(true)
    inert.dispose()
    container.textContent = ''
    const off = await mountEffect(container, PillEffect, { label: 'x' })
    expect(container.querySelector(`span.${cssPill.pill}`)?.classList.contains(cssPill.active!)).toBe(false)
    off.dispose()
  })
})

describe('StateDotEffect', () => {
  it('renders the ongoing spinner svg with data-state', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, StateDotEffect, { state: 'ongoing' })
    const spinner = container.querySelector(`svg.${cssDot.spinner}`)
    expect(spinner).not.toBeNull()
    expect(spinner?.getAttribute('data-state')).toBe('ongoing')
    expect(spinner?.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(spinner?.querySelector('circle')).not.toBeNull()
    mount.dispose()
  })

  it.each(['done', 'warning', 'error', 'idle'] as const)('renders a span.dot for %s', async (state) => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, StateDotEffect, { state })
    const dot = container.querySelector(`span.${cssDot.dot}`)
    expect(dot).not.toBeNull()
    expect(dot?.getAttribute('data-state')).toBe(state)
    mount.dispose()
  })

  it('renders step appearance with the check glyph for done', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, StateDotEffect, { state: 'done', appearance: 'step' })
    const step = container.querySelector(`span.${cssDot.step}`)
    expect(step).not.toBeNull()
    expect(step?.getAttribute('data-state')).toBe('done')
    expect(step?.querySelector('svg[data-icon]')?.getAttribute('data-icon')).toContain('check')
    mount.dispose()
  })
})

describe('ShortcutKeysEffect', () => {
  it('renders kbd.key chips in key order', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, ShortcutKeysEffect, { keys: ['⌘', 'K'] })
    const keys = container.querySelectorAll(`span.${cssKeys.keys} kbd.${cssKeys.key}`)
    expect(keys.length).toBe(2)
    expect(keys[0]?.textContent).toBe('⌘')
    expect(keys[1]?.textContent).toBe('K')
    mount.dispose()
  })

  it('renders + as kbd.separator', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, ShortcutKeysEffect, { keys: ['⌘', '+', 'K'] })
    expect(container.querySelector(`span.${cssKeys.keys} kbd.${cssKeys.separator}`)?.textContent).toBe('+')
    expect(container.querySelectorAll(`kbd.${cssKeys.key}`).length).toBe(2)
    mount.dispose()
  })

  it('carries the tooltip variant classes', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, ShortcutKeysEffect, { keys: ['⌘', '+', 'K'], variant: 'tooltip' })
    const keys = container.querySelector(`span.${cssKeys.keys}`)
    expect(keys?.classList.contains(cssKeys.tooltip!)).toBe(true)
    expect(keys?.classList.contains(cssKeys.joined!)).toBe(true)
    mount.dispose()
  })
})
