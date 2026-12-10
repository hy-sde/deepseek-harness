// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { contextMenuHook, makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { EnvironmentSection } from '../src/client/EnvironmentSection.ts'
import { PanelDetails } from '../src/client/PanelDetails.ts'
import { PanelFold } from '../src/client/PanelFold.ts'
import { ProjectRow } from '../src/client/ProjectRow.ts'
import { SessionPanel } from '../src/client/SessionPanel.ts'
import { SessionPanelToggle } from '../src/client/SessionPanelToggle.ts'
import type {
  SessionPanelDockable, SessionPanelProbes, SessionPanelSectionEntry, SessionPanelSectionOwnerProps,
  SessionPanelVisibility,
} from '../src/client/slots.ts'
import { SessionPanelState } from '../src/client/visibility.ts'
import { en, zh } from '../src/client/locales.ts'
import { Modal, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'

/** A real native Modal layer for the behind-modal dismissal case. */
const ModalHost = Html.component({
  name: 'TestModalHost', props: componentProps<object>(), model: Schema.Null, message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => Modal(h, { props: { open: true, title: 'Modal' } }),
})

const SID = brandString<SessionId>('session-1')
const t = makeTranslate(zh) as never
const DOCKED: SessionPanelVisibility = { pinned: true, overlay: null }
const hidden: SessionPanelVisibility = { pinned: false, overlay: null }
const SECTIONS: readonly SessionPanelSectionEntry[] = [
  { id: 'environment', label: '环境' },
  { id: 'change-requests', label: '变更请求' },
]

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })))
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A probe map answering with room for every probe the panel renders. */
class DockedProbes extends Map<string, boolean> {
  override get(): boolean { return true }
}

function renderSlot(owners: SessionPanelSectionOwnerProps[]): (h: Html.H<never>, key: string, owner: object,
  opts?: { only?: string; entryKey?: string }) => View.Content<never> | null {
  return (h, key, owner, opts) => {
    if (key === 'conversation.session.panel.section.actions') {
      return opts?.entryKey === 'change-requests'
        ? h.button.attr('type', 'button').children('刷新') as View.Content<never>
        : null
    }
    owners.push(owner as SessionPanelSectionOwnerProps)
    return h.p.children(`${opts?.only ?? ''} body`) as View.Content<never>
  }
}

function button(container: HTMLElement): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>('button[data-session-panel-toggle]')
  if (found === null) throw new Error('no panel toggle')
  return found
}

