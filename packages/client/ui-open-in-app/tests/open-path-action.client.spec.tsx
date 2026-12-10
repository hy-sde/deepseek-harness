// @vitest-environment jsdom
/**
 * The two document-preview path controls: hidden until the Host reports a
 * desktop, busy only for their own gesture, and reporting each settled outcome
 * once to the app-wide announcement seat instead of rendering one itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { fireEvent, screen } from '@testing-library/dom'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  OpenPathAction, OpenPathEmptyAction, type OpenPathActionProps, type OpenPathEmptyActionProps,
} from '../src/client/OpenPathAction.ts'
import type { FileApplicationsResult } from '../src/client/file-applications.ts'
import type { OpenInAppPathAction } from '../src/client/open-path.ts'
import type { OpenInAppOutcome } from '../src/client/outcome.ts'
import { zh } from '../src/client/locales.ts'

beforeEach(() => {
  // jsdom has neither CSS.escape nor ResizeObserver, and the menu surface needs both.
  vi.stubGlobal('CSS', {
    supports: (property: string) => property === '-webkit-backdrop-filter',
    escape: (value: string) => value,
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      const size = { inlineSize: 160, blockSize: 30 }
      this.callback([{
        target, borderBoxSize: [size], contentBoxSize: [size], devicePixelContentBoxSize: [size], contentRect: new DOMRect(),
      }], this)
    }
    unobserve(): void {}
    disconnect(): void {}
  })
})

const mounts: ComponentMount[] = []

async function dispose(...views: ComponentMount[]): Promise<void> {
  for (const view of views) {
    mounts.splice(mounts.indexOf(view), 1)
    await view.dispose()
  }
}

afterEach(async () => {
  await dispose(...mounts.splice(0).reverse())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const t: OpenPathActionProps['t'] = makeTranslate(zh)
const ABSOLUTE_PATH = '/host/project/work/clip.mp4'
const MUSIC = [{ id: '/Music.app', name: 'Music', default: true, icon: null }] as const
const LOADING: FileApplicationsResult = { apps: [], loading: true, failed: false }

interface Bench {
  props: OpenPathActionProps & OpenPathEmptyActionProps
  desktop: SnapshotStore<boolean | null>
  loadDesktop: Mock<() => Promise<void>>
  openPath: Mock<(path: string, action: OpenInAppPathAction, application?: string) => Promise<OpenInAppOutcome>>
  refreshFileApplications: Mock<(target: string, kind: 'path' | 'route') => void>
  report: Mock<(outcome: OpenInAppOutcome) => void>
  /** Publish one file's association answer to both controls. */
  answer(target: string, result: FileApplicationsResult): void
}

function bench(over: {
  desktop?: boolean | null
  openPath?: Bench['openPath']
  answers?: Readonly<Record<string, FileApplicationsResult>>
} = {}): Bench {
  const desktop = createSnapshotStore<boolean | null>(over.desktop === undefined ? true : over.desktop)
  const answers = createSnapshotStore<ReadonlyMap<string, FileApplicationsResult>>(
    new Map(Object.entries(over.answers ?? { [ABSOLUTE_PATH]: { apps: MUSIC, loading: false, failed: false } })),
  )
  const snapshots = new Map<string, { getSnapshot: () => FileApplicationsResult; subscribe: (listener: () => void) => () => void }>()
  const fileApplicationSource = (target: string) => {
    let source = snapshots.get(target)
    if (source === undefined) {
      source = { getSnapshot: () => answers.getSnapshot().get(target) ?? LOADING, subscribe: listener => answers.subscribe(listener) }
      snapshots.set(target, source)
    }
    return source
  }
  const loadDesktop = vi.fn(async () => {})
  const openPath = over.openPath ?? vi.fn(async (): Promise<OpenInAppOutcome> => ({ kind: 'opened' }))
  const refreshFileApplications = vi.fn<(target: string, kind: 'path' | 'route') => void>()
  const report = vi.fn<(outcome: OpenInAppOutcome) => void>()
  const props = {
    absolutePath: ABSOLUTE_PATH,
    sources: { openInAppDesktop: desktop },
    keyedSources: { fileApplications: fileApplicationSource },
    loadDesktop,
    openPath,
    refreshFileApplications,
    report,
    t,
  } as Bench['props']
  return {
    props, desktop, loadDesktop, openPath, refreshFileApplications, report,
    answer: (target, result) => {
      answers.set(new Map(answers.getSnapshot()).set(target, result))
    },
  }
}

