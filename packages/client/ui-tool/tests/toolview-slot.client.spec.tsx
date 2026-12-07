// @vitest-environment jsdom
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as applyMenus, inject as injectMenus } from '@deepseek-ai/dsh-client-ui-context-menu/client'

import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ISession } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import {
  apply as applyChat, inject as injectChat, type ToolResultNode,
} from '@deepseek-ai/dsh-client-ui-chat/client'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import {
  SlotTestRuntime, contextMenuHook, mountComponent, settle, stubConfigForm,
} from '@deepseek-ai/dsh-client-test-runtime'
import { toolFileInject } from '../src/client/tool/file-menu.ts'
import { ReadRow } from '../src/client/tool/toolviews/read-row.ts'
import { WebRow } from '../src/client/tool/toolviews/web-row.ts'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply as applyConversation, inject as injectConversation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { apply as applyTool, inject as injectTool } from '@deepseek-ai/dsh-client-ui-tool/client'
import { PartialArguments } from '@deepseek-ai/dsh-util-values'
import { toolSessionEvents } from './tool-fixtures.client.ts'
import { click, findText } from './native.ts'

const SID = 's1' as SessionId
// jsdom omits font loading events used by the resident composer.
const fonts = Object.getOwnPropertyDescriptor(document, 'fonts')
const mounts: { dispose(): Promise<void> }[] = []

/** jsdom has no ResizeObserver; the composer seat publishes its height through one. */
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  vi.unstubAllGlobals()
  if (fonts === undefined) Reflect.deleteProperty(document, 'fonts')
  else Object.defineProperty(document, 'fonts', fonts)
})
// The chat store persists under its declared key; clear between cases.
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  Object.defineProperty(document, 'fonts', { configurable: true, value: new EventTarget() })
})

const toolResult = (
  seq: number,
  callId: string,
  name: string,
  args = '{"command":"make build","description":"Build"}',
  over: Partial<ToolResultNode> = {},
): ToolResultNode => {
  const call = over.call === undefined ? { name, argsRaw: args } : over.call
  return {
    kind: 'tool-result', seq, time: seq * 1_000, callId,
    name: call?.name ?? '', args: call === null ? PartialArguments.EMPTY : PartialArguments.fromText(call.argsRaw),
    call,
    callTime: seq * 1_000 - 500,
    content: [], isError: false, subCalls: [], ...over,
  }
}

/** Test-owned AppFrame role: declares and renders the resident conversation area. */
type AppRootProps = PropsRenderSlots<'main'>
const AppRoot = Html.component({
  name: 'AppRoot',
  props: componentProps<AppRootProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.props.renderSlot(h as never, 'main', {}, { entryKey: 'conversation' }),
})

const LAYOUT_CHILDREN = {
  'main': { kind: 'keyed', scope: 'root' },
} as const

/** One static native row for registrations that must not be the generic fallback. */
function stubRow(name: string, testId: string, content = testId) {
  return Html.component({
    name,
    props: componentProps<Record<never, never>>(),
    model: Schema.Null,
    message: Schema.Never,
  }).make({ init: () => null, update: $ => $.model, view: h => h.div.attr('data-testid', testId).children(content) })
}

/** Probe row over an inject face: data in, a session-bound callback out. */
const ProbeRow = Html.component({
  name: 'ProbeRow',
  props: componentProps<{ mark: string; poke: () => void }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.button.attr('data-testid', 'probe-row').on('click', () => { h.props.poke(); return undefined })
    .children(h.props.mark),
})

/** Provide the workspace navigation face and return its openSession setter. */
function provideWorkspaceNavigation(runtime: SlotTestRuntime): (id: SessionId) => void {
  let mainReference: ReturnType<typeof runtime.sessions.retain> | undefined
  const openSession = (id: SessionId): void => {
    const next = runtime.sessions.retain(id, { source: 'mainView', facets: { conversation: true } })
    mainReference?.release()
    mainReference = next
  }
  runtime.ctx.provide('uiWorkspace', {
    openWorkspace: vi.fn(async (_workspaceId: WorkspaceId, beforeOpen: (id: SessionId) => void) => {
      beforeOpen(SID)
      openSession(SID)
    }),
    openSession,
  } as never)
  return openSession
}

/**
 * Real-stack bench: SlotTestRuntime with the session/layout doubles at the
 * service boundaries only, the package apply on its own fiber, and the test
 * AppFrame occupying 'root'.
 */
