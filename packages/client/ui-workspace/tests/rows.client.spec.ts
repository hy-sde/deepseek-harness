// @vitest-environment jsdom
/** Native Workspace row behavior: grouping headers, Session rows, search results. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Schema } from 'effect'
import { Atom } from 'effect/reactivity'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { contextMenuHook, makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import { en } from '../src/client/locales.ts'
import { ProjectRowItem, SearchResultItem, SessionNodeItem, SessionRowEvents } from '../src/client/rows/Rows.ts'
import type { GroupNode, SearchResultNode, SessionNode } from '../src/client/tree.ts'

const t = makeTranslate(en, commonEn) as never
const sid = (id: string) => brandString<SessionId>(id)
const wid = (id: string) => brandString<WorkspaceId>(id)

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const noSlot = (() => null) as never
const noFactory = (() => null) as never

const group = (overrides: Partial<GroupNode> = {}): GroupNode => ({
  key: 'alpha', workspaceId: wid('alpha'), cwd: '/projects/alpha', createdAt: 1,
  label: 'Alpha', sessionCount: 2, expanded: true, containsCurrent: false, sessions: [], ...overrides,
})

const session = (overrides: Partial<SessionNode> = {}): SessionNode => ({
  id: sid('one'), title: 'First prompt', blank: false, running: false, runningSubagentCount: 0,
  completed: false, failed: false, pinned: false, archived: false, updatedAt: 1, ...overrides,
})

function sessionProps(extra: Record<string, unknown> = {}) {
  return {
    node: session(), currentId: undefined, now: 2_000, t,
    onOpen: vi.fn(), onRenameRequest: vi.fn(),
    renamable: Atom.make(true), reorderable: Atom.make(true), menuTarget: Atom.make(null),
    renderSlot: noSlot, renderFactorySlot: noFactory,
    ...extra,
  }
}

function projectProps(extra: Record<string, unknown> = {}) {
  return {
    group: group(), onToggle: vi.fn(), onCreate: vi.fn(), t,
    createAllowed: Atom.make(true), reorderAllowed: Atom.make(true), menuTarget: Atom.make(null),
    renderFactorySlot: noFactory,
    ...extra,
  }
}

describe('Workspace project rows', () => {
  it('toggles the group from the row and exposes expansion to assistive tech', async () => {
    const onToggle = vi.fn()
    const mount = await mountComponent(ProjectRowItem as never, projectProps({ onToggle, group: group({ expanded: false }) }) as never)
    const row = mount.container.querySelector('[data-row-key="workspace:alpha"]')!
    expect(row.getAttribute('role')).toBe('treeitem')
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(row.textContent).toContain('Alpha')
    ;(row as HTMLElement).click()
    await settle()
    expect(onToggle).toHaveBeenCalledOnce()
    await mount.dispose()
  })

  it('creates a Session only when access allows and does not toggle the group', async () => {
    const onCreate = vi.fn(), onToggle = vi.fn()
    const mount = await mountComponent(ProjectRowItem as never, projectProps({ onCreate, onToggle }) as never)
    const create = mount.container.querySelector<HTMLButtonElement>('button[aria-label]')!
    create.click()
    await settle()
    expect(onCreate).toHaveBeenCalledWith(wid('alpha'))
    expect(onToggle).not.toHaveBeenCalled()
    await mount.dispose()
    const refused = await mountComponent(ProjectRowItem as never, projectProps({ createAllowed: Atom.make(false) }) as never)
    expect(refused.container.querySelector('button')).toBeNull()
    await refused.dispose()
  })

  it('offers no menu or create action for the ungrouped bucket', async () => {
    const mount = await mountComponent(ProjectRowItem as never, projectProps({
      group: group({ key: '__ungrouped', workspaceId: undefined, createdAt: undefined, label: 'Ungrouped' }),
    }) as never)
    expect(mount.container.querySelector('button')).toBeNull()
    expect(mount.container.textContent).toContain('Ungrouped')
    await mount.dispose()
  })
})

const RevealHost = Html.component({
  name: 'SessionRowRevealHost',
  props: componentProps<{ reveal: boolean; onReveal: () => void; onOpen: () => void }>(),
  model: Schema.Null,
  message: SessionRowEvents,
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Revealed') $.props.onReveal()
    return $.model
  },
  view: h => SessionNodeItem(h, {
    key: 'row',
    props: sessionProps({ reveal: h.props.reveal, onOpen: h.props.onOpen }) as never,
    onEmit: event => event._tag === 'Revealed' ? SessionRowEvents.Revealed() : undefined,
  }),
})

describe('Session rows', () => {
  it('opens on click, Enter, and Space with its context menu while descendant actions stay separate', async () => {
    const onOpen = vi.fn()
    const action = vi.fn()
    const openMenu = vi.fn()
    const renderSlot = ((h: Html.H<never>, slot: string) => {
      if (slot !== 'sidebar.workspaces.session.row.action') return null
      return h.button.attr('type', 'button')
        .on('click', () => { action(); return undefined })
        .children('Pin')
    }) as never
    const mount = await mountComponent(SessionNodeItem as never, sessionProps({
      onOpen, renderSlot, contextMenuPart: contextMenuHook(openMenu),
    }) as never)
    const row = mount.container.querySelector<HTMLElement>('[data-row-key="session:one"]')!
    expect(row.getAttribute('tabindex')).toBe('0')
    row.click()
    expect(onOpen).toHaveBeenLastCalledWith(sid('one'))
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
    await settle()
    expect(onOpen).toHaveBeenCalledTimes(3)
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 }))
    expect(openMenu).toHaveBeenCalledWith(
      { kind: 'session', value: { sessionId: sid('one'), displayTitle: 'First prompt' } },
      { x: 12, y: 34 },
    )
    const button = row.querySelector<HTMLButtonElement>('button')!
    button.click()
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    button.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await settle()
    expect(action).toHaveBeenCalledOnce()
    expect(onOpen).toHaveBeenCalledTimes(3)
    await mount.dispose()
  })

  it('scrolls a revealed row into view and reports both the first and a later reveal', async () => {
    const scrollIntoView = vi.fn()
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: scrollIntoView })
    const onReveal = vi.fn()
    const onOpen = vi.fn()
    const mount = await mountComponent(RevealHost as never, { reveal: true, onReveal, onOpen })
    try {
      await settle()
      expect(scrollIntoView).toHaveBeenCalledOnce()
      expect(onReveal).toHaveBeenCalledOnce()
      scrollIntoView.mockClear()
      onReveal.mockClear()
      mount.setProps({ reveal: true, onReveal, onOpen })
      await settle()
      expect(scrollIntoView).not.toHaveBeenCalled()
      expect(onReveal).not.toHaveBeenCalled()
      mount.setProps({ reveal: false, onReveal, onOpen })
      await settle()
      mount.setProps({ reveal: true, onReveal, onOpen })
      await settle()
      expect(scrollIntoView).toHaveBeenCalledOnce()
      expect(onReveal).toHaveBeenCalledOnce()
    } finally {
      await mount.dispose()
      if (original === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
      else Object.defineProperty(Element.prototype, 'scrollIntoView', original)
    }
  })

  it('marks selected, pinned, and archived rows without opening archived rows from search', async () => {
    const mount = await mountComponent(SessionNodeItem as never, sessionProps({
      currentId: 'one', node: session({ pinned: true }),
      renderSlot: (() => null),
    }) as never)
    const row = mount.container.querySelector('[data-row-key="session:one"]')!
    expect(row.getAttribute('aria-selected')).toBe('true')
    expect(row.querySelector('[role="img"][aria-label="Pinned"]')).not.toBeNull()
    await mount.dispose()
    const archived = await mountComponent(SessionNodeItem as never, sessionProps({ node: session({ archived: true }) }) as never)
    expect(archived.container.querySelector('[data-row-key="session:one"]')!.className).toContain('archived')
    await archived.dispose()
  })

  it('requests rename from the title on double click, gated by access', async () => {
    const onRenameRequest = vi.fn()
    const mount = await mountComponent(SessionNodeItem as never, sessionProps({ onRenameRequest }) as never)
    const title = mount.container.querySelector<HTMLElement>('[data-row-key="session:one"] span span')!
    title.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, detail: 1 }))
    title.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }))
    await settle()
    expect(onRenameRequest).toHaveBeenCalledWith(sid('one'), 'First prompt')
    await mount.dispose()
    const refused = await mountComponent(SessionNodeItem as never, sessionProps({
      onRenameRequest: vi.fn(), renamable: Atom.make(false),
    }) as never)
    const refusedTitle = refused.container.querySelector('[data-row-key="session:one"] span span')!
    refusedTitle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, detail: 1 }))
    refusedTitle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, detail: 2 }))
    await settle()
    expect(onRenameRequest).toHaveBeenCalledOnce()
    await refused.dispose()
  })

  it('makes only live rows draggable and keeps archived rows fixed', async () => {
    const mount = await mountComponent(SessionNodeItem as never, sessionProps({
      drag: { active: false, sameGroup: true },
    }) as never)
    expect(mount.container.querySelector('[data-row-key="session:one"]')!.hasAttribute('draggable')).toBe(true)
    await mount.dispose()
    const archived = await mountComponent(SessionNodeItem as never, sessionProps({
      node: session({ archived: true }), drag: { active: false, sameGroup: true },
    }) as never)
    expect(archived.container.querySelector('[data-row-key="session:one"]')!.hasAttribute('draggable')).toBe(false)
    await archived.dispose()
  })
})

describe('search results', () => {
  const result = (overrides: Partial<SearchResultNode> = {}): SearchResultNode => ({
    id: sid('one'), title: 'Found', workspace: 'Alpha', running: false, runningSubagentCount: 0,
    completed: false, failed: false, archived: false, ...overrides,
  })

  it('opens a live result and withholds unarchive unless allowed', async () => {
    const onUnarchive = vi.fn()
    const mount = await mountComponent(SearchResultItem as never, {
      result: result({ archived: true }), currentId: undefined, onUnarchive, canUnarchive: Atom.make(false), t,
    } as never)
    expect(mount.container.querySelector('button')).toBeNull()
    expect(mount.container.textContent).toContain('Found')
    expect(mount.container.textContent).toContain('Alpha')
    await mount.dispose()
    const allowed = await mountComponent(SearchResultItem as never, {
      result: result({ archived: true }), currentId: undefined, onUnarchive, canUnarchive: Atom.make(true), t,
    } as never)
    allowed.container.querySelector('button')!.click()
    await settle()
    expect(onUnarchive).toHaveBeenCalledWith(sid('one'))
    await allowed.dispose()
  })

  it('marks the selected result and leaves unarchive off unarchived rows', async () => {
    const mount = await mountComponent(SearchResultItem as never, {
      result: result(), currentId: 'one', onUnarchive: vi.fn(), canUnarchive: Atom.make(true), t,
    } as never)
    const row = mount.container.querySelector('[role="treeitem"]')!
    expect(row.getAttribute('aria-selected')).toBe('true')
    expect(mount.container.querySelector('button')).toBeNull()
    await mount.dispose()
  })
})