describe('SessionPanelToggle', () => {
  function toggleProps(dockable: boolean | undefined, visibility: SessionPanelVisibility, toggle = vi.fn()) {
    const render = vi.fn((h: Html.H<never>) => h.span.children('需要处理'))
    const entries: SessionPanelDockable = new Map(dockable === undefined ? [] : [[SID, dockable]])
    return {
      props: {
        sessionId: SID,
        sources: {
          visibility: createSnapshotStore(visibility),
          dockable: createSnapshotStore(entries),
        },
        toggle, renderSlot: render, t,
      },
      toggle, renderSlot: render,
    }
  }

  it('names the panel together with its indicators and reports the docked panel as expanded', async () => {
    const value = toggleProps(true, DOCKED)
    const mount = await mountComponent(SessionPanelToggle as never, value.props as never)
    const control = button(mount.container)
    expect(control.textContent).toBe('会话面板需要处理')
    expect(control.getAttribute('aria-expanded')).toBe('true')
    expect(control.getAttribute('aria-controls')).toBe(`dsh-session-panel-${SID}`)
    expect(value.renderSlot.mock.calls[0]?.slice(1, 3)).toEqual(['conversation.session.panel.indicator', { panelShown: true }])
    await mount.dispose()
  })

  it('flips docking with room to dock and opens the overlay without it', async () => {
    const wide = toggleProps(true, DOCKED)
    const wideMount = await mountComponent(SessionPanelToggle as never, wide.props as never)
    button(wideMount.container).click()
    expect(wide.toggle).toHaveBeenCalledWith(SID)
    await wideMount.dispose()

    const narrow = toggleProps(false, DOCKED)
    const narrowMount = await mountComponent(SessionPanelToggle as never, narrow.props as never)
    const control = button(narrowMount.container)
    expect(control.getAttribute('aria-expanded')).toBe('false')
    expect(control.hasAttribute('aria-controls')).toBe(false)
    control.click()
    expect(narrow.toggle).toHaveBeenCalledWith(SID)
    await narrowMount.dispose()
  })

  it('reports an open overlay as expanded', async () => {
    const value = toggleProps(false, { pinned: false, overlay: SID })
    const mount = await mountComponent(SessionPanelToggle as never, value.props as never)
    expect(button(mount.container).getAttribute('aria-expanded')).toBe('true')
    await mount.dispose()
  })

  it('tells its indicators whether the panel shows', async () => {
    const value = toggleProps(false, DOCKED)
    const mount = await mountComponent(SessionPanelToggle as never, value.props as never)
    expect(value.renderSlot.mock.calls[0]?.slice(1, 3)).toEqual(['conversation.session.panel.indicator', { panelShown: false }])
    await mount.dispose()
  })

  it('shows its tooltip after 500ms of hover', async () => {
    vi.useFakeTimers()
    const value = toggleProps(true, DOCKED)
    const mount = await mountComponent(SessionPanelToggle as never, value.props as never)
    button(mount.container).dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
    await vi.advanceTimersByTimeAsync(499)
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(document.querySelector('[role="tooltip"]')).not.toBeNull()
    await mount.dispose()
  })

  it('is unavailable and says why while no Chat View shows the Session', async () => {
    const value = toggleProps(undefined, { pinned: true, overlay: SID })
    const mount = await mountComponent(SessionPanelToggle as never, value.props as never)
    const control = button(mount.container)
    expect(control.getAttribute('aria-disabled')).toBe('true')
    expect(control.getAttribute('aria-expanded')).toBe('false')
    expect(control.hasAttribute('aria-controls')).toBe(false)
    await mount.dispose()
  })
})

