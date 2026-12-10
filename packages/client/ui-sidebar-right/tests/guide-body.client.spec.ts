// @vitest-environment jsdom
/**
 * The guide tab's body: the chain seam, and the shipped guide behind it.
 *
 * The contract a type relies on is the entry capsule: one per guide entry every
 * registered type contributed, in the registry's order, and picking one opens
 * that type as a page in the guide's own tab. The chain is asserted through
 * what the body hands it: the tab and the shipped guide as the fallback.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { within } from '@testing-library/dom'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { GuideBody } from '../src/client/tabs/guide/GuideBody.ts'
import type { SidebarRightGuideBox, SidebarRightGuideIcon } from '../src/client/tab-registry.ts'
import type { SidebarRightGuideActionsOwnerProps, SidebarRightTabInfo } from '../src/client/contract/slots.ts'
import { en } from '../src/client/locales.ts'
import css from '../src/client/tabs/guide/GuideBody.module.css'

const mounts: ComponentMount[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
})

async function act(run: () => void | Promise<void>): Promise<void> {
  await run()
  await settle()
}

const SESSION = 's-guide' as SessionId

const TAB = { id: 'tab-1' as TabId, kind: 'guide', contentId: 'sidebar://guide', title: 'Start' }

// The body reads its entry glyphs as native drawings, so the marker rides the element it builds.
const Glyph: SidebarRightGuideIcon = <Msg>(h: Html.H<Msg>, input: { readonly props: { readonly size?: number } }): View.Content<Msg> =>
  h.span.attr('data-guide-glyph', String(input.props.size ?? '')).children() as View.Content<Msg>

/** One entry capsule as the registry lists it. */
function box(kind: string, order: number, icon?: SidebarRightGuideBox['icon'], description?: string): SidebarRightGuideBox {
  return {
    kind, providerId: `provider/${kind}`, id: `${kind}-${order}`,
    order,
    title: () => `${kind} title`,
    ...icon === undefined ? {} : { icon },
    ...description === undefined ? {} : { description: () => description },
  }
}

/**
 * Mount the body with the entries observable and a chain that renders its
 * fallback, which is what the chain does with no registrant.
 */
async function mountGuide(
  entries: readonly SidebarRightGuideBox[],
  custom?: (key: string, h: Html.H<never>) => View.Content<never> | undefined,
  shortcuts: readonly ShortcutCatalogEntry[] = [], unpinned: readonly string[] = [], actions = false,
) {
  const guideEntries = createSnapshotStore<readonly SidebarRightGuideBox[]>(entries)
  const entryPins = createSnapshotStore<readonly string[]>(unpinned)
  const entryActions = createSnapshotStore(actions)
  const setPinned = vi.fn()
  let actionsOwner: SidebarRightGuideActionsOwnerProps | undefined
  const openTab = vi.fn()
  const close = vi.fn()
  const surface = new AbortController()
  const tabInfo: SidebarRightTabInfo = {
    sidebar: { expanded: true, fullscreen: false },
    panel: { id: 'pane-guide' as PaneId, isFloating: false },
    tab: {
      ...TAB, visible: true, signal: surface.signal,
      navigation: { address: TAB.contentId, params: undefined, revision: 0 },
      actions: { bindCommands: vi.fn(() => vi.fn()), openResource: vi.fn(), openTab, close },
    },
  } as never
  const renderSlot = vi.fn((h: Html.H<never>, slot: string, owner: unknown, options?: { entryKey?: string; fallback?: unknown }) => {
    if (slot === 'sidebar.right.tab.guide.actions') {
      actionsOwner = owner as SidebarRightGuideActionsOwnerProps
      return h.button.attr('type', 'button').attr('role', 'menuitem')
        .on('click', () => { actionsOwner?.onDismiss(); return undefined })
        .children('Guide action') as View.Content<never>
    }
    return ((options?.entryKey === undefined ? undefined : custom?.(options.entryKey, h)) ?? options?.fallback) as View.Content<never>
  })
  const renderSlotChain = vi.fn((_h: Html.H<never>, _seat: string, _owner: unknown, options?: { fallback?: unknown }) =>
    options?.fallback as View.Content<never>)
  const props = {
    sessionId: SESSION,
    sources: {
      shortcuts: { getSnapshot: () => shortcuts, subscribe: () => () => {} },
      guideEntries, entryPins, entryActions, tabInfo: { getSnapshot: () => tabInfo, subscribe: () => () => {} },
    },
    setPinned,
    t: (key: string) => (en as Record<string, string>)[key] ?? key,
    renderSlot,
    renderSlotChain,
  }
  const mount = await mountComponent(GuideBody, props as never)
  mounts.push(mount)
  const view = within(mount.container)
  const boxes = (): string[] =>
    [...mount.container.querySelectorAll('[data-sidebar-right-guide-entry]')].map(node => node.getAttribute('data-sidebar-right-guide-entry') ?? '')
  return {
    mount, view, guideEntries, entryPins, openTab, close, setPinned, renderSlot, renderSlotChain, boxes, tabInfo,
    entrySlot: renderSlot,
    actionsOwner: () => {
      if (actionsOwner === undefined) throw new Error('guide actions not rendered')
      return actionsOwner
    },
  }
}

