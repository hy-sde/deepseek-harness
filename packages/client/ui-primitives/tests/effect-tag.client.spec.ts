// @vitest-environment jsdom
/**
 * Effect-port render equivalence: the Effect `TagEffect` must render the same
 * DOM shape as the React `Tag` (span + `tag` class + `data-tone`), so both
 * engines stay visually identical while the dual runtime stands.
 */
import { describe, expect, it } from 'vitest'
import { EffectRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { StoredEntry } from '@deepseek-ai/dsh-client-ui-slots'
import { TagEffect } from '../src/Tag.component.ts'
import css from '../src/Tag.module.css'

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
  const mount = renderer.mount('t.effect.tag', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

describe('TagEffect', () => {
  it('renders a span.tag with data-tone', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TagEffect, { label: 'Built-in', tone: 'solid' })
    const tag = container.querySelector('span')
    expect(tag).not.toBeNull()
    expect(tag?.classList.contains(css.tag!)).toBe(true)
    expect(tag?.getAttribute('data-tone')).toBe('solid')
    expect(tag?.textContent).toBe('Built-in')
    mount.dispose()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('span')).toBeNull()
  })

  it('defaults the tone to outline', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TagEffect, { label: 'x' })
    expect(container.querySelector('span')?.getAttribute('data-tone')).toBe('outline')
    mount.dispose()
  })

  it('carries a caller class alongside its own', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TagEffect, { label: 'x', className: 'placed' })
    const tag = container.querySelector('span')
    expect(tag?.classList.contains('placed')).toBe(true)
    expect(tag?.classList.contains(css.tag!)).toBe(true)
    mount.dispose()
  })
})
