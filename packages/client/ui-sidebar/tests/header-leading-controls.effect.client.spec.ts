// @vitest-environment jsdom
/**
 * Behavior specs for the hidden-sidebar chrome twin: HeaderLeadingControlsEffect
 * must produce the same DOM shape as the React HeaderLeadingControls.tsx
 * (opener button + conditional New Session control) and route OpenSidebar /
 * OpenNewSession to the owner callbacks exactly like the React handlers.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import css from '../src/client/HeaderLeadingControls.module.css'
import { HeaderLeadingControlsEffect } from '../src/client/HeaderLeadingControls.component.ts'

afterEach(cleanup)

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(HeaderLeadingControlsEffect, props))
  const mount = renderer.mount('ui-sidebar.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

type TrackCall = { readonly menu_name: string; readonly position: string }

const baseProps = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  desktop: true,
  canStartSession: true,
  shortcut: { id: 'sidebar.toggle', keys: '⌘B', aria: 'Command+B' },
  newShortcut: { id: 'session.create', keys: '⌘N', aria: 'Command+N' },
  startSession: vi.fn(),
  toggleSidebar: vi.fn(),
  trackEntryClick: vi.fn<(attributes: TrackCall) => void>(),
  t: (key: string) => `t:${key}`,
  ...overrides,
})

describe('HeaderLeadingControlsEffect', () => {
  it('renders the opener and the New Session control with shortcut announcements', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, baseProps())

    const root = container.firstElementChild
    expect(root?.classList.contains(`${css.controls}`)).toBe(true)

    const opener = root?.querySelector('[data-sidebar-opener]')
    expect(opener?.getAttribute('aria-label')).toBe('t:toggle.open')
    expect(opener?.getAttribute('aria-keyshortcuts')).toBe('Command+B')
    expect(opener?.getAttribute('title')).toBe('t:toggle.open')

    const newSession = root?.querySelectorAll('button')[1]
    expect(newSession?.getAttribute('aria-label')).toBe('t:session.new.label')
    expect(newSession?.getAttribute('aria-keyshortcuts')).toBe('Command+N')
  })

  it('renders the opener alone when New Session is unavailable', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, baseProps({ desktop: false, canStartSession: false }))

    expect(container.querySelector('[data-sidebar-opener]')).not.toBeNull()
    expect(container.querySelectorAll('button')).toHaveLength(1)
  })

  it('routes OpenSidebar and OpenNewSession to the owner callbacks', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const toggleSidebar = vi.fn()
    const startSession = vi.fn()
    const trackEntryClick = vi.fn<(attributes: TrackCall) => void>()
    const mount = await mountEffect(container, baseProps({ toggleSidebar, startSession, trackEntryClick }))

    container.querySelector<HTMLElement>('[data-sidebar-opener]')?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(toggleSidebar).toHaveBeenCalledTimes(1)

    container.querySelectorAll<HTMLElement>('button')[1]?.click()
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(trackEntryClick).toHaveBeenCalledWith({ menu_name: 'new_session', position: 'titlebar' })
    expect(startSession).toHaveBeenCalledTimes(1)

    mount.send({ _tag: 'OpenSidebar' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(toggleSidebar).toHaveBeenCalledTimes(2)

    mount.send({ _tag: 'OpenNewSession' })
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(startSession).toHaveBeenCalledTimes(2)
  })
})