async function bench(nodes: ToolResultNode[]) {
  const runtime = await SlotTestRuntime.create()
  runtime.ctx.provide('fileDrag', { actions: { prepare: async () => ({ start: () => true, release: () => {} }), reportFailure: () => {} }, read: () => undefined } satisfies Context['fileDrag'])
  const openWorkspacePath = vi.fn(async () => ({ ok: true, value: { opened: true } }))
  runtime.remote.provideNamespaces({ session: { openWorkspacePath } })
  runtime.ctx.provide('configForms', { developerTools: { enabled: createSnapshotStore(true) }, get: () => stubConfigForm().scope } as never)
  const layout = { openDetails: vi.fn(), closeDetails: vi.fn() }
  runtime.ctx.provide('connection', { state: createSnapshotStore('connected') } as never)
  runtime.ctx.provide('layout', layout)
  const sidebarRight = { openResource: vi.fn<(address: string) => void>() }
  runtime.ctx.provide('sidebarRight', sidebarRight as never)
  const openSession = provideWorkspaceNavigation(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  runtime.ctx.provide('shortcuts', { catalog: createSnapshotStore([]) })
  await runtime.mount({ inject: [...injectMenus], apply: applyMenus }, syncedConfig({ resolutionTimeoutMs: 1000 }))
  await runtime.sessions.add({
    id: SID,
    summary: { title: 'S', displayTitle: 'S', cwd: '/w' },
    events: toolSessionEvents(nodes),
    session: {
      loadOlder: vi.fn<ISession['loadOlder']>(),
      prompt: vi.fn<ISession['prompt']>(async () => ({ ok: true, value: { accepted: true } })),
    },
  })
  openSession(SID)
  await runtime.root.declare(LAYOUT_CHILDREN, AppRoot as never)
  await runtime.mount({ inject: [...injectConversation], apply: applyConversation }, syncedConfig({ busyEnter: 'queue', maxConcurrentFileUploads: 2 }))
  await runtime.mount({ inject: [...injectChat], apply: applyChat })
  await runtime.mount({ inject: [...injectTool], apply: applyTool })
  return { runtime, slots: runtime.slots, layout, openWorkspacePath, sidebarRight }
}

/** Mount one toolview outside the Slot machinery, with this bench's live path reader. */
async function mountRow(component: unknown, owner: Record<string, unknown>) {
  const mount = await mountComponent(component as never, owner as never)
  mounts.push(mount)
  return mount
}

describe('keyed toolview hole through the real machinery', () => {
  it('uses toolview Slot capabilities without a Markdown provider and resolves paths at the gesture', async () => {
    const b = await bench([])
    try {
      const opened = vi.spyOn(b.runtime.ctx.contextMenus, 'open')
      const block = toolResult(3, 'read-file', 'read', '{"file_path":"src/a.ts","offset":42}')
      const fileEntry = b.runtime.slots.entries('tool.call.toolview').find(entry => entry.options.key === 'read')!
      const resolveFilePath = fileEntry.inject!(SID as never).resolveFilePath as (path: string) => string
      const contextMenuPart = contextMenuHook((target, point) => { b.runtime.ctx.contextMenus.open(target, point) })
      const readOwner = () => ({
        sessionId: SID, toolName: 'read', callId: block.callId, phase: 'result', block,
        contextMenuPart, resolveFilePath, openFile: vi.fn(), t: b.runtime.ctx.locale.bind('conversation'),
        loadImage: vi.fn(),
      })
      const view = await mountRow(ReadRow, readOwner())
      await b.runtime.sessions.setProjection(SID, 'workingDirectory', '/w/moved')
      // The owner re-renders after the projection moves, as the render site does;
      // the row then resolves the gesture target against the current directory.
      await view.setProps(readOwner() as never)
      await settle()
      const file = [...view.container.querySelectorAll('button')].find(element => element.textContent === 'src/a.ts')
      expect(file).toBeTruthy()
      file!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 }))
      expect(opened).toHaveBeenLastCalledWith({ kind: 'file', value: { sessionId: SID, path: '/w/moved/src/a.ts', line: 42 } }, { x: 12, y: 34 })
      await b.runtime.sessions.setProjection(SID, 'workingDirectory', null)
      await view.setProps(readOwner() as never)
      await settle()
      const restored = [...view.container.querySelectorAll('button')].find(element => element.textContent === 'src/a.ts')
      restored!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
      expect(opened).toHaveBeenLastCalledWith({ kind: 'file', value: { sessionId: SID, path: '/w/src/a.ts', line: 42 } }, { x: 0, y: 0 })
      expect(readOwner().openFile).not.toHaveBeenCalled()
      expect(view.container.querySelector('[aria-expanded="true"]')).toBeNull()

      const url = toolResult(4, 'url', 'web_fetch', '{"url":"https://example.com/file"}')
      const webView = await mountRow(WebRow, {
        sessionId: SID, toolName: 'web_fetch', callId: url.callId, phase: 'result', block: url,
        contextMenuPart, resolveFilePath, openFile: vi.fn(), t: b.runtime.ctx.locale.bind('conversation'),
        loadImage: vi.fn(),
      })
      const link = webView.container.querySelector('a')
      link!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 56, clientY: 78 }))
      link!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
      expect(opened).toHaveBeenLastCalledWith({ kind: 'url', value: { sessionId: SID, url: 'https://example.com/file' } }, { x: 0, y: 0 })
      expect(opened).toHaveBeenCalledTimes(4)
      expect(webView.container.querySelector('[aria-expanded="true"]')).toBeNull()
      const absent = toolFileInject(b.runtime.ctx)('missing' as SessionId)
      expect(absent.resolveFilePath('file.ts')).toBe('file.ts')
    } finally {
      await b.runtime.dispose()
    }
  })

  it('dispatches registered rows by entryKey and unregistered tools to the GenericToolCard fallback', async () => {
    const b = await bench([
      toolResult(3, 'c1', 'bash'),
      toolResult(4, 'c2', 'mystery', '{"n":1}'),
    ])
    const view = b.runtime.renderRoot()
    // bash: the sample plugin's keyed registration took the row (root
    // session → global arm, decided inside the component off useSessions).
    expect(view.container.querySelector('[data-sample="bash"]')).not.toBeNull()
    expect(findText(view.container, 'Bash')).toBeTruthy()
    expect(findText(view.container, 'Build')).toBeTruthy()
    // mystery: no registration under that key → render-site fallback.
    expect(findText(view.container, 'Tool call')).toBeTruthy()
    await b.runtime.dispose()
  })

  it.each([
    ['office_render', 'Render document'],
    ['office_convert', 'Convert document'],
    ['office_recalculate', 'Recalculate workbook'],
  ])('dispatches %s to its Office row through the real call tree', async (name, title) => {
    const output = `${name} result`
    const args = { input: 'input.xlsx', ...name === 'office_render' ? {} : { format: 'xlsx' } }
    const b = await bench([
      toolResult(3, 'office-call', name, JSON.stringify(args), {
        meta: { path: '/w/input.xlsx' }, content: [{ type: 'text', text: output }],
      }),
    ])
    try {
      const view = b.runtime.renderRoot()
      expect(findText(view.container, title)).toBeTruthy()
      expect(findText(view.container, 'Tool call')).toBeUndefined()
      expect([...view.container.querySelectorAll('button')]
        .find(element => element.textContent === (name === 'office_render' ? 'input.xlsx' : 'input.xlsx → xlsx'))).toBeTruthy()
      click(view.container.querySelector('[data-expandable]'))
      await settle()
      expect(findText(view.container, output)).toBeTruthy()
    } finally { await b.runtime.dispose() }
  })

  it('renders Auto denial copy through the real machinery', async () => {
    const b = await bench([
      toolResult(
        3,
        'bash-1',
        'bash',
        '{"command":"rm -rf build","description":"Clean"}',
        {
          content: [{ type: 'text', text: 'Tool execution rejected by user' }],
          isError: true,
          error: {
            name: 'AutoReviewDeniedError',
            code: 'AUTO_REVIEW_DENIED',
            reason: '  precise scope\r\nwas not authorized  ',
          },
        },
      ),
    ])
    const view = b.runtime.renderRoot()

    expect(findText(view.container, 'Rejected by Auto review')).toBeTruthy()
    expect(findText(view.container, 'Tool execution rejected by user')).toBeUndefined()
    const row = view.container.querySelector<HTMLElement>('[data-expandable]')
    expect(row).not.toBeNull()
    click(row)
    await settle()

    expect(findText(view.container, 'IN')).toBeUndefined()
    expect(findText(view.container, 'OUT')).toBeTruthy()
    expect(findText(view.container, 'Tool was not executed. Reason: precise scope was not authorized')).toBeTruthy()
    expect(findText(view.container, 'Tool execution rejected by user')).toBeUndefined()
    await b.runtime.dispose()
  })

  it('does not let external skill or Cordis keyed rows hide an Auto denial', async () => {
    const denied = (seq: number, callId: string, name: string) => toolResult(
      seq,
      callId,
      name,
      '{}',
      {
        content: [{ type: 'text', text: 'Tool execution rejected by user' }],
        isError: true,
        error: {
          name: 'AutoReviewDeniedError',
          code: 'AUTO_REVIEW_DENIED',
          reason: 'outside the authorized scope',
        },
      },
    )
    const b = await bench([
      denied(3, 'skill-1', 'skill'),
      denied(4, 'cordis-1', 'cordis_define'),
    ])
    b.slots.register({ name: 'tool.call.toolview', key: 'skill' }, stubRow('ExternalSkillRow', 'external-skill-row') as never)
    b.slots.register({ name: 'tool.call.toolview', key: 'cordis_define' }, stubRow('ExternalCordisRow', 'external-cordis-row') as never)

    const view = b.runtime.renderRoot()
    expect(view.container.querySelector('[data-testid="external-skill-row"]')).toBeNull()
    expect(view.container.querySelector('[data-testid="external-cordis-row"]')).toBeNull()
    expect(view.container.textContent?.match(/Rejected by Auto review/g)).toHaveLength(2)
    await b.runtime.dispose()
  })

  it('renders top-level Cordis calls with lifecycle titles over the generic variants', async () => {
    const b = await bench([
      toolResult(3, 'cordis-1', 'cordis_runtime_inspect', '{"what":"api","name":"tools"}'),
      toolResult(4, 'cordis-2', 'cordis_run', '{"id":"dyn-2"}'),
      toolResult(5, 'cordis-3', 'cordis_stop', '{"id":"dyn-2"}'),
      toolResult(6, 'cordis-4', 'cordis_undefine', '{"id":"dyn-2"}'),
    ])
    const view = b.runtime.renderRoot()

    // Every one of these rows is user-visible on each model define/run, so each
    // names its act and carries the package id rather than falling back to the
    // generic "Tool call · <name> · <id>" row.
    const rowText = (name: string) => view.container.querySelector(`[data-tool="${name}"]`)?.textContent
    expect(rowText('cordis_runtime_inspect')).toContain('Query Cordis environment')
    expect(rowText('cordis_run')).toContain('Run Cordis Plugindyn-2')
    expect(rowText('cordis_stop')).toContain('Stop Cordis Plugindyn-2')
    expect(rowText('cordis_undefine')).toContain('Remove Cordis Plugindyn-2')
    // No run-control verb is a code row; the program is cordis_define's, and its
    // own keyed card owns that rendering.
    expect(view.container.querySelector('[data-variant="code"]')).toBeNull()
    await b.runtime.dispose()
  })

  it('file-path clicks travel owner openFile → chat inject → the right Sidebar', async () => {
    const b = await bench([toolResult(3, 'c1', 'read', '{"path":"src/a.ts"}')])
    const view = b.runtime.renderRoot()
    click(findText(view.container, 'src/a.ts'))
    await vi.waitFor(() => {
      expect(b.sidebarRight.openResource).toHaveBeenCalledWith('dsh-resource://file/session/s1//w/src/a.ts')
    })
    // Nothing on this path reaches the local machine any more.
    expect(b.openWorkspacePath).not.toHaveBeenCalled()
    await b.runtime.dispose()
  })

  it('bash summary clicks open nothing at all', async () => {
    const b = await bench([toolResult(3, 'c1', 'bash')])
    const view = b.runtime.renderRoot()
    click(findText(view.container, 'Build'))
    expect(b.sidebarRight.openResource).not.toHaveBeenCalled()
    expect(b.openWorkspacePath).not.toHaveBeenCalled()
    await b.runtime.dispose()
  })

  it('a live keyed registration takes over its tool row and unload reverts to the fallback', async () => {
    const b = await bench([toolResult(3, 'c2', 'mystery', '{"n":1}')])
    const view = b.runtime.renderRoot()
    expect(findText(view.container, 'Tool call')).toBeTruthy()
    const dispose = b.slots.register(
      { name: 'tool.call.toolview', key: 'mystery' },
      stubRow('MysteryRow', 'mystery-row') as never)
    await b.runtime.flush()
    // Per-key version tick: the row flipped without a remount of the view.
    expect(view.container.querySelector('[data-testid="mystery-row"]')).not.toBeNull()
    expect(findText(view.container, 'Tool call')).toBeUndefined()
    dispose()
    await b.runtime.flush()
    expect(view.container.querySelector('[data-testid="mystery-row"]')).toBeNull()
    expect(findText(view.container, 'Tool call')).toBeTruthy()
    await b.runtime.dispose()
  })

  it('a duplicate key registration fails loud at load', async () => {
    const b = await bench([])
    expect(() => b.slots.register(
      { name: 'tool.call.toolview', key: 'bash' },
      (() => null) as never,
    )).toThrow(/key "bash"/)
    await b.runtime.dispose()
  })

  it('the inject channel feeds (sessionId) => I into the row component', async () => {
    const b = await bench([toolResult(3, 'c3', 'probe', '{"x":1}')])
    const poked: string[] = []
    b.slots.register({
      name: 'tool.call.toolview',
      key: 'probe',
      // Two-way business face: data derived from the session id out, a
      // callback closing over it back in — the askuser-pattern inject shape.
      inject: (sessionId: SessionId) => ({
        mark: `for:${sessionId}`,
        poke: () => { poked.push(sessionId) },
      }),
    }, ProbeRow as never)
    const view = b.runtime.renderRoot()
    const row = view.container.querySelector('[data-testid="probe-row"]')
    expect(row?.textContent).toBe(`for:${SID}`)
    click(row)
    expect(poked).toEqual([SID])
    await b.runtime.dispose()
  })
})

