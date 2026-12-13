// @vitest-environment jsdom
/** The review tab type: its addresses, its store, the row pairing of the split view, and the states its body draws. */
import { renderFileActions } from './file-actions.ts'
import { Atom } from 'effect/reactivity'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import type { SidebarRightTabActions } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import type { WorkspaceDiffHunk } from '@deepseek-ai/dsh-workspace-changes/types'
import {
  changesDiffUrl, changesReviewAddress, changesSummaryUrl, parseChangesReviewAddress, type ChangesDiff, type ChangesSummary,
} from '../src/changes.ts'
import { ChangesDiffStore } from '../src/client/changes-diff.ts'
import { ChangesSummaryStore } from '../src/client/changes-summary.ts'
import { PresentedOpenController } from '../src/client/present-open.ts'
import {
  ReviewTab, type ReviewInjected, type ReviewTabProps,
} from '../src/client/ReviewTab.ts'
import { hunkRows, MAX_RENDERED_LINES, renderedHunks, splitRows } from '../src/client/FileDiff.ts'
import { changesReviewDefinition } from '../src/client/review-definition.ts'
import { createReviewStore } from '../src/client/review-store.ts'
import { en, zh } from '../src/client/locales.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const SESSION = brandString<SessionId>('viewed')
const TAB = 'tab-1' as TabId
const COORDINATES = { sessionId: SESSION, seq: 5, turn: 2 }
const ADDRESS = changesReviewAddress(COORDINATES)
const SUMMARY_URL = changesSummaryUrl(SESSION, 5)

const summary: ChangesSummary = {
  turn: 2, cwd: '/work/app', total: 4, added: 4, deleted: 2,
  files: [
    { path: 'src/app/main.ts', display: 'src/app/main.ts', added: 3, deleted: 1 },
    { path: '/tmp/out/big.bin', display: '~/out/big.bin', added: 0, deleted: 0, oversized: true },
    { path: 'notes.txt', display: 'notes.txt', added: 1, deleted: 1 },
    { path: 'logo.png', display: 'logo.png', added: 0, deleted: 0, binary: true },
  ],
}

const text: ChangesDiff = {
  kind: 'text', path: 'src/app/main.ts', display: 'src/app/main.ts', before: true, after: true, coarse: false,
  hunks: [
    { oldStart: 1, oldLines: 3, newStart: 1, newLines: 4, lines: [' a', '-b', '+B', '+c', ' d'] },
    { oldStart: 10, oldLines: 1, newStart: 11, newLines: 1, lines: ['-x', '+y'] },
    { oldStart: 20, oldLines: 1, newStart: 22, newLines: 0, lines: ['-z'] },
  ],
}

/** The leaf elements carrying exactly this copy, as the reader sees them. */
function textNodes(value: string): Element[] {
  return [...document.body.querySelectorAll('*')].filter(node => node.children.length === 0 && node.textContent === value)
}

/** Scroll one side to the given offsets and dispatch the event a reader's drag fires. */
function scroll(element: HTMLElement, values: { scrollLeft?: number; scrollTop?: number }): void {
  if (values.scrollLeft !== undefined) element.scrollLeft = values.scrollLeft
  if (values.scrollTop !== undefined) element.scrollTop = values.scrollTop
  element.dispatchEvent(new Event('scroll'))
}

/** The one button whose accessible name is this copy. */
function button(name: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll<HTMLButtonElement>('button')]
    .find(node => node.getAttribute('aria-label') === name || node.textContent === name)
}

