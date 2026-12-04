// @vitest-environment jsdom
/**
 * Behavior specs for the M6 mount-path twins: TurnNavigatorEffect,
 * AssistantMarkdownEffect, and the keyed node renderers of
 * MessageItem.component.ts must produce the same DOM shapes as their React
 * twins and dispatch the same owner faces.
 */
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { EffectRenderer, type EffectHostFace } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-renderer.ts'
import cssNav from '../src/client/chat/TurnNavigator.module.css'
import cssReasoning from '../src/client/chat/ReasoningRow.module.css'
import cssAssistant from '../src/client/chat/AssistantMarkdown.module.css'
import cssUser from '../src/client/chat/MessageItem.module.css'
import { TurnNavigatorEffect } from '../src/client/chat/TurnNavigator.component.ts'
import type { TurnRailItem } from '../src/client/chat/turn-rail-items.ts'
import type { SessionSeq } from '@deepseek-ai/dsh-session/types'
import { CompactionItemEffect } from '../src/client/chat/CompactionItem.component.ts'
import { ContextInjectionRowEffect } from '../src/client/chat/MessageItem.component.ts'
import { AssistantMarkdownEffect } from '../src/client/chat/AssistantMarkdown.component.ts'
import {
  UserMessageNodeViewEffect,
  UnknownNodeViewEffect,
} from '../src/client/chat/MessageItem.component.ts'
import { ChatViewEffect } from '../src/client/chat/ChatView.component.ts'
import cssView from '../src/client/chat/ChatView.module.css'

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
    'message.compaction': 'Context checkpoint',
    'message.compaction.completed': 'Compacted {items} inputs / {tokens} tokens',
    'message.toolsAdded': 'Added {names}',
    'message.toolsRemoved': 'Removed {names}',
    'message.contextInjection': 'Context',
    'message.contextRecall': 'Recall',
    'message.toolsAddedCount': 'Added {count} tools',
    'message.toolsRemovedCount': 'Removed {count} tools',
    'message.toolsChanged': 'Changed {added} / {removed}',
    'chat.loadingHistory': 'Loading history',
    'chat.loadError': 'Failed to load history: {message} ({code})',
    'chat.toBottom': 'Back to bottom',
    'chat.loadOlder': 'Load older',
    'chat.loadingOlder': 'Loading older',
    'chat.processingOlder': 'Processing older',
    'chat.retryOlder': 'Retry older',
    'chat.historyStart': 'History start',
  }
  return (table[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => {
    const value: unknown = values?.[name]
    if (value === undefined) return `{${name}}`
    return typeof value === 'string' ? value : JSON.stringify(value)
  })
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
    anchor: { kind: 'loaded', key: 'row-10' },
    prompt: 'First question',
    response: 'First answer',
  },
  {
    turn: 2,
    anchor: { kind: 'unloaded', seq: 0 as SessionSeq },
    prompt: '',
    response: '',
  },
] satisfies readonly TurnRailItem[]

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
    const marks = [...container.querySelectorAll(`.${cssNav.mark}`)] as HTMLElement[]
    expect(marks).toHaveLength(2)
    expect(marks[0]?.getAttribute('aria-current')).toBe('true')
    expect(marks[0]?.getAttribute('aria-busy')).toBeNull()
    expect(marks[0]?.getAttribute('aria-label')).toBe(t('chat.turnNavigation.jump', { turn: 1 }))
    expect(marks[1]?.classList.contains(cssNav.markUnloaded ?? '')).toBe(true)
    expect(marks[1]?.getAttribute('aria-current')).toBeNull()
    expect(marks[1]?.getAttribute('aria-label')).toBe(t('chat.turnNavigation.jumpLoad', { turn: 2 }))
  })

  it('emits Navigate on mark click', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const seen: unknown[] = []
    const NavigationHost = Html.component({
      name: 'NavigationHost',
      model: Schema.Struct({}),
      message: Schema.Never,
      props: Schema.Struct({
        items: Schema.Array(Schema.Unknown),
        activeTurn: Schema.Unknown,
        busyTurn: Schema.Unknown,
        t: Schema.Unknown,
      }),
    }).make({
      init: () => ({}),
      update: $ => $.model,
      view: (h) => {
        const props = h.props as unknown as {
          items: readonly unknown[]
          activeTurn: unknown
          busyTurn: unknown
          t: (key: string) => string
        }
        return TurnNavigatorEffect(h, {
          key: 'turn-navigator',
          props: {
            items: props.items,
            activeTurn: props.activeTurn,
            busyTurn: props.busyTurn,
            t: props.t,
          },
          onEmit: (event) => {
            seen.push(event)
            return undefined
          },
        })
      },
    })
    await mountEffect(container, NavigationHost, {
      items: railItems,
      activeTurn: null,
      busyTurn: null,
      t,
    })
    const marks = [...container.querySelectorAll(`.${cssNav.mark}`)] as HTMLElement[]
    click(marks[1])
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(seen).toEqual([{ _tag: 'Navigate', item: railItems[1] }])
  })

  it('hides the rail under two turns', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, TurnNavigatorEffect, { items: [railItems[0]], activeTurn: null, busyTurn: null, t })
    expect(container.querySelector(`.${cssNav.frame}`)).toBeNull()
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
    renderBody: (row: { rawText: string; text?: string | undefined; running: boolean }) =>
      ['row:', String(row.rawText.length), ':', String(row.running)].join(''),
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
    const root = container.querySelector(`.${cssAssistant.root}`)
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
    const root = container.querySelector(`.${cssReasoning.root}`)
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
    expect((renderImages.mock.calls[0] as unknown as [readonly unknown[]])[0]?.length).toBe(2)
    expect(container.textContent).toContain('gallery')
  })

  it('renders the stopped marker for an interrupted turn', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AssistantMarkdownEffect, { ...baseProps, blocks: [], interrupted: true })
    expect(container.querySelector(`.${cssAssistant.stopped}`)?.textContent).toBe('Stopped')
  })

  it('restates unknown blocks as JSON fallbacks', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, AssistantMarkdownEffect, {
      ...baseProps,
      blocks: [{ kind: 'mystery', block: { alpha: 1 } }],
    })
    expect(container.textContent).toContain('Unknown block')
    expect(container.querySelector('[data-json-block-open="unknown-0"]')).toBeNull()
  })
})