describe('SessionPanel', () => {
  beforeEach(() => vi.useRealTimers())

  function panelSources(visibility: SessionPanelVisibility, probes: SessionPanelProbes = new DockedProbes(), sections = SECTIONS) {
    const owners: SessionPanelSectionOwnerProps[] = []
    const attached = vi.fn<(element: HTMLElement | null) => void>()
    const probeStore: ObservableSnapshot<SessionPanelProbes> = createSnapshotStore<SessionPanelProbes>(probes)
    const visibilityStore = createSnapshotStore(visibility)
    const sectionsStore = createSnapshotStore(sections)
    const moveSection = vi.fn<(id: string, target: string, placement: 'before' | 'after') => void>()
    const props = {
      sessionId: SID,
      sources: {
        visibility: visibilityStore,
        sections: sectionsStore,
        probes: probeStore,
      },
      createProbeRef: (_sessionId: SessionId, _probe: string): ((element: HTMLElement | null) => void) => attached,
      closeOverlay: vi.fn(),
      moveSection,
      renderSlot: renderSlot(owners),
      t,
    }
    return { props, owners, attached, moveSection, probeStore, visibility }
  }

  async function mountPanel(value: ReturnType<typeof panelSources>) {
    return mountComponent(SessionPanel as never, value.props as never)
  }

  it('attaches its dock probe through the injected ref once and detaches it on unmount', async () => {
    const value = panelSources(DOCKED)
    const mount = await mountPanel(value)
    const probe = mount.container.querySelector('[data-session-panel-probe]')
    expect(probe).not.toBeNull()
    expect(value.attached.mock.calls).toEqual([[probe]])
    // A later props object keeps the ref, so the probe is neither detached nor attached again.
    await mount.setProps(value.props as never)
    expect(value.attached).toHaveBeenCalledTimes(1)
    await mount.dispose()
    expect(value.attached.mock.calls.at(-1)).toEqual([null])
  })

  it('renders only its dock probe while hidden', async () => {
    const mount = await mountPanel(panelSources(hidden))
    expect(mount.container.querySelector('[data-session-panel]')).toBeNull()
    expect(mount.container.querySelector('[data-session-panel-probe]')).not.toBeNull()
    await mount.dispose()
  })

  it('docks with one titled region per section in roster order and each section body', async () => {
    const value = panelSources(DOCKED)
    const mount = await mountPanel(value)
    const panel = mount.container.querySelector('[data-session-panel]')!
    expect(panel.getAttribute('data-session-panel')).toBe('docked')
    expect(panel.id).toBe(`dsh-session-panel-${SID}`)
    expect(panel.getAttribute('aria-label')).toBe('会话面板')
    const regions = [...mount.container.querySelectorAll('section')]
    expect(regions.map(region => region.getAttribute('aria-labelledby'))).toEqual([
      `dsh-session-panel-${SID}-environment`, `dsh-session-panel-${SID}-change-requests`,
    ])
    expect(mount.container.querySelector('h2')?.textContent).toBe('环境')
    expect(regions[0]?.textContent).toContain('environment body')
    expect(regions[1]?.querySelector('button')?.textContent).toBe('刷新')
    expect(value.owners.every(owner => owner.presentation === 'docked')).toBe(true)
    await mount.dispose()
  })

  it('closes the overlay on Escape from inside and returns focus to the toggle', async () => {
    const value = panelSources({ pinned: true, overlay: SID }, new Map())
    const toggle = document.createElement('button')
    toggle.id = `dsh-session-panel-toggle-${SID}`
    document.body.append(toggle)
    try {
      const mount = await mountPanel(value)
      const panel = mount.container.querySelector('[data-session-panel]')!
      expect(panel.getAttribute('data-session-panel')).toBe('overlay')
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      expect(value.props.closeOverlay).not.toHaveBeenCalled()
      const control = mount.container.querySelector<HTMLButtonElement>('button')!
      control.focus()
      control.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(value.props.closeOverlay).toHaveBeenCalledWith(SID)
      expect(document.activeElement).toBe(toggle)
      value.owners[0]?.dismissOverlay()
      expect(value.props.closeOverlay).toHaveBeenCalledTimes(2)
      await mount.dispose()
    } finally {
      toggle.remove()
    }
  })

  it('closes the overlay on Escape from the page without moving focus', async () => {
    const value = panelSources({ pinned: true, overlay: SID }, new Map())
    const outside = document.createElement('input')
    document.body.append(outside)
    try {
      const mount = await mountPanel(value)
      expect(value.props.sources.visibility.getSnapshot()).toEqual({ pinned: true, overlay: SID })
      expect(value.props.sources.probes.getSnapshot().size).toBe(0)
      outside.focus()
      const seen = vi.fn()
      document.addEventListener('keydown', seen)
      outside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      document.removeEventListener('keydown', seen)
      expect(seen).toHaveBeenCalledOnce()
      expect(value.props.closeOverlay).toHaveBeenCalledWith(SID)
      expect(document.activeElement).toBe(outside)
      await mount.dispose()
    } finally {
      outside.remove()
    }
  })

  it('closes the overlay on an outside pointerdown but not on the panel, the toggle, or an open menu', async () => {
    const value = panelSources({ pinned: true, overlay: SID }, new Map())
    const toggle = document.createElement('button')
    toggle.id = `dsh-session-panel-toggle-${SID}`
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    const item = document.createElement('button')
    menu.append(item)
    document.body.append(toggle, menu)
    try {
      const mount = await mountPanel(value)
      mount.container.querySelector<HTMLElement>('p')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      toggle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      item.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      expect(value.props.closeOverlay).not.toHaveBeenCalled()
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      expect(value.props.closeOverlay).toHaveBeenCalledWith(SID)
      await mount.dispose()
    } finally {
      toggle.remove()
      menu.remove()
    }
  })

  it('leaves Escape to other handlers while docked, after another handler took it, or behind a modal', async () => {
    const docked = panelSources(DOCKED)
    const dockedMount = await mountPanel(docked)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(docked.props.closeOverlay).not.toHaveBeenCalled()
    await dockedMount.dispose()

    const overlay = panelSources({ pinned: true, overlay: SID }, new Map())
    const overlayMount = await mountPanel(overlay)
    const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    taken.preventDefault()
    document.dispatchEvent(taken)
    expect(overlay.props.closeOverlay).not.toHaveBeenCalled()

    // A modal opened over the overlay registers its Escape after the panel's, so the panel sees it first.
    const modal = await mountComponent(ModalHost as never, {} as never)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(overlay.props.closeOverlay).not.toHaveBeenCalled()
    await modal.dispose()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(overlay.props.closeOverlay).toHaveBeenCalledWith(SID)
    await overlayMount.dispose()
  })

  it('leaves Escape to an input method composing text, including the key that ends the composition', async () => {
    const value = panelSources({ pinned: true, overlay: SID }, new Map())
    const mount = await mountPanel(value)
    document.dispatchEvent(new Event('compositionstart'))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true, isComposing: true }))
    document.dispatchEvent(new Event('compositionend'))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(value.props.closeOverlay).not.toHaveBeenCalled()
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(value.props.closeOverlay).toHaveBeenCalledWith(SID)
    await mount.dispose()
  })

  it('marks its dock probe to ask the transcript for room while the docking preference is on, whether or not it shows', async () => {
    const marked = (container: HTMLElement): boolean => container.querySelector('[data-session-panel-probe]')!.hasAttribute('data-session-panel-reserve')
    const mount = await mountPanel(panelSources(DOCKED))
    expect(marked(mount.container)).toBe(true)
    await mount.setProps(panelSources({ pinned: true, overlay: null }).props as never)
    expect(marked(mount.container)).toBe(true)
    await mount.setProps(panelSources(hidden).props as never)
    expect(marked(mount.container)).toBe(false)
    await mount.dispose()
  })

  it('shows and hides at once as the room to dock changes', async () => {
    vi.useFakeTimers()
    const observed: ResizeObserverCallback[] = []
    vi.stubGlobal('ResizeObserver', class {
      constructor(readonly callback: ResizeObserverCallback) { observed.push(callback) }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    })
    const state = new SessionPanelState()
    const value = panelSources(DOCKED, new Map())
    value.props.sources.probes = state.probes
    value.props.createProbeRef = (sessionId, probe) => state.createProbeRef(sessionId, probe)
    const mount = await mountPanel(value)
    expect(mount.container.querySelector('[data-session-panel]')).toBeNull()
    for (const callback of observed) {
      callback([{ target: mount.container.querySelector('[data-session-panel-probe]')!, contentRect: { width: 1 } } as ResizeObserverEntry], {} as ResizeObserver)
    }
    await settle()
    expect(mount.container.querySelector('[data-session-panel]')).not.toBeNull()
    await mount.dispose()
  })

  it('renders the project row inside the sections the plugin supplies', async () => {
    const value = panelSources(DOCKED)
    const mount = await mountPanel(value)
    expect(mount.container.querySelectorAll('[data-session-panel-section]')).toHaveLength(2)
    await mount.dispose()
  })
})

