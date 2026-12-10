// @vitest-environment jsdom
/**
 * The breadcrumb switcher and the Session panel's subagent section: their rows,
 * branch disclosure, fold, hover cards, and the read-only composer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate, mountComponent, RemoteError, sessionSnapshot, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type {
  SessionListState, SessionSummary, SessionSnapshot,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SubagentAddress, SubagentCatalogEntry } from '@deepseek-ai/dsh-subagent/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { PanelDetailsProps, PanelFoldProps } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { Html } from '@effect/ui/html'
import { SubagentHeaderLineage } from '../src/client/SubagentHeaderLineage.ts'
import { SubagentsProgress, SubagentsRunningIndicator, SubagentsSection } from '../src/client/SubagentsSection.ts'
import { SubagentReadOnlyComposer } from '../src/client/SubagentReadOnlyComposer.ts'
import { createSubagentsSectionStore } from '../src/client/subagents-store.ts'
import { en, zh } from '../src/client/locales.ts'

const PARENT = 'parent' as SessionId
const CHILD = 'child' as SessionId
const GRANDCHILD = 'grandchild' as SessionId
const t = makeTranslate(zh)

/** Mounted views this suite tears down after each case. */
const mounts: ComponentMount[] = []

beforeEach(() => {
  // jsdom ships no CSS.escape; the hover card and tooltip id resolvers need one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
  // jsdom ships no media queries; the menu and hover card ask whether hovering is possible.
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(any-hover: hover)' })))
})

afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
})

/* ------------------------------------------------------------------ *
 * DOM queries: role and text lookups over the mounted native trees.
 * ------------------------------------------------------------------ */

/** Selector matching one accessible role, explicit or implicit in the tag. */
const ROLE_SELECTOR: Record<string, string> = {
  button: 'button, [role="button"]',
  tree: '[role="tree"]',
  group: '[role="group"]',
  treeitem: '[role="treeitem"]',
  dialog: '[role="dialog"]',
  menu: '[role="menu"]',
  alert: '[role="alert"]',
  status: '[role="status"]',
  tooltip: '[role="tooltip"]',
  textbox: 'textarea, input:not([type="hidden"]), [role="textbox"]',
  heading: 'h1, h2, h3, h4, h5, h6, [role="heading"]',
}

/** A name filter for one role query: an exact string, a substring, or a pattern. */
type NameFilter = string | RegExp | undefined

/** Name filters may travel as the query options object (`{ name }`), as the DOM testing helpers take them. */
type NameOption = NameFilter | { readonly name?: NameFilter | undefined }

function wantedName(option: NameOption): NameFilter {
  return option !== null && typeof option === 'object' && !(option instanceof RegExp) ? option.name : option
}

function nameOf(element: Element): string {
  return element.getAttribute('aria-label') ?? element.textContent?.trim() ?? ''
}

function matchesName(element: Element, wanted: NameFilter): boolean {
  if (wanted === undefined) return true
  const name = nameOf(element)
  return typeof wanted === 'string' ? name === wanted || name.includes(wanted) : wanted.test(name)
}

function roleElements(role: string, root: ParentNode = document.body): HTMLElement[] {
  const selector = ROLE_SELECTOR[role]
  if (selector === undefined) throw new Error(`unknown role in this suite: ${role}`)
  return [...root.querySelectorAll<HTMLElement>(selector)]
}

/** All elements of one role, optionally narrowed by accessible name. */
function allByRole(role: string, option?: NameOption, root: ParentNode = document.body): HTMLElement[] {
  const name = wantedName(option)
  return roleElements(role, root).filter(element => matchesName(element, name))
}

/** The single element of one role; fails when none rendered. */
function byRole(role: string, option?: NameOption, root: ParentNode = document.body): HTMLElement {
  const found = allByRole(role, option, root)
  const name = wantedName(option)
  if (found.length === 0) throw new Error(`no ${role}${name === undefined ? '' : ` named ${String(name)}`}`)
  return found[0]!
}

/** The single element of one role, or null. */
function queryByRole(role: string, option?: NameOption, root: ParentNode = document.body): HTMLElement | null {
  return allByRole(role, option, root)[0] ?? null
}

/** The elements whose own text is one string. */
function allByText(wanted: string | RegExp, root: ParentNode = document.body): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter((element) => {
    const own = [...element.childNodes]
      .filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent ?? '')
      .join('')
      .trim()
    return typeof wanted === 'string' ? own === wanted : wanted.test(own)
  })
}

/** The innermost element whose own text is one string. */
function byText(wanted: string | RegExp, root: ParentNode = document.body): HTMLElement {
  const found = allByText(wanted, root)
  if (found.length === 0) throw new Error(`no text ${String(wanted)}`)
  return found.at(-1)!
}

/** The element whose own text is one string, or null. */
function queryByText(wanted: string | RegExp, root: ParentNode = document.body): HTMLElement | null {
  return allByText(wanted, root).at(-1) ?? null
}

/** Dispatch one DOM event with the properties a browser would supply. */
function fire(target: EventTarget, type: string, props: Record<string, unknown> = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(event, key, { value, configurable: true })
  }
  target.dispatchEvent(event)
  return event
}

/** Dispatch one key press. */
function press(target: EventTarget, key: string): void {
  fire(target, 'keydown', { key })
}

/* ------------------------------------------------------------------ *
 * Fixtures
 * ------------------------------------------------------------------ */

type Store<T> = ReturnType<typeof createSnapshotStore<T>>

type SectionStore = ReturnType<ReturnType<typeof createSubagentsSectionStore>['create']>

type CatalogFixtureEntry<Entry = SubagentCatalogEntry> = Entry extends SubagentCatalogEntry
  ? Omit<Entry, 'createdAt'> & { activity: 'running' | 'inactive' }
  : never

type CatalogFixture = {
  entries: readonly CatalogFixtureEntry[]
  state: SessionListState['projectionsBySession'][SessionId]['state']
  error: SessionListState['projectionsBySession'][SessionId]['error']
}

function catalog(over: Partial<CatalogFixture> = {}): CatalogFixture {
  return {
    entries: [
      {
        id: CHILD, mode: 'continuable', label: 'worker',
        activity: 'running',
      },
      {
        id: 'child-2' as SessionId, mode: 'one-shot',
        label: 'reviewer', activity: 'inactive',
      },
    ],
    state: 'ready',
    error: null,
    ...over,
  }
}

/** The Session lists, statuses, and Session snapshot one component mount reads. */
interface Fixture {
  readonly sources: {
    readonly sessions: Store<SessionListState>
    readonly sessionStatus: Store<SessionStatusSnapshot>
    readonly session: Store<SessionSnapshot>
  }
  sessionId: SessionId
  lineageSessionId: SessionId
  displayTitle: string
  openTitle?: () => void
  readonly openChild: ReturnType<typeof vi.fn>
  readonly openChildAside: ReturnType<typeof vi.fn>
  readonly refreshProjection: ReturnType<typeof vi.fn>
  readonly prepareCatalog: ReturnType<typeof vi.fn>
  readonly t: typeof t
}

function props(
  value: CatalogFixture | undefined,
  nested: Readonly<Record<SessionId, CatalogFixture>> = {},
  summaries?: Readonly<Record<SessionId, SessionSummary>>,
  boundAddress?: SubagentAddress,
): Fixture {
  const catalogs = value === undefined ? nested : { [PARENT]: value, ...nested }
  const statuses: SessionStatusSnapshot = new Map()
  const state = {
    ids: [CHILD],
    byId: summaries ?? {
      ...Object.fromEntries(Object.values(catalogs).flatMap(catalog => catalog.entries.map(entry => [entry.id, {
        id: entry.id, displayTitle: entry.label ?? entry.id, running: entry.activity === 'running', blank: false, updatedAt: 1, retainedBy: {},
      }]))),
      [CHILD]: {
        id: CHILD,
        title: '正在扫描项目文件',
        displayTitle: 'worker',
        running: Object.values(catalogs).some(catalog => catalog.entries.some(entry => entry.id === CHILD && entry.activity === 'running')),
        retainedBy: {},
        blank: false,
        updatedAt: Date.now(),
      },
    },
    phase: 'ready',
    projectionsBySession: Object.fromEntries(Object.entries(catalogs).map(([id, catalog]) => [id, {
      state: catalog.state, error: catalog.error,
      values: {
        subagentCatalog: catalog.entries.map(({ activity: _activity, ...entry }) => ({ ...entry, createdAt: 1 })),
      },
    }])) ,
  } satisfies SessionListState
  const snapshot: SessionSnapshot = {
    ...sessionSnapshot(PARENT),
    subagent: boundAddress === undefined ? null : { address: boundAddress },
  }
  return {
    sources: {
      sessions: createSnapshotStore(state),
      sessionStatus: createSnapshotStore(statuses),
      session: createSnapshotStore(snapshot),
    },
    sessionId: PARENT,
    lineageSessionId: PARENT,
    displayTitle: 'Parent title',
    openChild: vi.fn(),
    openChildAside: vi.fn(),
    refreshProjection: vi.fn(),
    prepareCatalog: vi.fn<(id: SessionId) => Promise<void>>().mockResolvedValue(undefined),
    t,
  }
}

/** The Session list one fixture currently publishes. */
function stateOf(fixture: Fixture): SessionListState {
  return fixture.sources.sessions.getSnapshot()
}

/** Republish one fixture's Session list and flush the renderers. */
async function setState(fixture: Fixture, next: SessionListState): Promise<void> {
  fixture.sources.sessions.set(next)
  await settle()
}

/**
 * The Session panel's Factories as these suites render them: the fold control as
 * a button with its state, name, and label, and a row's details as one element
 * per part in order. ui-session-panel's own suite owns their markup.
 */
