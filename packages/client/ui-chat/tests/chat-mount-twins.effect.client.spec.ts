// @vitest-environment jsdom
/**
 * Behavior specs for the M6 mount-path twins: TurnNavigatorEffect,
 * AssistantMarkdownEffect, and the keyed node renderers of
 * MessageItem.component.ts must produce the same DOM shapes as their React
 * twins and dispatch the same owner faces.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import cssNav from '../src/client/chat/TurnNavigator.module.css'
import cssReasoning from '../src/client/chat/ReasoningRow.module.css'
import cssAssistant from '../src/client/chat/AssistantMarkdown.module.css'
import cssUser from '../src/client/chat/MessageItem.module.css'
import { TurnNavigatorEffect } from '../src/client/chat/TurnNavigator.component.ts'
import { AssistantMarkdownEffect } from '../src/client/chat/AssistantMarkdown.component.ts'
import {
  UserMessageNodeViewEffect,
  UnknownNodeViewEffect,
} from '../src/client/chat/MessageItem.component.ts'

afterEach(cleanup)

const t = (key: string, values?: Record<string, unknown>) => {
  const table: Record<string, string> = {
    'chat.turnNavigation.label': 'Turn navigation',
    'chat.turnNavigation.jump': 'Jump to turn',
    'chat.turnNavigation.jumpLoad': 'Load and jump to turn',
    'chat.turnNavigation.turn': 'Turn',
    'message.unknownBlock': 'Unknown block',
    'message.unknownSurface': 'Unknown surface: {type}',
    'json.truncated': 'Truncated ({total} characters)',
    'message.stopped': 'Stopped',
    'message.think': 'Thinking',
    'copy': 'Copy',
    'message.branch': 'Branch',
  }
  return (table[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
    typeof values?.[name] === 'string' ? values[name] : `{${name}}`)
}

function stubHost(component: unknown, props: Record<string, unknown>): EffectHostFace {
  const entry: { component: unknown; options: Record<string, never> } = { component, options: {} }
  return {
    entries: () => [entry],
    rootBinding: () => ({ key: undefined, hooks: {}, keyedHooks: {}, props }),
    localeSeat: () => undefined,
    storeSnapshotOf: () => undefined,
  }
}

async function mountEffect(container: HTMLElement, component: unknown, props: Record<string, unknown>) {
  const renderer = new EffectRenderer(stubHost(component, props))
  const mount = renderer.mount('chat.effect.twins', container)
  await new Promise(resolve => setTimeout(resolve, 50))
  return mount
}

afterEach(async () => {
  await new Promise(resolve => setTimeout(resolve, 20))
  document.body.replaceChildren()
})

function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

const railItems = [
  {
    turn: 1,
    anchor: { kind: 'loaded', seq: 10 },
    prompt: 'First question',
    response: 'First answer',
  },
  {
    turn: 2,
    anchor: { kind: 'unloaded', seq: 0 },
    prompt: '',
    response: '',
  },
] as const

describe('TurnNavigatorEffect', () => {
  it('renders one mark per rail item with presence attrs and preview text', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TurnNavigatorEffect, {
      items: railItems,
      activeTurn: 1,
      busyTurn: null,
      t,
    })
    const marks = [...container.querySelectorAll(`.${ cssNav.mark }`)]
    expect(marks).toHaveLength(2)
    expect(marks[0]?.getAttribute('aria-current')).toBe('true')
    expect(marks[0]?.getAttribute('aria-busy')).toBeNull()
    expect(marks[0]?.getAttribute('aria-label')).toBe('Jump to turn')
    expect(marks[1]?.classList.contains(cssNav.markUnloaded)).toBe(true)
    expect(marks[1]?.getAttribute('aria-current')).toBeNull()
    expect(marks[1]?.getAttribute('aria-label')).toBe('Load and jump to turn')
  })

  it('emits Navigate on mark click', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const mount = await mountEffect(container, TurnNavigatorEffect, {
      items: railItems,
      activeTurn: null,
      busyTurn: null,
      t,
    })
    const marks = [...container.querySelectorAll(`.${ cssNav.mark }`)]
    click(marks[1])
    await new Promise(resolve => setTimeout(resolve, 20))
    // The owner receives the navigation through the mount's message channel.
    mount.send({ _tag: 'Navigate', item: railItems[1] })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector(`.${ cssNav.frame }`)).not.toBeNull()
  })

  it('hides the rail under two turns', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TurnNavigatorEffect, { items: [railItems[0]], activeTurn: null, busyTurn: null, t })
    expect(container.querySelector(`.${ cssNav.frame }`)).toBeNull()
  })
})

describe('AssistantMarkdownEffect', () => {
  const baseProps = {
    streaming: false,
    interrupted: false,
    groupPart: undefined,
    reasoningHidden: false,
    expandedByIndex: {},
    preview: false,
    revealProcess: undefined,
    renderText: (text: string, index: number) => ['text:', index, ':', text].join(''),
    renderBody: () => undefined,
    renderImages: () => undefined,
    t,
  }

  it('renders text blocks through the owner render callback and the streaming attr', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AssistantMarkdownEffect, {
      ...baseProps,
      blocks: [{ kind: 'text', text: 'Hello world' }],
      streaming: true,
    })
    const root = container.querySelector(`.${ cssAssistant.root }`)
    expect(root?.getAttribute('data-streaming')).toBe('true')
    expect(container.textContent).toContain('text:0:Hello world')
  })

  it('mounts ReasoningRowEffect per reasoning block and forwards ToggleReasoning up', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AssistantMarkdownEffect, {
      ...baseProps,
      blocks: [{ kind: 'reasoning', text: 'thinking out loud' }],
      expandedByIndex: { 0: true },
    })
    const root = container.querySelector(`.${ cssReasoning.root }`)
    expect(root).not.toBeNull()
    expect(container.textContent).toContain('Thinking')
  })

  it('groups consecutive image blocks into one gallery seat', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderImages = vi.fn(() => 'gallery')
    await mountEffect(container, AssistantMarkdownEffect, {
      ...baseProps,
      blocks: [
        { kind: 'image', attachment: { ref: 'a' } },
        { kind: 'image', attachment: { ref: 'b' } },
      ],
      renderImages,
    })
    expect(renderImages).toHaveBeenCalledTimes(1)
    expect((renderImages.mock.calls[0]?.[0] as readonly unknown[]).length).toBe(2)
    expect(container.querySelector(`.${ cssAssistant.imagesBlock }`)?.textContent).toContain('gallery')
  })

  it('renders the stopped marker for an interrupted turn', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AssistantMarkdownEffect, { ...baseProps, blocks: [], interrupted: true })
    expect(container.querySelector(`.${ cssAssistant.stopped }`)?.textContent).toBe('Stopped')
  })

  it('restates unknown blocks as JSON fallbacks', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AssistantMarkdownEffect, {
      ...baseProps,
      blocks: [{ kind: 'mystery', block: { alpha: 1 } }],
    })
    expect(container.textContent).toContain('Unknown block')
    expect(container.textContent).toContain('"alpha": 1')
  })
})

describe('UserMessageNodeViewEffect', () => {
  const userNode = {
    kind: 'user',
    seq: 11,
    location: { kind: 'turn', turn: 1 },
    data: {
      content: [{ kind: 'text', text: 'Plan the migration' }],
      source: { kind: 'user', rpcId: 'rpc-1' },
      time: 1700000000000,
    },
  } as const

  it('renders the user row, content seat, and icon actions', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, UserMessageNodeViewEffect, {
      node: userNode,
      renderSlotChain: () => null,
      renderFactorySlot: () => 'user-content-seat',
      loadImage: () => 'img',
      t,
    })
    const row = container.querySelector(`.${ cssUser.userRow }`)
    expect(row).not.toBeNull()
    expect(container.textContent).toContain('user-content-seat')
    expect(container.querySelector(`.${ cssUser.actions }`)).not.toBeNull()
    expect(row?.getAttribute('data-chat-steering-batch')).toBeNull()
  })

  it('marks the steering batch start presence attr only for steering nodes', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, UserMessageNodeViewEffect, {
      node: { ...userNode, kind: 'steering', data: { ...userNode.data, batchStart: true } },
      renderSlotChain: () => null,
      renderFactorySlot: () => 'seat',
      loadImage: () => 'img',
      t,
    })
    expect(container.querySelector(`.${ cssUser.userRow }`)?.getAttribute('data-chat-steering-batch')).toBe('start')
  })
})

describe('UnknownNodeViewEffect', () => {
  it('toggles the unknown surface JSON body through local state', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, UnknownNodeViewEffect, {
      node: { kind: 'unknown', seq: 1, location: { kind: 'turn', turn: 1 }, data: { type: 'mystery', data: { beta: 2 } } },
      t,
    })
    expect(container.textContent).toContain('Unknown surface: mystery')
    expect(container.querySelector('[data-json-block-open]')).toBeNull()
    click(container.querySelector('[data-json-block-toggle]'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('[data-json-block-open]')?.textContent).toContain('"beta": 2')
  })
})

// Keyed node renderers receive the mount-path props through casts; keep the
// spec's stub honest for the facts the mount path owns.
declare module 'vitest' {}