async function mount(props: Bench['props'], empty = false): Promise<ComponentMount> {
  const view = await mountComponent((empty ? OpenPathEmptyAction : OpenPathAction) as never, props as never)
  mounts.push(view)
  return view
}

/** The control's split button element, whatever its state. */
const split = (view: ComponentMount): HTMLElement | null => view.container.querySelector<HTMLElement>('[data-open-target]')

/** The control's primary button. */
const main = (view: ComponentMount): HTMLElement | null => split(view)?.querySelector<HTMLElement>('button:first-child') ?? null

/** The menu chevron, present whenever the control offers more than one way to open. */
const chevron = (view: ComponentMount): HTMLElement | null =>
  split(view)?.querySelector<HTMLElement>(`button[aria-label="${zh['path.more']}"]`) ?? null

/** Open menu rows, queried by role because the surface is hidden from the accessibility tree until placed. */
const items = (view: ComponentMount): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>('[role="menuitem"]')]

/** One open menu row by its label. */
const item = (view: ComponentMount, label: string): HTMLElement | undefined => items(view).find(row => row.textContent === label)

/** The open menu surface, or null while the menu is closed. */
const menu = (view: ComponentMount): HTMLElement | null => view.container.querySelector<HTMLElement>('[role="menu"]')

describe('OpenPathAction visibility', () => {
  it('renders nothing and asks for the desktop answer while it is unknown, and nothing without a desktop', async () => {
    const unknown = bench({ desktop: null, answers: {} })
    const unknownView = await mount(unknown.props)
    expect(unknownView.container.querySelector('button')).toBeNull()
    expect(unknown.loadDesktop).toHaveBeenCalledOnce()

    // The read is page-scoped in production, so a control that finds no desktop still asks once.
    const absent = bench({ desktop: false })
    const absentView = await mount(absent.props)
    expect(absentView.container.querySelector('button')).toBeNull()
    expect(absent.loadDesktop).toHaveBeenCalledOnce()
  })
})

