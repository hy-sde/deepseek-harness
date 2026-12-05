// @vitest-environment jsdom
/**
 * Twin specs for the conversation skeleton twins: each mount asserts the
 * twin's DOM shape (classes, data attributes, tab strip) against a stub host
 * face, and the Session header twin's tab activation round-trip.
 */
import { cleanup } from '@testing-library/react'
import { beforeAll, afterAll, afterEach, describe, expect, it } from 'vitest'
import { ConversationContentEffect } from '../src/client/skeleton/ConversationContent.component.ts'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { ConversationHeaderEffect } from '../src/client/skeleton/ConversationHeader.component.ts'
import { ConversationRootEffect } from '../src/client/skeleton/ConversationRoot.component.ts'
import { ConversationPanelEffect } from '../src/client/skeleton/ConversationPanel.component.ts'
import { ConversationSessionEffect } from '../src/client/skeleton/ConversationSession.component.ts'
import {
  ConversationSessionHeaderEffect,
  type ConversationSessionHeaderTab,
} from '../src/client/skeleton/ConversationSessionHeader.component.ts'
import css from '../src/client/skeleton/ConversationRoot.module.css'
import type { EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import { EffectRenderer } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  return {
    entries: () => [{ component, options: {} }],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(
  container: HTMLElement,
  component: unknown,
  props: Record<string, unknown>,
): Promise<ReturnType<EffectRenderer['mount']>> {
  const mount = new EffectRenderer(stubHost(component, props)).mount(
    'conversation.effect.twins',
    container,
  )
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

describe('conversation skeleton twins', () => {
  beforeAll(() => {
    window.matchMedia ??= (() => ({ matches: false, addEventListener: () => { }, removeEventListener: () => { } })) as never
  })
  afterAll(() => {
    delete (window as { matchMedia?: unknown }).matchMedia
  })
  afterEach(cleanup)
  afterEach(async () => {
    await new Promise(resolve => setTimeout(resolve, 20))
    document.body.replaceChildren()
  })

  it('renders the root frame with the resolved phase', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationRootEffect, { phase: 'hero' })
    const root = container.querySelector('div')
    expect(root?.getAttribute('data-phase')).toBe('hero')
    expect(root?.classList.contains(css.root!)).toBe(true)
  })

  it('renders the blank header variant', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationHeaderEffect, { blank: true })
    const header = container.querySelector('header')
    expect(header?.classList.contains(css.header!)).toBe(true)
    expect(header?.classList.contains(css.headerBlank!)).toBe(true)
    expect(header?.hasAttribute('data-window-drag')).toBe(true)
  })

  it('renders the content body frame with composer seat', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationContentEffect, { variant: 'main', phase: 'active' })
    const body = container.querySelector('[data-conversation-content]')
    expect(body?.getAttribute('data-content-phase')).toBe('active')
    expect(body?.classList.contains(css.body!)).toBe(true)
    const seat = container.querySelector('[data-composer-seat]')
    expect(seat?.getAttribute('data-conversation-region')).toBe('composer')
    expect(container.querySelector('[data-conversation-scroll]')).not.toBeNull()
  })

  it('renders the embedded content body variant', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationContentEffect, { variant: 'embedded', phase: 'active' })
    expect(container.querySelector('[data-conversation-content]')?.classList.contains(css.embeddedBody!)).toBe(true)
  })

  it('renders an empty session view while the session is blank', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationSessionEffect, { blank: true })
    expect(container.querySelector(`.${css.viewArea}`)).toBeNull()
  })

  it('renders the session view area when the gate passes', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationSessionEffect, { blank: false })
    expect(container.querySelector(`.${css.viewArea}`)).not.toBeNull()
  })

  it('renders the session header tab strip with roles and selection', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const tabs: readonly ConversationSessionHeaderTab[] = [
      { id: 'chat', label: 'Chat', active: true },
      { id: 'history', label: 'History', active: false },
    ]
    await mountEffect(container, ConversationSessionHeaderEffect, { hideChrome: false, tabs })
    const strip = container.querySelector('[data-conversation-tabs]')
    expect(strip?.getAttribute('role')).toBe('tablist')
    const tabButtons = strip?.querySelectorAll('button[role="tab"]') ?? []
    expect(tabButtons.length).toBe(2)
    expect(tabButtons[0]?.getAttribute('aria-selected')).toBe('true')
    expect(tabButtons[0]?.classList.contains(css.tabActive!)).toBe(true)
    expect(tabButtons[1]?.getAttribute('aria-selected')).toBe('false')
    expect(tabButtons[1]?.textContent).toContain('History')
  })

  it('forwards tab activation as SelectTab events', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const seen: unknown[] = []
    const tabs: readonly ConversationSessionHeaderTab[] = [
      { id: 'chat', label: 'Chat', active: true },
      { id: 'history', label: 'History', active: false },
    ]
    // The twin reports tab activation as an event, so the spec mounts it as a
    // child of a wrapper component whose onEmit captures the round-trip.
    const HeaderHost = Html.component({
      name: 'HeaderHost',
      model: Schema.Struct({}),
      message: Schema.Never,
      props: Schema.Struct({ hideChrome: Schema.Boolean, tabs: Schema.Array(Schema.Unknown) }),
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        const props = h.props as unknown as { hideChrome: boolean; tabs: readonly ConversationSessionHeaderTab[] }
        return ConversationSessionHeaderEffect(h, {
          key: 'session-header',
          props: { hideChrome: props.hideChrome, tabs: props.tabs },
          onEmit: (event) => {
            seen.push(event)
            return undefined
          },
        })
      },
    })
    await mountEffect(container, HeaderHost, { hideChrome: false, tabs })
    const tabButtons = container.querySelectorAll('button[role="tab"]')
    tabButtons[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(seen).toEqual([{ _tag: 'SelectTab', id: 'history' }])
  })

  it('hides the tab strip while chrome is hidden', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationSessionHeaderEffect, {
      hideChrome: true,
      tabs: [{ id: 'chat', label: 'Chat', active: true }],
    })
    expect(container.querySelector('[data-conversation-tabs]')).toBeNull()
    expect(container.querySelector(`.${css.titleCluster}`)).toBeNull()
  })

  it('renders the main occupant seat frame', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ConversationPanelEffect, {
      renderConversation: () => 'conversation-child',
    })
    expect(container.textContent).toContain('conversation-child')
  })
})