describe('EnvironmentSection', () => {
  it('renders its rows straight into the section body with the section owner values', async () => {
    const renderSlot = vi.fn((h: Html.H<never>) => h.span.children('row') as View.Content<never>)
    const dismissOverlay = vi.fn<() => void>()
    const mount = await mountComponent(EnvironmentSection as never, { presentation: 'overlay', dismissOverlay, renderSlot } as never)
    expect(renderSlot.mock.calls[0]?.slice(1, 3)).toEqual(['conversation.session.panel.environment.row', { presentation: 'overlay', dismissOverlay }])
    expect(mount.container.textContent).toBe('row')
    await mount.dispose()
  })
})

describe('ProjectRow', () => {
  function rowProps(over: { cwd?: string; home?: string }, open = vi.fn()) {
    const sessions = createSnapshotStore({ byId: over.cwd === undefined ? {} : { [SID]: { cwd: over.cwd } } })
    const host = createSnapshotStore({ home: over.home, isLoopback: true })
    const cwd = createSnapshotStore(over.cwd)
    const workspaces = createSnapshotStore({ items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null })
    const renderFactorySlot = vi.fn((h: Html.H<never>, _name: string, input: { label: string }) => h.button.attr('type', 'button').children(input.label) as View.Content<never>)
    const contextMenuPart = contextMenuHook(open)
    const props = {
      sessionId: SID,
      sources: { sessions, host, workspaces },
      keyedSources: { projection: (field: string) => field === 'workingDirectory' ? cwd : undefined },
      renderFactorySlot,
      contextMenuPart,
      t,
    }
    return { props, renderFactorySlot, open }
  }

  function folderOf(container: HTMLElement): { name: string | null; parent: string | null } {
    const folder = container.querySelector('[data-session-panel-project] [tabindex="0"]') as HTMLElement
    const [name, parent] = [...folder.children]
    return { name: name?.textContent ?? null, parent: parent?.textContent ?? null }
  }

  it('shows the Session working directory as its name and parent folder, with the label and full path in the tooltip', async () => {
    const value = rowProps({ cwd: '/Users/me/projects/app/.worktrees/fix', home: '/Users/me' })
    const mount = await mountComponent(ProjectRow as never, value.props as never)
    expect(folderOf(mount.container)).toEqual({ name: 'fix', parent: '~/projects/app/.worktrees' })
    const folder = mount.container.querySelector<HTMLElement>('[data-session-panel-project] [tabindex="0"]')!
    folder.focus()
    await settle()
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('工作目录\n~/projects/app/.worktrees/fix')
    expect(value.renderFactorySlot.mock.calls[0]?.slice(1, 3)).toEqual(['contextMenu.button', expect.objectContaining({
      target: { kind: 'directory', value: { sessionId: SID, path: '/Users/me/projects/app/.worktrees/fix' } },
      label: '工作目录操作',
    })])
    expect(value.renderFactorySlot.mock.calls[0]?.[2]).not.toHaveProperty('size')
    expect(mount.container.querySelector('button')?.textContent).toBe('工作目录操作')
    await mount.dispose()
  })

  it('marks its parts for the panel\'s row rules: icon and folder in the body, then the More button as the row menu', async () => {
    const value = rowProps({ cwd: '/srv/app' })
    const mount = await mountComponent(ProjectRow as never, value.props as never)
    const row = mount.container.querySelector('[data-session-panel-row]') as HTMLElement
    expect(row.hasAttribute('data-session-panel-project')).toBe(true)
    expect([...row.children].map(part => part.getAttribute('data-row-part'))).toEqual(['body', 'menu'])
    const [body, menu] = [...row.children] as [HTMLElement, HTMLElement]
    expect(body.tagName).toBe('SPAN')
    expect([...body.children].map(part => part.getAttribute('data-row-part'))).toEqual(['icon', 'content'])
    expect(body.children[0]?.getAttribute('aria-hidden')).toBe('true')
    expect(body.children[1]?.textContent).toBe('app/srv')
    expect(menu.querySelector('button')?.textContent).toBe('工作目录操作')
    await mount.dispose()
  })

  it('opens the directory menu on right-click', async () => {
    const value = rowProps({ cwd: '/srv/app' })
    const mount = await mountComponent(ProjectRow as never, value.props as never)
    mount.container.querySelector('[data-session-panel-project]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(value.open).toHaveBeenCalledWith({ kind: 'directory', value: { sessionId: SID, path: '/srv/app' } }, expect.anything())
    await mount.dispose()
  })

  it('keeps a root parent and renders nothing before the Session directory is known', async () => {
    const atRoot = rowProps({ cwd: '/srv' })
    const rootMount = await mountComponent(ProjectRow as never, atRoot.props as never)
    expect(folderOf(rootMount.container)).toEqual({ name: 'srv', parent: '/' })
    await rootMount.dispose()
    const unknown = rowProps({})
    const unknownMount = await mountComponent(ProjectRow as never, unknown.props as never)
    expect(unknownMount.container.innerHTML).toBe('')
    await unknownMount.dispose()
  })
})

describe('PanelFold', () => {
  async function fold(expanded: boolean) {
    const onToggle = vi.fn<() => void>()
    const mount = await mountComponent(PanelFold as never, {
      expanded, onToggle,
      label: expanded ? 'Show less' : 'Show 14 more',
      name: expanded ? 'Show less (subagents)' : 'Show 14 more (subagents)',
    } as never)
    return { onToggle, mount, row: mount.container.firstElementChild as HTMLElement }
  }

  it('is a panel row whose body is the button, with a down chevron in the icon part while rows are held back', async () => {
    const { row, onToggle, mount } = await fold(false)
    expect(row.getAttribute('data-session-panel-row')).toBe('fold')
    expect([...row.children].map(part => `${part.tagName}:${part.getAttribute('data-row-part') ?? ''}`)).toEqual(['BUTTON:body'])
    const control = row.querySelector('button')!
    expect(control.getAttribute('aria-label')).toBe('Show 14 more (subagents)')
    expect(control.getAttribute('aria-expanded')).toBe('false')
    expect([...control.children].map(part => part.getAttribute('data-row-part'))).toEqual(['icon', 'content'])
    expect(control.children[0]?.getAttribute('aria-hidden')).toBe('true')
    expect(control.querySelector('svg')?.getAttribute('data-icon')).toBe('dsw-icon-chevron-down-outline-regular')
    expect(control.children[1]?.textContent).toBe('Show 14 more')
    control.click()
    expect(onToggle).toHaveBeenCalledOnce()
    await mount.dispose()
  })

  it('points the chevron up and reports expanded once the list shows every row', async () => {
    const { row, mount } = await fold(true)
    const control = row.querySelector('button')!
    expect(control.getAttribute('aria-expanded')).toBe('true')
    expect(row.querySelector('svg')?.getAttribute('data-icon')).toBe('dsw-icon-chevron-up-outline-regular')
    expect(row.querySelector('[data-row-part="content"]')?.textContent).toBe('Show less')
    await mount.dispose()
  })
})

describe('PanelDetails', () => {
  async function details(input: object) {
    const mount = await mountComponent(PanelDetails as never, input as never)
    return mount
  }

  it('stacks the title, lines, state, and measures in order, each measure after the icon of its kind', async () => {
    const mount = await details({
      title: 'Survey open-source harnesses',
      lines: ['Owner: open-source-arch'],
      status: { state: 'done', label: 'Completed' },
      facts: [{ kind: 'tokens', label: '3.3M tok' }, { kind: 'duration', label: '6m 56s' }],
    })
    const root = mount.container.querySelector('[data-session-panel-details]') as HTMLElement
    expect([...root.children].map(child => child.textContent))
      .toEqual(['Survey open-source harnesses', 'Owner: open-source-arch', 'Completed', '3.3M tok6m 56s'])
    expect(root.children[2]?.querySelector('[data-state="done"]')).not.toBeNull()
    const facts = [...(root.children[3] as HTMLElement).children]
    expect(facts.map(fact => [fact.getAttribute('data-fact'), fact.querySelector('svg')?.getAttribute('data-icon')])).toEqual([
      ['tokens', 'dsw-icon-database-outline-regular'],
      ['duration', 'dsw-icon-clock-outline-regular'],
    ])
    expect(facts.every(fact => fact.firstElementChild?.getAttribute('aria-hidden') === 'true')).toBe(true)
    await mount.dispose()
  })

  it('renders only the title when nothing else is given', async () => {
    const mount = await details({ title: 'sleep 30' })
    expect((mount.container.querySelector('[data-session-panel-details]') as HTMLElement).children).toHaveLength(1)
    await mount.dispose()
  })

  it('starts with the lines when the title is omitted', async () => {
    const mount = await details({ lines: ['bash'], status: { state: 'ongoing', label: 'running' } })
    const root = mount.container.querySelector('[data-session-panel-details]') as HTMLElement
    expect([...root.children].map(child => child.textContent)).toEqual(['bash', 'running'])
    await mount.dispose()
  })
})

describe('dictionaries', () => {
  it('keeps the English dictionary key-identical to the Chinese source of truth', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(zh).sort())
  })
})