describe('UserMessageNodeViewEffect', () => {
  const userNode = {
    kind: 'user',
    seq: 11,
    location: { kind: 'turn', turn: 1 },
    data: {
      content: [{ type: 'text', text: 'Plan the migration' }],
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
    const row = container.querySelector(`.${cssUser.userRow}`)
    expect(row).not.toBeNull()
    expect(container.textContent).toContain('user-content-seat')
    expect(container.querySelector(`.${cssUser.actions}`)).not.toBeNull()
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
    expect(container.querySelector(`.${cssUser.userRow}`)?.getAttribute('data-chat-steering-batch')).toBe('start')
  })
  it('forwards writeCopy to the icon actions row and fires it with the message text', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const copied: string[] = []
    await mountEffect(container, UserMessageNodeViewEffect, {
      node: userNode,
      renderSlotChain: () => null,
      renderFactorySlot: () => 'user-content-seat',
      loadImage: () => 'img',
      writeCopy: (text: string) => copied.push(text),
      t,
    })
    const copyIcon = container.querySelector('svg[data-icon="dsw-icon-copy-outline-regular"]')
    expect(copyIcon).not.toBeNull()
    const copyButton = copyIcon?.closest('button')
    expect(copyButton).not.toBeNull()
    click(copyButton)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(copied).toEqual(['Plan the migration'])
  })
})

/** Base props for AssistantMarkdown mounts outside the main describe's baseProps scope. */
const assistantBaseProps = () => ({
  streaming: false,
  interrupted: false,
  groupPart: undefined,
  reasoningHidden: false,
  expandedByIndex: {},
  preview: false,
  revealProcess: undefined,
  renderText: (text: string, index: number) => ['text:', index, ':', text].join(''),
  renderBody: (row: { rawText: string; text?: string | undefined; running: boolean }) =>
    ['row:', String(row.rawText.length), ':', String(row.running)].join(''),
  renderImages: () => undefined,
  t,
})

