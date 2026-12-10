// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/dom'
import { makeTranslate, mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ShortcutCatalogEntry, ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import { OpenInAppAction, type OpenInAppActionProps } from '../src/client/OpenInAppAction.ts'
import { OpenInAppController } from '../src/client/controller.ts'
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

const t: OpenInAppActionProps['t'] = makeTranslate(zh)

interface Bench {
  props: OpenInAppActionProps
  launch: ReturnType<typeof vi.fn>
  choose: ReturnType<typeof vi.fn>
  report: ReturnType<typeof vi.fn>
}

function bench(over: {
  apps?: readonly string[] | null
  choice?: string
  absolutePath?: string
  shortcuts?: readonly ShortcutCatalogEntry[]
  /** The Host refusal this bench's carrier answers with instead of an acknowledgement. */
  refuse?: boolean
} = {}): Bench {
  const controller = new OpenInAppController(async () => new Response('', { status: over.refuse === true ? 502 : 200 }))
  const launch = vi.fn((appId: string, path: string) => controller.launch(appId, path))
  const choose = vi.fn()
  const report = vi.fn()
  const props = {
    absolutePath: over.absolutePath ?? '/w',
    sources: {
      openInAppApps: createSnapshotStore<readonly string[] | null>(over.apps ?? null),
      openInAppChoice: createSnapshotStore<string>(over.choice ?? ''),
      openInAppLaunch: controller.operation,
      shortcuts: createSnapshotStore<readonly ShortcutCatalogEntry[]>(over.shortcuts ?? []),
    },
    launch,
    choose,
    report,
    iconUrl: (appId: string) => `open-in-app/icon/${appId}`,
    t,
  } as OpenInAppActionProps
  return { props, launch, choose, report }
}

async function mount(props: OpenInAppActionProps): Promise<ComponentMount> {
  const view = await mountComponent(OpenInAppAction as never, props as never)
  mounts.push(view)
  return view
}

/** The control's primary button for one application. */
const primary = (view: ComponentMount, app: string): HTMLElement | null =>
  view.container.querySelector<HTMLElement>(`button[aria-label="${t('open.title', { app })}"]`)

/** Open menu rows, queried by role because the surface is hidden from the accessibility tree until placed. */
const items = (view: ComponentMount): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>('[role="menuitem"]')]

/** One open menu row by its label. */
const item = (view: ComponentMount, label: string): HTMLElement | undefined =>
  items(view).find(row => row.textContent === label)

/** The open menu surface, or null while the menu is closed. */
const menu = (view: ComponentMount): HTMLElement | null => view.container.querySelector<HTMLElement>('[role="menu"]')

/** The menu chevron, present whenever the control offers more than one way to open. */
const chevron = (view: ComponentMount): HTMLElement | null =>
  view.container.querySelector<HTMLElement>(`button[aria-label="${zh['path.more']}"]`)

describe('OpenInAppAction visibility', () => {
  it('advertises the configured workspace accelerator', async () => {
    const view = await mount(bench({ apps: ['finder'], absolutePath: '/w', shortcuts: [{
      id: 'workspace.openLocal' as ShortcutCommandId, label: 'Open', aliases: [], binding: null,
      keys: ['Ctrl', 'O'], aria: 'Control+O', modified: true, conflicts: [], issue: null,
    }] }).props)
    expect(primary(view, zh['app.finder'])?.getAttribute('aria-keyshortcuts')).toBe('Control+O')
  })

  it('renders nothing before availability arrives, with no apps, and for unnameable ids', async () => {
    for (const over of [
      { apps: null, absolutePath: '/w' },
      { apps: [], absolutePath: '/w' },
      { apps: [], choice: 'vscode', absolutePath: '/w' },
      { apps: ['someday-an-app'], absolutePath: '/w' },
    ] as const) {
      const view = await mount(bench(over).props)
      expect(view.container.querySelector('button')).toBeNull()
      await dispose(view)
    }
  })

  it('shows the remembered choice, falling back to the first available app when it is gone', async () => {
    const remembered = await mount(bench({ apps: ['finder', 'cursor'], choice: 'cursor', absolutePath: '/w' }).props)
    expect(primary(remembered, zh['app.cursor'])?.querySelector('img')?.getAttribute('src')).toBe('open-in-app/icon/cursor')
    await dispose(remembered)

    const gone = await mount(bench({ apps: ['finder', 'cursor'], choice: 'vscode', absolutePath: '/w' }).props)
    expect(primary(gone, zh['app.finder'])?.querySelector('img')?.getAttribute('src')).toBe('open-in-app/icon/finder')
  })
})