describe('review addresses', () => {
  it('round-trips coordinates and titles the tab by the turn', () => {
    expect(ADDRESS).toBe('dsh-resource://changes-review/session/viewed/5/2')
    expect(parseChangesReviewAddress(ADDRESS)).toEqual(COORDINATES)
    const definition = changesReviewDefinition(makeTranslate(zh))
    expect(definition).toMatchObject({ kind: 'changes-review', priority: 'builtin', patterns: ['dsh-resource://changes-review/**'] })
    expect(definition.canOpen?.(ADDRESS)).toBe(true)
    expect(definition.title(ADDRESS)).toBe('第 2 轮改动')
    for (const bad of [
      'dsh-resource://file/session/viewed/a.ts', 'dsh-resource://changes-review/session/viewed/5',
      'dsh-resource://changes-review/session//5/2', 'dsh-resource://changes-review/session/viewed/x/2',
      'dsh-resource://changes-review/session/viewed/5/0', 'dsh-resource://changes-review/session/%E0%A4%A/5/2',
    ]) {
      expect(parseChangesReviewAddress(bad)).toBeUndefined()
      expect(definition.canOpen?.(bad)).toBe(false)
      expect(definition.title(bad)).toBe(bad)
    }
  })
})

describe('review store', () => {
  it('seeds a tab on its first navigation, applies later ones, toggles views, and forgets', () => {
    const store = createReviewStore().create()
    store.actions.navigated(TAB, 1, 2)
    expect(store.getSnapshot().byTab[TAB]).toEqual({ index: 2, split: true, wrap: false, navigated: 1 })
    store.actions.toggledSplit(TAB)
    store.actions.toggledWrap(TAB)
    store.actions.selected(TAB, 0)
    store.actions.navigated(TAB, 2, 1)
    expect(store.getSnapshot().byTab[TAB]).toEqual({ index: 1, split: false, wrap: true, navigated: 2 })
    store.actions.forget(TAB)
    expect(store.getSnapshot().byTab[TAB]).toBeUndefined()
    expect(() => { store.actions.selected(TAB, 0) }).toThrow('no review state')
  })
})

describe('hunk rows', () => {
  it('numbers unified rows on the side they belong to and pairs deletions with additions for the split view', () => {
    expect(hunkRows(text.hunks[0]!)).toEqual([
      { kind: 'context', old: 1, new: 1, text: 'a' },
      { kind: 'del', old: 2, new: undefined, text: 'b' },
      { kind: 'add', old: undefined, new: 2, text: 'B' },
      { kind: 'add', old: undefined, new: 3, text: 'c' },
      { kind: 'context', old: 3, new: 4, text: 'd' },
    ])
    expect(splitRows(text.hunks[0]!)).toEqual([
      { left: { no: 1, text: 'a', kind: 'context' }, right: { no: 1, text: 'a', kind: 'context' } },
      { left: { no: 2, text: 'b', kind: 'del' }, right: { no: 2, text: 'B', kind: 'add' } },
      { right: { no: 3, text: 'c', kind: 'add' } },
      { left: { no: 3, text: 'd', kind: 'context' }, right: { no: 4, text: 'd', kind: 'context' } },
    ])
    // A trailing run of deletions with no additions ends the hunk on the left alone.
    expect(splitRows({ oldStart: 1, oldLines: 2, newStart: 1, newLines: 0, lines: ['-p', '-q'] })).toEqual([
      { left: { no: 1, text: 'p', kind: 'del' } }, { left: { no: 2, text: 'q', kind: 'del' } },
    ])
  })

  it('cuts the drawn hunks at the rendered-line cap', () => {
    const long = (count: number): string[] => Array.from({ length: count }, (_, at) => `+line ${at}`)
    const whole: WorkspaceDiffHunk = {
      oldStart: 1, oldLines: 0, newStart: 1, newLines: MAX_RENDERED_LINES + 2, lines: long(MAX_RENDERED_LINES + 2),
    }
    const cut = renderedHunks([whole])
    expect(cut.truncated).toBe(true)
    expect(cut.hunks[0]!.lines).toHaveLength(MAX_RENDERED_LINES)
    const small: WorkspaceDiffHunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] }
    expect(renderedHunks([small, small])).toEqual({ hunks: [small, small], truncated: false })
    const two = renderedHunks([{ ...whole, lines: long(MAX_RENDERED_LINES) }, small])
    expect(two.hunks).toHaveLength(1)
    expect(two.truncated).toBe(true)
  })
})

