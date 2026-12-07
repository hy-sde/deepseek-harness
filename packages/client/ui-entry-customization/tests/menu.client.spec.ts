// @vitest-environment jsdom
/** The plugin fills each region's More menu with the discovery and Creator actions. */
import type { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { createSnapshotStore, SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle, SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { Menu, MenuPopup, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TrackProductEvent } from '@deepseek-ai/dsh-client-product-analytics/client'
import { EntryMenuContent } from '../src/client/EntryMenuContent.ts'
import { en } from '../src/client/locales.ts'
import { apply, inject } from '../src/client/index.ts'

type Seat = 'sidebar.panellist.actions' | 'conversation.session.header.views.actions' | 'sidebar.right.tab.guide.actions'
const SEATS = ['sidebar.panellist.actions', 'conversation.session.header.views.actions', 'sidebar.right.tab.guide.actions'] as const
const runtimes = new Set<SlotTestRuntime>()
const mounts = new Set<{ dispose(): Promise<void> }>()

afterEach(async () => {
  for (const mount of mounts) await mount.dispose()
  mounts.clear()
  for (const runtime of runtimes) await runtime.dispose()
  runtimes.clear()
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Drain the renderer and the component's message queue. */
async function flush(): Promise<void> {
  await settle()
  await settle()
}

const EMPTY_SOURCE = createSnapshotStore<never>(undefined as never)

function content(overrides: Record<string, unknown> = {}) {
  const callbacks = {
    onOpen: vi.fn(), onPinnedChange: vi.fn(),
    onDismiss: vi.fn(), browsePlugins: vi.fn(),
    createPlugin: vi.fn(),
  }
  const navigation = (overrides.sources as { pluginNavigation?: ReturnType<typeof createSnapshotStore<boolean>> } | undefined)
    ?.pluginNavigation ?? createSnapshotStore(true)
  const atoms = new SnapshotAtoms()
  const sources = {
    pluginNavigation: navigation,
    panelInfo: EMPTY_SOURCE, sessions: EMPTY_SOURCE,
    sessionStatus: EMPTY_SOURCE, workspaces: EMPTY_SOURCE,
    ...(overrides.sources as Record<string, never> | undefined),
  }
  const props = {
    entries: [{ id: 'notes', label: 'Notes', pinned: true }, { id: 'tasks', label: 'Tasks', pinned: false }],
    region: 'sidebar', t: makeTranslate(en),
    renderFactorySlot: () => null,
    sources: Object.fromEntries(Object.entries(sources).map(([name, source]) => [name, atoms.of(source)])),
    ...callbacks,
    ...overrides,
  }
  return { props, navigation, ...callbacks }
}

async function mountContent(overrides: Record<string, unknown> = {}) {
  const bench = content(overrides)
  const view = await mountComponent(EntryMenuContent as never, bench.props as never)
  mounts.add(view)
  await flush()
  return { ...bench, view }
}

/** A real Menu hosting the rows, so keyboard selection and focus return are the shipped ones. */
const HarnessMessage = UiSchema.TaggedEnum({ Close: {} })
const MenuHarness = Html.component({
  name: 'EntryMenuHarness',
  props: componentProps<{ content: Record<string, unknown> }>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: HarnessMessage,
}).make({
  init: () => ({ open: true }),
  update: () => ({ open: false }),
  view: (h, model) => Menu(h, {
    props: {
      open: model.open, exiting: model.open ? undefined : 'dismiss' as const,
      items: [], autoFocus: true, portal: false,
    },
    onEmit: {
      RequestedClose: () => HarnessMessage.Close(),
      Selected: () => HarnessMessage.Close(),
      SearchChanged: () => undefined,
    },
    view: menu => h.span.style({ display: 'contents' }).children(
      menu.trigger(h.button.attr('type', 'button').children('More')),
      MenuPopup(h, menu, {
        rows: EntryMenuContent(h, {
          props: { ...h.props.content, onDismiss: () => HarnessMessage.Close() } as never,
        }) as never,
      }),
    ),
  }),
})

describe('More menu rows', () => {
  it.each(['rightbar'] as const)('shows only discovery and creation in %s regardless of entries', async (region) => {
    const b = await mountContent({ region })
    const menu = within(b.view.container)
    expect(menu.getAllByRole('menuitem').map(row => row.textContent)).toEqual(['Browse other plugins', 'Create your plugin'])
    expect(menu.queryByRole('separator')).toBeNull()
    fireEvent.click(menu.getByRole('menuitem', { name: 'Browse other plugins' }))
    await flush()
    expect(b.browsePlugins).toHaveBeenCalledExactlyOnceWith()
    expect(b.onDismiss.mock.invocationCallOrder[0]).toBeLessThan(b.browsePlugins.mock.invocationCallOrder[0]!)
    fireEvent.click(menu.getByRole('menuitem', { name: 'Create your plugin' }))
    await flush()
    expect(b.createPlugin).toHaveBeenCalledExactlyOnceWith()
    expect(b.onDismiss.mock.invocationCallOrder[1]).toBeLessThan(b.createPlugin.mock.invocationCallOrder[0]!)
    expect(b.onOpen).not.toHaveBeenCalled()
    expect(b.onPinnedChange).not.toHaveBeenCalled()
  })

  it('lists only unpinned sidebar entries and pins without navigating', async () => {
    const b = await mountContent()
    const menu = within(b.view.container)
    expect(menu.queryByRole('menuitem', { name: 'Notes' })).toBeNull()
    fireEvent.click(menu.getByRole('menuitem', { name: 'Tasks' }))
    await flush()
    expect(b.onOpen).toHaveBeenCalledExactlyOnceWith('tasks')
    expect(b.onPinnedChange).not.toHaveBeenCalled()
    b.onOpen.mockClear()
    fireEvent.click(menu.getByRole('menuitem', { name: 'Pin Tasks to sidebar' }))
    await flush()
    expect(b.onPinnedChange).toHaveBeenCalledExactlyOnceWith('tasks', true)
    expect(b.onOpen).not.toHaveBeenCalled()
  })

  it('pins from the keyboard without opening the entry', async () => {
    const b = content()
    const view = await mountComponent(MenuHarness as never, { content: b.props } as never)
    mounts.add(view)
    await flush()
    const menu = within(view.container)
    const pin = menu.getByRole('menuitem', { name: 'Pin Tasks to sidebar' })
    pin.focus()
    fireEvent.keyDown(pin, { key: 'Tab' })
    await flush()
    // Tab activates the focused menu row, so the pin runs and the owner
    // dismisses the menu instead of navigating the entry.
    expect(b.onPinnedChange).toHaveBeenCalledExactlyOnceWith('tasks', true)
    expect(b.onOpen).not.toHaveBeenCalled()
  })

  it.each([true, false])('opens folded Views and marks the active View with plugin navigation present=%s', async (browsable) => {
    const b = await mountContent({
      region: 'conversation',
      sources: { pluginNavigation: createSnapshotStore(browsable), panelInfo: EMPTY_SOURCE, sessions: EMPTY_SOURCE,
        sessionStatus: EMPTY_SOURCE, workspaces: EMPTY_SOURCE },
      entries: [
        { id: 'notes', label: 'Notes', pinned: true, active: true },
        { id: 'tasks', label: 'Tasks', pinned: true, active: false },
      ],
    })
    const menu = within(b.view.container)
    expect(menu.getAllByRole('menuitem').map(row => row.textContent))
      .toEqual(['Notes', 'Tasks', ...(browsable ? ['Browse other plugins'] : []), 'Create your plugin'])
    const currentRow = menu.getByRole('menuitem', { name: 'Notes' })
    expect(currentRow.getAttribute('aria-current')).toBe('page')
    expect(currentRow.querySelector('svg')?.previousElementSibling?.textContent).toBe('Notes')
    expect(menu.getByRole('menuitem', { name: 'Tasks' }).hasAttribute('aria-current')).toBe(false)
    expect(menu.getAllByRole('separator')).toHaveLength(1)
    fireEvent.click(menu.getByRole('menuitem', { name: 'Tasks' }))
    await flush()
    expect(b.onOpen).toHaveBeenCalledExactlyOnceWith('tasks')
    expect(b.onDismiss.mock.invocationCallOrder[0]).toBeLessThan(b.onOpen.mock.invocationCallOrder[0]!)
    expect(b.onPinnedChange).not.toHaveBeenCalled()
  })

  it.each([true, false])('keeps actions unseparated for an empty roster with plugin navigation present=%s', async (browsable) => {
    const b = await mountContent({
      region: 'conversation', entries: [],
      sources: { pluginNavigation: createSnapshotStore(browsable), panelInfo: EMPTY_SOURCE, sessions: EMPTY_SOURCE,
        sessionStatus: EMPTY_SOURCE, workspaces: EMPTY_SOURCE },
    })
    const menu = within(b.view.container)
    expect(menu.getAllByRole('menuitem').map(row => row.textContent))
      .toEqual([...(browsable ? ['Browse other plugins'] : []), 'Create your plugin'])
    expect(menu.queryByRole('separator')).toBeNull()
  })

  it.each(['sidebar', 'rightbar'] as const)('keeps only creation in %s without plugin navigation', async (region) => {
    const b = await mountContent({
      region, entries: [],
      sources: { pluginNavigation: createSnapshotStore(false), panelInfo: EMPTY_SOURCE, sessions: EMPTY_SOURCE,
        sessionStatus: EMPTY_SOURCE, workspaces: EMPTY_SOURCE },
    })
    const menu = within(b.view.container)
    expect(menu.getAllByRole('menuitem').map(row => row.textContent)).toEqual(['Create your plugin'])
    expect(menu.queryByRole('separator')).toBeNull()
    fireEvent.click(menu.getByRole('menuitem', { name: 'Create your plugin' }))
    await flush()
    expect(b.createPlugin).toHaveBeenCalledExactlyOnceWith()
    expect(b.onOpen).not.toHaveBeenCalled()
    expect(b.onPinnedChange).not.toHaveBeenCalled()
  })
})

async function bench(
  language: 'en' | 'zh' = 'en',
  { analytics = true, navigation = true }: { analytics?: boolean; navigation?: boolean } = {},
) {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const openList = vi.fn(), startSession = vi.fn(), track = vi.fn<TrackProductEvent>()
  await runtime.mount({
    inject: ['slots'],
    apply(ctx: Context) {
      const locale = new LocaleRuntime(ctx)
      locale.setLocale(language)
      ctx.provide('locale', locale)
      ctx.slots.installLocale(locale)
      if (navigation) ctx.provide('pluginNavigation', { openList } as never)
      ctx.provide('uiWorkspace', { startSession } as never)
      if (analytics) ctx.provide('productAnalytics', { track } as never)
    },
  })
  await runtime.declare({
    'sidebar.panellist.actions': { kind: 'list', scope: 'root' },
    'conversation.session.header.views.actions': { kind: 'list', scope: 'root' },
    'sidebar.right.tab.guide.actions': { kind: 'list', scope: 'root' },
  })
  const plugin = await runtime.mount({ inject: [...inject], apply })
  const face = (seat: Seat) => (runtime.slots.entries(seat)[0]!.inject as unknown as () => {
    browsePlugins: () => void
    createPlugin: () => void
    sources: { pluginNavigation: { getSnapshot(): boolean } }
  })()
  return { runtime, openList, startSession, track, plugin, face }
}

describe('More menu registrations', () => {
  it('registers one row set per region and removes all of them when the plugin unloads', async () => {
    const b = await bench()
    for (const seat of SEATS) {
      expect(b.runtime.slots.entries(seat).map(entry => entry.options.id)).toEqual(['entry-customization'])
    }
    expect(b.runtime.slots.entries('sidebar.panellist.actions')).toHaveLength(1)
    await b.plugin.dispose()
    for (const seat of SEATS) expect(b.runtime.slots.entries(seat)).toEqual([])
  })

  it('shows plugin discovery only while the Plugins page navigation is present', async () => {
    const b = await bench('en', { navigation: false })
    const sidebar = b.face('sidebar.panellist.actions')
    expect(sidebar.sources.pluginNavigation.getSnapshot()).toBe(false)
    expect(() => { sidebar.browsePlugins() }).not.toThrow()

    const navigation = await b.runtime.mount({
      inject: [],
      apply(ctx: Context) { ctx.provide('pluginNavigation', { openList: b.openList } as never) },
    })
    await flush()
    expect(sidebar.sources.pluginNavigation.getSnapshot()).toBe(true)
    sidebar.browsePlugins()
    expect(b.openList).toHaveBeenCalledExactlyOnceWith()

    await navigation.dispose()
    await flush()
    expect(sidebar.sources.pluginNavigation.getSnapshot()).toBe(false)
  })

  it.each([
    ['en', 'sidebar.panellist.actions', 'Create a DSH plugin with a left sidebar entry.'],
    ['en', 'conversation.session.header.views.actions', 'Create a DSH conversation view plugin.'],
    ['en', 'sidebar.right.tab.guide.actions', 'Create a DSH plugin with a right sidebar entry.'],
    ['zh', 'sidebar.panellist.actions', '创建一个带左侧栏入口的 DSH 插件。'],
    ['zh', 'conversation.session.header.views.actions', '创建一个 DSH 会话视图插件。'],
    ['zh', 'sidebar.right.tab.guide.actions', '创建一个带右侧栏入口的 DSH 插件。'],
  ] as const)('starts an unsent %s Creator draft from %s', async (language, seat, prompt) => {
    const b = await bench(language)
    b.face(seat).createPlugin()
    expect(b.startSession).toHaveBeenCalledExactlyOnceWith(undefined, {
      agentPreset: 'cordis', prompt, whenDraftExists: 'append',
    })
  })

  it.each([
    ['sidebar.panellist.actions', 'sidebar'],
    ['conversation.session.header.views.actions', 'conversation'],
    ['sidebar.right.tab.guide.actions', 'rightbar'],
  ] as const)('reports both footer actions of %s as the %s region before acting', async (seat, region) => {
    const b = await bench()
    const face = b.face(seat)
    face.browsePlugins()
    expect(b.track).toHaveBeenCalledExactlyOnceWith('more_menu_item_click', { region, action: 'browse_plugins' })
    expect(b.track.mock.invocationCallOrder[0]).toBeLessThan(b.openList.mock.invocationCallOrder[0]!)
    face.createPlugin()
    expect(b.track).toHaveBeenLastCalledWith('more_menu_item_click', { region, action: 'create_plugin' })
    expect(b.track.mock.invocationCallOrder[1]).toBeLessThan(b.startSession.mock.invocationCallOrder[0]!)
    expect(b.track).toHaveBeenCalledTimes(2)
  })

  it('keeps both footer actions working without the analytics service', async () => {
    const b = await bench('en', { analytics: false })
    const face = b.face('sidebar.right.tab.guide.actions')
    face.browsePlugins()
    face.createPlugin()
    expect(b.openList).toHaveBeenCalledExactlyOnceWith()
    expect(b.startSession).toHaveBeenCalledOnce()
    expect(b.track).not.toHaveBeenCalled()
  })

})
