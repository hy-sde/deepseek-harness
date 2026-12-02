// @vitest-environment jsdom
/** The General Settings rows as Effect components: version label and the developer-tools toggle driven through messages. */

import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import { DeveloperToolsRowEffect } from '../src/client/DeveloperToolsRow.component.ts'
import { GeneralVersionRowEffect } from '../src/client/GeneralVersionRow.component.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en, params?: Record<string, string>) => {
  const copy = en[key]
  if (params === undefined) return copy
  return Object.entries(params).reduce((acc, [name, value]) => acc.replaceAll(`{${name}}`, value), copy)
}
function mountRow(
  component: typeof DeveloperToolsRowEffect | typeof GeneralVersionRowEffect,
  props: Record<string, unknown>,
) {
  const container = document.createElement('div')
  document.body.append(container)
  const host: EffectHostFace = {
    entries: () => [{ component, options: {} }],
    rootBinding: () => ({
      key: undefined,
      hooks: {},
      keyedHooks: {},
      props,
    }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
  const renderer = new EffectRenderer(host)
  const mount = renderer.mount('general.rows.effect', container)
  return { mount, container }
}

async function settle() {
  await new Promise(resolve => setTimeout(resolve, 50))
}

function text(container: HTMLElement, copy: string): string | null {
  const hit = [...container.querySelectorAll('p, span, div')]
    .find(el => el.textContent?.includes(copy) && (el.tagName !== 'DIV' || el.children.length === 0))
  return hit?.textContent ?? null
}

describe('Current version row (Effect)', () => {
  it('renders the localized release label', async () => {
    const { container } = mountRow(GeneralVersionRowEffect, { version: '1.2.3-rc.4', t })
    await settle()
    expect(text(container, 'Current version: 1.2.3-rc.4')).toBe('Current version: 1.2.3-rc.4')
    expect(container.querySelector('button')).toBeNull()
  })

  it('renders nothing when a partial build has no version metadata', async () => {
    const { container } = mountRow(GeneralVersionRowEffect, { version: undefined, t })
    await settle()
    expect(container.querySelector('.row')).toBeNull()
  })
})

describe('Developer tools row (Effect)', () => {
  it('renders the toggle with the accepted setting', async () => {
    const face = { setEnabled: vi.fn() }
    const { container } = mountRow(DeveloperToolsRowEffect, { enabled: false, face, t })
    await settle()
    const toggle = container.querySelector('button[role=switch]')
    expect(toggle?.getAttribute('aria-checked')).toBe('false')
    expect(toggle?.hasAttribute('disabled')).toBe(false)
    expect(text(container, en['developerTools.title'])).not.toBeNull()
    expect(text(container, en['developerTools.description'])).not.toBeNull()
    expect(container.querySelector('[role=alert]')).toBeNull()
  })

  it('enters busy on toggle and reports the request to the owner face', async () => {
    const face = { setEnabled: vi.fn() }
    const { mount, container } = mountRow(DeveloperToolsRowEffect, { enabled: false, face, t })
    await settle()
    mount.send({ _tag: 'Toggle', next: true })
    await settle()
    expect(container.querySelector('button[role=switch]')?.hasAttribute('disabled')).toBe(true)
    expect(container.querySelector('[role=alert]')).toBeNull()
  })

  it('reports a failed write and clears busy', async () => {
    const face = { setEnabled: vi.fn() }
    const { mount, container } = mountRow(DeveloperToolsRowEffect, { enabled: false, face, t })
    await settle()
    mount.send({ _tag: 'Toggle', next: true })
    mount.send({ _tag: 'SaveFailed' })
    await settle()
    expect(container.querySelector('button[role=switch]')?.hasAttribute('disabled')).toBe(false)
    expect(text(container, en['developerTools.error'])).toBe(en['developerTools.error'])
    expect(container.querySelector('[role=alert]')?.getAttribute('role')).toBe('alert')
  })

  it('clears busy and failed state on a completed save', async () => {
    const face = { setEnabled: vi.fn() }
    const { mount, container } = mountRow(DeveloperToolsRowEffect, { enabled: true, face, t })
    await settle()
    mount.send({ _tag: 'Toggle', next: false })
    mount.send({ _tag: 'SaveFailed' })
    mount.send({ _tag: 'SaveDone' })
    await settle()
    expect(container.querySelector('button[role=switch]')?.getAttribute('aria-checked')).toBe('true')
    expect(container.querySelector('button[role=switch]')?.hasAttribute('disabled')).toBe(false)
    expect(container.querySelector('[role=alert]')).toBeNull()
  })
})
