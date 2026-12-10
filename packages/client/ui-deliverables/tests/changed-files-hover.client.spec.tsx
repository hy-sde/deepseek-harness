// @vitest-environment jsdom
/** Hover dwell, lazy comparison reads, and Sidebar navigation from turn-tail rows. */
import { Atom } from 'effect/reactivity'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { ChangedFiles } from '../src/client/ChangedFiles.ts'
import { ChangesDiffStore } from '../src/client/changes-diff.ts'
import { changesDiffUrl } from '../src/changes.ts'
import { en } from '../src/client/locales.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom ships no CSS.escape; the hover card's anchor resolver needs one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers(); vi.restoreAllMocks() })

const sessionId = brandString<SessionId>('hover-session')
const files = ['main.ts', 'second.ts'].map(path => ({ path, display: path, added: 1, deleted: 1 }))

async function mount(fileCount = 2) {
  const diffs = new ChangesDiffStore()
  const atoms = new SnapshotAtoms()
  const loadChangesDiff = vi.fn<ChangesDiffStore['load']>().mockResolvedValue(undefined)
  const openReview = vi.fn()
  const changes = { seq: 5, cwd: '/workspace', files: files.slice(0, fileCount), total: fileCount, added: fileCount, deleted: fileCount }
  const view = await mountComponent(ChangedFiles as never, {
    changes,
    sessionId,
    t: makeTranslate(en),
    openReview,
    loadChangesDiff,
    diffOf: (url: string) => Atom.map(atoms.of(diffs.state), state => state[url]),
  } as never)
  const row = view.container.querySelector<HTMLElement>('button[aria-label="View changes to main.ts"]')!
  return { view, diffs, loadChangesDiff, openReview, row }
}

/** The hover popup the card portals into the document while a row is previewed. */
function popup(): HTMLElement | null {
  return document.querySelector('[data-changes-hover-preview]')
}

/** Dispatch one pointer gesture the hover card listens for, then let the renderer flush. */
async function pointer(target: EventTarget, type: 'pointerenter' | 'pointerleave' | 'pointerover'): Promise<void> {
  // The popup's own portal listens for a bubbling pointerover, as the browser raises it.
  target.dispatchEvent(new Event(type, { bubbles: type === 'pointerover' }))
  await settle()
}

it.each([1, 2])('reads only after 500ms and renders the selected comparison with %i files', async (fileCount) => {
  const { view, diffs, loadChangesDiff, openReview, row } = await mount(fileCount)
  await pointer(row, 'pointerenter')
  vi.advanceTimersByTime(499)
  await settle()
  expect(loadChangesDiff).not.toHaveBeenCalled()
  expect(popup()).toBeNull()
  vi.advanceTimersByTime(1)
  await settle()
  expect(loadChangesDiff).toHaveBeenCalledExactlyOnceWith(sessionId, 5, 0)
  expect(popup()?.textContent).toContain('Reading changes…')
  diffs.state.set({ [changesDiffUrl(sessionId, 5, 0)]: {
    kind: 'text', path: 'main.ts', display: 'main.ts', before: true, after: true, coarse: false,
    hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-const value = 1', '+const value = 2'] }],
  } })
  await settle()
  const preview = popup()!
  expect(preview.querySelector('[data-review-view="unified"]')).not.toBeNull()
  expect(preview.querySelector('[data-diff-side]')).toBeNull()
  expect(preview.querySelector('[data-diff-line="del"]')?.textContent).toContain('const value = 1')
  expect(preview.querySelector('[data-diff-line="add"]')?.textContent).toContain('const value = 2')
  expect(preview.textContent).toContain('/workspace/main.ts')
  expect(view.container.querySelector('button[aria-label="View changes to main.ts"]')).toBe(row)
  expect(row.getAttribute('aria-describedby')).toBeTruthy()
  expect(preview.querySelector('[data-changes-preview-path]')?.getAttribute('tabindex')).toBeNull()
  await pointer(row, 'pointerleave')
  await pointer(preview, 'pointerover')
  vi.advanceTimersByTime(500)
  await settle()
  expect(popup()).toBe(preview)
  row.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  row.click()
  await settle()
  expect(preview.parentElement?.hasAttribute('data-closing')).toBe(true)
  vi.advanceTimersByTime(99)
  await settle()
  expect(popup()).toBe(preview)
  vi.advanceTimersByTime(1)
  await settle()
  expect(popup()).toBeNull()
  expect(openReview).toHaveBeenCalledExactlyOnceWith(0)
  await view.dispose()
})

it('keeps a status note for a comparison with no hunks', async () => {
  const { view, diffs, row } = await mount()
  diffs.state.set({ [changesDiffUrl(sessionId, 5, 0)]: {
    kind: 'text', path: 'main.ts', display: 'main.ts', before: true, after: true, coarse: false, hunks: [],
  } })
  await pointer(row, 'pointerenter')
  vi.advanceTimersByTime(500)
  await settle()
  expect(document.querySelector('[data-changes-hover-preview] [data-diff-note="empty"]')?.textContent).toBe('Both sides hold the same lines')
  await view.dispose()
})

it('cancels a short hover and the pending dwell when unmounted', async () => {
  const { view, row, loadChangesDiff } = await mount()
  await pointer(row, 'pointerenter')
  vi.advanceTimersByTime(499)
  await settle()
  await pointer(row, 'pointerleave')
  vi.advanceTimersByTime(500)
  await settle()
  expect(loadChangesDiff).not.toHaveBeenCalled()
  await pointer(row, 'pointerenter')
  await view.dispose()
  vi.advanceTimersByTime(500)
  await settle()
  expect(loadChangesDiff).not.toHaveBeenCalled()
})

it('previews each row independently and retries failed reads', async () => {
  const { view, diffs, loadChangesDiff, row } = await mount()
  diffs.state.set({ [changesDiffUrl(sessionId, 5, 0)]: 'error', [changesDiffUrl(sessionId, 5, 1)]: 'missing' })
  await settle()
  await pointer(row, 'pointerenter')
  vi.advanceTimersByTime(500)
  await settle()
  const retry = [...document.querySelectorAll<HTMLButtonElement>('[data-changes-hover-preview] button')]
    .find(button => button.textContent === 'Retry')!
  retry.click()
  await settle()
  expect(loadChangesDiff).toHaveBeenCalledExactlyOnceWith(sessionId, 5, 0)
  await pointer(row, 'pointerleave')
  const second = view.container.querySelector<HTMLElement>('button[aria-label="View changes to second.ts"]')!
  await pointer(second, 'pointerenter')
  vi.advanceTimersByTime(200)
  await settle()
  vi.advanceTimersByTime(300)
  await settle()
  expect(document.querySelectorAll('[data-changes-hover-preview]')).toHaveLength(1)
  expect(document.querySelector('[data-changes-preview-path]')?.textContent).toBe('/workspace/second.ts')
  await view.dispose()
})

it('closes the open preview on Escape', async () => {
  const { view, row } = await mount()
  await pointer(row, 'pointerenter')
  vi.advanceTimersByTime(500)
  await settle()
  expect(popup()).not.toBeNull()
  row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await settle()
  vi.advanceTimersByTime(100)
  await settle()
  expect(popup()).toBeNull()
  await view.dispose()
})