describe('registrant declaration injection', () => {
  it('runs a registrant before ui-tool and waits on the actual toolview declaration', async () => {
    const runtime = await SlotTestRuntime.create()
    runtime.ctx.provide('fileDrag', { actions: { prepare: async () => ({ start: () => true, release: () => {} }), reportFailure: () => {} }, read: () => undefined } satisfies Context['fileDrag'])
    runtime.remote.provideNamespaces({
      session: {
        openWorkspacePath: vi.fn(async () => ({ ok: true, value: { opened: true } })),
      },
    })
    runtime.ctx.provide('configForms', { developerTools: { enabled: createSnapshotStore(true) }, get: () => stubConfigForm().scope } as never)
    runtime.ctx.provide('connection', { state: createSnapshotStore('connected') } as never)
    runtime.ctx.provide('layout', { openDetails: vi.fn(), closeDetails: vi.fn() })
    runtime.ctx.provide('sidebarRight', { openResource: vi.fn() } as never)
    runtime.ctx.provide('uiWorkspace', {
      openWorkspace: vi.fn(async (_workspaceId: WorkspaceId, beforeOpen: (id: SessionId) => void) => {
        beforeOpen(SID)
      }),
      openSession: vi.fn(),
    } as never)
    const locale = new LocaleRuntime(runtime.ctx)
    runtime.ctx.provide('locale', locale)
    runtime.slots.installLocale(locale)
    runtime.ctx.provide('shortcuts', { catalog: createSnapshotStore([]) })
    await runtime.mount({ inject: [...injectMenus], apply: applyMenus }, syncedConfig({ resolutionTimeoutMs: 1000 }))
    await runtime.root.declare(LAYOUT_CHILDREN, AppRoot as never)

    // Third-party posture, mounted BEFORE ui-conversation. Plugin apply runs,
    // while slots.inject waits for the declaration itself.
    let applyRuns = 0
    const LateRow = stubRow('LateRow', 'late-row')
    const registrantApply = (registrantCtx: typeof runtime.ctx): void => {
      applyRuns += 1
      registrantCtx.slots.inject('tool.call.toolview', () => registrantCtx.slots.register(
        { name: 'tool.call.toolview', key: 'late' }, LateRow as never))
    }
    const late = runtime.ctx.plugin({
      name: 'late-registrant',
      inject: ['slots'],
      apply: registrantApply,
    })
    await Promise.resolve()
    await late.await()
    expect(applyRuns).toBe(1)
    expect(runtime.slots.entries('tool.call.toolview')).toHaveLength(0)

    // Mounting the package declares the slot and activates the waiting entry.
    await runtime.mount({ inject: [...injectConversation], apply: applyConversation }, syncedConfig({ busyEnter: 'queue', maxConcurrentFileUploads: 2 }))
    await runtime.mount({ inject: [...injectChat], apply: applyChat })
    await runtime.mount({ inject: [...injectTool], apply: applyTool })
    expect(runtime.slots.entries('tool.call.toolview').map(e => e.options.key))
      .toEqual(expect.arrayContaining(['bash', 'late']))
    await runtime.dispose()
  })
})
