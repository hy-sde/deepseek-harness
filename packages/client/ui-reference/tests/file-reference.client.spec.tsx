// @vitest-environment jsdom
import { contextMenuHook } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { FileReference, FolderReference } from '../src/client/FileReference.ts'
import { en } from '../src/client/locales.ts'
import type { PathPresence } from '../src/client/path-presence.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

type Props = Parameters<typeof FileReference>[0]

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

const SOURCE = { getSnapshot: () => undefined, subscribe: () => () => {} }

/** Let the renderer and the subscription's scheduler fibers both run. */
async function flush(): Promise<void> {
  await settle()
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 0))
  await settle()
}

function presenceSources(presence: Record<string, PathPresence | undefined>): Props['keyedSources']['pathPresence'] {
  const sources = new Map<string, typeof SOURCE>()
  return (path: string) => {
    let source = sources.get(path)
    if (source === undefined) {
      source = { getSnapshot: () => presence[path], subscribe: () => () => {} }
      sources.set(path, source)
    }
    return source
  }
}

const PRESENT = presenceSources({ 'docs/a b.md': 'present', 'docs/': 'present' })

function props(openFile: Props['openFile'], pathPresence = PRESENT): Props {
  return {
    node: { id: 'file', start: 0, end: 14, data: { path: 'docs/a b.md', label: 'a b.md' } },
    raw: '@"docs/a b.md"', interactive: true, openFile, keyedSources: { pathPresence }, t: makeTranslate(en),
    contextMenuPart: contextMenuHook(), sessionId: brandString<SessionId>('original'),
    resolveFilePath: path => `/workspace/${path}`,
  } as Props
}

async function mount(component: typeof FileReference | typeof FolderReference, input: object): Promise<ComponentMount> {
  const view = await mountComponent(component as never, input as never)
  await settle()
  mounts.push(view)
  return view
}

/** The chip button, if the reference rendered one. */
function chip(view: ComponentMount, label: string): HTMLButtonElement | null {
  return [...view.container.querySelectorAll<HTMLButtonElement>('button')]
    .find(element => element.textContent === label) ?? null
}

function byLabel(view: ComponentMount, label: string): HTMLButtonElement | null {
  return [...view.container.querySelectorAll<HTMLButtonElement>('button')]
    .find(element => (element.getAttribute('aria-label') ?? element.textContent) === label) ?? null
}

function allByLabel(view: ComponentMount, label: string): HTMLButtonElement[] {
  return [...view.container.querySelectorAll<HTMLButtonElement>('button')]
    .filter(element => (element.getAttribute('aria-label') ?? element.textContent) === label)
}

const dialog = (view: ComponentMount): HTMLElement | null => view.container.querySelector('[role="dialog"]')

/** The innermost element whose whole text is `value`. */
const textElement = (view: ComponentMount, value: string): HTMLElement | undefined =>
  [...view.container.querySelectorAll<HTMLElement>('*')].filter(element => element.textContent === value).at(-1)

describe('FileReference', () => {
  it('keeps the original spelling until the Host confirms the path exists', async () => {
    const openFile = vi.fn()
    const folder = { id: 'folder', start: 0, end: 6, data: { path: 'docs/', label: 'docs' } } as const
    for (const presence of [undefined, 'absent'] as const) {
      const pathPresence = presenceSources({ 'docs/a b.md': presence, 'docs/': presence })
      const file = await mount(FileReference, props(openFile, pathPresence))
      const dir = await mount(FolderReference, { ...props(openFile, pathPresence), node: folder, raw: '@docs/' })
      expect(file.container.textContent).toBe('@"docs/a b.md"')
      expect(dir.container.textContent).toBe('@docs/')
      expect(file.container.querySelector('[data-ref-chip]')).toBeNull()
      await file.dispose()
      mounts.splice(mounts.indexOf(file), 1)
      await dir.dispose()
      mounts.splice(mounts.indexOf(dir), 1)
    }
    expect(openFile).not.toHaveBeenCalled()
  })

  it('opens the decoded path and leaves summaries and folders non-interactive', async () => {
    const openFile = vi.fn()
    const input = props(openFile)
    const view = await mount(FileReference, input)
    chip(view, 'a b.md')!.click()
    await flush()
    expect(openFile).toHaveBeenCalledWith('docs/a b.md')
    expect(dialog(view)).toBeNull()
    view.setProps({ ...input, interactive: false })
    await flush()
    expect(textElement(view, 'a b.md')?.getAttribute('title')).toBe('@"docs/a b.md"')
    expect(view.container.querySelector('button')).toBeNull()
    view.setProps({
      ...input,
      node: { id: 'folder', start: 0, end: 6, data: { path: 'docs/', label: 'docs' } },
      raw: '@docs/', interactive: false,
    })
    await settle()
    expect(textElement(view, 'docs')?.getAttribute('title')).toBe('@docs/')
    expect(view.container.querySelector('button')).toBeNull()
  })

  it('keeps a navigation failure local and retries or closes without losing the reference', async () => {
    const openFile = vi.fn()
      .mockImplementationOnce(() => { throw new Error('unavailable') })
      .mockImplementationOnce(() => { throw new Error('still unavailable') })
      .mockImplementationOnce(() => {})
      .mockImplementationOnce(() => { throw new Error('unavailable again') })
    const view = await mount(FileReference, props(openFile))
    chip(view, 'a b.md')!.click()
    await flush()
    const failure = dialog(view)!
    expect(failure.getAttribute('aria-label')).toBe('Couldn’t open file')
    expect(failure.textContent).toContain('Couldn’t open “docs/a b.md”')
    byLabel(view, 'Retry')!.click()
    await flush()
    expect(dialog(view)).not.toBeNull()
    byLabel(view, 'Retry')!.click()
    await flush()
    expect(dialog(view)).toBeNull()
    expect(openFile.mock.calls).toEqual([['docs/a b.md'], ['docs/a b.md'], ['docs/a b.md']])
    chip(view, 'a b.md')!.click()
    await flush()
    allByLabel(view, 'Close').at(-1)!.click()
    await flush()
    expect(dialog(view)).toBeNull()
    expect(chip(view, 'a b.md')).not.toBeNull()
  })
})

it('declares workspace-relative targets for pointer and keyboard gestures and leaves previews inert', async () => {
  const open = vi.fn()
  const input = props(vi.fn())
  let root = '/first'
  const resolveFilePath = vi.fn((path: string) => `${root}/${path}`)
  const view = await mount(FileReference, { ...input, contextMenuPart: contextMenuHook(open), resolveFilePath })
  root = '/workspace'
  const target = chip(view, 'a b.md')!
  expect(resolveFilePath).not.toHaveBeenCalled()
  target.getBoundingClientRect = () => new DOMRect(20, 30, 100, 20)
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 }))
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
  expect(open.mock.calls).toEqual([
    [{ kind: 'file', value: { sessionId: 'original', path: '/workspace/docs/a b.md' } }, { x: 40, y: 50 }],
    [{ kind: 'file', value: { sessionId: 'original', path: '/workspace/docs/a b.md' } }, { x: 20, y: 50 }],
  ])
  expect(input.openFile).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(target)
  view.setProps({ ...input, contextMenuPart: contextMenuHook(open), interactive: false })
  await flush()
  const label = textElement(view, 'a b.md')!
  const preview = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  expect(label.dispatchEvent(preview)).toBe(true)
  expect(preview.defaultPrevented).toBe(false)
  expect(open).toHaveBeenCalledTimes(2)
})