function panelFactories(h: unknown, name: string, input: object): unknown {
  const builder = h as Html.H<never>
  if (name === 'conversation.session.panel.details') {
    const { title, lines = [], status, facts = [] } = input as PanelDetailsProps
    return builder.div.attr('data-session-panel-details', '').children(
      title === undefined ? undefined : builder.div.children(title),
      lines.map(line => builder.div.key(line).children(line)),
      status === undefined ? undefined : builder.div.attr('data-state', status.state).children(status.label),
      facts.length === 0
        ? undefined
        : builder.div.children(facts.map(fact => builder.span.attr('data-fact', fact.kind).key(fact.kind).children(fact.label))),
    )
  }
  const fold = input as PanelFoldProps
  return builder.button.attr('type', 'button').attr('data-fold', '')
    .attr('aria-expanded', fold.expanded ? 'true' : 'false').attr('aria-label', fold.name)
    .on('click', () => { fold.onToggle(); return undefined }).children(fold.label)
}

/** One mounted breadcrumb switcher and section, sharing one fixture. */
interface HeaderMount {
  readonly lineage: ComponentMount
  readonly section: ComponentMount
  readonly store: SectionStore
  readonly dismissOverlay: ReturnType<typeof vi.fn>
}

/** Mount the breadcrumb switcher beside the Session panel section. */
async function renderHeader(
  fixture: Fixture,
  options: { store?: SectionStore; dismissOverlay?: ReturnType<typeof vi.fn> } = {},
): Promise<HeaderMount> {
  const store = options.store ?? createSubagentsSectionStore().create()
  const dismissOverlay = options.dismissOverlay ?? vi.fn()
  const lineage = await mountComponent(SubagentHeaderLineage as never, {
    ...fixture,
  } as never)
  const section = await mountComponent(SubagentsSection as never, {
    ...fixture,
    sessionId: fixture.lineageSessionId,
    store: store.store,
    actions: store.actions,
    presentation: 'docked',
    dismissOverlay,
    renderFactorySlot: panelFactories,
  } as never)
  mounts.push(lineage, section)
  await settle()
  return { lineage, section, store, dismissOverlay }
}

/* ------------------------------------------------------------------ *
 * Shared helpers
 * ------------------------------------------------------------------ */

function summary(id: SessionId, updatedAt: number): SessionSummary {
  return {
    id,
    displayTitle: id,
    running: false,
    retainedBy: {},
    blank: false,
    updatedAt,
  }
}

/** Rest the pointer on the switcher and flush the opened menu. */
async function hoverCatalog(trigger: HTMLElement): Promise<void> {
  fire(trigger, 'pointerenter', { pointerType: 'mouse' })
  await settle()
}

/** Wait for one delay, advancing fake timers when the spec installed them. */
async function wait(milliseconds: number): Promise<void> {
  if (vi.isFakeTimers()) {
    await vi.advanceTimersByTimeAsync(milliseconds)
    return
  }
  await new Promise((resolve) => { setTimeout(resolve, milliseconds) })
}

/** Let the tree's own one-second clock tick, then flush the renderers. */
async function nextTick(): Promise<void> {
  await new Promise((resolve) => { setTimeout(resolve, 1_100) })
  await settle()
}

