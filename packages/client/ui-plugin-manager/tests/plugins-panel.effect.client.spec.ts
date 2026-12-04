// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { Effect, Exit } from 'effect'
import { Scope } from 'effect'
import { BrowserHost } from '@effect/ui/html'

import { PluginManagerPageEffect } from '../src/client/PluginManagerPage.component.ts'
import type { PluginManagerPageEffectProps, PluginManagerEffectState } from '../src/client/PluginManagerPage.component.ts'
import { PluginsPanelIconEffect } from '../src/client/PluginsPanelIcon.component.ts'
import type { PluginManagerLocaleKey } from '../src/client/locales.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import cssPage from '../src/client/PluginManagerPage.module.css'

const LABELS: Partial<Record<PluginManagerLocaleKey, string>> = {
  'title': 'Plugins',
  'intro': 'Install, enable, and configure plugins',
  'infoLabel': 'About plugins',
  'refresh': 'Refresh',
  'addPlugin': 'Add plugin',
  'chooseAddMethod': 'Choose how to add a plugin',
}

const t = ((key: PluginManagerLocaleKey) => LABELS[key] ?? (key as string)) as unknown as TranslateNS<'pluginManager'>

const state: PluginManagerEffectState = { status: 'ready', refreshing: false }

const props: PluginManagerPageEffectProps = {
  state,
  onRefresh: () => { },
  t,
}

let scopes: Scope.Closeable[] = []

async function mount(
  component: unknown,
  mountProps: unknown,
  key: string,
): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  await new Promise<void>((resolve) => {
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(component as never, mountProps as never, container, {
            head: false,
            key: `${key}-${scopes.length}`,
          })
          yield* Effect.never
        }) as Effect.Effect<void, never, Scope.Scope>,
        Scope.Scope,
        scope,
      ),
    )
    setTimeout(resolve, 80)
  })
  for (let i = 0; i < 50 && container.firstElementChild === null; i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  const root = container.firstElementChild
  if (root === null) {
    throw new Error(`mount ${key} produced no root element`)
  }
  return root as HTMLElement
}

describe('PluginManagerPageEffect (panel registrant twin)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    for (const scope of scopes) Effect.runSync(Scope.close(scope, Exit.void))
    scopes = []
    document.body.innerHTML = ''
  })

  it('renders the page shell with the React DOM shape and class names', async () => {
    const root = await mount(PluginManagerPageEffect, props, 'plugin-shell')
    expect(root.getAttribute('data-plugin-panel')).toBe('')
    expect(root.className).toBe(cssPage.page!)
    const heading = root.querySelector(`.${cssPage.pageHeading!.split(' ')[0]!}`)
    expect(heading?.querySelector('h1')?.textContent).toBe('Plugins')
    expect(heading?.querySelector(`.${cssPage.pageIntro!.split(' ')[0]!}`)?.textContent).toContain('Install, enable, and configure plugins')
    expect(root.querySelector(`.${cssPage.toolbar!.split(' ')[0]!}`)).not.toBeNull()
    expect(root.querySelector(`.${cssPage.addGroup!.split(' ')[0]!}`)?.getAttribute('role')).toBe('group')
  })

  it('hides the toolbar while the catalog loads and flags the panel busy', async () => {
    const root = await mount(PluginManagerPageEffect, { ...props, state: { ...state, status: 'loading' } }, 'plugin-loading')
    expect(root.getAttribute('aria-busy')).toBe('true')
    expect(root.querySelector(`.${cssPage.toolbar!.split(' ')[0]!}`)?.getAttribute('hidden')).toBe('true')
  })

  it('forwards the refresh button to the owner callback', async () => {
    const calls: string[] = []
    const root = await mount(PluginManagerPageEffect, { ...props, onRefresh: () => { calls.push('refresh') } }, 'plugin-refresh')
    const refreshButton = root.querySelector('button[aria-label="Refresh"]')
    expect(refreshButton).not.toBeNull()
    ;(refreshButton as HTMLElement).click()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(calls).toEqual(['refresh'])
  })

  it('disables refresh while a refresh is in flight', async () => {
    const root = await mount(PluginManagerPageEffect, { ...props, state: { ...state, refreshing: true } }, 'plugin-refreshing')
    const refreshButton = root.querySelector('button[aria-label="Refresh"]')
    expect(refreshButton?.getAttribute('aria-busy')).toBe('true')
    expect(refreshButton?.getAttribute('disabled')).toBe('true')
  })

  it('labels the add-plugin group and method affordance', async () => {
    const root = await mount(PluginManagerPageEffect, props, 'plugin-add')
    const addPrimary = root.querySelector('button[aria-label="Add plugin"]')
    const addMore = root.querySelector('button[aria-label="Choose how to add a plugin"]')
    expect(addPrimary).not.toBeNull()
    expect(addMore?.getAttribute('aria-haspopup')).toBe('menu')
    expect(addMore?.querySelector('use')?.getAttribute('href')).toBe('#dsw-icon-chevron-down-outline-regular')
  })

  it('renders the sidebar glyph span-free icon at the owner size', async () => {
    const root = await mount(PluginsPanelIconEffect, { size: 18, active: true }, 'plugin-icon')
    const svg = root.matches('svg[data-icon="dsw-icon-plugin-pinwheel-outline-regular"]') ? root : root.querySelector('svg[data-icon="dsw-icon-plugin-pinwheel-outline-regular"]')
    expect(svg).not.toBeNull()
    expect(svg?.getAttribute('width')).toBe('18')
    expect(svg?.getAttribute('height')).toBe('18')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg?.querySelector('use')?.getAttribute('href')).toBe('#dsw-icon-plugin-pinwheel-outline-regular')
  })
})