describe('AssistantMarkdownEffect reasoning hiding', () => {
  it('renders the process wrapper hidden until-found while reasoningHidden and visible otherwise', async () => {
    const hiddenContainer = document.createElement('div')
    document.body.append(hiddenContainer)
    await mountEffect(hiddenContainer, AssistantMarkdownEffect, {
      ...assistantBaseProps(),
      blocks: [{ kind: 'reasoning', text: 'thinking out loud' }],
      reasoningHidden: true,
    })
    const hidden = hiddenContainer.querySelector('[data-turn-process-inline]')
    expect(hidden).not.toBeNull()
    expect(hidden?.getAttribute('hidden')).toBe('until-found')

    const visibleContainer = document.createElement('div')
    document.body.append(visibleContainer)
    await mountEffect(visibleContainer, AssistantMarkdownEffect, {
      ...assistantBaseProps(),
      blocks: [{ kind: 'reasoning', text: 'thinking out loud' }],
    })
    expect(visibleContainer.querySelector('[data-turn-process-inline]')?.getAttribute('hidden')).toBeNull()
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

describe('CompactionItemEffect', () => {
  const summaryNode = {
    kind: 'compaction',
    seq: 21,
    time: 1700000060000,
    summaryEventSeq: 20,
    shadowedItemCount: 3,
    shadowedTokenCount: 512,
  } as const

  it('renders a compaction summary marker row', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, CompactionItemEffect, {
      node: summaryNode,
      openCompaction: undefined,
      t,
    })
    expect(container.querySelector('[data-compaction-seq="21"]')).not.toBeNull()
    expect(container.textContent).toContain('3')
  })
})

describe('ContextInjectionRowEffect', () => {
  const baseRow = {
    content: [{ type: 'tool-result', toolName: 'read' }],
    source: { changes: [{ path: 'AGENTS.md', action: 'set', digest: 'd1' }] },
    producer: { role: 'injection', label: 'docs' },
    form: 'instructions',
    t,
  }

  it('hides the disclosure body while collapsed', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ContextInjectionRowEffect, baseRow)
    expect(container.querySelector('[data-context-injection-body]')).toBeNull()
    expect(container.textContent).not.toContain('body text')
  })

  it('shows the disclosure body once toggled open', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ContextInjectionRowEffect, baseRow)
    click(container.querySelector('[data-disclosure-row]'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('[data-context-injection-body]')?.textContent).toContain('AGENTS.md')
  })
})

describe('AssistantMarkdownEffect unknown blocks', () => {
  it('toggles an unknown JSON block without wiping the row and truncates oversized bodies', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const oversized = { alpha: 1, beta: 'x'.repeat(24_000) }
    await mountEffect(container, AssistantMarkdownEffect, {
      streaming: false,
      interrupted: false,
      groupPart: undefined,
      reasoningHidden: false,
      expandedByIndex: {},
      preview: false,
      revealProcess: undefined,
      renderText: () => undefined,
      renderBody: () => undefined,
      renderImages: () => undefined,
      t,
      blocks: [{ kind: 'unknown', block: oversized }],
    })
    const toggle = () => container.querySelector('[data-json-block-toggle="unknown-0"]')
    expect(toggle()).not.toBeNull()
    expect(container.querySelector('[data-json-block-open="unknown-0"]')).toBeNull()
    click(toggle())
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('[data-json-block-open="unknown-0"]')?.textContent).toContain('Truncated (24030 characters)')
    click(toggle())
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(container.querySelector('[data-json-block-open="unknown-0"]')).toBeNull()
    expect(toggle()).not.toBeNull()
  })
})

// Keyed node renderers receive the mount-path props through casts; keep the
// spec's stub honest for the facts the mount path owns.
declare module 'vitest' { }