describe('SubagentHeaderLineage', () => {
  it('omits section headings from a catalog of members', async () => {
    await renderHeader(props(catalog()))
    expect(byRole('tree')).toBeTruthy()
    expect(queryByRole('heading')).toBeNull()
    expect(document.querySelector('[data-subagent-section-header]')).toBeNull()
  })

  it.each([undefined, ''])('keeps a single ID line when the creation description is %s', async (label) => {
    const input = props(catalog({
      entries: [{ id: CHILD, mode: 'one-shot', ...label === undefined ? {} : { label }, activity: 'running' }],
    }), {}, { [CHILD]: { ...summary(CHILD, 1), running: true } })
    await renderHeader(input)
    const row = byRole('treeitem', { name: new RegExp(CHILD) })
    expect(allByText(CHILD, row)).toHaveLength(1)
    expect(row.getAttribute('aria-label')).toMatch(new RegExp(`^${CHILD}`))
  })

  it('shows agent names in place of Session ids while navigation keeps the Session id', async () => {
    vi.useFakeTimers()
    const external = 'external-id' as SessionId
    const input = props(catalog({
      entries: [
        { id: CHILD, mode: 'continuable', label: 'Review the diff', name: 'reviewer', activity: 'running' },
        { id: GRANDCHILD, mode: 'continuable', label: '', name: 'checker', activity: 'inactive' },
        { id: external, mode: 'external', name: 'outside', activity: 'inactive' },
      ],
    }), {}, { [CHILD]: { ...summary(CHILD, 1), running: true } })
    await renderHeader(input)
    const named = byRole('treeitem', { name: /^Review the diff reviewer/ })
    // The panel row shows one line; its hover card names the agent as the owner.
    expect(queryByText('reviewer', named)).toBeNull()
    expect(queryByText(CHILD, named)).toBeNull()
    expect(await hoverDetailsOf(named)).toEqual(['Review the diff', '负责人：reviewer', '正在运行 · 可继续'])
    const undescribed = byRole('treeitem', { name: /^checker/ })
    expect(allByText('checker', undescribed)).toHaveLength(1)
    expect(queryByText(GRANDCHILD, undescribed)).toBeNull()
    expect(byRole('treeitem', { name: /^outside/ }).getAttribute('aria-disabled')).toBe('true')
    byRole('treeitem', { name: /^Review the diff reviewer/ }).click()
    expect(input.openChild).toHaveBeenCalledExactlyOnceWith({ parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable' })
  })

  it('leaves Escape from outside focus alone', async () => {
    const input = props(catalog())
    const composer = document.createElement('textarea')
    composer.setAttribute('aria-label', 'Composer')
    document.body.append(composer)
    await renderHeader(input)
    byRole('textbox').focus()
    expect(document.activeElement).toBe(byRole('textbox'))
    press(byRole('textbox'), 'Escape')
    expect(queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(byRole('textbox'))
  })

  it('keeps switcher chevrons and suppresses the total-count tooltip for switchers', async () => {
    enableTooltips()
    const input = props(catalog(), {}, { [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' } })
    await renderHeader({ ...input, sessionId: CHILD, lineageSessionId: CHILD })
    const trigger = byRole('button', { name: '切换子智能体：worker' })
    expect(trigger.querySelector('[data-subagent-count]')).toBeNull()
    expect(trigger.querySelector('svg')).toBeTruthy()
    press(document.body, 'Tab')
    trigger.focus()
    expect(queryByRole('tooltip')).toBeNull()
    fire(trigger, 'pointerenter', { pointerType: 'mouse' })
    await settle()
    expect(byRole('menu')).toBeTruthy()
    expect(queryByRole('tooltip')).toBeNull()
  })

  it('removes the disclosure column from branchless catalog levels', async () => {
    await renderHeader(props(catalog({
      entries: catalog().entries.slice(0, 1),
    }), { [CHILD]: catalog({ entries: [] }) }))
    vi.useFakeTimers()

    expect(byRole('treeitem', { name: /worker/ }).children).toHaveLength(1)
  })

  it('aligns a known leaf with siblings whose child catalog contains descendants', async () => {
    await renderHeader(props(catalog(), {
      [CHILD]: catalog({ entries: [] }),
      ['child-2' as SessionId]: catalog({ entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'nested', activity: 'inactive' }] }),
    }))
    vi.useFakeTimers()

    expect(byRole('treeitem', { name: /worker/ }).children).toHaveLength(2)
    expect(byRole('button', { name: /展开 reviewer/ })).toBeTruthy()
  })

  it('keeps unknown catalog children clickable by their durable parent address', async () => {
    const input = props(catalog({ entries: [{ id: CHILD, mode: 'unknown', activity: 'inactive' }] }))
    await renderHeader(input)
    const row = byRole('treeitem', { name: new RegExp(CHILD) })
    expect(row.getAttribute('aria-label')).toContain('模式未知')
    press(row, 'Enter')
    expect(input.openChild).toHaveBeenCalledWith({ parentSessionId: PARENT, childSessionId: CHILD, mode: 'unknown' })
  })

  it('ticks expanded running grandchildren under an idle child and keeps counting after a collapse', async () => {
    const now = Date.now()
    const input = props(catalog({ entries: [{
      id: CHILD, mode: 'continuable', label: 'worker', activity: 'inactive',
    }] }), {
      [CHILD]: catalog({ entries: [{
        id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'running',
      }] }),
    }, {
      [GRANDCHILD]: {
        ...summary(GRANDCHILD, now),
        parentId: CHILD,
        origin: 'subagent',
        running: true,
        projectionValues: {
          subagentTiming: { settledMs: 0, active: { since: now - 5_000, through: now } },
        },
      },
    })
    await renderHeader(input)
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(byRole('treeitem', { name: /indexer.*5秒/ })).toBeTruthy()
    await nextTick()
    expect(byRole('treeitem', { name: /indexer.*6秒/ })).toBeTruthy()
    byRole('button', { name: '收起 worker 的下级子智能体' }).click()
    await settle()
    expect(queryByRole('treeitem', { name: /indexer/ })).toBeNull()
    // The collapsed branch reads no clock of its own: reopening it shows the elapsed time, not a frozen one.
    await nextTick()
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(byRole('treeitem', { name: /indexer.*7秒/ })).toBeTruthy()
  })

  it('lazily expands and collapses descendant catalogs with direct-parent navigation', async () => {
    const childCatalog = catalog({
      entries: [
        {
          id: GRANDCHILD, mode: 'continuable',
          label: 'indexer', activity: 'inactive',
        },
      ],
    })
    const grandchildCatalog = catalog({ entries: [] })
    const input = props(catalog(), {
      [CHILD]: childCatalog,
      [GRANDCHILD]: grandchildCatalog,
    })
    await renderHeader(input)
    vi.useFakeTimers()

    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(input.prepareCatalog).toHaveBeenLastCalledWith(CHILD)
    expect(input.refreshProjection).not.toHaveBeenCalled()
    const nested = byRole('treeitem', { name: /indexer/ })
    expect(nested.getAttribute('aria-level')).toBe('2')

    nested.click()
    expect(input.openChild).toHaveBeenCalledWith({
      parentSessionId: CHILD,
      childSessionId: GRANDCHILD, mode: 'continuable',
    })
  })

  it('reveals cold descendants only when shared catalog data arrives', async () => {
    const secondGrandchild = 'grandchild-2' as SessionId
    const summaries = {
      [CHILD]: { ...summary(CHILD, 1), running: true },
      [GRANDCHILD]: {
        ...summary(GRANDCHILD, 1), parentId: CHILD, origin: 'subagent' as const,
      },
      [secondGrandchild]: {
        ...summary(secondGrandchild, 1), parentId: CHILD, origin: 'subagent' as const,
        running: true,
      },
    }
    const deferred = props(catalog(), {}, summaries)
    let state: SessionListState = { ...stateOf(deferred), ids: [CHILD, GRANDCHILD, secondGrandchild] }
    await setState(deferred, state)
    await renderHeader(deferred)
    vi.useFakeTimers()
    expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()

    expect(deferred.refreshProjection).not.toHaveBeenCalled()
    expect(byRole('treeitem', { name: /worker/ }).getAttribute('aria-busy')).toBeNull()
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(queryByRole('treeitem', { name: '正在加载子智能体' })).toBeNull()
    expect(queryByRole('treeitem', { name: /grandchild/ })).toBeNull()
    expect(queryByText(/模式未知/)).toBeNull()

    state = {
      ...state,
      projectionsBySession: {
        ...state.projectionsBySession,
        [CHILD]: { state: 'loading', error: null, values: {} },
      },
    }
    await setState(deferred, state)
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(queryByRole('treeitem', { name: /grandchild/ })).toBeNull()
    expect(queryByText(/模式未知/)).toBeNull()

    const ready = props(catalog(), {
      [CHILD]: catalog({
        entries: [
          {
            id: GRANDCHILD, mode: 'continuable',
            label: 'indexer', activity: 'inactive',
          },
          {
            id: secondGrandchild, mode: 'one-shot',
            label: 'critic', activity: 'running',
          },
        ],
      }),
    }, summaries)
    state = { ...state, projectionsBySession: stateOf(ready).projectionsBySession }
    await setState(deferred, state)
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(byRole('group').getAttribute('aria-busy')).toBeNull()
    expect(byRole('treeitem', { name: /indexer/ }).querySelector('[data-state="idle"]')).not.toBeNull()
    expect(byRole('treeitem', { name: /critic/ }).querySelector('[data-state="ongoing"]')).not.toBeNull()
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(queryByText(/模式未知/)).toBeNull()
    expect(deferred.refreshProjection).not.toHaveBeenCalled()
    expect(deferred.openChild).not.toHaveBeenCalled()
  })

  it.each(['ready', 'migration-required'] as const)('keeps an explicitly empty %s catalog as a leaf despite listed descendants', async (state) => {
    const input = props(catalog(), { [CHILD]: catalog({ entries: [], state }) }, {
      [CHILD]: { ...summary(CHILD, 1), running: true },
      [GRANDCHILD]: { ...summary(GRANDCHILD, 1), parentId: CHILD, origin: 'subagent' },
    })
    await setState(input, { ...stateOf(input), ids: [CHILD, GRANDCHILD] })
    await renderHeader(input)
    vi.useFakeTimers()

    expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()
    expect(queryByRole('treeitem', { name: /grandchild/ })).toBeNull()
  })

  it('collapses expanded descendants whose catalog is removed before their parent closes', async () => {
    const input = props(catalog(), {
      [CHILD]: catalog({ entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'inactive' }] }),
      [GRANDCHILD]: catalog({ entries: [{ id: 'great-grandchild' as SessionId, mode: 'continuable', label: 'deep', activity: 'inactive' }] }),
    })
    const original = stateOf(input)
    let state = original
    await renderHeader(input)
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    byRole('button', { name: '展开 indexer 的下级子智能体' }).click()
    await settle()
    const { [GRANDCHILD]: _projection, ...projectionsBySession } = state.projectionsBySession
    const { [GRANDCHILD]: _summary, ...byId } = state.byId
    state = { ...state, projectionsBySession, byId }
    await setState(input, state)
    byRole('button', { name: '收起 worker 的下级子智能体' }).click()
    await settle()
    expect(queryByRole('treeitem', { name: /indexer/ })).toBeNull()
    await setState(input, original)
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(byRole('treeitem', { name: /indexer/ }).getAttribute('aria-expanded')).toBe('false')
  })

  it('closes a branch whose visible descendants have no catalog of their own', async () => {
    const input = props(catalog(), {
      [CHILD]: catalog({
        entries: [{
          id: GRANDCHILD, mode: 'continuable',
          label: 'indexer', activity: 'running',
        }],
      }),
    })
    await renderHeader(input)
    vi.useFakeTimers()
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(queryByRole('button', { name: '展开 indexer 的下级子智能体' })).toBeNull()
    expect(byRole('treeitem', { name: /indexer/ }).getAttribute('aria-busy')).toBeNull()
    byRole('button', { name: '收起 worker 的下级子智能体' }).click()
    await settle()

    expect(queryByRole('treeitem', { name: /indexer/ })).toBeNull()
  })

  it('hides an arrived empty catalog and exposes retry for a failed one', async () => {
    const absent = await renderHeader(props(undefined))
    expect(queryByRole('button')).toBeNull()
    await absent.lineage.dispose()
    await absent.section.dispose()

    const empty = props(catalog({ entries: [] }))
    const view = await renderHeader(empty)
    expect(queryByRole('button')).toBeNull()
    await view.lineage.dispose()
    await view.section.dispose()

    const failed = props(catalog({
      entries: [],
      state: 'error',
      error: new RemoteError('gateway/internal', 'index down', {}),
    }))
    await renderHeader(failed)
    vi.useFakeTimers()
    expect(byText('index down')).toBeTruthy()
    byRole('button', { name: /重试/ }).click()
    await settle()
    expect(failed.prepareCatalog).toHaveBeenCalledExactlyOnceWith(PARENT)
    expect(failed.refreshProjection).not.toHaveBeenCalled()
  })

  it.each(['absent', 'idle', 'loading', 'ready'] as const)('does not expose header-only descendants when the projection read is %s', async (state) => {
    const second = 'child-2' as SessionId
    const summaries = {
      [CHILD]: {
        ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const,
      },
      [second]: {
        ...summary(second, 1), parentId: PARENT, origin: 'subagent' as const, running: true,
      },
    }
    const absent = props(undefined, {}, summaries)
    const initial = stateOf(absent)
    await setState(absent, {
      ...initial,
      projectionsBySession: state === 'absent' ? {} : { [PARENT]: { state, error: null, values: {} } },
    })
    await renderHeader(absent)
    expect(queryByRole('button')).toBeNull()
    expect(absent.refreshProjection).not.toHaveBeenCalled()
  })

  it('closes every observed catalog when the root becomes empty', async () => {
    const populated = props(catalog(), {
      [CHILD]: catalog({
        entries: [{
          id: GRANDCHILD, mode: 'continuable',
          label: 'indexer', activity: 'inactive',
        }],
      }),
    })
    await renderHeader(populated)
    vi.useFakeTimers()
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()

    const empty = props(catalog({ entries: [] }))
    await setState(populated, stateOf(empty))
    expect(queryByRole('button')).toBeNull()
  })

  it('prefers the creation description in the breadcrumb while keeping the row ID and navigation actions', async () => {
    const sibling = 'child-2' as SessionId
    const entries = catalog().entries
    const input: Fixture = {
      ...props(catalog({ entries }), {}, {
        [CHILD]: {
          ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const,
        },
        [sibling]: {
          ...summary(sibling, 1), parentId: PARENT, origin: 'subagent' as const,
        },
      }),
      sessionId: CHILD,
      lineageSessionId: CHILD,
      displayTitle: 'worker',
    }
    await renderHeader(input)

    const switcher = byRole('button', { name: '切换子智能体：worker' })
    expect(switcher.className).toContain('switcherTrigger')
    expect(byText('worker', switcher)).toBeTruthy()
    expect(switcher.querySelector('svg')).not.toBeNull()

    const switcherIcon = switcher.querySelector('svg')
    expect(switcherIcon?.getAttribute('width')).toBe('16')
    expect(switcherIcon?.getAttribute('height')).toBe('16')

    await hoverCatalog(switcher)
    expect(input.refreshProjection).not.toHaveBeenCalled()
    const current = byRole('treeitem', { name: /^worker child / })
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(byText('worker', current).className).toContain('currentLabel')
    expect(queryByRole('button', { name: '在侧边栏打开 worker' }, current)).toBeNull()
    const selectedMark = current.querySelector('[data-subagent-current]')
    expect(selectedMark?.getAttribute('aria-hidden')).toBe('true')
    expect(selectedMark?.querySelector('[data-icon="dsw-icon-check-outline-regular"]')).toBeTruthy()
    const other = byRole('treeitem', { name: /reviewer/ })
    expect(other.querySelector('[data-subagent-current]')).toBeNull()
    expect(byRole('button', { name: '在侧边栏打开 reviewer' }, other)).toBeTruthy()
    other.click()
    expect(input.openChild).toHaveBeenCalledWith({
      parentSessionId: PARENT,
      childSessionId: sibling, mode: 'one-shot',
    })
  })

  it('keeps header-derived breadcrumb identity without inventing catalog rows', async () => {
    const input: Fixture = {
      ...props(undefined, {}, {
        [CHILD]: {
          ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const,
        },
      }),
      lineageSessionId: CHILD,
      displayTitle: 'worker',
    }
    await renderHeader(input)

    const switcher = byRole('button', { name: '切换子智能体：worker' })
    await hoverCatalog(switcher)
    expect(input.prepareCatalog).not.toHaveBeenCalled()
    expect(byText('尚未加载子智能体')).toBeTruthy()
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(allByRole('treeitem')).toEqual([])
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it.each([undefined, ''])('uses the Session id in the breadcrumb when the creation description is %s', async (label) => {
    const input = props(catalog({
      entries: [{ id: CHILD, mode: 'one-shot', activity: 'inactive', ...label === undefined ? {} : { label } }],
    }), {}, { [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' } })
    await renderHeader({ ...input, sessionId: CHILD, lineageSessionId: CHILD })
    const switcher = byRole('button', { name: `切换子智能体：${CHILD}` })
    switcher.click()
    await settle()
    expect(byRole('treeitem', { name: new RegExp(CHILD) })).toBeTruthy()
    expect(queryByRole('heading')).toBeNull()
  })

  it('falls back to the catalog session id when the selected row has no label', async () => {
    const input: Fixture = {
      ...props(catalog({ entries: [{
        id: CHILD, mode: 'one-shot',
        activity: 'inactive',
      }] }), {}, {
        [CHILD]: {
          ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const,
        },
      }),
      sessionId: CHILD,
      lineageSessionId: CHILD,
      displayTitle: 'summary title',
    }
    await renderHeader(input)

    expect(byRole('button', { name: `切换子智能体：${CHILD}` })).toBeTruthy()
  })

  it('names the breadcrumb by the agent name when the selected row has an empty description', async () => {
    const input: Fixture = {
      ...props(catalog({ entries: [{ id: CHILD, mode: 'continuable', label: '', name: 'reviewer', activity: 'inactive' }] }), {}, {
        [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const },
      }),
      sessionId: CHILD,
      lineageSessionId: CHILD,
      displayTitle: 'summary title',
    }
    await renderHeader(input)
    expect(byRole('button', { name: '切换子智能体：reviewer' }).textContent).toBe('reviewer')
  })

  it.each([
    ['ancestor', () => vi.fn()],
    ['current', undefined],
  ] as const)('keeps the %s title switcher while catalog and list metadata are absent', async (_kind, openTitle) => {
    const input: Fixture = {
      ...props(undefined, {}, {}, { parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable' }),
      lineageSessionId: CHILD,
      displayTitle: '正在扫描项目文件',
      ...(openTitle === undefined ? {} : { openTitle: openTitle() }),
    }
    await renderHeader(input)

    const switcher = byRole('button', { name: '切换子智能体：正在扫描项目文件' })
    expect(input.refreshProjection).not.toHaveBeenCalled()
    await hoverCatalog(switcher)
    expect(input.prepareCatalog).not.toHaveBeenCalled()
    expect(byText('尚未加载子智能体')).toBeTruthy()
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(allByRole('treeitem')).toEqual([])
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it.each(['idle', 'loading'] as const)('shows the actual %s state of an empty title menu', async (state) => {
    const input: Fixture = {
      ...props(undefined, {}, {}, { parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable' }),
      lineageSessionId: CHILD,
      displayTitle: 'worker',
    }
    await setState(input, {
      ...stateOf(input),
      projectionsBySession: { [PARENT]: { state, error: null, values: {} } },
    })
    await renderHeader(input)
    await hoverCatalog(byRole('button', { name: '切换子智能体：worker' }))
    expect(byText(state === 'idle' ? zh['load.idle'] : zh['loading.label'])).toBeTruthy()
    expect(queryByText(state === 'idle' ? zh['loading.label'] : zh['load.idle'])).toBeNull()
    expect(input.prepareCatalog).not.toHaveBeenCalled()
  })

  it('keeps a nested title switcher scoped to its direct-parent catalog', async () => {
    const input: Fixture = {
      ...props(catalog(), {
        [CHILD]: catalog({ entries: [{
          id: GRANDCHILD, mode: 'continuable',
          label: 'indexer', activity: 'inactive',
        }] }),
      }, {
        [CHILD]: {
          ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const,
        },
        [GRANDCHILD]: {
          ...summary(GRANDCHILD, 1), parentId: CHILD, origin: 'subagent' as const,
        },
      }),
      sessionId: GRANDCHILD,
      lineageSessionId: GRANDCHILD,
      displayTitle: 'indexer',
    }
    await renderHeader(input)

    await hoverCatalog(byRole('button', { name: '切换子智能体：indexer' }))

    expect(input.refreshProjection).not.toHaveBeenCalled()
    const current = byRole('treeitem', { name: /indexer/ })
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(byText('indexer', current).className).toContain('currentLabel')
    expect(queryByRole('treeitem', { name: /reviewer/ })).toBeNull()
  })
})

/** The tooltip needs a sized, hover-capable window. */
function enableTooltips(): void {
  class TooltipObserver implements ResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      const size = { inlineSize: 160, blockSize: 30 }
      this.callback([{
        target, borderBoxSize: [size], contentBoxSize: [size], devicePixelContentBoxSize: [size], contentRect: new DOMRect(),
      }], this)
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal('ResizeObserver', TooltipObserver)
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
}

/**
 * Rest the pointer on a Session panel row past the hover card's 500ms dwell and
 * read the card's parts in order, then leave it.
 * @param row - the row's treeitem.
 * @returns the card's lines, or null while no card shows.
 */
async function hoverDetailsOf(row: HTMLElement): Promise<string[] | null> {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(any-hover: hover)' })))
  const anchor = row.closest('[data-hover-card-anchor]') ?? row.parentElement ?? row
  fire(anchor, 'pointerenter', { pointerType: 'mouse' })
  await wait(500)
  await settle()
  const card = document.querySelector('[data-session-panel-details]')
  const lines = card === null ? null : [...card.children].map(child => child.textContent ?? '')
  fire(anchor, 'pointerleave', { pointerType: 'mouse' })
  await wait(400)
  await settle()
  return lines
}

/** One catalog entry named by its id. */
function member(id: string, activity: 'running' | 'inactive' = 'inactive'): CatalogFixtureEntry {
  return { id: id as SessionId, mode: 'continuable', label: id, activity }
}

/** Summaries that give a running subagent the start of its open turn and another one its last update. */
function timed(rows: Readonly<Record<string, { running?: number; updated?: number }>>): Record<SessionId, SessionSummary> {
  return Object.fromEntries(Object.entries(rows).map(([id, { running, updated }]) => [id, {
    ...summary(id as SessionId, updated ?? 0),
    running: running !== undefined,
    ...running === undefined
      ? {}
      : { projectionValues: { subagentTiming: { settledMs: 0, active: { since: running, through: running } } } },
  }]))
}

/** The rows' names in display order; a row's accessible name starts with its label. */
const shownRows = (): string[] => allByRole('treeitem').map(row => (row.getAttribute('aria-label') ?? '').split(' ')[0] ?? '')

/** The section's fold control, if the list folded. */
const fold = (): HTMLElement | null => document.querySelector('[data-fold]')

describe('SubagentsSection', () => {
  it('shows the description on one line, the Session id in its hover card, and opens the row without a description toggle', async () => {
    vi.useFakeTimers()
    const description = 'Check the construction and all bounds. '.repeat(20).trim()
    const input = props(catalog({
      entries: [{ id: CHILD, mode: 'continuable', label: description, activity: 'running' }],
    }))
    const dismissOverlay = vi.fn()
    const mounted = await renderHeader(input, { dismissOverlay })
    const row = byRole('treeitem', { name: new RegExp(CHILD) })
    const primary = byText(description, row)
    expect(queryByText(CHILD, row)).toBeNull()
    expect((await hoverDetailsOf(row))?.slice(0, 2)).toEqual([description, `负责人：${CHILD}`])
    expect(row.getAttribute('aria-label')).toMatch(/^Check the construction/)
    expect(primary.tagName).toBe('SPAN')
    expect(primary.getAttribute('aria-expanded')).toBeNull()
    expect(primary.querySelector('svg')).toBeNull()
    expect(queryByRole('button', { name: /描述/ }, row)).toBeNull()
    primary.click()
    await settle()
    expect(input.openChild).toHaveBeenCalledExactlyOnceWith({ parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable' })
    // Opening a subagent closes the panel overlay; the section keeps its tree.
    expect(mounted.dismissOverlay).toHaveBeenCalledOnce()
    expect(byRole('treeitem')).toBeTruthy()
  })

  it('shows current catalog-only child status before Host list discovery', async () => {
    const input = props(catalog({ entries: [{ id: CHILD, mode: 'continuable', label: 'worker', activity: 'inactive' }] }))
    await setState(input, { ...stateOf(input), ids: [] })
    const statuses: SessionStatusSnapshot = new Map([[CHILD, {
      running: true, completionUnread: false, completionFailed: false, pendingInteraction: undefined,
    }]])
    input.sources.sessionStatus.set(statuses)
    await renderHeader(input)
    expect(byRole('treeitem', { name: /worker.*正在运行/ })).toBeTruthy()
  })

  it('shows retained children while an idle projection awaits refresh', async () => {
    const fixture = props(catalog())
    const ready = stateOf(fixture)
    await setState(fixture, {
      ...ready,
      projectionsBySession: { [PARENT]: { ...ready.projectionsBySession[PARENT]!, state: 'idle' } },
    })
    await renderHeader(fixture)
    // An idle read keeps the rows it already holds instead of blanking them.
    expect(byRole('treeitem', { name: /worker/ })).toBeTruthy()
    expect(byRole('treeitem', { name: /reviewer/ })).toBeTruthy()
    await setState(fixture, ready)
    expect(byRole('treeitem', { name: /worker/ })).toBeTruthy()
    expect(byRole('treeitem', { name: /reviewer/ })).toBeTruthy()
  })

  it('renders stable rows and catalog-addressed navigation', async () => {
    const input = props(catalog())
    await renderHeader(input)

    expect(input.refreshProjection).not.toHaveBeenCalled()
    expect(allByRole('treeitem')).toHaveLength(2)
    expect(byText('worker')).toBeTruthy()
    expect(queryByText('正在扫描项目文件')).toBeNull()
    expect(byRole('treeitem', { name: /reviewer child-2 · 一次性 · 当前未运行/ })).toBeTruthy()
    expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()
    expect(queryByRole('button', { name: '展开 reviewer 的下级子智能体' })).toBeNull()

    const sidebarButton = byRole('button', { name: '在侧边栏打开 worker' }, byRole('treeitem', { name: /worker/ }))
    press(sidebarButton, 'Enter')
    sidebarButton.click()
    await settle()
    expect(input.openChildAside).toHaveBeenCalledWith({
      parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable',
    })

    byRole('treeitem', { name: /worker/ }).click()
    await settle()
    expect(input.openChild).toHaveBeenCalledWith({
      parentSessionId: PARENT,
      childSessionId: CHILD, mode: 'continuable',
    })
  })

  it('covers fallback labels and keyboard row activation', async () => {
    const unlabeled = 'unlabeled' as SessionId
    const input = props(catalog({
      entries: [
        {
          id: CHILD, mode: 'continuable', label: 'worker',
          activity: 'running',
        },
        {
          id: unlabeled, mode: 'one-shot',
          activity: 'inactive',
        },
      ],
    }))
    await renderHeader(input)

    press(byRole('treeitem', { name: /worker/ }), 'Enter')
    expect(input.openChild).toHaveBeenLastCalledWith({
      parentSessionId: PARENT,
      childSessionId: CHILD, mode: 'continuable',
    })
    press(byRole('treeitem', { name: /unlabeled/ }), ' ')
    expect(input.openChild).toHaveBeenLastCalledWith({
      parentSessionId: PARENT,
      childSessionId: unlabeled, mode: 'one-shot',
    })
  })

  it('shows durable completion and token totals, ticks active duration, and freezes inactive rows', async () => {
    const now = Date.now()
    const minute = 60_000
    const hour = 60 * minute
    const day = 24 * hour
    const rows = [
      ['running', 'running', 65_000, now - 5_000, now - 1_000, now],
      ['finished', 'inactive', 3_723_000, undefined, undefined, now - 60_000],
      ['interrupted', 'inactive', 2_000, now - 7_000, now - 3_000, now + 60_000],
      ['days', 'inactive', 12 * day + 5 * hour + 6 * minute + 7_000, undefined, undefined, now],
      ['whole-day', 'inactive', day, undefined, undefined, now],
      ['months', 'inactive', 192 * day, undefined, undefined, now],
      ['whole-month', 'inactive', 30 * day, undefined, undefined, now],
      ['years', 'inactive', 832 * day, undefined, undefined, now],
      ['whole-year', 'inactive', 365 * day, undefined, undefined, now],
    ] as const
    const usageById = {
      running: {
        uncachedInputTokens: 1_000,
        outputTokens: 200,
        cacheReadTokens: 3_000,
        cacheWriteTokens: 400,
      },
      finished: {
        uncachedInputTokens: 123,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      interrupted: {
        uncachedInputTokens: 123_000_000,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
    } as const
    const entries = rows.map(([id, activity]) => ({
      id: id as SessionId,
      mode: 'continuable' as const,
      label: id,
      activity,
    }))
    const summaries = Object.fromEntries(rows.map(([
      id, activity, settledMs, activeSince, activeThrough, updatedAt,
    ]) => {
      const childId = id as SessionId
      return [id, {
        ...summary(childId, updatedAt),
        parentId: PARENT,
        origin: 'subagent' as const,
        running: activity === 'running',
        projectionValues: {
          subagentTiming: {
            settledMs,
            ...(id === 'finished'
              ? { lastTurnCompleted: true }
              : id === 'interrupted'
                ? { lastTurnCompleted: false }
                : {}),
            ...(activeSince === undefined || activeThrough === undefined
              ? {}
              : { active: { since: activeSince, through: activeThrough } }),
          },
          tokenUsage: id in usageById
            ? usageById[id as keyof typeof usageById]
            : undefined,
        },
      }]
    })) as Record<SessionId, SessionSummary>
    const input = props(catalog({ entries }), {}, summaries)
    await renderHeader(input)
    // Nine rows fold to five; this case reads every row's measures.
    fold()!.click()
    await settle()

    const runningRow = byRole('treeitem', { name: /running.*4\.6K tok · 1分10秒/ })
    // The row keeps only the compact duration; the tokens and exact duration show in its hover card.
    expect(queryByText('4.6K tok', runningRow)).toBeNull()
    expect(byText('1分10秒', runningRow)).toBeTruthy()
    const finishedRow = byRole('treeitem', { name: /finished.*已完成.*123 tok · 1小时02分03秒/ })
    expect(finishedRow.querySelector('[data-state="done"]')).not.toBeNull()
    const interruptedRow = byRole('treeitem', { name: /interrupted.*当前未运行.*123M tok · 6秒/ })
    expect(interruptedRow.querySelector('[data-state="idle"]')).not.toBeNull()
    for (const row of [runningRow, finishedRow, interruptedRow]) {
      expect(row.querySelector('[data-state]')?.parentElement?.className).toContain('rowActivitySlot')
    }
    expect(byRole('treeitem', { name: /days.*12天05小时06分07秒/ })).toBeTruthy()
    // The exact duration reaches the row's accessible name; the compact cell carries no native title.
    expect(byText('12天5小时').hasAttribute('title')).toBe(false)
    expect(byText('1天')).toBeTruthy()
    expect(byText('约6个月12天')).toBeTruthy()
    expect(byText('约1个月')).toBeTruthy()
    expect(byText('约2年3个月')).toBeTruthy()
    expect(byText('约1年')).toBeTruthy()

    await nextTick()
    expect(byRole('treeitem', { name: /running.*4\.6K tok · 1分11秒/ })).toBeTruthy()
    expect(byRole('treeitem', { name: /finished.*已完成.*123 tok · 1小时02分03秒/ })).toBeTruthy()
    expect(byRole('treeitem', { name: /interrupted.*当前未运行.*123M tok · 6秒/ })).toBeTruthy()
    // Hovering lets the clock run, so the running row's card is read last.
    expect(await hoverDetailsOf(finishedRow)).toEqual(['finished', '负责人：finished', '已完成 · 可继续', '123 tok1小时02分03秒'])
    const live = await hoverDetailsOf(byRole('treeitem', { name: /^running/ }))
    expect(live?.slice(0, 3)).toEqual(['running', '负责人：running', '正在运行 · 可继续'])
    expect(live?.[3]).toMatch(/^4\.6K tok1分1\d秒$/)
  })

  it.each([false, true])('keeps legacy rows navigable without a migration notice, with cached descendants=%s', async (cached) => {
    const input = props(catalog(), cached ? {
      [CHILD]: catalog({ entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'inactive' }] }),
    } : {}, {
      [CHILD]: { ...summary(CHILD, 1), formatStatus: 'migration-required', running: true },
    })
    const initial = stateOf(input)
    await renderHeader(input)

    const child = byRole('treeitem', { name: /worker/ })
    expect(queryByText(/需要迁移/, child)).toBeNull()
    expect(child.getAttribute('aria-label')).not.toContain('需要迁移')
    expect(queryByRole('button', { name: /下级子智能体/ }, child)).toBeNull()
    press(child, 'ArrowRight')
    expect(input.refreshProjection).not.toHaveBeenCalled()
    child.click()
    await settle()
    expect(input.openChild).toHaveBeenCalledExactlyOnceWith({
      parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable',
    })

    await setState(input, { ...initial, byId: { ...initial.byId, [CHILD]: { ...initial.byId[CHILD]!, formatStatus: 'current' } } })
    expect(queryByText(/需要迁移/)).toBeNull()
    if (cached) {
      byRole('button', { name: '展开 worker 的下级子智能体' }).click()
      await settle()
      expect(input.prepareCatalog).toHaveBeenLastCalledWith(CHILD)
    } else {
      expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()
    }
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it.each(['ready', 'migration-required'] as const)('stops at a migration-required child until its real catalog arrives with %s read state', async (readState) => {
    const fork = 'ordinary-fork' as SessionId
    const summaries = {
      [CHILD]: { ...summary(CHILD, 1), running: true, parentId: PARENT, origin: 'subagent' as const },
      [GRANDCHILD]: { ...summary(GRANDCHILD, 1), parentId: CHILD, origin: 'subagent' as const },
      [fork]: { ...summary(fork, 1), parentId: CHILD },
    }
    const input = props(catalog(), {}, summaries)
    const initial = stateOf(input)
    await setState(input, {
      ...initial,
      ids: [CHILD, GRANDCHILD, fork],
      projectionsBySession: {
        ...initial.projectionsBySession,
        [CHILD]: { state: 'loading', error: null, values: {} },
      },
    })
    await renderHeader(input)
    expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()
    expect(queryByRole('treeitem', { name: /grandchild/ })).toBeNull()

    await setState(input, {
      ...stateOf(input),
      projectionsBySession: {
        ...stateOf(input).projectionsBySession,
        [CHILD]: { state: 'migration-required', error: null, values: {} },
      },
    })

    expect(queryByRole('treeitem', { name: /grandchild/ })).toBeNull()
    expect(queryByRole('treeitem', { name: /ordinary-fork/ })).toBeNull()
    const child = byRole('treeitem', { name: /worker/ })
    expect(queryByText(/需要迁移/, child)).toBeNull()
    expect(child.getAttribute('aria-label')).not.toContain('需要迁移')
    expect(queryByText(/模式未知/, child)).toBeNull()
    expect(child.hasAttribute('aria-expanded')).toBe(false)
    expect(queryByRole('button', { name: /下级子智能体/ }, child)).toBeNull()
    expect(queryByRole('group')).toBeNull()
    expect(queryByText('正在加载子智能体…')).toBeNull()
    press(child, 'ArrowRight')
    expect(input.refreshProjection).not.toHaveBeenCalled()
    expect(input.openChild).not.toHaveBeenCalled()
    child.click()
    await settle()
    expect(input.openChild).toHaveBeenCalledExactlyOnceWith({
      parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable',
    })
    expect(input.openChildAside).not.toHaveBeenCalled()

    const projected = props(catalog(), {
      [CHILD]: catalog({
        state: readState,
        entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'inactive' }],
      }),
    }, summaries)
    await setState(input, { ...stateOf(input), projectionsBySession: stateOf(projected).projectionsBySession })
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(queryByText(/需要迁移/)).toBeNull()
    expect(queryByText(/模式未知/)).toBeNull()
    expect(byRole('treeitem', { name: /indexer grandchild/ })).toBeTruthy()
    byRole('treeitem', { name: /indexer/ }).click()
    await settle()
    expect(input.openChild).toHaveBeenLastCalledWith({
      parentSessionId: CHILD, childSessionId: GRANDCHILD, mode: 'continuable',
    })
    expect(input.openChild).toHaveBeenCalledTimes(2)
  })

  it.each(['pending', 'ready'] as const)('opens a migration-required child through keyboard and aside while the Session list is %s', async (phase) => {
    const input = props(catalog(), {}, {
      [CHILD]: { ...summary(CHILD, 1), running: true, parentId: PARENT, origin: 'subagent' },
      [GRANDCHILD]: { ...summary(GRANDCHILD, 1), parentId: CHILD, origin: 'subagent' },
    })
    const initial = stateOf(input)
    await setState(input, {
      ...initial,
      ids: [CHILD, GRANDCHILD],
      phase,
      projectionsBySession: {
        ...initial.projectionsBySession,
        [CHILD]: { state: 'migration-required', error: null, values: {} },
      },
    })
    await renderHeader(input)

    const child = byRole('treeitem', { name: /worker/ })
    press(child, 'ArrowRight')
    press(child, 'ArrowRight')
    expect(input.refreshProjection).not.toHaveBeenCalled()
    expect(queryByText(/需要迁移/, child)).toBeNull()
    expect(child.getAttribute('aria-label')).not.toContain('需要迁移')
    expect(queryByText(/模式未知/, child)).toBeNull()
    expect(child.hasAttribute('aria-expanded')).toBe(false)
    expect(queryByRole('button', { name: /下级子智能体/ }, child)).toBeNull()
    expect(queryByRole('treeitem', { name: /grandchild/ })).toBeNull()
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(queryByRole('group')).toBeNull()
    expect(input.openChild).not.toHaveBeenCalled()
    press(child, 'Enter')
    expect(input.openChild).toHaveBeenCalledExactlyOnceWith({
      parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable',
    })
    expect(input.openChildAside).not.toHaveBeenCalled()

    const aside = byRole('button', { name: '在侧边栏打开 worker' }, byRole('treeitem', { name: /worker/ }))
    press(aside, 'Enter')
    aside.click()
    await settle()
    expect(input.openChildAside).toHaveBeenCalledExactlyOnceWith({
      parentSessionId: PARENT, childSessionId: CHILD, mode: 'continuable',
    })
    expect(input.openChild).toHaveBeenCalledOnce()
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it('uses ArrowRight and ArrowLeft for branch disclosure', async () => {
    const input = props(catalog(), {
      [CHILD]: catalog({
        entries: [{
          id: GRANDCHILD, mode: 'continuable',
          label: 'indexer', activity: 'running',
        }],
      }),
    })
    await renderHeader(input)
    const worker = byRole('treeitem', { name: /worker/ })
    press(worker, 'ArrowRight')
    await settle()
    expect(byRole('treeitem', { name: /indexer/ })).toBeTruthy()
    press(worker, 'ArrowLeft')
    await settle()
    expect(queryByRole('treeitem', { name: /indexer/ })).toBeNull()
  })

  it('hides a bare loading catalog and keeps the error fallback without focusable rows', async () => {
    // A loading snapshot without evidence of children must not flash the action in.
    const loading = props(catalog({ entries: [], state: 'loading' }))
    await renderHeader(loading)
    expect(queryByRole('tree')).toBeNull()
    expect(document.querySelector('[data-subagents-section]')).toBeNull()
    document.body.replaceChildren()

    const failed = props(catalog({ entries: [], state: 'error', error: null }))
    await renderHeader(failed)
    expect(byText('无法加载子智能体')).toBeTruthy()
    expect(byRole('tree')).toBeTruthy()
    press(byRole('tree'), 'ArrowUp')
    byRole('button', { name: /重试/ }).click()
    await settle()
    expect(failed.prepareCatalog).toHaveBeenCalledWith(PARENT)
    expect(failed.refreshProjection).not.toHaveBeenCalled()
  })

  it('reads nothing when the section shows and prepares only the branch the reader expands', async () => {
    const input = props(catalog(), {
      [CHILD]: catalog({ entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'inactive' }] }),
    })
    await renderHeader(input)
    const added = props(catalog({ entries: [
      ...catalog().entries,
      { id: 'child-3' as SessionId, mode: 'one-shot', label: 'critic', activity: 'running' },
    ] }))
    await setState(input, {
      ...stateOf(input),
      projectionsBySession: { ...stateOf(input).projectionsBySession, [PARENT]: stateOf(added).projectionsBySession[PARENT]! },
    })
    expect(byRole('treeitem', { name: /critic/ })).toBeTruthy()
    expect(input.prepareCatalog).not.toHaveBeenCalled()

    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(input.prepareCatalog.mock.calls).toEqual([[CHILD]])
    byRole('button', { name: '收起 worker 的下级子智能体' }).click()
    await settle()
    expect(input.prepareCatalog).toHaveBeenCalledOnce()
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it.each([
    { running: true, completed: false, dot: 'ongoing' },
    { running: false, completed: true, dot: 'done' },
    { running: false, completed: false, dot: 'idle' },
  ])('preserves the $dot activity marker while an unknown directory loads', async ({ running, completed, dot }) => {
    const input = props(catalog({ entries: [{
      id: CHILD, mode: 'continuable', label: 'worker', activity: running ? 'running' : 'inactive',
    }] }), {}, { [CHILD]: {
      ...summary(CHILD, 1), running,
      projectionValues: { subagentTiming: { settledMs: 0, lastTurnCompleted: completed } },
    } })
    await renderHeader(input)
    const row = byRole('treeitem', { name: /worker/ })
    const marker = row.querySelector(`[data-state="${dot}"]`)
    expect(marker).not.toBeNull()
    expect(row.children).toHaveLength(1)

    await setState(input, {
      ...stateOf(input),
      projectionsBySession: { ...stateOf(input).projectionsBySession, [CHILD]: { state: 'loading', error: null, values: {} } },
    })
    expect(byRole('treeitem', { name: /worker/ })).toBe(row)
    expect(row.querySelector(`[data-state="${dot}"]`)).toBe(marker)
    expect(queryByText('正在加载子智能体…')).toBeNull()
    expect(row.hasAttribute('aria-busy')).toBe(false)
    expect(row.hasAttribute('aria-expanded')).toBe(false)
    expect(byRole('button', { name: '在侧边栏打开 worker' }, row).hasAttribute('disabled')).toBe(false)
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it('retries a collapsed child whose catalog failed to load', async () => {
    const input = props(catalog(), {}, { [CHILD]: summary(CHILD, 1) })
    await renderHeader(input)
    expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()

    await setState(input, { ...stateOf(input), projectionsBySession: {
      ...stateOf(input).projectionsBySession,
      [CHILD]: { state: 'error', values: {}, error: new RemoteError('gateway/internal', 'private diagnostic', {}) },
    } })
    expect(byRole('alert').textContent).toContain('无法加载子智能体')
    expect(queryByText('private diagnostic')).toBeNull()
    byRole('button', { name: '重试' }).click()
    await settle()
    expect(input.prepareCatalog.mock.calls.at(-1)).toEqual([CHILD])
    expect(input.refreshProjection).not.toHaveBeenCalled()
    expect(input.openChild).not.toHaveBeenCalled()

    await setState(input, { ...stateOf(input), projectionsBySession: {
      ...stateOf(input).projectionsBySession, [CHILD]: { state: 'ready', values: { subagentCatalog: [] }, error: null },
    } })
    expect(queryByRole('alert')).toBeNull()
    expect(queryByRole('button', { name: '展开 worker 的下级子智能体' })).toBeNull()
  })

  it('updates disclosure when a visible leaf gains children', async () => {
    const input = props(catalog())
    await renderHeader(input)
    const worker = byRole('treeitem', { name: /worker/ })
    expect(worker.hasAttribute('aria-expanded')).toBe(false)
    await setState(input, { ...stateOf(input), projectionsBySession: { ...stateOf(input).projectionsBySession, [CHILD]: {
      state: 'idle', error: null, values: {
        subagentCatalog: [{ id: GRANDCHILD, createdAt: 1, mode: 'continuable', label: 'indexer' }],
      },
    } } })
    expect(byRole('treeitem', { name: /worker/ })).toBe(worker)
    expect(worker.getAttribute('aria-expanded')).toBe('false')
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(byRole('treeitem', { name: /indexer/ })).toBeTruthy()
    expect(input.refreshProjection).not.toHaveBeenCalled()
  })

  it('prepares the parent level from the switcher only on a pinning click or ArrowDown', async () => {
    const input: Fixture = {
      ...props(catalog(), {}, { [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const } }),
      sessionId: CHILD,
      lineageSessionId: CHILD,
      displayTitle: 'worker',
    }
    await renderHeader(input)
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    await hoverCatalog(switcher)
    expect(input.prepareCatalog).not.toHaveBeenCalled()
    switcher.click()
    await settle()
    expect(input.prepareCatalog.mock.calls).toEqual([[PARENT]])
    press(document.body, 'Escape')
    await settle()
    press(switcher, 'ArrowDown')
    await settle()
    expect(input.prepareCatalog.mock.calls).toEqual([[PARENT], [PARENT]])
  })

  it('reports an unexpected catalog preparation failure', async () => {
    const input = props(catalog(), {
      [CHILD]: catalog({ entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'inactive' }] }),
    })
    const failure = new Error('projection reader failed')
    input.prepareCatalog.mockRejectedValueOnce(failure)
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await renderHeader(input)
      byRole('button', { name: '展开 worker 的下级子智能体' }).click()
      await vi.waitFor(() => { expect(report).toHaveBeenCalledWith('[ui-subagent] catalog discovery failed:', failure) })
    } finally {
      report.mockRestore()
    }
  })

  it('moves focus through the tree with Home, End, and the arrow keys', async () => {
    const input = props(catalog())
    await renderHeader(input)
    byRole('tree')
    const worker = byRole('treeitem', { name: /worker/ })
    const reviewer = byRole('treeitem', { name: /reviewer/ })
    // The tree moves focus among its own rows, starting from wherever focus already is.
    const focusedName = (): string | null => document.activeElement?.getAttribute('aria-label') ?? null
    worker.focus()
    fire(worker, 'keydown', { key: 'ArrowDown' })
    expect(focusedName()).toBe(reviewer.getAttribute('aria-label'))
    fire(document.activeElement as HTMLElement, 'keydown', { key: 'ArrowUp' })
    expect(focusedName()).toBe(worker.getAttribute('aria-label'))
    fire(document.activeElement as HTMLElement, 'keydown', { key: 'End' })
    expect(focusedName()).toBe(reviewer.getAttribute('aria-label'))
    fire(document.activeElement as HTMLElement, 'keydown', { key: 'Home' })
    expect(focusedName()).toBe(worker.getAttribute('aria-label'))
    fire(document.activeElement as HTMLElement, 'keydown', { key: 'a' })
    expect(focusedName()).toBe(worker.getAttribute('aria-label'))
  })

  it('shows external membership without an execution status or child Session navigation', async () => {
    const input = props(catalog({ entries: [
      { id: CHILD, mode: 'external', label: 'External review', activity: 'inactive' },
    ] }))
    await renderHeader(input)
    const row = byRole('treeitem', { name: /External review.*外部任务/ })
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.getAttribute('aria-expanded')).toBeNull()
    expect(row.getAttribute('aria-label')).not.toMatch(/已完成|未运行|结果待定/)
    row.click()
    await settle()
    expect(input.openChild).not.toHaveBeenCalled()
    expect(input.openChildAside).not.toHaveBeenCalled()
  })

  it('collapses a branch together with its expanded descendants', async () => {
    const input = props(catalog(), {
      [CHILD]: catalog({ entries: [{ id: GRANDCHILD, mode: 'continuable', label: 'indexer', activity: 'inactive' }] }),
      [GRANDCHILD]: catalog({ entries: [{ id: 'great' as SessionId, mode: 'continuable', label: 'great', activity: 'inactive' }] }),
    })
    await renderHeader(input)
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    byRole('button', { name: '展开 indexer 的下级子智能体' }).click()
    await settle()
    expect(byRole('treeitem', { name: /great/ })).toBeTruthy()
    byRole('button', { name: '收起 worker 的下级子智能体' }).click()
    await settle()
    expect(queryByRole('treeitem', { name: /indexer/ })).toBeNull()
    byRole('button', { name: '展开 worker 的下级子智能体' }).click()
    await settle()
    expect(queryByRole('treeitem', { name: /great/ })).toBeNull()
  })

  it('lists running subagents first by latest start, then the others by latest update, and a subagent without either by its creation', async () => {
    const entries = [
      member('old-done'), member('early-run', 'running'), member('new-done'), member('late-run', 'running'), member('unlisted'), member('unknown'),
    ]
    await renderHeader(props(catalog({ entries }), {}, timed({
      'old-done': { updated: 10 }, 'early-run': { running: 100, updated: 999 },
      'new-done': { updated: 30 }, 'late-run': { running: 200, updated: 5 },
      // The stand-in row of a Session outside the Host list carries no update time.
      'unlisted': { updated: 0 },
    })))
    // `unlisted` has no update time and `unknown` no summary: both sort by the fixture's creation time, 1, in catalog order.
    expect(shownRows()).toEqual(['late-run', 'early-run', 'new-done', 'old-done', 'unlisted', 'unknown'])
    expect(fold()).toBeNull()
  })

  it('sorts a running subagent whose turn timing is not read yet by its creation', async () => {
    const entries = [member('timed', 'running'), member('untimed', 'running')]
    await renderHeader(props(catalog({ entries }), {}, {
      ...timed({ timed: { running: 0 } }),
      ['untimed' as SessionId]: { ...summary('untimed' as SessionId, 50), running: true },
    }))
    // `untimed` falls back to the fixture's creation time, 1, which is later than the other row's turn start.
    expect(shownRows()).toEqual(['untimed', 'timed'])
  })

  it('keeps catalog order among rows that tie', async () => {
    const entries = [member('a'), member('b', 'running'), member('c'), member('d', 'running')]
    const summaries = timed({ a: { updated: 7 }, b: { running: 3 }, c: { updated: 7 }, d: { running: 3 } })
    await renderHeader(props(catalog({ entries }), {}, summaries))
    expect(shownRows()).toEqual(['b', 'd', 'a', 'c'])
  })

  it('shows six rows in full and holds two back from seven, behind a fold control that shows them and folds again', async () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => member(id))
    await renderHeader(props(catalog({ entries: six })))
    expect(shownRows()).toHaveLength(6)
    expect(fold()).toBeNull()
    document.body.replaceChildren()
    await renderHeader(props(catalog({ entries: [...six, member('g')] })))
    expect(shownRows()).toEqual(['a', 'b', 'c', 'd', 'e'])
    const control = fold() as HTMLElement
    expect([control.textContent, control.getAttribute('aria-label'), control.getAttribute('aria-expanded')])
      .toEqual(['显示其余 2 个', '显示其余 2 个（子智能体）', 'false'])
    // The control follows the tree instead of joining it, so the tree holds only its rows.
    expect(byRole('tree').contains(control)).toBe(false)
    control.click()
    await settle()
    expect(shownRows()).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect([fold()?.textContent, fold()?.getAttribute('aria-label'), fold()?.getAttribute('aria-expanded')])
      .toEqual(['收起', '收起（子智能体）', 'true'])
    fold()!.click()
    await settle()
    expect(shownRows()).toHaveLength(5)
  })

  it('holds back running subagents too once more than five run, counting every row behind the control', async () => {
    const entries = [...Array.from({ length: 8 }, (_, index) => member(`run-${index}`, 'running')), member('done-0'), member('done-1')]
    await renderHeader(props(catalog({ entries }), {}, timed(Object.fromEntries(entries.map((entry, index) =>
      [entry.id, entry.activity === 'running' ? { running: index } : { updated: index }])))))
    expect(shownRows()).toEqual(['run-7', 'run-6', 'run-5', 'run-4', 'run-3'])
    expect(fold()?.textContent).toBe('显示其余 5 个')
  })

  it('keeps the fold in the Session store while the section is unmounted', async () => {
    const store = createSubagentsSectionStore().create()
    const entries = Array.from({ length: 9 }, (_, index) => member(`s-${index}`))
    const first = await renderHeader(props(catalog({ entries })), { store })
    fold()!.click()
    await settle()
    expect(store.store.getSnapshot()).toEqual({ unfolded: true })
    await first.section.dispose()
    expect(fold()).toBeNull()
    await renderHeader(props(catalog({ entries })), { store })
    expect(shownRows()).toHaveLength(9)
    expect(fold()?.getAttribute('aria-expanded')).toBe('true')
  })

  it.each(Object.entries({ zh, en }))('names the fold control with its visible text first in %s', (_locale, copy) => {
    for (const label of [copy['list.more'].replace('{count}', '3'), copy['list.less']]) {
      expect(copy['list.foldName'].replace('{label}', label).startsWith(label)).toBe(true)
    }
  })

  it('renders nothing without subagents or a failed read, and keeps a failed read reachable', async () => {
    const empty = await renderHeader(props(catalog({ entries: [] })))
    expect(document.querySelector('[data-subagents-section]')).toBeNull()
    await empty.section.dispose()
    const absent = await mountComponent(SubagentsSection as never, {
      ...props(undefined),
      store: createSubagentsSectionStore().create().store,
      presentation: 'docked',
      dismissOverlay: vi.fn(),
      renderFactorySlot: panelFactories,
    } as never)
    mounts.push(absent)
    await settle()
    expect(absent.container.textContent).toBe('')
    await absent.dispose()
    await renderHeader(props(catalog({ entries: [], state: 'error', error: new RemoteError('gateway/internal', 'read failed', {}) })))
    expect(document.querySelector('[data-subagents-section]')).not.toBeNull()
  })

  it('shows a named running dot while direct subagents run and the panel does not show them', async () => {
    const indicator = async (fixture: CatalogFixture | undefined, panelShown: boolean, summaries?: Record<SessionId, SessionSummary>) => {
      const input = props(fixture, {}, summaries)
      const mount = await mountComponent(SubagentsRunningIndicator as never, {
        ...input, sessionId: PARENT, panelShown,
      } as never)
      mounts.push(mount)
      await settle()
      return mount
    }
    const external = 'external' as SessionId
    const running = {
      entries: [
        { id: CHILD, mode: 'continuable', label: 'worker', activity: 'running' },
        { id: external, mode: 'external', label: 'external', activity: 'running' },
      ],
    } satisfies Parameters<typeof catalog>[0]
    const summaries = { [CHILD]: { ...summary(CHILD, 1), running: true }, [external]: { ...summary(external, 1), running: true } }
    const shown = await indicator(catalog(running), false, summaries)
    // External tasks never count as running.
    expect(shown.container.querySelector('[data-subagents-running]')?.textContent).toBe(zh['indicator.running'].replace('{count}', '1'))
    await shown.dispose()
    expect((await indicator(catalog(running), true, summaries)).container.textContent).toBe('')
    await shown.dispose()
    const idle = catalog({ entries: [{ id: CHILD, mode: 'continuable', label: 'worker', activity: 'inactive' }] })
    expect((await indicator(idle, false)).container.textContent).toBe('')
    expect((await indicator(undefined, false)).container.textContent).toBe('')
  })

  it('shows direct-member progress beside the section title and omits zero counts', async () => {
    const finished = 'finished' as SessionId
    const paused = 'paused' as SessionId
    const external = 'external' as SessionId
    const entries: CatalogFixture['entries'] = [
      { id: CHILD, mode: 'continuable', label: 'worker', activity: 'running' },
      { id: finished, mode: 'continuable', label: 'finished', activity: 'inactive' },
      { id: paused, mode: 'continuable', label: 'paused', activity: 'inactive' },
      { id: external, mode: 'external', label: 'external', activity: 'running' },
    ]
    const summaries: Record<SessionId, SessionSummary> = {
      [CHILD]: { ...summary(CHILD, 1), running: true },
      [finished]: { ...summary(finished, 1), projectionValues: { subagentTiming: { settledMs: 0, lastTurnCompleted: true } } },
      [paused]: { ...summary(paused, 1), projectionValues: { subagentTiming: { settledMs: 0, lastTurnCompleted: false } } },
      [external]: { ...summary(external, 1), running: true },
    }
    const input = props(catalog({ entries }), {}, summaries)
    const mount = await mountComponent(SubagentsProgress as never, { ...input, sessionId: PARENT } as never)
    mounts.push(mount)
    await settle()
    expect(mount.container.textContent).toBe('1 已完成\u2002·\u20021 进行中\u2002·\u20021 未运行\u2002·\u20021 外部任务')
    mount.setProps({ ...input, sessionId: PARENT, t: makeTranslate(en) } as never)
    await settle()
    expect(mount.container.textContent).toBe('1 completed\u2002·\u20021 in progress\u2002·\u20021 not running\u2002·\u20021 external')
    const done = props(catalog({ entries: [{ id: finished, mode: 'continuable', label: 'finished', activity: 'inactive' }] }), {}, summaries)
    mount.setProps({ ...done, sessionId: PARENT } as never)
    await settle()
    expect(mount.container.textContent).toBe('1 已完成')
    const running = props(catalog())
    mount.setProps({ ...running, sessionId: PARENT } as never)
    await settle()
    expect(mount.container.textContent).toBe('1 进行中\u2002·\u20021 未运行')
    const none = props(undefined)
    mount.setProps({ ...none, sessionId: PARENT } as never)
    await settle()
    expect(mount.container.textContent).toBe('')
  })
})

describe('breadcrumb switcher', () => {
  function childInput(openTitle?: () => void): Fixture {
    const input = props(catalog(), {}, {
      [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const },
    })
    return { ...input, sessionId: CHILD, lineageSessionId: CHILD, ...openTitle === undefined ? {} : { openTitle } }
  }

  it('opens on hover, survives the crossing into the menu, and closes after leaving both', async () => {
    await renderHeader(childInput())
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    fire(switcher, 'pointerenter', { pointerType: 'touch' })
    await settle()
    expect(queryByRole('menu')).toBeNull()
    fire(switcher, 'pointerenter', { pointerType: 'mouse' })
    await settle()
    const menu = byRole('menu')
    fire(switcher, 'pointerenter', { pointerType: 'mouse' })
    fire(switcher.parentElement as HTMLElement, 'pointerleave')
    fire(menu, 'pointerenter', { pointerType: 'touch' })
    fire(menu, 'pointerenter', { pointerType: 'mouse' })
    await settle()
    expect(byRole('menu')).toBe(menu)
    fire(document.querySelector('[data-subagent-action]') as HTMLElement, 'pointerleave')
    await wait(200)
    expect(queryByRole('menu')).toBeNull()
  })

  it('pins on click until an outside press, and keeps the menu through presses inside it', async () => {
    await renderHeader(childInput())
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    switcher.focus()
    switcher.click()
    await settle()
    const menu = byRole('menu')
    // A pinning click leaves focus where it was, on the trigger.
    expect(document.activeElement).toBe(switcher)
    fire(menu, 'pointerleave')
    fire(menu, 'pointerdown')
    await settle()
    expect(byRole('menu')).toBe(menu)
    press(document.body, 'Tab')
    await settle()
    expect(byRole('menu')).toBe(menu)
    fire(document.body, 'pointerdown')
    await settle()
    expect(queryByRole('menu')).toBeNull()
  })

  it('opens with ArrowDown on the first row and returns focus on Escape from inside', async () => {
    await renderHeader(childInput())
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    switcher.focus()
    press(switcher, 'Enter')
    await settle()
    expect(queryByRole('menu')).toBeNull()
    press(switcher, 'ArrowDown')
    await settle()
    const menu = byRole('menu')
    const rows = allByRole('treeitem', undefined, menu)
    expect(document.activeElement).toBe(rows[0])
    press(document.activeElement as HTMLElement, 'Escape')
    await settle()
    expect(queryByRole('menu')).toBeNull()
  })

  it('keeps the two-line rows in the menu, with whichever measures each child has', async () => {
    const tokensOnly = 'tokens-only' as SessionId
    const durationOnly = 'duration-only' as SessionId
    const input = props(catalog({
      entries: [
        { id: CHILD, mode: 'continuable', label: 'worker', name: 'worker-agent', activity: 'inactive' },
        { id: tokensOnly, mode: 'continuable', label: 'tokens', activity: 'inactive' },
        { id: durationOnly, mode: 'continuable', label: 'duration', activity: 'inactive' },
      ],
    }), {}, {
      [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' },
      [tokensOnly]: { ...summary(tokensOnly, 1), parentId: PARENT, origin: 'subagent', projectionValues: {
        tokenUsage: { uncachedInputTokens: 1_200, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
      } },
      [durationOnly]: { ...summary(durationOnly, 1), parentId: PARENT, origin: 'subagent', projectionValues: {
        subagentTiming: { settledMs: 3_000 },
      } },
    })
    await renderHeader({ ...input, sessionId: CHILD, lineageSessionId: CHILD })
    byRole('button', { name: /^切换子智能体：/ }).click()
    await settle()
    const menu = byRole('menu')
    const worker = byRole('treeitem', { name: /^worker/ }, menu)
    expect(byText('worker-agent', worker)).toBeTruthy()
    expect(queryByText(/tok|秒/, worker)).toBeNull()
    const tokens = byRole('treeitem', { name: /^tokens/ }, menu)
    expect([byText('1.2K tok', tokens).nextElementSibling]).toEqual([null])
    const duration = byRole('treeitem', { name: /^duration/ }, menu)
    expect(byText('3秒', duration).previousElementSibling).toBeNull()
  })

  it('moves focus into an open menu with ArrowDown once its rows have loaded', async () => {
    const loading = { ...childInput(), ...props(catalog({ entries: [], state: 'loading' }), {}, {
      [CHILD]: { ...summary(CHILD, 1), parentId: PARENT, origin: 'subagent' as const },
    }), sessionId: CHILD, lineageSessionId: CHILD }
    const mounted = await renderHeader(loading)
    // Until the catalog loads, the switcher names the Session by its own title.
    const switcher = byRole('button', { name: /^切换子智能体：/ })
    switcher.focus()
    press(switcher, 'ArrowDown')
    await settle()
    const menu = byRole('menu')
    // With no rows to land on, the keyboard open leaves focus on the trigger.
    expect(allByRole('treeitem', undefined, menu)).toEqual([])
    expect(document.activeElement).toBe(switcher)
    // The first row takes focus as soon as the level arrives.
    mounted.lineage.setProps({ ...childInput() })
    await settle()
    expect(document.activeElement).toBe(allByRole('treeitem', undefined, byRole('menu'))[0])
  })

  it('hands a pinned menu to the tree with ArrowDown', async () => {
    await renderHeader(childInput())
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    switcher.focus()
    switcher.click()
    await settle()
    const menu = byRole('menu')
    const rows = allByRole('treeitem', undefined, menu)
    // A pinning click leaves focus on the trigger, and the arrow key hands it to the first row.
    expect(document.activeElement).toBe(switcher)
    press(switcher, 'ArrowDown')
    await settle()
    expect(document.activeElement).toBe(rows[0])
    // The next arrow moves on to the row after it, which keeps the menu open.
    press(document.activeElement as HTMLElement, 'ArrowDown')
    await settle()
    expect(rows[1]?.contains(document.activeElement) || document.activeElement === rows[1]).toBe(true)
    expect(queryByRole('menu')).toBe(menu)
  })

  it('closes on Escape from the page without moving focus, and after a row opens a Session', async () => {
    const input = childInput()
    await renderHeader(input)
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    switcher.click()
    await settle()
    press(document.body, 'Escape')
    await settle()
    expect(queryByRole('menu')).toBeNull()
    switcher.click()
    await settle()
    byRole('treeitem', { name: /reviewer/ }, byRole('menu')).click()
    await settle()
    expect(input.openChild).toHaveBeenCalledWith({ parentSessionId: PARENT, childSessionId: 'child-2', mode: 'one-shot' })
  })

  it('navigates to the ancestor when the title is clickable', async () => {
    const openTitle = vi.fn()
    await renderHeader(childInput(openTitle))
    const switcher = byRole('button', { name: '切换子智能体：worker' })
    expect(switcher.className).toContain('ancestorSwitcherTrigger')
    switcher.click()
    await settle()
    expect(openTitle).toHaveBeenCalledOnce()
    expect(queryByRole('menu')).toBeNull()
  })
})

describe('SubagentReadOnlyComposer', () => {
  it('keeps an unknown child read-only until its descriptor is available', async () => {
    const mount = await mountComponent(SubagentReadOnlyComposer as never, { matched: { reason: 'unknown' }, t } as never)
    mounts.push(mount)
    await settle()
    expect(byRole('status', undefined, mount.container).textContent).toContain('读取子会话后才能确定是否可继续')
  })

  it('explains that one-shot histories never accept follow-ups', async () => {
    const mount = await mountComponent(SubagentReadOnlyComposer as never, { matched: { reason: 'one-shot' }, t } as never)
    mounts.push(mount)
    await settle()
    expect(byRole('status', undefined, mount.container).textContent).toContain('一次性任务不支持后续消息')
  })
})