describe('GuideBody', () => {
  it('hides unpinned cards by kind and entry id while Files stays', async () => {
    const files = box('files', 10), terminal = box('terminal', 20), notes = box('notes', 30)
    const b = await mountGuide([files, terminal, notes], undefined, [], ['files:files-10', 'terminal:terminal-20', 'removed:entry'])
    expect(b.boxes()).toEqual(['files', 'notes'])
    expect(b.view.queryByRole('button', { name: 'More tools' })).toBeNull()
    await act(() => { b.entryPins.set(['notes:notes-30']) })
    expect(b.boxes()).toEqual(['files', 'terminal'])
  })

  it('draws the More card after the cards and hands its menu the customizable cards', async () => {
    const files = box('files', 10), terminal = box('terminal', 20), notes = box('notes', 30)
    const b = await mountGuide([files, terminal, notes], undefined, [], ['terminal:terminal-20'], true)
    const more = b.view.getByRole('button', { name: 'More tools' })
    const guide = b.mount.container.querySelector('[data-sidebar-right-guide]')
    expect(guide?.lastElementChild?.contains(more)).toBe(true)
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    const glyph = more.querySelector('svg')
    expect(glyph?.getAttribute('width')).toBe('22')
    expect(glyph?.getAttribute('height')).toBe('22')
    expect(glyph?.getAttribute('stroke')).toBe('#A6B2C7')
    expect(glyph?.getAttribute('aria-hidden')).toBe('true')
    expect(glyph?.querySelectorAll('path')).toHaveLength(4)
    await act(() => { more.click() })
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(b.actionsOwner().entries).toEqual([
      { id: 'terminal:terminal-20', label: 'terminal title', pinned: false },
      { id: 'notes:notes-30', label: 'notes title', pinned: true },
    ])
    b.actionsOwner().onPinnedChange('terminal:terminal-20', true)
    expect(b.setPinned).toHaveBeenCalledExactlyOnceWith('terminal:terminal-20', true)
    b.actionsOwner().onOpen('removed:entry')
    expect(b.openTab).not.toHaveBeenCalled()
    expect(b.close).not.toHaveBeenCalled()
    b.actionsOwner().onOpen('terminal:terminal-20')
    expect(b.openTab).toHaveBeenCalledExactlyOnceWith('terminal', { replaceTab: true })
    expect(b.close).toHaveBeenCalledOnce()
    expect(b.close.mock.invocationCallOrder[0]).toBeGreaterThan(b.openTab.mock.invocationCallOrder[0]!)
    await act(() => { b.view.getByRole('menuitem', { name: 'Guide action' }).click() })
    expect(b.view.queryByRole('menu')).toBeNull()
    expect(more.getAttribute('aria-expanded')).toBe('false')
  })

  it('chooses description density from the visible cards', async () => {
    const cards = [box('a', 10, Glyph, 'a desc'), box('b', 20), box('c', 30), box('d', 40), box('e', 50)]
    const b = await mountGuide(cards, undefined, [], ['e:e-50'])
    expect(b.mount.container.querySelector('[data-sidebar-right-guide-entry="a"]')?.textContent).toBe('a titlea desc')
    await act(() => { b.entryPins.set([]) })
    expect(b.mount.container.querySelector('[data-sidebar-right-guide-entry="a"]')?.textContent).toBe('a title')
  })

  it('shows configured guide bindings and omits cleared key labels', async () => {
    for (const keys of [['Ctrl', 'P'], []]) {
      const entry: ShortcutCatalogEntry = { id: 'workspace.files' as never, label: 'Files', aliases: [],
        binding: null, keys, aria: keys.length ? 'Control+P' : undefined, modified: true, conflicts: [], issue: null }
      const b = await mountGuide([{ ...box('files', 10), commandId: entry.id }], undefined, [entry])
      expect(b.view.getByRole('button').getAttribute('aria-keyshortcuts')).toBe(entry.aria ?? null)
      expect(b.view.getByRole('button').textContent).toBe(`files title${keys.join('')}`)
      await b.mount.dispose()
      mounts.splice(mounts.indexOf(b.mount), 1)
    }
  })

  it('renders the chain with the same tab hook, and the shipped guide as its fallback', async () => {
    const b = await mountGuide([box('files', 10, Glyph), box('terminal', 20)])
    expect(b.renderSlotChain).toHaveBeenCalledWith(expect.anything(), 'sidebar.right.tab.guide', {}, expect.objectContaining({
      hookContext: b.tabInfo,
    }))
    // The guide draws no words of its own; every word is a capsule's.
    const guide = b.mount.container.querySelector('[data-sidebar-right-guide]')
    expect(guide?.textContent).toBe('files titleterminal title')
    // One capsule per entry, in the registry's order, each with its own title; only the first brought a glyph.
    expect(b.boxes()).toEqual(['files', 'terminal'])
    const [files, terminal] = [...b.mount.container.querySelectorAll('[data-sidebar-right-guide-entry]')]
    expect(files?.textContent).toBe('files title')
    expect(files?.querySelector('[data-guide-glyph]')?.getAttribute('data-guide-glyph')).toBe('22')
    expect(terminal?.querySelector('[data-guide-glyph]')).toBeNull()
    // The entry without a glyph falls back to the shipped cube, at the same size, on the quieter ink.
    const placeholder = terminal?.querySelector('svg')
    expect(placeholder?.getAttribute('width')).toBe('22')
    expect(placeholder?.getAttribute('class')).toBe(css.placeholderInk)
    expect(files?.querySelector('svg')).toBeNull()
  })

  it('picking a box opens its page in the guide\'s place, then closes the guide', async () => {
    const b = await mountGuide([box('files', 10)])
    const entry = b.mount.container.querySelector<HTMLElement>('[data-sidebar-right-guide-entry="files"]')
    if (entry === null) throw new Error('expected the files box')
    await act(() => { entry.click() })
    expect(b.openTab).toHaveBeenCalledWith('files', { replaceTab: true })
    expect(b.close).toHaveBeenCalledOnce()
    expect(b.close.mock.invocationCallOrder[0]).toBeGreaterThan(b.openTab.mock.invocationCallOrder[0]!)
  })

  it('draws an empty guide while no type contributed an entry, and follows the registry when one does', async () => {
    const b = await mountGuide([])
    expect(b.mount.container.querySelector('[data-sidebar-right-guide]')).not.toBeNull()
    expect(b.boxes()).toEqual([])
    await act(() => { b.guideEntries.set([box('files', 10)]) })
    expect(b.boxes()).toEqual(['files'])
  })

  it('shows an entry\'s description while at most four entries are listed, and drops every description past that', async () => {
    const four = [box('a', 10, Glyph, 'a desc'), box('b', 20), box('c', 30, undefined, 'c desc'), box('d', 40)]
    const b = await mountGuide(four)
    const capsule = (kind: string): Element | null | undefined => b.mount.container.querySelector(`[data-sidebar-right-guide-entry="${kind}"]`)
    // At four: a capsule with a description carries it under the title at the larger glyph; one without stays title-only.
    expect(capsule('a')?.textContent).toBe('a titlea desc')
    expect(capsule('a')?.querySelector('[data-guide-glyph]')?.getAttribute('data-guide-glyph')).toBe('26')
    expect(capsule('b')?.textContent).toBe('b title')
    // The placeholder follows the described size exactly as a registered glyph does.
    expect(capsule('c')?.querySelector('svg')?.getAttribute('width')).toBe('26')
    // A fifth entry tips the whole guide back to titles alone, at the title-only glyph size.
    await act(() => { b.guideEntries.set([...four, box('e', 50)]) })
    expect(capsule('a')?.textContent).toBe('a title')
    expect(capsule('a')?.querySelector('[data-guide-glyph]')?.getAttribute('data-guide-glyph')).toBe('22')
    expect(capsule('c')?.textContent).toBe('c title')
  })

  it('keeps two boxes of one type at the same order apart', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const b = await mountGuide([
        { ...box('notes', 10), providerId: 'a:b', id: 'c' },
        { ...box('notes', 10), providerId: 'a', id: 'b:c' },
      ])
      expect(b.boxes()).toEqual(['notes', 'notes'])
      // A duplicated key would reach the renderer's own error report; two boxes without one is the whole assertion.
      expect(errors).not.toHaveBeenCalled()
    } finally {
      errors.mockRestore()
    }
  })
})

it('dispatches custom guide content by active provider identity and retains the fallback for other entries', async () => {
  const custom = (key: string, h: Html.H<never>): View.Content<never> | undefined =>
    key === 'extension/terminal' ? h.button.children('Choose a shell') as View.Content<never> : undefined
  const terminal = { ...box('terminal', 20), providerId: 'extension/terminal' }
  const h = await mountGuide([box('files', 10), terminal], custom)
  expect(h.view.getByText('Choose a shell')).toBeDefined()
  expect(h.view.getByText('files title')).toBeDefined()
  expect(h.entrySlot).toHaveBeenCalledWith(expect.anything(), 'sidebar.right.tab.guide.entry', {
    entryId: terminal.id, kind: 'terminal', title: 'terminal title',
  }, expect.objectContaining({
    entryKey: 'extension/terminal', hookContext: h.tabInfo,
  }))
  await act(() => { h.guideEntries.set([{ ...terminal, providerId: 'builtin/terminal' }]) })
  expect(h.view.queryByText('Choose a shell')).toBeNull()
  expect(h.view.getByText('terminal title')).toBeDefined()
})