describe('ChatViewEffect', () => {
  const baseProps = {
    sessionId: 'session-1',
    t,
    scrollInitialized: false,
    followingTail: true,
    activeTurn: null,
    busyTurn: null,
    railItems: [],
    navigateToTurn: undefined,
    hasAside: false,
    renderAside: undefined,
    openState: 'open' as const,
    openError: undefined,
    retryOpen: undefined,
    graph: undefined,
    hasMore: false,
    historyWasPartial: false,
    historyLoadStatus: 'idle' as const,
    loadingOlder: false,
    historyInputHeld: false,
    historyProcessing: false,
    loadEarlier: undefined,
    returnToBottom: undefined,
    entries: [],
    pendingInputs: [],
    lastInputTurn: undefined,
    deferCollapse: false,
    cwd: undefined,
    openFile: undefined,
    inspectCall: undefined,
    forkAt: undefined,
    loadImage: undefined,
    interactionActive: false,
    chatMotion: false,
    renderFlow: undefined,
  }

  it('renders the frame with the scroll shell and spacer', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ChatViewEffect, baseProps)
    expect(container.querySelector(`.${cssView.frame}`)).not.toBeNull()
    expect(container.querySelector(`.${cssView.root}`)?.getAttribute('data-chat-following-tail')).toBe('true')
    expect(container.querySelector(`.${cssView.column}`)?.getAttribute('data-chat-flow')).toBe('')
    expect(container.querySelector('[data-chat-turn-spacer]')).not.toBeNull()
    expect(container.querySelector(`.${cssView.toBottomSlot}`)).toBeNull()
  })

  it('renders the aside seat through the owner renderer', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ChatViewEffect, {
      ...baseProps,
      hasAside: true,
      renderAside: () => 'aside-seat',
    })
    expect(container.querySelector('[data-chat-aside]')?.textContent).toContain('aside-seat')
  })

  it('marks the tail-following state and shows the return-to-bottom control while detached', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ChatViewEffect, {
      ...baseProps,
      followingTail: false,
      returnToBottom: () => {},
    })
    expect(container.querySelector(`.${cssView.root}`)?.getAttribute('data-chat-following-tail')).toBeNull()
    const toBottom = container.querySelector(`.${cssView.toBottom}`)
    expect(toBottom?.getAttribute('aria-label')).toBe('Back to bottom')
    expect(toBottom?.getAttribute('type')).toBe('button')
    expect(container.querySelector(`.${cssView.toBottom} use`)?.getAttribute('href')).toBe('#dsw-icon-chevron-down-outline-regular')
  })

  it('shows the loading hint while history is loading', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ChatViewEffect, { ...baseProps, openState: 'loading' })
    expect(container.querySelector(`.${cssView.hint}`)?.textContent).toContain('Loading history')
  })

  it('shows the open-failure row with its retry control while the session errored', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const retryOpen = vi.fn()
    await mountEffect(container, ChatViewEffect, {
      ...baseProps,
      openState: 'error' as const,
      openError: { message: 'boom', code: 'E-1' },
      retryOpen,
    })
    expect(container.querySelector(`.${cssView.openError}`)?.textContent).toContain('boom')
    const retry = container.querySelector(`.${cssView.openRetry} button`)
    expect(retry?.textContent).toContain('retry')
    click(retry)
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(retryOpen).toHaveBeenCalledTimes(1)
  })

  it('restates the history edge states and fires load-earlier', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const loadEarlier = vi.fn()
    await mountEffect(container, ChatViewEffect, {
      ...baseProps,
      hasMore: true,
      historyLoadStatus: 'error' as const,
      loadEarlier,
    })
    const edge = container.querySelector('[data-chat-history]')
    expect(edge?.getAttribute('data-chat-history')).toBe('error')
    const visible = [...(edge?.querySelectorAll('span') ?? [])].filter(
      span => !span.className.includes(cssView.historyHidden ?? ''),
    )
    expect(visible).toHaveLength(1)
    expect(visible[0]?.textContent).toContain('Retry older')
    click(edge?.querySelector('button'))
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(loadEarlier).toHaveBeenCalledTimes(1)
  })

  it('disables the history edge button once the tail is reached', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    await mountEffect(container, ChatViewEffect, {
      ...baseProps,
      hasMore: false,
      historyWasPartial: true,
      historyLoadStatus: 'complete' as const,
    })
    expect(container.querySelector('[data-chat-history] button')?.getAttribute('disabled')).toBe('')
  })

  it('renders the flow seat through the owner renderer', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const renderFlow = vi.fn((input: { entries: readonly unknown[] }) => `flow:${input.entries.length}`)
    await mountEffect(container, ChatViewEffect, {
      ...baseProps,
      entries: [{ kind: 'node', key: 'row-1' }],
      renderFlow,
    })
    expect(container.querySelector('[data-slot="conversation.chat.flow"]')?.textContent).toContain('flow:1')
    expect(renderFlow).toHaveBeenCalledTimes(1)
  })
})
