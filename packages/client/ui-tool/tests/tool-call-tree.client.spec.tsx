// @vitest-environment jsdom
/** ToolCallTree-owned root/subcall markers and keyed Tool dispatch. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Atom } from 'effect/reactivity'
import type { ToolCallBlock, ToolResultNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import { contextMenuHook, makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { ToolCallOwnerProps, ToolTreeProps } from '../src/client/contract/slots.ts'
import { ToolCallTree } from '../src/client/tool/ToolCallTree.ts'
import { zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { click, disclosure, findText } from './native.ts'

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

const t: ToolTreeProps['t'] = makeTranslate(zh, commonZh)

/**
 * Direct-mount props: the mount binds observable standard data to atoms, and
 * these fixtures exercise the tree against the Host home fact alone.
 */
type DirectTreeProps = Omit<ToolTreeProps, 'sources'> & { sources: Pick<ToolTreeProps['sources'], 'hostInfo'> }

/** Stand-in for the renderer's keyed outlet: one keyed child per dispatched call. */
const SlotContent = Html.component({
  name: 'SlotContentStub',
  props: componentProps<{ content: { fallback?: unknown } }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({ init: () => null, update: $ => $.model, view: h => h.props.content.fallback as never })

const root = (callId: string, call: ToolResultNode['call']): ToolResultNode => ({
  kind: 'tool-result', seq: 3, time: 3_000, callId, call, callTime: 2_000,
  name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
  content: [], isError: false, subCalls: [],
})

function props(
  block: ToolCallBlock,
  home?: string,
  owners?: ToolCallOwnerProps[],
  overrides: Partial<DirectTreeProps> = {},
): DirectTreeProps {
  const renderSlot = ((h: never, _key: string, owner: ToolCallOwnerProps, options?: { fallback?: unknown }) => {
    owners?.push(owner)
    return SlotContent(h, { key: owner.callId, props: { content: { fallback: options?.fallback } } })
  }) as unknown as ToolTreeProps['renderSlot']
  const fixture: Partial<DirectTreeProps> = {
    renderSlot,
    node: {
      key: `tool:${block.callId}`,
      kind: 'tool-call',
      id: block.callId,
      target: 'chat',
      anchorSeq: 'seq' in block ? block.seq : 0,
      location: { kind: 'session' },
      visibility: 'visible',
      data: { root: block },
    },
    openFile: vi.fn(),
    inspectCall: vi.fn(),
    forkAt: vi.fn(),
    loadImage: vi.fn(() => Promise.reject(new Error('not used'))),
    contextMenuPart: contextMenuHook(),
    sessionId: 'original' as DirectTreeProps['sessionId'],
    resolveFilePath: path => path,
    sources: { hostInfo: Atom.make({ home, isLoopback: true }) },
    t,
  }
  return { ...fixture, ...overrides } as DirectTreeProps
}

async function mountTree(input: DirectTreeProps) {
  const mount = await mountComponent(ToolCallTree as never, input as never)
  mounts.push(mount)
  return mount
}

function contextMenu(element: Element | null | undefined, x = 0, y = 0): void {
  element?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
}

describe('ToolCallTree', () => {
  it('binds root and nested fallback files without a Markdown provider', async () => {
    const block = { ...root('parent', { name: 'read', argsRaw: '{"file_path":"parent.ts"}' }),
      subCalls: [root('child', { name: 'read', argsRaw: '{"file_path":"child.ts"}' })] }
    const opened = vi.fn()
    const directory = '/current'
    const input = props(block, undefined, undefined, {
      contextMenuPart: contextMenuHook(opened),
      resolveFilePath: path => `${directory}/${path}`,
    })
    const view = await mountTree(input)
    contextMenu([...view.container.querySelectorAll('button')].find(el => el.textContent === 'parent.ts'), 12, 34)
    const child = [...view.container.querySelectorAll('button')].find(el => el.textContent === 'child.ts')
    child?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
    expect(opened.mock.calls).toEqual([
      [{ kind: 'file', value: { sessionId: 'original', path: '/current/parent.ts' } }, { x: 12, y: 34 }],
      [{ kind: 'file', value: { sessionId: 'original', path: '/current/child.ts' } }, { x: 0, y: 0 }],
    ])
    expect(input.openFile).not.toHaveBeenCalled()
    expect(view.container.querySelector('[aria-expanded="true"]')).toBeNull()
  })

  it('dispatches every sibling call and reruns them with the changed child', async () => {
    const children = Array.from({ length: 100 }, (_, index) => root(`child-${index}`, { name: 'custom_child', argsRaw: '{}' }))
    const block = { ...root('parent', { name: 'custom_parent', argsRaw: '{}' }), subCalls: children }
    const owners: ToolCallOwnerProps[] = []
    const initial = props(block, undefined, owners)
    const view = await mountTree(initial)
    expect(owners).toHaveLength(101)
    owners.length = 0
    const changed = { ...children[42]!, isError: true }
    const next = { ...block, subCalls: children.map((child, index) => index === 42 ? changed : child) }
    view.setProps({ ...initial, node: { ...initial.node, data: { root: next } } } as never)
    await settle()
    const updated = new Map(owners.map(owner => [owner.callId, owner]))
    expect(updated.size).toBe(101)
    expect(updated.get('child-42')?.phase).toBe('result')
    expect((updated.get('child-42')?.block as ToolResultNode).isError).toBe(true)
    expect((updated.get('child-41')?.block as ToolResultNode).isError).toBe(false)
  })

  it('dispatches preparation through the existing keyed toolview with no argument fields', async () => {
    const owners: ToolCallOwnerProps[] = []
    const view = await mountTree(props({
      phase: 'preparing', args: PartialArguments.EMPTY, callId: 'preparing', name: 'write', turn: 1, step: 1, time: 1, subCalls: [],
    }, undefined, owners))
    expect(owners[0]).toMatchObject({ phase: 'preparing', callId: 'preparing', toolName: 'write' })
    expect(owners[0]?.block).not.toHaveProperty('argsRaw')
    expect(view.container.querySelector('[data-chat-call-id="preparing"] [data-state="preparing"]')).not.toBeNull()
    expect(view.container.querySelector('button')).toBeNull()
  })

  it('gives every nested call its own disclosure that toggles only itself', async () => {
    const owners: ToolCallOwnerProps[] = []
    const block = {
      ...root('parent', { name: 'custom_parent', argsRaw: '{}' }),
      content: [{ type: 'text' as const, text: 'Parent output' }],
      subCalls: [{
        ...root('child', { name: 'custom_child', argsRaw: '{}' }),
        content: [{ type: 'text' as const, text: 'Child output' }],
      }],
    }
    const view = await mountTree(props(block, undefined, owners))
    const rows = [...view.container.querySelectorAll<HTMLElement>('[data-expandable]')]
    expect(rows).toHaveLength(2)
    const dispatched = [...owners]
    click(rows[0])
    click(rows[1])
    await settle()
    expect(findText(view.container, 'Parent output')).toBeTruthy()
    expect(findText(view.container, 'Child output')).toBeTruthy()

    // Each row owns its state: closing the parent leaves the child expanded,
    // and neither toggle re-dispatches a toolview.
    click(disclosure(view.container, true))
    await settle()
    expect(findText(view.container, 'Parent output')).toBeUndefined()
    expect(findText(view.container, 'Child output')).toBeTruthy()
    expect([...view.container.querySelectorAll('[data-expandable]')]).toEqual(rows)
    expect(owners).toEqual(dispatched)
    expect(dispatched.map(owner => owner.callId)).toEqual(['parent', 'child'])
  })

  it('owns the root marker and the generic fallback for a window-truncated call', async () => {
    const view = await mountTree(props(root('w1', null)))
    const row = view.container.querySelector('[data-chat-call-id="w1"]')
    expect(row?.getAttribute('data-chat-anchor-key')).toBe('call:w1')
    expect(view.container.querySelector('[data-variant="others"]')).not.toBeNull()
    expect(findText(view.container, 'w1')).toBeTruthy()
  })

  it('renders a current-ID leaf under its historical-ID parent', async () => {
    const owners: ToolCallOwnerProps[] = []
    const leaf = {
      ...root('unrelated:ptc:7', { name: 'read', argsRaw: '{"path":"a.ts"}' }),
      parentCallId: 'parent:code:1',
    }
    const child = {
      ...root('parent:code:1', { name: 'run_code', argsRaw: '{"code":"return 1"}' }),
      parentCallId: 'parent',
      subCalls: [leaf],
    }
    const block = {
      ...root('parent', { name: 'run_code', argsRaw: '{"code":"return 1"}' }),
      subCalls: [child],
    }
    const view = await mountTree(props(block, undefined, owners))
    const nests = view.container.querySelectorAll('[data-subcalls]')
    expect(nests[0]?.closest('[data-chat-call-id]')).toBe(view.container.querySelector('[data-chat-call-id="parent"]'))
    expect(nests[1]?.closest('[data-chat-call-id]')).toBe(view.container.querySelector('[data-chat-call-id="parent:code:1"]'))
    expect(view.container.querySelector('[data-chat-call-id="unrelated:ptc:7"]')).not.toBeNull()
    expect(nests).toHaveLength(2)
    expect(owners.map(owner => [owner.callId, owner.block.parentCallId ?? null])).toEqual([
      ['parent', null],
      ['parent:code:1', 'parent'],
      ['unrelated:ptc:7', 'parent:code:1'],
    ])
  })

  it('omits Inspect from tool owners when the target view is unavailable', async () => {
    const owners: ToolCallOwnerProps[] = []
    await mountTree(props(root('a', null), undefined, owners, { inspectCall: undefined }))
    expect(owners[0]?.inspect).toBeUndefined()
  })

  it('dispatches a running call by its wire name and forwards inspect', async () => {
    const owners: ToolCallOwnerProps[] = []
    const block: ToolCallBlock = {
      phase: 'start' as const, args: PartialArguments.fromText('{"command":"pwd"}'), callId: 'running', name: 'bash', argsRaw: '{"command":"pwd"}',
      turn: 1, step: 0, time: 1_000, subCalls: [],
    }
    const treeProps = props(block, undefined, owners)
    await mountTree(treeProps)

    expect(owners[0]?.toolName).toBe('bash')
    expect(owners[0]?.phase).toBe('start')
    const inspect = owners[0]?.inspect
    expect(inspect).toBeDefined()
    inspect?.()
    expect(treeProps.inspectCall).toHaveBeenCalledExactlyOnceWith('running')
  })

  it('abbreviates a POSIX home path in the generic tool summary', async () => {
    const view = await mountTree(props(root('w1', { name: 'read', argsRaw: '{"path":"/h/docs/a.ts"}' }), '/h'))
    expect(findText(view.container, '~/docs/a.ts')).toBeTruthy()
  })

  it('renders an Auto denial generically before keyed slot dispatch', async () => {
    const block = {
      ...root('denied', { name: 'skill', argsRaw: '{"name":"deploy"}' }),
      isError: true,
      error: {
        name: 'AutoReviewDeniedError',
        code: 'AUTO_REVIEW_DENIED',
        reason: 'not authorized',
      },
    }
    const renderSlot = vi.fn()
    const view = await mountTree(props(block, undefined, undefined, { renderSlot: renderSlot as never }))

    expect(renderSlot).not.toHaveBeenCalled()
    expect(findText(view.container, 'Auto review 已拒绝')).toBeTruthy()
    expect(view.container.querySelector('[data-state="error"]')).not.toBeNull()
  })
})