describe('OpenInAppAction launching', () => {
  it('disables both buttons and ignores duplicate gestures until the launch settles', async () => {
    const pending = Promise.withResolvers<undefined>()
    const b = bench({ apps: ['finder', 'cursor'], absolutePath: '/w/dir' })
    const settled = vi.fn(async () => { await pending.promise; return { kind: 'opened' as const } })
    const view = await mount({ ...b.props, launch: settled })
    const main = primary(view, zh['app.finder'])!
    fireEvent.click(main)
    await settle()
    expect(main.hasAttribute('disabled')).toBe(true)
    expect(chevron(view)?.hasAttribute('disabled')).toBe(true)
    fireEvent.click(main)
    await settle()
    expect(settled).toHaveBeenCalledOnce()
    expect(view.container.querySelector('[data-open-target]')?.getAttribute('data-state')).toBe('busy')
    pending.resolve(undefined)
    await settle()
    expect(main.hasAttribute('disabled')).toBe(false)
    expect(b.report).toHaveBeenCalledWith({ kind: 'opened' })
  })

  it('reports a dropped gesture without remembering its application', async () => {
    const b = bench({ apps: ['finder', 'cursor'], absolutePath: '/w/dir' })
    const view = await mount({ ...b.props, launch: async () => ({ kind: 'skipped' as const }) })
    fireEvent.click(chevron(view)!)
    await settle()
    fireEvent.click(item(view, 'Cursor')!)
    await settle()
    expect(b.report).toHaveBeenCalledWith({ kind: 'skipped' })
    expect(b.choose).not.toHaveBeenCalled()
  })

  it('reports a launch failure without changing the remembered application', async () => {
    const b = bench({ apps: ['finder', 'cursor'], absolutePath: '/w', refuse: true })
    const view = await mount(b.props)
    fireEvent.click(chevron(view)!)
    await settle()
    fireEvent.click(item(view, 'Cursor')!)
    await settle()
    expect(b.report).toHaveBeenCalledWith({ kind: 'failed', failure: 'openError' })
    expect(b.choose).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('lists only applications, marks the remembered default, and remembers a successful choice', async () => {
    const b = bench({ apps: ['finder', 'cursor', 'terminal'], absolutePath: '/w/dir' })
    const view = await mount(b.props)
    fireEvent.click(chevron(view)!)
    await settle()
    expect(items(view).map(row => row.textContent)).toEqual(['访达（默认）', 'Cursor', '终端'])
    expect(items(view).map(row => row.textContent)).not.toContain(zh['path.reveal'])
    fireEvent.click(item(view, 'Cursor')!)
    await settle()
    expect(b.launch).toHaveBeenCalledWith('cursor', '/w/dir')
    expect(b.choose).toHaveBeenCalledWith('cursor')
    expect(b.report).toHaveBeenCalledWith({ kind: 'opened' })
  })

  it('closes on Escape without launching and falls back after an icon fails', async () => {
    const b = bench({ apps: ['finder', 'terminal'], absolutePath: '/w' })
    const view = await mount(b.props)
    fireEvent.click(chevron(view)!)
    await settle()
    fireEvent.keyDown(menu(view)!, { key: 'Escape' })
    await settle()
    expect(menu(view)).toBeNull()
    expect(b.launch).not.toHaveBeenCalled()
    const image = view.container.querySelector('img')!
    fireEvent.error(image)
    await settle()
    expect(view.container.querySelector('img')).toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })

  it('names the selected application in both the button and tooltip', async () => {
    const view = await mount(bench({ apps: ['finder'], absolutePath: '/w' }).props)
    fireEvent.pointerEnter(primary(view, zh['app.finder'])!)
    expect(await screen.findByText(t('open.title', { app: zh['app.finder'] }))).toBeTruthy()
  })
})

it('omits the dropdown when only one directory application is available', async () => {
  const view = await mount(bench({ apps: ['finder'], absolutePath: '/w' }).props)
  expect(view.container.querySelectorAll('button')).toHaveLength(1)
  expect(chevron(view)).toBeNull()
})

it('opens the displayed directory and follows its changes', async () => {
  const b = bench({ apps: ['finder'], absolutePath: '/displayed-directory' })
  const view = await mount(b.props)
  fireEvent.click(primary(view, zh['app.finder'])!)
  await settle()
  expect(b.launch).toHaveBeenLastCalledWith('finder', '/displayed-directory')

  view.setProps({ ...b.props, absolutePath: '/another-directory' })
  await settle()
  fireEvent.click(primary(view, zh['app.finder'])!)
  await settle()
  expect(b.launch).toHaveBeenLastCalledWith('finder', '/another-directory')
})
