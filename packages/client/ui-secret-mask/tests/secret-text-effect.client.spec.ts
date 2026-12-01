// @vitest-environment jsdom
/**
 * Effect-port render equivalence for the masked credential renderer: the Effect
 * component renders the same DOM shape as the React SecretText ([data-secret]
 * run, toggle button with aria-pressed and an svg glyph) and re-masks when a
 * different credential reuses the mounted element.
 */
import { describe, expect, it } from 'vitest'
import { EffectRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import type { StoredEntry } from '@deepseek-ai/dsh-client-ui-slots'
import { SecretTextEffect } from '../src/client/SecretText.component.ts'
import css from '../src/client/SecretText.module.css'

// Assembled at run time so the repository holds no literal in a credential format.
const KEY = ['sk', '-', '0123456789abcdef0123456789abcdef'].join('')
const OTHER = ['sk', '-', 'fedcba9876543210fedcba9876543210'].join('')
const masked = (value: string): string => value.slice(0, 8) + '*'.repeat(value.length - 8)

function stubHost(raw: string): EffectHostFace {
  const entry: StoredEntry = { component: SecretTextEffect, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({
      key: undefined,
      hooks: {},
      keyedHooks: {},
      props: {
        masked: masked(raw),
        raw,
        interactive: true,
        revealLabel: 'Show secret',
        hideLabel: 'Hide secret',
      },
    }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

/** Mount the renderer into `container` and wait for the first commit. */
async function mountEffect(container: HTMLElement, raw: string) {
  const renderer = new EffectRenderer(stubHost(raw))
  const mount = renderer.mount('t.effect.secret-text', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

describe('SecretTextEffect', () => {
  it('draws only the masked form with its toggle control', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, KEY)
    const run = container.querySelector('[data-secret]')
    expect(run?.textContent).toBe(masked(KEY))
    const reveal = container.querySelector('button[aria-pressed="false"]')
    expect(reveal).not.toBeNull()
    expect(reveal?.getAttribute('aria-label')).toBe('Show secret')
    expect(reveal?.querySelector('svg')).not.toBeNull()
    mount.dispose()
  })

  it('reveals and re-masks through the Toggle message', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, KEY)
    const run = container.querySelector('[data-secret]')
    expect(run?.textContent).toBe(masked(KEY))
    expect(run?.querySelector(`span.${css.mask}`)).not.toBeNull()

    mount.send({ _tag: 'Toggle' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(run?.textContent).toBe(KEY)
    const hide = container.querySelector('button[aria-pressed="true"]')
    expect(hide?.getAttribute('aria-label')).toBe('Hide secret')

    mount.send({ _tag: 'Toggle' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(run?.textContent).toBe(masked(KEY))
    mount.dispose()
  })

  it('starts masked again when a different credential reuses the mounted element', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, KEY)
    mount.send({ _tag: 'Toggle' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('[data-secret]')?.textContent).toBe(KEY)

    mount.setProps({ masked: masked(OTHER), raw: OTHER, interactive: true, revealLabel: 'Show secret', hideLabel: 'Hide secret' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(container.querySelector('[data-secret]')?.textContent).toBe(masked(OTHER))
    expect(container.querySelector('button[aria-pressed="false"]')).not.toBeNull()
    mount.dispose()
  })
})