describe('ReviewTab', () => {
  async function mount(options: {
    summaries?: ChangesSummaryStore
    diffs?: ChangesDiffStore
    controller?: PresentedOpenController
    locale?: typeof en
    params?: unknown
    revision?: number
    address?: string
    cwd?: string | undefined
  } = {}) {
    const summaries = options.summaries ?? new ChangesSummaryStore()
    const diffs = options.diffs ?? new ChangesDiffStore()
    const controller = options.controller ?? new PresentedOpenController()
    const store = createReviewStore().create()
    const aborter = new AbortController()
    const tabActions = {
      openResource: vi.fn<SidebarRightTabActions['openResource']>(),
      openTab: vi.fn<SidebarRightTabActions['openTab']>(),
      close: vi.fn<SidebarRightTabActions['close']>(),
    }
    const injected = {
      loadChangesSummary: vi.fn<ReviewInjected['loadChangesSummary']>(() => Promise.resolve()),
      loadChangesDiff: vi.fn<ReviewInjected['loadChangesDiff']>(() => Promise.resolve()),
      reloadPresentedHost: vi.fn<ReviewInjected['reloadPresentedHost']>(() => Promise.resolve()),
      openChanged: vi.fn<ReviewInjected['openChanged']>(() => Promise.resolve({ kind: 'opened' })),
    }
    const sessions: SessionListState = {
      ids: [SESSION],
      byId: { [SESSION]: { id: SESSION, displayTitle: 'Workspace', cwd: options.cwd ?? '/work/app',
        running: false, retainedBy: {}, blank: false, updatedAt: 0 } },
      phase: 'ready', projectionsBySession: {},
    }
    const navigation = { address: options.address ?? ADDRESS, params: options.params, revision: options.revision ?? 1 }
    const tabInfo = {
      sidebar: { expanded: true, fullscreen: false }, panel: { id: 'pane-1', isFloating: false },
      tab: { id: TAB, kind: 'changes-review', contentId: options.address ?? ADDRESS, title: 'Review', visible: true, navigation, signal: aborter.signal, actions: tabActions },
    }
    const summaries$ = {
      getSnapshot: () => summaries.state.getSnapshot(),
      subscribe: (listener: () => void) => summaries.state.subscribe(listener),
    }
    const forget = vi.fn(store.actions.forget)
    const props: ReviewTabProps = {
      store,
      actions: { ...store.actions, forget },
      sources: {
        tabInfo: Atom.make(tabInfo),
        sessions: { getSnapshot: () => sessions, subscribe: () => () => {} },
        changesDiff: diffs.state,
        presentedOpen: controller.state,
        presentedHost: controller.host,
      },
      keyedSources: {
        changesSummary: (url: string) => ({
          getSnapshot: () => summaries$.getSnapshot()[url],
          subscribe: (listener: () => void) => summaries$.subscribe(listener),
        }),
      },
      sessionId: SESSION,
      t: makeTranslate(options.locale ?? en),
      renderSlot: renderFileActions,
      ...injected,
    } as ReviewTabProps
    const view = await mountComponent(ReviewTab as never, props as never)
    return { view, injected, tabActions, store, aborter, summaries, diffs, controller, forget }
  }

  it('reads the summary, opens on the navigated file, and switches files through the selector', async () => {
    const summaries = new ChangesSummaryStore()
    const diffs = new ChangesDiffStore()
    const { view, injected, store } = await mount({ summaries, diffs, params: { index: 2 } })
    expect(injected.loadChangesSummary).toHaveBeenCalledWith('viewed', 5)
    // The host metadata is unknown, so the tab asks for it; every later render re-applies that read.
    expect(injected.reloadPresentedHost).toHaveBeenCalled()
    expect(view.container.querySelector('[data-changes-review]')?.getAttribute('data-review-state')).toBe('loading')
    expect(textNodes('Review · turn 2')).toHaveLength(1)
    summaries.state.set({ [SUMMARY_URL]: summary })
    await settle()
    expect(store.getSnapshot().byTab[TAB]).toMatchObject({ index: 2, navigated: 1 })
    expect(button(en['review.selectFile'])!.getAttribute('data-review-file')).toBe('notes.txt')
    expect(injected.loadChangesDiff).toHaveBeenLastCalledWith('viewed', 5, 2)
    expect(textNodes('+1')).toHaveLength(1)
    button(en['review.selectFile'])!.click()
    await settle()
    expect(button(en['review.selectFile'])!.getAttribute('aria-expanded')).toBe('true')
    // Escape closes the selector without changing the file.
    ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await settle()
    expect(button(en['review.selectFile'])!.getAttribute('aria-expanded')).toBe('false')
    button(en['review.selectFile'])!.click()
    await settle()
    const items = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    expect(items.map(item => item.textContent)).toEqual([
      'src/app/main.ts+3-1', '~/out/big.bin' + en['changes.oversized'], 'notes.txt+1-1', 'logo.png' + en['changes.binary'],
    ])
    items[0]!.click()
    await settle()
    expect(store.getSnapshot().byTab[TAB]?.index).toBe(0)
    expect(button(en['review.selectFile'])!.getAttribute('data-review-file')).toBe('src/app/main.ts')
    expect(injected.loadChangesDiff).toHaveBeenLastCalledWith('viewed', 5, 0)
    diffs.state.set({ [changesDiffUrl(SESSION, 5, 0)]: text })
    await settle()
    expect(view.container.querySelector('[data-review-view]')?.getAttribute('data-review-view')).toBe('split')
    button(en['review.splitAria'])!.click()
    await settle()
    const lines = [...view.container.querySelectorAll('[data-diff-line]')]
    expect(lines.map(line => line.getAttribute('data-diff-line'))).toEqual(['context', 'del', 'add', 'add', 'context', 'del', 'add', 'del'])
    expect(lines[1]?.textContent).toBe('2-b')
    expect(lines[4]?.textContent).toBe('34 d')
    expect(view.container.querySelector('[data-review-view]')?.getAttribute('data-review-view')).toBe('unified')
    await view.dispose()
  })

  it('draws the split view by default and wraps lines on request, and keeps both choices in the tab store', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: summary })
    const diffs = new ChangesDiffStore()
    diffs.state.set({ [changesDiffUrl(SESSION, 5, 0)]: text })
    const { view, store } = await mount({ summaries, diffs })
    expect(store.getSnapshot().byTab[TAB]?.index).toBe(0)
    expect(store.getSnapshot().byTab[TAB]?.split).toBe(true)
    const body = view.container.querySelector('[data-review-view]')
    expect(body?.getAttribute('data-review-view')).toBe('split')
    expect(body?.hasAttribute('data-review-wrap')).toBe(false)
    // Without wrapping each side is its own column, so a long line scrolls within its side.
    const side = (name: string) => [...view.container.querySelectorAll(`[data-diff-side="${name}"] [data-diff-line]`)]
    expect(side('left').map(line => line.getAttribute('data-diff-line'))).toEqual(['context', 'del', 'add', 'context', 'del', 'del'])
    expect(side('left').map(line => line.textContent)).toEqual(['1a', '2b', '', '3d', '10x', '20z'])
    expect(side('right').map(line => line.textContent)).toEqual(['1a', '2B', '3c', '4d', '11y', ''])
    // The two sides scroll together on both axes, whichever side the reader drags.
    const [left, right] = ['left', 'right'].map(name => view.container.querySelector(`[data-diff-side="${name}"]`) as HTMLDivElement)
    scroll(left!, { scrollLeft: 40, scrollTop: 66 })
    await settle()
    expect([right!.scrollLeft, right!.scrollTop]).toEqual([40, 66])
    scroll(right!, { scrollLeft: 15 })
    await settle()
    expect([left!.scrollLeft, left!.scrollTop]).toEqual([15, 66])
    scroll(right!, { scrollTop: 22 })
    await settle()
    expect([left!.scrollLeft, left!.scrollTop]).toEqual([15, 22])
    scroll(right!, { scrollLeft: 15, scrollTop: 22 })
    await settle()
    expect([left!.scrollLeft, left!.scrollTop]).toEqual([15, 22])
    // A short peer clamps horizontal writes to zero, including the resulting scroll event.
    Object.defineProperty(right, 'scrollLeft', { configurable: true, get: () => 0, set: () => {} })
    scroll(left!, { scrollLeft: 100 })
    await settle()
    scroll(right!, {})
    await settle()
    expect(left!.scrollLeft).toBe(100)
    scroll(left!, { scrollTop: 44 })
    await settle()
    scroll(right!, {})
    await settle()
    expect([left!.scrollLeft, right!.scrollTop]).toEqual([100, 44])
    expect(button(en['review.splitAria'])!.getAttribute('aria-pressed')).toBe('true')
    // Wrapped lines vary in height, so both sides share one row per pair.
    button(en['review.wrapAria'])!.click()
    await settle()
    expect(view.container.querySelector('[data-review-view]')?.hasAttribute('data-review-wrap')).toBe(true)
    expect(view.container.querySelectorAll('[data-diff-side]')).toHaveLength(0)
    const rows = [...view.container.querySelectorAll('[data-diff-line]')]
    expect(rows.map(row => row.getAttribute('data-diff-line'))).toEqual(['context', 'del', 'add', 'context', 'del', 'del'])
    expect(rows[1]?.textContent).toBe('2b2B')
    expect(rows[2]?.textContent).toBe('3c')
    expect(rows[5]?.textContent).toBe('20z')
    expect(store.getSnapshot().byTab[TAB]).toMatchObject({ split: true, wrap: true })

    const oneSidedHunks: WorkspaceDiffHunk[] = [
      { oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: ['+new'] },
      { oldStart: 1, oldLines: 1, newStart: 0, newLines: 0, lines: ['-old'] },
      { oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: [' context', '+new'] },
      { oldStart: 1, oldLines: 2, newStart: 1, newLines: 1, lines: [' context', '-old'] },
    ]
    for (const wrap of [true, false]) {
      if (!wrap) button(en['review.wrapAria'])!.click()
      await settle()
      for (const hunk of oneSidedHunks) {
        diffs.state.set({ [changesDiffUrl(SESSION, 5, 0)]: { ...text, hunks: [hunk] } })
        await settle()
        expect(view.container.querySelector('[data-review-view]')?.getAttribute('data-review-view')).toBe('unified')
        expect(view.container.querySelectorAll('[data-diff-line]')).toHaveLength(hunk.lines.length)
        expect(button(en['review.splitAria'])!.getAttribute('aria-pressed')).toBe('true')
        expect(store.getSnapshot().byTab[TAB]).toMatchObject({ split: true, wrap })
      }
      diffs.state.set({ [changesDiffUrl(SESSION, 5, 0)]: { ...text, hunks: oneSidedHunks } })
      await settle()
      expect(view.container.querySelector('[data-review-view]')?.getAttribute('data-review-view')).toBe('split')
    }
    await view.dispose()
  })

  it('syntax-highlights recognized source files with the shared code grammar', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: summary })
    const diffs = new ChangesDiffStore()
    diffs.state.set({
      [changesDiffUrl(SESSION, 5, 0)]: {
        ...text,
        hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ['-const before = 1', '-', '+const after = 2', '+'] }],
      },
    })
    const { view } = await mount({ summaries, diffs })
    const highlighted = [...view.container.querySelectorAll('[data-diff-code]')]
    expect(highlighted.map(line => line.textContent)).toEqual(['const before = 1', '', 'const after = 2', ''])
    expect(view.container.querySelectorAll('[data-diff-code] span[style]').length).toBeGreaterThan(2)
    await view.dispose()
  })

  it('keeps unknown source files as plain text', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: { ...summary, files: [{ ...summary.files[0]!, path: 'notes.unknown' }] } })
    const diffs = new ChangesDiffStore()
    diffs.state.set({
      [changesDiffUrl(SESSION, 5, 0)]: {
        ...text,
        path: 'notes.unknown',
        hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-before', '+after'] }],
      },
    })
    const { view } = await mount({ summaries, diffs })
    expect(view.container.querySelector('[data-diff-code]')).toBeNull()
    expect(textNodes('before')).toHaveLength(1)
    expect(textNodes('after')).toHaveLength(1)
    await view.dispose()
  })

  it('opens a file against the directory its turn started in after the Session moved', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: { ...summary, files: [
      { path: 'notes.txt', display: 'notes.txt', added: 1, deleted: 1 },
      { path: '.agents/worktrees/topic/src/a.ts', display: '.agents/worktrees/topic/src/a.ts', added: 1, deleted: 0 },
    ] } })
    const moved = '/work/app/.agents/worktrees/topic'
    const outside = await mount({ summaries, cwd: moved, params: { index: 0 } })
    button('Open notes.txt in sidebar')!.click()
    await settle()
    // The Session's directory no longer contains the file, so its address carries the absolute path.
    expect(outside.tabActions.openResource).toHaveBeenCalledWith(fileAddressFor(SESSION, moved, '/work/app/notes.txt'))
    await outside.view.dispose()
    const inside = await mount({ summaries, cwd: moved, params: { index: 1 } })
    button('Open .agents/worktrees/topic/src/a.ts in sidebar')!.click()
    await settle()
    expect(inside.tabActions.openResource).toHaveBeenCalledWith(fileAddressFor(SESSION, moved, 'src/a.ts'))
    await inside.view.dispose()
  })

  it('opens the whole file in the sidebar and the native open only with a desktop', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: summary })
    const controller = new PresentedOpenController()
    controller.host.set({ name: 'desktop', available: true, fileManager: 'finder' })
    const { view, injected, tabActions } = await mount({ summaries, controller, params: { index: 1 } })
    expect(injected.reloadPresentedHost).not.toHaveBeenCalled()
    expect(view.container.querySelector('[data-review-tool="open-file"] svg')?.getAttribute('width')).toBe('12')
    button('Open ~/out/big.bin in sidebar')!.click()
    await settle()
    expect(tabActions.openResource).toHaveBeenCalledWith(fileAddressFor(SESSION, '/work/app', '/tmp/out/big.bin'))
    button('Native file action')!.click()
    await settle()
    expect(injected.openChanged).toHaveBeenCalledWith('viewed', 5, 1, 'open', undefined)
    controller.state.set({ 'api/changes.open?sessionId=viewed&seq=5&index=1': 'opening' })
    await settle()
    expect(button('Native file action')!.disabled).toBe(true)
    controller.state.set({ 'api/changes.open?sessionId=viewed&seq=5&index=1': 'error' })
    await settle()
    controller.state.set({ 'api/changes.open?sessionId=viewed&seq=5&index=1': 'nativeUnavailable' })
    await settle()
    expect(button('Native file action')).toBeUndefined()
    controller.state.set({})
    controller.host.set({ name: 'server', available: false, fileManager: null })
    await settle()
    expect(button('Native file action')).toBeUndefined()
    expect(textNodes(en['changes.oversized'])).toHaveLength(1)
    await view.dispose()
  })

  it('states the summary and comparison that stand in for hunks, and retries a failed read', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: 'missing' })
    const missing = await mount({ summaries, locale: zh })
    expect(textNodes(zh['diff.missing'])).toHaveLength(1)
    expect(textNodes('第 2 轮改动')).toHaveLength(1)
    await missing.view.dispose()
    summaries.state.set({ [SUMMARY_URL]: summary })
    const diffs = new ChangesDiffStore()
    const { view, injected } = await mount({ summaries, diffs, locale: zh })
    const url = changesDiffUrl(SESSION, 5, 0)
    expect(view.container.querySelector('[role="status"]')?.textContent).toBe(zh['diff.loading'])
    diffs.state.set({ [url]: 'error' })
    await settle()
    const readsBeforeRetry = injected.loadChangesDiff.mock.calls.length
    button(zh['presented.retry'])!.click()
    await settle()
    expect(injected.loadChangesDiff.mock.calls.length).toBeGreaterThan(readsBeforeRetry)
    diffs.state.set({ [url]: 'missing' })
    await settle()
    expect(textNodes(zh['diff.missing'])).toHaveLength(1)
    diffs.state.set({ [url]: { kind: 'binary', path: 'p', display: 'p' } })
    await settle()
    expect(textNodes(zh['diff.binary'])).toHaveLength(1)
    diffs.state.set({ [url]: { kind: 'oversized', path: 'p', display: 'p' } })
    await settle()
    expect(textNodes(zh['diff.oversized'])).toHaveLength(1)
    diffs.state.set({ [url]: { ...text, before: false, coarse: true } })
    await settle()
    expect(textNodes(zh['diff.created'])).toHaveLength(1)
    expect(view.container.querySelector('[data-diff-coarse]')?.textContent).toBe(zh['diff.coarse'])
    diffs.state.set({ [url]: { ...text, after: false } })
    await settle()
    expect(textNodes(zh['diff.deleted'])).toHaveLength(1)
    diffs.state.set({ [url]: { ...text, hunks: [] } })
    await settle()
    expect(textNodes(zh['diff.unchanged'])).toHaveLength(1)
    const long = Array.from({ length: MAX_RENDERED_LINES + 1 }, (_, at) => `+line ${at}`)
    diffs.state.set({ [url]: { ...text, hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: long.length, lines: long }] } })
    await settle()
    expect(view.container.querySelector('[data-review-view]')?.getAttribute('data-review-view')).toBe('unified')
    expect(view.container.querySelectorAll('[data-diff-line]')).toHaveLength(MAX_RENDERED_LINES)
    expect(view.container.querySelector('[data-diff-truncated]')?.textContent).toBe(`只显示前 ${MAX_RENDERED_LINES} 行`)
    await view.dispose()
  })

  it('falls back to the first file for an index the summary does not list, and forgets its state with the tab', async () => {
    const summaries = new ChangesSummaryStore()
    summaries.state.set({ [SUMMARY_URL]: summary })
    const { view, store, aborter, injected, forget } = await mount({ summaries, params: { index: 9 } })
    expect(button(en['review.selectFile'])!.getAttribute('data-review-file')).toBe('src/app/main.ts')
    expect(injected.loadChangesDiff).toHaveBeenLastCalledWith('viewed', 5, 0)
    expect(store.getSnapshot().byTab[TAB]).toBeDefined()
    aborter.abort()
    await settle()
    // The tab's abort signal forgets its stored state; a still-mounted body re-seeds it on the next render.
    expect(forget).toHaveBeenCalledWith(TAB)
    await view.dispose()
  })

  it('refuses an address it did not mint', async () => {
    const error = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { view } = await mount({ address: 'dsh-resource://file/session/viewed/a.ts' })
    expect(error.mock.calls.flat().join(' ')).toContain('not a review address')
    await view.dispose()
    error.mockRestore()
  })
})