describe('OpenPathAction gestures', () => {
  it('opens the file in its default application from the main button and reveals it from the menu', async () => {
    const b = bench()
    const view = await mount(b.props)
    fireEvent.click(main(view)!)
    await settle()
    expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'open', undefined)
    fireEvent.click(chevron(view)!)
    await settle()
    fireEvent.click(item(view, zh['path.reveal'])!)
    await settle()
    expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'reveal', undefined)
    expect(menu(view)).toBeNull()
  })

  it('offers the default application from the menu too, and Escape closes the menu without a gesture', async () => {
    const b = bench()
    const view = await mount(b.props)
    const more = chevron(view)!
    fireEvent.click(more)
    await settle()
    expect(more.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(menu(view)!, { key: 'Escape' })
    await settle()
    expect(menu(view)).toBeNull()
    expect(b.openPath).not.toHaveBeenCalled()
    fireEvent.click(more)
    await settle()
    fireEvent.click(item(view, 'Music（默认）')!)
    await settle()
    expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'open', '/Music.app')
  })

  it('disables both halves while its own gesture settles and reports the failure it settled on', async () => {
    const settled = Promise.withResolvers<OpenInAppOutcome>()
    const b = bench({ openPath: vi.fn(() => settled.promise) })
    const view = await mount(b.props)
    fireEvent.click(main(view)!)
    await settle()
    expect(main(view)?.hasAttribute('disabled')).toBe(true)
    expect(chevron(view)?.hasAttribute('disabled')).toBe(true)
    expect(split(view)?.getAttribute('data-state')).toBe('busy')
    fireEvent.click(main(view)!)
    await settle()
    expect(b.openPath).toHaveBeenCalledOnce()
    settled.resolve({ kind: 'failed', failure: 'openError' })
    await settle()
    expect(main(view)?.hasAttribute('disabled')).toBe(false)
    expect(split(view)?.getAttribute('data-state')).toBe('idle')
    expect(b.report).toHaveBeenCalledTimes(1)
    expect(b.report).toHaveBeenCalledWith({ kind: 'failed', failure: 'openError' })
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('OpenPathEmptyAction', () => {
  it('renders nothing without a desktop and opens the file in its default application with one', async () => {
    const absent = bench({ desktop: false })
    expect((await mount(absent.props, true)).container.querySelector('button')).toBeNull()

    const b = bench()
    await mount(b.props, true)
    fireEvent.click(screen.getByRole('button', { name: zh['path.open'] }))
    await settle()
    expect(b.openPath).toHaveBeenCalledWith(ABSOLUTE_PATH, 'open', undefined)
    expect(b.report).toHaveBeenCalledWith({ kind: 'opened' })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('reports an acknowledged reveal and a failed open to the announcement seat, rendering none itself', async () => {
    const noApplications = { [ABSOLUTE_PATH]: { apps: [], loading: false, failed: false } }
    const revealed = bench({ openPath: vi.fn(async (): Promise<OpenInAppOutcome> => ({ kind: 'revealed' })), answers: noApplications })
    const revealedView = await mount(revealed.props, true)
    fireEvent.click(screen.getByRole('button', { name: zh['path.reveal'] }))
    await settle()
    expect(revealed.report).toHaveBeenCalledWith({ kind: 'revealed' })
    await dispose(revealedView)

    const b = bench({ openPath: vi.fn(async (): Promise<OpenInAppOutcome> => ({ kind: 'failed', failure: 'openError' })), answers: noApplications })
    await mount(b.props, true)
    fireEvent.click(screen.getByRole('button', { name: zh['path.reveal'] }))
    await settle()
    expect(b.report).toHaveBeenCalledTimes(1)
    expect(b.report).toHaveBeenCalledWith({ kind: 'failed', failure: 'openError' })
    // The banner belongs to this plugin's overlay entry, which outlives the control.
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

it('shows the default icon and current application list, and selects an application without replacing default opening', async () => {
  const b = bench()
  const icon = 'data:image/png;base64,aGVsbG8='
  b.answer(ABSOLUTE_PATH, {
    apps: [
      { id: '/Music.app', name: 'Music', default: true, icon },
      { id: '/Player.app', name: 'Player', default: false, icon: null },
    ],
    loading: false,
    failed: false,
  })
  const view = await mount(b.props)
  expect(view.container.querySelector('[data-open-path-open] img')?.getAttribute('src')).toBe(icon)
  fireEvent.click(chevron(view)!)
  await settle()
  expect(item(view, 'Music（默认）')).toBeTruthy()
  fireEvent.click(item(view, 'Player')!)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'open', '/Player.app')
  fireEvent.click(main(view)!)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'open', undefined)
})

it('shows the new target associations after the path changes, and refreshes them when the menu opens', async () => {
  const b = bench()
  const view = await mount(b.props)
  b.answer('/other.mp3', { apps: [{ id: '/Player.app', name: 'Player', default: true, icon: null }], loading: false, failed: false })
  view.setProps({ ...b.props, absolutePath: '/other.mp3' })
  await settle()
  expect(main(view)?.getAttribute('aria-label')).toBe(t('open.title', { app: 'Player' }))
  fireEvent.click(chevron(view)!)
  await settle()
  expect(b.refreshFileApplications).toHaveBeenLastCalledWith('/other.mp3', 'path')
  expect(item(view, 'Player（默认）')).toBeTruthy()
  expect(item(view, 'Music（默认）')).toBeUndefined()
})

it('keeps reveal last and makes it the default when the file query fails', async () => {
  const b = bench({ answers: { [ABSOLUTE_PATH]: { apps: [], loading: false, failed: true } } })
  const view = await mount(b.props)
  fireEvent.click(chevron(view)!)
  await settle()
  const rows = items(view)
  expect(rows.map(row => row.textContent)).toEqual([zh['path.appsError'], '显示文件位置（默认）'])
  expect(rows[0]?.hasAttribute('disabled')).toBe(true)
  fireEvent.click(rows[1]!)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'reveal', undefined)
})

it('opens with the first registered application when none is marked default', async () => {
  const b = bench({ answers: { [ABSOLUTE_PATH]: { apps: [{ id: '/Player.app', name: 'Player', default: false, icon: null }], loading: false, failed: false } } })
  const view = await mount(b.props)
  expect(main(view)?.getAttribute('aria-label')).toBe(t('open.title', { app: 'Player' }))
  fireEvent.click(main(view)!)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'open', '/Player.app')
  fireEvent.click(chevron(view)!)
  await settle()
  expect(items(view).map(row => row.textContent)).toEqual(['Player（默认）', zh['path.reveal']])
})

it('uses reveal as the default only when no application is registered', async () => {
  const b = bench({ answers: { [ABSOLUTE_PATH]: { apps: [], loading: false, failed: false } } })
  const view = await mount(b.props)
  expect(chevron(view)).toBeNull()
  fireEvent.click(main(view)!)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'reveal', undefined)
})

it('closes the application menu from its chevron without querying the associations again', async () => {
  const b = bench()
  const view = await mount(b.props)
  const more = chevron(view)!
  fireEvent.click(more)
  await settle()
  expect(menu(view)).toBeTruthy()
  fireEvent.click(more)
  await settle()
  expect(menu(view)).toBeNull()
  expect(b.refreshFileApplications).toHaveBeenCalledTimes(1)
})

it('waits for the file association query before allowing a default action', async () => {
  const b = bench({ answers: {} })
  const view = await mount(b.props)
  const waiting = main(view)!
  expect(waiting.hasAttribute('disabled')).toBe(true)
  expect(b.openPath).not.toHaveBeenCalled()
  b.answer(ABSOLUTE_PATH, { apps: [], loading: false, failed: false })
  await settle()
  expect(waiting.hasAttribute('disabled')).toBe(false)
  fireEvent.click(waiting)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'reveal', undefined)
})

it('uses the same application menu in the prominent empty-state control', async () => {
  const b = bench()
  const view = await mount(b.props, true)
  expect(split(view)?.getAttribute('data-size')).toBe('large')
  // The large control scales the menu chevron up from the compact 10px glyph.
  expect(chevron(view)?.querySelector('svg')?.getAttribute('width')).toBe('14')
  fireEvent.click(chevron(view)!)
  await settle()
  expect(items(view).map(row => row.textContent)).toEqual(['Music（默认）', zh['path.reveal']])
  fireEvent.click(item(view, 'Music（默认）')!)
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'open', '/Music.app')
})

it('labels the prominent default action as reveal when no application is registered', async () => {
  const b = bench({ answers: { [ABSOLUTE_PATH]: { apps: [], loading: false, failed: false } } })
  await mount(b.props, true)
  fireEvent.click(screen.getByRole('button', { name: zh['path.reveal'] }))
  await settle()
  expect(b.openPath).toHaveBeenLastCalledWith(ABSOLUTE_PATH, 'reveal', undefined)
})

it('uses a skeleton while associations load and pins reveal outside the application list', async () => {
  const b = bench({ answers: {} })
  const view = await mount(b.props)
  expect(view.container.querySelector('[data-open-target-skeleton]')).not.toBeNull()
  expect(view.container.querySelector('[data-open-path-open] svg')).toBeNull()
  b.answer(ABSOLUTE_PATH, { apps: MUSIC, loading: false, failed: false })
  await settle()
  expect(view.container.querySelector('[data-open-target-skeleton]')).toBeNull()
  fireEvent.click(chevron(view)!)
  await settle()
  const reveal = item(view, zh['path.reveal'])!
  expect(menu(view)?.firstElementChild?.contains(reveal)).toBe(false)
  expect(menu(view)?.lastElementChild?.contains(reveal)).toBe(true)
})
