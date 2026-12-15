/**
 * The workspace/session browsing region filling the sidebar shell's
 * `sidebar.workspaces` hole: section header (title + view options + add
 * workspace), search, the grouped tree or flat list, and the workspace
 * dialogs. Wide state renders the full browser; rail state renders the two
 * region icons (search / add workspace) as 36px controls on the shell's shared
 * rail entry path, each requesting expansion through the owner share. Adding
 * is the header button's one action, so it raises the directory flow with no
 * menu in between; the flow and its error dialog live in WorkspacePicker
 * (same package — direct composition, no slot between them). A Session row's
 * "..." menu and hover buttons are the `sidebar.workspaces.session.menu.item`
 * and `sidebar.workspaces.session.row.action` lists rendered through this
 * entry's `renderSlot`; the actions in them, this package's own included,
 * are slot entries with their own behavior, so this component threads no
 * action callbacks and hosts no action surface.
 */
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { RemoteHostFacts } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionListState, SessionSearchResultItem } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceId, WorkspaceSnapshot, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { workspaceDisplayTitle } from '@deepseek-ai/dsh-api-workspace-controller/default-workspace'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { PanelInfo } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  AnimatedRows, IconArchiveCheckOutlineRegular, IconArchiveOffOutlineRegular, IconArchiveOutlineRegular,
  IconChevronsUpDownOutlineRegular, IconClockOutlineRegular, IconCloseFillRegular,
  IconFlatListOutlineRegular, IconFolderCloseRegular, IconProjectAddOutlineRegular,
  IconQueueOutlineRegular, IconSearchOutlineRegular, IconSlidersTwoOutlineRegular,
  IconWorkspaceTreeOutlineRegular, Menu, MenuPopup, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type { WorkspaceActionRequest, WorkspaceBrowserProps } from '../contract/slots.ts'
import type { WorkspaceShortcutState } from '../shortcuts.ts'
import type {
  ArchivedFilter, GroupNode, SearchResultNode, SessionNode, SessionOrderBy, SessionRowState,
} from '../tree.ts'
import {
  deriveFlat, deriveGroups, deriveSearchResults, orderByRecency, sessionSearchIndex, owningGroupKey, owningParentFolder,
  pinCurrentBlank, reconcileManualOrder, sessionMemberIds, UNGROUPED_KEY,
} from '../tree.ts'
import {
  ProjectRowItem, SearchResultItem, SessionNodeItem, WorkspaceCardGroup,
} from './Rows.ts'
import type { RowHalf } from './Rows.ts'
import { FLAT_SESSION_ORDER_KEY, type SessionGroupBy, type WorkspaceViewState } from '../stores.ts'
import { WorkspaceDialogs } from './WorkspaceDialogs.ts'
import { WorkspacePickFlow } from '../WorkspacePicker.ts'
import css from './WorkspaceBrowser.module.css'

/**
 * Column slide length (--ds-transition-duration-slow): rail-search focus waits it out —
 * focus() forces a synchronous layout and would jank the slide.
 */
const EXPAND_SLIDE_MS = 300
/** Pause between the latest keystroke and a Host content-search request. */
const SEARCH_DEBOUNCE_MS = 250
/** `session.search` wire bound, measured in JavaScript UTF-16 code units. */
const SEARCH_QUERY_MAX_CODE_UNITS = 500
/** Non-blank Session rows visible per Workspace while no Session raises its watermark. */
const SESSION_WATERMARK_BASE = 5
/** Highest watermark that attention-bearing Sessions raise automatically; Show more and search reveals may exceed it. */
const SESSION_WATERMARK_AUTO_MAX = 50

/** Show the blank row plus the first `watermark` non-blank rows, in list order. */
function watermarkRows(sessions: readonly SessionNode[], watermark: number): {
  rows: readonly SessionNode[]
  hiddenCount: number
} {
  let count = 0
  const rows = sessions.filter((session) => {
    if (session.blank) return true
    count += 1
    return count <= watermark
  })
  return { rows, hiddenCount: sessions.length - rows.length }
}

/**
 * Smallest watermark that covers every non-blank row within the automatic maximum that is running, has a running
 * child, awaits the user, carries an unread completion, or is current, and the reveal target at any position.
 */
function requiredWatermark(
  sessions: readonly SessionNode[],
  current: SessionId | undefined,
  revealSessionId: SessionId | undefined,
): number {
  let index = 0
  let required = 0
  for (const session of sessions) {
    if (session.blank) continue
    index += 1
    const attention = index <= SESSION_WATERMARK_AUTO_MAX && (
      session.running || session.runningSubagentCount > 0 || session.pendingInteraction !== undefined
      || session.completed || session.id === current
    )
    if (attention || session.id === revealSessionId) required = index
  }
  return required
}

/** Raise each listed group's watermark to its requirement; returns `marks` itself when nothing rises. */
function raiseWatermarks(
  marks: Readonly<Record<string, number>>,
  required: ReadonlyMap<string, number>,
): Readonly<Record<string, number>> {
  let raised = marks
  for (const [key, watermark] of required) {
    if (watermark > (raised[key] ?? SESSION_WATERMARK_BASE)) raised = { ...raised, [key]: watermark }
  }
  return raised
}

/** Keep controlled input and RPC payload inside the session.search wire contract. */
function sanitizeSearchQuery(value: string): string {
  const withoutNul = value.replaceAll('\0', '')
  if (withoutNul.length <= SEARCH_QUERY_MAX_CODE_UNITS) return withoutNul
  let end = SEARCH_QUERY_MAX_CODE_UNITS
  const last = withoutNul.charCodeAt(end - 1)
  const next = withoutNul.charCodeAt(end)
  if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) end--
  return withoutNul.slice(0, end)
}

/** Apply a visible drop to the complete account without removing hidden members. */
function sessionDragOrder(
  order: readonly SessionId[],
  rows: readonly SessionNode[],
  drag: { sessionId: SessionId; pinned: boolean },
  over: { id: SessionId; half: RowHalf },
): SessionId[] | undefined {
  const source = rows.find(row => row.id === drag.sessionId)
  const target = rows.find(row => row.id === over.id)
  if (source === undefined || target === undefined || source.blank
    || source.pinned !== drag.pinned || target.pinned !== drag.pinned
    || source.id === target.id || !order.includes(source.id)) return
  const section = rows.filter(row => row.pinned === drag.pinned)
  const sourceIndex = section.findIndex(row => row.id === source.id)
  const withoutSource = section.filter(row => row.id !== source.id)
  const insertAt = withoutSource.findIndex(row => row.id === target.id) + (over.half === 'after' ? 1 : 0)
  if (insertAt === sourceIndex) return
  const next = order.filter(id => id !== source.id)
  const targetIndex = next.indexOf(target.id)
  if (targetIndex === -1) return
  next.splice(targetIndex + (over.half === 'after' ? 1 : 0), 0, source.id)
  return pinCurrentBlank(next, rows.find(row => row.blank)?.id)
}

/** Sessions the browser shows for the current snapshot, before watermarking. */
interface RemoteSearchState {
  query: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: readonly SessionSearchResultItem[]
  hasMore: boolean
}

/** Browser projection used by both the view and the drag commit handlers. */
interface BrowserProjection {
  readonly rowState: SessionRowState
  readonly orderedWorkspaces: readonly WorkspaceView[]
  readonly ungroupedSessionIds: readonly SessionId[]
  readonly flatSessionIds: readonly SessionId[]
  readonly activeOrders: Readonly<Record<string, readonly string[]>>
}

/** Nesting map for `workspace-tree` mode; empty in the sibling view. */
function parentFolders(workspaces: readonly WorkspaceView[], nest: boolean): Map<string, WorkspaceId | undefined> {
  if (!nest) return new Map()
  const keysByPath = new Map(workspaces.map(workspace => [workspace.path, workspace.workspaceId]))
  const paths = [...keysByPath.keys()]
  return new Map<string, WorkspaceId | undefined>(workspaces.map((workspace) => {
    const path = owningParentFolder(workspace.path, paths)
    return [workspace.workspaceId, path === undefined ? undefined : keysByPath.get(path)]
  }))
}

/** Project saved orders for the current grouping, ordering, and archive filter. */
function projectBrowser(
  list: SessionListState,
  workspaces: readonly WorkspaceView[],
  snapshot: WorkspaceSnapshot,
  view: WorkspaceViewState,
): BrowserProjection {
  const archivedFilter = view.archivedFilter ?? 'default'
  const rowState: SessionRowState = {
    pinnedSessionIds: snapshot.pinnedSessionIds,
    archivedSessionIds: snapshot.archivedSessionIds,
    archivedFilter,
  }
  const orderState = { pinnedSessionIds: snapshot.pinnedSessionIds, archivedSessionIds: snapshot.archivedSessionIds }
  const mainSessionId = Object.values(list.byId)
    .find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
  const currentBlank = mainSessionId !== undefined && list.byId[mainSessionId]?.blank === true
    ? mainSessionId
    : undefined
  const orderedWorkspaces = workspaces.map((workspace) => {
    const memberIds = workspace.sessionIds
    const baseOrder = view.orderBy === 'updated'
      ? orderByRecency(memberIds, list.byId)
      : reconcileManualOrder(memberIds, view.sessionOrderByAccount[workspace.workspaceId], list.byId, orderState)
    return {
      ...workspace,
      sessionIds: pinCurrentBlank(
        baseOrder,
        currentBlank !== undefined && memberIds.includes(currentBlank) ? currentBlank : undefined,
      ),
    }
  })
  const accounted = new Set(workspaces.flatMap(workspace => workspace.sessionIds))
  const ungroupedMemberIds = list.ids.filter(id => list.byId[id] !== undefined && !accounted.has(id))
  const orderedUngroupedSessionIds = (() => {
    const baseOrder = view.orderBy === 'updated'
      ? orderByRecency(ungroupedMemberIds, list.byId)
      : reconcileManualOrder(ungroupedMemberIds, view.sessionOrderByAccount[UNGROUPED_KEY], list.byId, orderState)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && ungroupedMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  })()
  const flatMemberIds = sessionMemberIds(list)
  const orderedFlatSessionIds = (() => {
    const baseOrder = view.orderBy === 'updated'
      ? orderByRecency(flatMemberIds, list.byId)
      : reconcileManualOrder(flatMemberIds, view.sessionOrderByAccount[FLAT_SESSION_ORDER_KEY], list.byId, orderState)
    return pinCurrentBlank(
      baseOrder,
      currentBlank !== undefined && flatMemberIds.includes(currentBlank) ? currentBlank : undefined,
    )
  })()
  const activeOrders = Object.fromEntries([
    ...orderedWorkspaces.map(workspace => [workspace.workspaceId, workspace.sessionIds] as const),
    [UNGROUPED_KEY, orderedUngroupedSessionIds] as const,
    [FLAT_SESSION_ORDER_KEY, orderedFlatSessionIds] as const,
  ])
  return { rowState, orderedWorkspaces, ungroupedSessionIds: orderedUngroupedSessionIds, flatSessionIds: orderedFlatSessionIds,
    activeOrders }
}

const workspacesRead = atomRead('WorkspaceBrowser.workspaces', (value: WorkspaceSnapshot) => value)
const sessionsRead = atomRead('WorkspaceBrowser.sessions', (value: SessionListState) => value)
const statusesRead = atomRead('WorkspaceBrowser.statuses', (value: SessionStatusSnapshot) => value)
const panelRead = atomRead('WorkspaceBrowser.panel', (value: PanelInfo) => value)
const storeRead = atomRead('WorkspaceBrowser.store', (value: WorkspaceViewState) => value)
const homeRead = atomRead('WorkspaceBrowser.home', (value: RemoteHostFacts) => value.home)
const shortcutsRead = atomRead('WorkspaceBrowser.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)
const shortcutStateRead = atomRead('WorkspaceBrowser.shortcutState', (value: WorkspaceShortcutState) => value)
const flowRead = atomRead('WorkspaceBrowser.flow', (value: boolean) => value)
const actionRequestRead = atomRead('WorkspaceBrowser.actionRequest', (value: WorkspaceActionRequest | null) => value)

/** One in-flight Session drag: source identity plus the current insert marker. */
interface SessionDrag {
  readonly accountKey: string
  readonly sessionId: SessionId
  readonly pinned: boolean
  readonly over: { readonly id: SessionId; readonly half: RowHalf } | null
  readonly pending: { readonly order: readonly string[] } | null
}

/** One in-flight Workspace-row drag. */
interface WorkspaceDrag {
  readonly workspaceId: WorkspaceId
  readonly over: { readonly id: string; readonly half: RowHalf } | null
  readonly pending: { readonly before: string | null } | null
}

/** Browser-local state: search chrome, watermarks, and the two drag interactions. */
interface BrowserModel {
  readonly query: string
  readonly searchExpanded: boolean
  readonly searchSpacingMotion: boolean
  readonly searchOnExpand: boolean
  readonly focusToken: number
  readonly lastSearchRequest: number
  readonly remoteSearch: RemoteSearchState
  readonly revealSessionId: SessionId | undefined
  readonly watermarks: Readonly<Record<string, number>>
  readonly watermarkMotionKey: number
  readonly drag: SessionDrag | null
  readonly sessionDropCommitted: boolean
  readonly workspaceDrag: WorkspaceDrag | null
  readonly workspaceDropCommitted: boolean
  readonly anchorRef: { current: HTMLElement | null }
}

const Message = UiSchema.TaggedEnum({
  Query: { value: Schema.String },
  ToggleSearch: {},
  ExpandSearch: {},
  ClearSearch: {},
  SearchRequested: {},
  FocusSearch: {},
  SearchDismissed: {},
  RemoteSearch: {
    query: Schema.String,
    items: componentProps<readonly SessionSearchResultItem[]>(),
    hasMore: Schema.Boolean,
    failed: Schema.Boolean,
  },
  ToggleGroup: { key: Schema.String, expanded: Schema.Boolean },
  Overflow: { key: Schema.String, visible: Schema.Boolean },
  Revealed: { sessionId: Schema.String },
  SearchOpen: { sessionId: Schema.String },
  SessionDragStart: { accountKey: Schema.String, sessionId: Schema.String, pinned: Schema.Boolean },
  SessionDragOver: {
    overId: Schema.String,
    half: Schema.Literals(['before', 'after']),
    order: Schema.NullOr(Schema.Array(Schema.String)),
  },
  SessionDrop: {
    overId: Schema.String,
    half: Schema.Literals(['before', 'after']),
    order: Schema.NullOr(Schema.Array(Schema.String)),
  },
  SessionDragEnd: { claimed: Schema.Boolean },
  WorkspaceDragStart: { workspaceId: Schema.String },
  WorkspaceDragOver: {
    overId: Schema.String,
    half: Schema.Literals(['before', 'after']),
    before: Schema.NullOr(Schema.String),
  },
  WorkspaceDrop: {
    overId: Schema.String,
    half: Schema.Literals(['before', 'after']),
    before: Schema.NullOr(Schema.String),
  },
  WorkspaceDragClear: {},
  WorkspaceDragEnd: {},
})

/** Request and report one rail search expansion. */
const SearchRequest = Mount.makeStream('WorkspaceBrowser.searchRequest', {
  args: { request: Schema.Number },
}, (_node, initial, changes) => {
  let last = initial.request
  return Stream.concat(Stream.succeed(initial.request), changes.pipe(Stream.map(next => next.request))).pipe(
    Stream.filter(request => request !== 0 && request !== last),
    Stream.map((request) => {
      last = request
      return Message.SearchRequested()
    }),
  )
})

/** Focus the search input on an expansion or an explicit request. */
const FocusSearch = Mount.make('WorkspaceBrowser.focusSearch', {
  args: { token: Schema.Number, active: Schema.Boolean },
}, (node: HTMLInputElement, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  if (current.active) node.focus({ preventScroll: true })
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.active && next.token !== current.token) node.focus({ preventScroll: true })
    current = next
  }))
  return Component.noop
})))

/** Dismiss the expanded search on an outside press with an empty query. */
const SearchOutside = Mount.makeStream('WorkspaceBrowser.searchOutside', {
  args: { active: Schema.Boolean, query: Schema.String },
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
  let current = initial
  const click = (event: MouseEvent) => {
    if (!current.active) return
    if (!(event.target instanceof Node) || node.contains(event.target)) return
    node.querySelector<HTMLInputElement>('input')?.blur()
    if (current.query !== '') return
    Queue.offerUnsafe(queue, Message.SearchDismissed())
  }
  document.addEventListener('click', click)
  yield* Effect.addFinalizer(() => Effect.sync(() => { document.removeEventListener('click', click) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  yield* Effect.never
}))))

/** Bind the sidebar shell's own scroller handoff to the list area. */
const BindScroller = Mount.make('WorkspaceBrowser.bindScroller', {
  args: { bind: componentProps<(element: HTMLElement | null) => void>(), active: Schema.Boolean },
}, (node: HTMLElement, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  if (current.active) current.bind(node)
  yield* Effect.addFinalizer(() => Effect.sync(() => { if (current.active) current.bind(null) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.active && !current.active) next.bind(node)
    if (!next.active && current.active) current.bind(null)
    current = next
  }))
  return Component.noop
})))

/** Run owner callbacks from render-time facts (auto-expansion and order maintenance). */
const Watch = Mount.make('WorkspaceBrowser.watch', {
  args: { key: Schema.String, run: componentProps<() => void>() },
}, (_node, initial, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  current.run()
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const changed = next.key !== current.key
    current = next
    if (changed) next.run()
  }))
  return Component.noop
})))

/** Grouping, ordering, and archived-filter menu; own open state so it resets with the wide chrome. */
interface ViewOptionsProps {
  readonly groupBy: SessionGroupBy
  readonly orderBy: SessionOrderBy
  readonly archivedFilter: ArchivedFilter
  readonly onGroupPick: (mode: SessionGroupBy) => void
  readonly onOrderPick: (mode: SessionOrderBy) => void
  readonly onArchivedFilterPick: (filter: ArchivedFilter) => void
  readonly t: WorkspaceBrowserProps['t']
}

const ViewOptionsMessage = UiSchema.TaggedEnum({ Toggle: {}, Close: {}, Select: { id: Schema.String } })

const ViewOptionsMenu = Html.component({
  name: 'WorkspaceViewOptionsMenu',
  props: componentProps<ViewOptionsProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: ViewOptionsMessage,
}).make({
  init: () => ({ open: false }),
  update: ($, message) => {
    if (message._tag === 'Toggle') return { open: !$.model.open }
    if (message._tag === 'Close') return { open: false }
    const { id } = message
    if (id === 'workspace' || id === 'workspace-tree' || id === 'flat') $.props.onGroupPick(id)
    else if (id === 'manual' || id === 'updated') $.props.onOrderPick(id)
    else if (id === 'hide-archived') $.props.onArchivedFilterPick('default')
    else if (id === 'show-archived') $.props.onArchivedFilterPick('show')
    else if (id === 'only-archived') $.props.onArchivedFilterPick('only')
    return { open: false }
  },
  view: (h, model) => {
    const { t, groupBy, orderBy, archivedFilter } = h.props
    const items: MenuEntry[] = [
      { type: 'label', id: 'group-by', text: t('groupBy.label') },
      { id: 'workspace', label: t('groupBy.workspace'), icon: true },
      { id: 'workspace-tree', label: t('groupBy.workspaceTree'), icon: true },
      { id: 'flat', label: t('groupBy.flat'), icon: true },
      { type: 'separator', id: 'order-by-separator' },
      { type: 'label', id: 'order-by', text: t('orderBy.label') },
      { id: 'manual', label: t('orderBy.manual'), icon: true },
      { id: 'updated', label: t('orderBy.updated'), icon: true },
      { type: 'separator', id: 'archived-filter-separator' },
      { type: 'label', id: 'filter-by', text: t('filterBy.label') },
      { id: 'hide-archived', label: t('viewOptions.hideArchived'), icon: true },
      { id: 'show-archived', label: t('viewOptions.showArchived'), icon: true },
      { id: 'only-archived', label: t('viewOptions.onlyArchived'), icon: true },
    ]
    const menuIcon = (mh: Html.H<typeof ViewOptionsMessage.Type>, id: string): View.Content<typeof ViewOptionsMessage.Type> => {
      switch (id) {
        case 'workspace': return IconFolderCloseRegular(mh, { props: {} })
        case 'workspace-tree': return IconWorkspaceTreeOutlineRegular(mh, { props: {} })
        case 'flat': return IconFlatListOutlineRegular(mh, { props: {} })
        case 'manual': return IconChevronsUpDownOutlineRegular(mh, { props: {} })
        case 'updated': return IconClockOutlineRegular(mh, { props: {} })
        case 'hide-archived': return IconArchiveOffOutlineRegular(mh, { props: {} })
        case 'show-archived': return IconQueueOutlineRegular(mh, { props: {} })
        case 'only-archived': return IconArchiveCheckOutlineRegular(mh, { props: {} })
        default: return mh.span.attr('hidden', '')
      }
    }
    return Menu(h, {
      props: {
        open: model.open, items, align: 'end', dense: true, portal: true, listClassName: css.viewOptionsMenu,
        selectedIds: [groupBy, orderBy, { default: 'hide-archived', show: 'show-archived', only: 'only-archived' }[archivedFilter]],
      },
      onEmit: {
        Selected: ({ id }) => ViewOptionsMessage.Select({ id }),
        RequestedClose: () => ViewOptionsMessage.Close(),
        SearchChanged: () => undefined,
      },
      view: menu => h.span.style({ display: 'contents' }).children(
        Tooltip(h, { key: 'tooltip-WorkspaceBrowser-1',
          props: { label: t('viewOptions.label'), side: 'bottom', delayMs: 500, portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(menu.trigger(h.button
              .attr('type', 'button').class(css.iconButton, css.wide)
              .attr('aria-label', t('viewOptions.label'))
              .on('click', () => ViewOptionsMessage.Toggle())
              .children(IconSlidersTwoOutlineRegular(h, { props: {} })))),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
        MenuPopup(h, menu, {
          icon: (mh, item) => menuIcon(mh, item.id),
        }),
      ),
    })
  },
})

/**
 * Render the browsing region.
 * @param props - composed slot props (shell owner share + store + injected actions).
 * @returns the region element tree.
 */
/** Which half of a row the dragged Session hovers, or nothing when the drag is over another row. */
function dragMarker(
  drag: { readonly over: { readonly id: SessionId; readonly half: RowHalf } | null } | null,
  nodeId: SessionId,
): RowHalf | null {
  return drag?.over?.id === nodeId ? drag.over.half : null
}

/** The shortcut keys a tooltip shows, or nothing when the command has no binding. */
function shortcutKeysProp(shortcut: { readonly keys: readonly string[] } | undefined): { shortcutKeys?: readonly string[] } {
  return shortcut?.keys === undefined ? {} : { shortcutKeys: shortcut.keys }
}

/** `aria-expanded` text for a boolean disclosure state. */
function expandedText(expanded: boolean): 'true' | 'false' {
  return expanded ? 'true' : 'false'
}

/** Which skeleton rows a pending search shows: two before the first result arrives, one after. */
function skeletonIndexes(resultCount: number): readonly number[] {
  return resultCount === 0 ? [0, 1] : [0]
}

/** The remote search state a result message settles into, which is empty when the search failed. */
function remoteSearchResult(message: {
  readonly query: string
  readonly failed: boolean
  readonly items: readonly SessionSearchResultItem[]
  readonly hasMore: boolean
}): { query: string; status: 'error' | 'ready'; items: readonly SessionSearchResultItem[]; hasMore: boolean } {
  if (message.failed) return { query: message.query, status: 'error', items: [], hasMore: false }
  return { query: message.query, status: 'ready', items: message.items, hasMore: message.hasMore }
}

/** The pending order a drag message carries, or nothing while the pointer sits between rows. */
function pendingOrder(order: readonly string[] | null): { readonly order: readonly string[] } | null {
  return order === null ? null : { order }
}

/** Workspace and Session browser for the sidebar, with search and drag ordering. */
export const WorkspaceBrowser = Html.component({
  name: 'WorkspaceBrowser',
  props: componentProps<WorkspaceBrowserProps>(),
  model: componentProps<BrowserModel>(),
  message: Message,
  reads: {
    workspaces: { owner: workspacesRead, select: (_model, props) => props.sources.workspaces },
    sessions: { owner: sessionsRead, select: (_model, props) => props.sources.sessions },
    statuses: { owner: statusesRead, select: (_model, props) => props.sources.sessionStatus },
    panel: { owner: panelRead, select: (_model, props) => props.sources.panelInfo },
    storeState: { owner: storeRead, select: (_model, props) => props.store },
    home: { owner: homeRead, select: (_model, props) => props.sources.hostInfo },
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    shortcutState: { owner: shortcutStateRead, select: (_model, props) => props.sources.workspaceShortcuts },
    flowAvailable: { owner: flowRead, select: (_model, props) => props.sources.directoryFlow },
    actionRequest: { owner: actionRequestRead, select: (_model, props) => props.sources.workspaceActionRequest },
  },
}).make({
  init: (): BrowserModel => ({
    query: '', searchExpanded: false, searchSpacingMotion: false, searchOnExpand: false, focusToken: 0,
    lastSearchRequest: 0,
    remoteSearch: { query: '', status: 'idle', items: [], hasMore: false },
    revealSessionId: undefined,
    watermarks: {}, watermarkMotionKey: 0,
    drag: null, sessionDropCommitted: false,
    workspaceDrag: null, workspaceDropCommitted: false,
    anchorRef: { current: null },
  }),
  update: ($, message) => {
    const model = $.model
    const props = $.props
    const snapshot = $.reads.workspaces
    const list = $.reads.sessions
    const viewState = $.reads.storeState
    switch (message._tag) {
      case 'Query':
        return {
          ...model,
          query: message.value,
          revealSessionId: undefined,
          remoteSearch: { query: '', status: 'idle', items: [], hasMore: false },
        }
      case 'ToggleSearch':
        return {
          ...model,
          searchExpanded: !model.searchExpanded,
          searchSpacingMotion: true,
          focusToken: model.searchExpanded ? model.focusToken : model.focusToken + 1,
          ...model.searchExpanded ? { query: '' } : {},
        }
      case 'ExpandSearch':
        return $.set({ ...model, searchExpanded: true, searchSpacingMotion: props.wide, focusToken: model.focusToken + 1 })
          .run(sideEffect('WorkspaceBrowser.expandSearch', props.closeAddWorkspace))
      case 'ClearSearch':
        return { ...model, query: '', searchExpanded: false, searchSpacingMotion: true }
      case 'SearchRequested': {
        const next: BrowserModel = {
          ...model, lastSearchRequest: $.reads.shortcutState.searchRequest,
          searchExpanded: true, searchSpacingMotion: props.wide,
          ...props.wide ? { focusToken: model.focusToken + 1 } : { searchOnExpand: true, query: '' },
        }
        return $.set(next).run(
          Command.make('WorkspaceBrowser.searchRequested', { args: {} }, () => Effect.as(Effect.sync(() => {
            props.closeAddWorkspace()
            if (!props.wide) props.expandSidebar()
          }), Component.noop)).make({}),
        )
      }
      case 'FocusSearch':
        return { ...model, searchOnExpand: false, focusToken: model.focusToken + 1 }
      case 'SearchDismissed':
        return { ...model, searchExpanded: false, searchSpacingMotion: true }
      case 'RemoteSearch':
        if (sanitizeSearchQuery(model.query).trim() !== message.query) return model
        return {
          ...model,
          remoteSearch: remoteSearchResult(message),
        }
      case 'ToggleGroup': {
        const props2 = props
        if (!message.expanded) {
          const parents = parentFolders(snapshot.items, viewState.groupBy === 'workspace-tree')
          const under = (key: string, root: string): boolean => {
            for (let owner = parents.get(key); owner !== undefined; owner = parents.get(owner)) if (owner === root) return true
            return false
          }
          const kept = Object.fromEntries(Object.entries(model.watermarks).filter(([key]) => !under(key, message.key)))
          if (Object.keys(kept).length !== Object.keys(model.watermarks).length) {
            return $.set({ ...model, watermarks: kept, watermarkMotionKey: model.watermarkMotionKey + 1 })
              .run(sideEffect('WorkspaceBrowser.setGroupExpanded', () => { props2.actions.setGroupExpanded(message.key, false) }))
          }
        }
        return $.set(model).run(sideEffect('WorkspaceBrowser.setGroupExpanded', () => {
          props2.actions.setGroupExpanded(message.key, message.expanded)
        }))
      }
      case 'Overflow': {
        if (!message.visible) {
          const kept = Object.fromEntries(Object.entries(model.watermarks).filter(([key]) => key !== message.key))
          return $.set({ ...model, watermarks: kept, watermarkMotionKey: model.watermarkMotionKey + 1 })
        }
        return {
          ...model,
          watermarks: { ...model.watermarks, [message.key]: Number.POSITIVE_INFINITY },
          watermarkMotionKey: model.watermarkMotionKey + 1,
        }
      }
      case 'Revealed':
        return model.revealSessionId !== undefined && String(model.revealSessionId) === message.sessionId
          ? { ...model, revealSessionId: undefined }
          : model
      case 'SearchOpen': {
        const sessionId = message.sessionId as SessionId
        const next = {
          ...model, revealSessionId: sessionId, query: '', searchExpanded: false, searchSpacingMotion: true,
        }
        if (snapshot.archivedSessionIds.includes(sessionId)) {
          return $.set(next).run(sideEffect('WorkspaceBrowser.notifyArchived', props.notifyArchivedNotOpenable))
        }
        return $.set(next).run(sideEffect('WorkspaceBrowser.openSession', () => { props.open(sessionId) }))
      }
      case 'SessionDragStart':
        return {
          ...model,
          drag: {
            accountKey: message.accountKey, sessionId: message.sessionId as SessionId,
            pinned: message.pinned, over: null, pending: null,
          },
        }
      case 'SessionDragOver':
        return model.drag === null ? model : {
          ...model,
          drag: {
            ...model.drag,
            over: { id: message.overId as SessionId, half: message.half },
            pending: pendingOrder(message.order),
          },
        }
      case 'SessionDrop': {
        if (model.sessionDropCommitted || model.drag === null) return model
        const order = message.order
        const next = { ...model, drag: null, sessionDropCommitted: true }
        const drag = model.drag
        return order === null ? next : $.set(next).run(sideEffect('WorkspaceBrowser.setSessionOrder', () => {
          props.actions.setSessionOrder(drag.accountKey, order, projectBrowser(list, snapshot.items, snapshot,
            viewState).activeOrders)
        }))
      }
      case 'SessionDragEnd': {
        const drag = model.drag
        if (drag === null) return model
        const order = !message.claimed ? drag.pending?.order : undefined
        const next = { ...model, drag: null, sessionDropCommitted: false }
        return order === undefined ? next : $.set(next).run(sideEffect('WorkspaceBrowser.setSessionOrder', () => {
          props.actions.setSessionOrder(drag.accountKey, order, projectBrowser(list, snapshot.items, snapshot, viewState).activeOrders)
        }))
      }
      case 'WorkspaceDragStart':
        return { ...model, workspaceDrag: { workspaceId: message.workspaceId as WorkspaceId, over: null, pending: null } }
      case 'WorkspaceDragOver':
        return model.workspaceDrag === null ? model : {
          ...model,
          workspaceDrag: {
            ...model.workspaceDrag,
            over: { id: message.overId, half: message.half },
            pending: { before: message.before },
          },
        }
      case 'WorkspaceDrop': {
        if (model.workspaceDropCommitted || model.workspaceDrag === null) return model
        const source = model.workspaceDrag.workspaceId
        const before = message.before
        const next = { ...model, workspaceDrag: null, workspaceDropCommitted: true }
        if (before === source) return next
        return $.set(next).run(sideEffect('WorkspaceBrowser.insertWorkspaceBefore', () => {
          props.insertWorkspaceBefore(source, before === null ? undefined : before as WorkspaceId).catch((reason: unknown) => {
            console.warn('workspace reorder rejected:', reason)
          })
        }))
      }
      case 'WorkspaceDragClear':
        return model.workspaceDrag === null ? model : $.set({
          ...model,
          workspaceDrag: { ...model.workspaceDrag, over: null, pending: null },
          workspaceDropCommitted: true,
        })
      case 'WorkspaceDragEnd': {
        const drag = model.workspaceDrag
        if (drag === null) return model
        const before = drag.pending?.before
        const next = { ...model, workspaceDrag: null, workspaceDropCommitted: false }
        if (before === undefined || before === drag.workspaceId) return next
        return $.set(next).run(sideEffect('WorkspaceBrowser.insertWorkspaceBefore', () => {
          props.insertWorkspaceBefore(drag.workspaceId, before === null ? undefined : before as WorkspaceId).catch((reason: unknown) => {
            console.warn('workspace reorder rejected:', reason)
          })
        }))
      }
    }
  },
  subscriptions: ({ model, props }) => {
    const query = sanitizeSearchQuery(model.query).trim()
    const subscriptions: Subscription.Subscription<typeof Message.Type>[] = []
    if (query !== '') {
      subscriptions.push(Subscription.make('workspace-search', query, q => Stream.fromEffect(
        Effect.sleep(`${SEARCH_DEBOUNCE_MS} millis`).pipe(
          Effect.andThen(Effect.match(
            Effect.tryPromise({ try: () => props.searchSessions(q, new AbortController().signal), catch: error => error }),
            {
              onFailure: (): typeof Message.Type => Message.RemoteSearch({ query: q, items: [], hasMore: false, failed: true }),
              onSuccess: result => Message.RemoteSearch({ query: q, items: result.items, hasMore: result.hasMore, failed: false }),
            },
          )),
        ),
      )))
    }
    if (model.searchOnExpand && props.wide) {
      subscriptions.push(Subscription.make(
        'search-on-expand',
        Stream.fromEffect(Effect.sleep(`${EXPAND_SLIDE_MS} millis`).pipe(Effect.as(Message.FocusSearch()))),
      ))
    }
    return subscriptions
  },
  view: (h, model) => {
    const props = h.props
    const snapshot = h.reads.workspaces
    const list = h.reads.sessions
    const statuses = h.reads.statuses
    const viewState = h.reads.storeState
    const panel = h.reads.panel
    const home = h.reads.home
    const shortcuts = h.reads.shortcuts
    const shortcutState = h.reads.shortcutState
    const directoryFlowAvailable = h.reads.flowAvailable
    const workspaceActionRequest = h.reads.actionRequest
    // Ordering remains live while the rail or search replaces the list body.
    const defaultWorkspaceName = props.t('workspace.defaultName')
    const storedWorkspaces = snapshot.items
    const workspaces = storedWorkspaces.map(workspace => ({
      ...workspace,
      title: workspaceDisplayTitle(workspace.title, defaultWorkspaceName),
    }))
    const projection = projectBrowser(list, workspaces, snapshot, viewState)
    const { rowState, orderedWorkspaces, ungroupedSessionIds, flatSessionIds, activeOrders } = projection
    const archivedFilter = rowState.archivedFilter
    const workspaceReady = snapshot.phase === 'ready' && snapshot.state !== 'loading'
    const normalizedQuery = sanitizeSearchQuery(model.query).trim()
    const currentId = panel.activePanelId !== null
      ? undefined
      : Object.values(list.byId).find(session => (session.retainedBy.mainView ?? 0) > 0)?.id
    const revealGroup = model.revealSessionId === undefined || !workspaceReady
      ? undefined
      : owningGroupKey(workspaces, model.revealSessionId)
    const parents = parentFolders(workspaces, viewState.groupBy === 'workspace-tree')
    const currentGroup = currentId === undefined || !workspaceReady
      ? undefined
      : owningGroupKey(workspaces, currentId)
    const remoteItems = model.remoteSearch.query === normalizedQuery ? model.remoteSearch.items : []
    const searched = normalizedQuery === ''
      ? { items: [] as SearchResultNode[], hasMore: false }
      : deriveSearchResults(
        list, workspaces, normalizedQuery, snapshot.archivedSessionIds, archivedFilter, statuses,
        { items: remoteItems, hasMore: model.remoteSearch.hasMore },
        props.searchResultLimit,
        sessionSearchIndex(list, workspaces, snapshot.archivedSessionIds, archivedFilter),
      )
    const searchPending = normalizedQuery !== '' && (model.remoteSearch.status === 'idle' || model.remoteSearch.query !== normalizedQuery)
    const now = Date.now()
    const guardedOpen = (sessionId: SessionId): void => {
      if (snapshot.archivedSessionIds.includes(sessionId)) {
        props.notifyArchivedNotOpenable()
        return
      }
      props.open(sessionId)
    }
    const renderSessionRow = (
      node: SessionNode,
      opts: {
        accountKey: string
        order: readonly SessionId[]
        rows: readonly SessionNode[]
        currentId: SessionId | undefined
        marker: RowHalf | null
        active: boolean
      },
    ) => {
      const dragView = {
        active: opts.active,
        marker: opts.marker,
      }
      const dropHalf = (half: RowHalf): RowHalf => (node.blank ? 'after' : half)
      const order = (half: RowHalf): string[] | null => model.drag === null
        ? null
        : sessionDragOrder(opts.order, opts.rows, model.drag, { id: node.id, half: dropHalf(half) }) ?? null
      return SessionNodeItem(h, {
        key: node.id,
        props: {
          node,
          currentId: opts.currentId,
          now,
          onOpen: guardedOpen,
          onRenameRequest: props.requestSessionRename,
          reveal: node.id === model.revealSessionId,
          drag: dragView,
          home,
          t: props.t,
          renamable: props.keyedSources.sessionAccess(node.id, 'session/rename'),
          reorderable: props.keyedSources.sessionAccess(node.id, 'workspace/insertSessionBefore'),
          menuTarget: props.sources.contextMenuTarget,
          contextMenuPart: props.contextMenuPart,
          renderSlot: props.renderSlot,
          renderFactorySlot: props.renderFactorySlot,
        },
        onEmit: {
          DragStart: () => Message.SessionDragStart({
            accountKey: opts.accountKey, sessionId: node.id, pinned: node.pinned,
          }),
          DragOver: ({ half }) => Message.SessionDragOver({
            overId: node.id, half: node.blank ? 'after' : half, order: order(half),
          }),
          Drop: ({ half }) => Message.SessionDrop({
            overId: node.id, half: node.blank ? 'after' : half, order: order(half),
          }),
          DragEnd: ({ claimed }) => Message.SessionDragEnd({ claimed }),
          Revealed: () => Message.Revealed({ sessionId: node.id }),
        },
      })
    }

    const emptySessions = (rowStateValue: SessionRowState) => {
      const archivedOnly = rowStateValue.archivedFilter === 'only'
      return h.div.class(css.emptyState).attr('data-row-key', 'empty').children(
        archivedOnly ? IconArchiveOutlineRegular(h, { props: { size: 24 } }) : IconQueueOutlineRegular(h, { props: { size: 24 } }),
        h.div.children(archivedOnly ? props.t('empty.noneArchived') : props.t('empty.none')),
        archivedOnly
          ? h.button.attr('type', 'button').class(css.emptyAction)
            .on('click', () => { props.actions.setArchivedFilter('default'); return undefined })
            .children(props.t('empty.viewOthers'))
          : null,
      )
    }

    const renderGroups = () => {
      const expandedGroups = (() => {
        const ancestorKeys = new Set<string | undefined>(parents.values())
        return [...workspaces.map(workspace => workspace.workspaceId), UNGROUPED_KEY]
          .filter(key => viewState.groupExpansion[key] ?? ancestorKeys.has(key))
      })()
      const groups = deriveGroups(list, orderedWorkspaces, rowState, statuses, {
        expandedGroups, ungroupedOrder: ungroupedSessionIds,
      })
      const baselines = new Map(groups.map(group => [group.key, Math.max(SESSION_WATERMARK_BASE, requiredWatermark(
        group.sessions, currentId, group.key === revealGroup ? model.revealSessionId : undefined,
      ))]))
      const foldedKeys = new Set(groups.filter(group => !group.expanded).map(group => group.key))
      const underFoldedAncestor = (key: string): boolean => {
        for (let owner = parents.get(key); owner !== undefined; owner = parents.get(owner)) {
          if (foldedKeys.has(owner)) return true
        }
        return false
      }
      const requiredWatermarks = new Map([...baselines].filter(([key]) => !underFoldedAncestor(key)))
      const watermarks = raiseWatermarks(model.watermarks, requiredWatermarks)
      const childrenByParent = new Map<string | undefined, GroupNode[]>()
      const rendered = new Set(groups.map(group => group.key))
      for (const group of groups) {
        let parent = parents.get(group.key)
        while (parent !== undefined && !rendered.has(parent)) parent = parents.get(parent)
        const siblings = childrenByParent.get(parent)
        if (siblings === undefined) childrenByParent.set(parent, [group])
        else siblings.push(group)
      }
      const rowKeys: string[] = groups.length === 0 ? ['empty'] : []
      const renderGroup = (group: GroupNode, depth: number): View.Content<typeof Message.Type, AtomRegistry.AtomRegistry> => {
        const workspaceId = group.workspaceId
        const childGroups = childrenByParent.get(group.key) ?? []
        const watermark = watermarks[group.key] ?? SESSION_WATERMARK_BASE
        const collapsed = watermarkRows(group.sessions, baselines.get(group.key) ?? SESSION_WATERMARK_BASE)
        const visible = watermarkRows(group.sessions, watermark)
        const sessionsExpanded = visible.hiddenCount === 0
        rowKeys.push(`workspace:${group.key}`)
        const childRows = group.expanded ? childGroups.map(child => renderGroup(child, depth + 1)) : []
        for (const node of visible.rows) rowKeys.push(`session:${node.id}`)
        if (collapsed.hiddenCount > 0) rowKeys.push(`overflow:${group.key}`)
        const overflowLabel = sessionsExpanded
          ? props.t('sessions.collapse')
          : props.t('sessions.expand', { n: visible.hiddenCount })
        const overflowButton = collapsed.hiddenCount > 0
          ? h.button
            .attr('type', 'button').class(css.sessionOverflowButton)
            .attr('data-row-key', `overflow:${group.key}`)
            .attr('aria-expanded', expandedText(sessionsExpanded))
            .on('click', () => Message.Overflow({ key: group.key, visible: !sessionsExpanded }))
            .children(overflowLabel)
          : null
        const compatibleDrag = model.workspaceDrag !== null
          && parents.get(model.workspaceDrag.workspaceId) === parents.get(group.key)
        const accountOrder = workspaceId === undefined
          ? ungroupedSessionIds
          : orderedWorkspaces.find(workspace => workspace.workspaceId === workspaceId)?.sessionIds ?? []
        const anchorBefore = (half: RowHalf): string | null => {
          if (workspaceId === undefined || model.workspaceDrag === null) return null
          const owner = parents.get(workspaceId)
          const siblings = orderedWorkspaces.filter(workspace => parents.get(workspace.workspaceId) === owner)
          const index = siblings.findIndex(workspace => workspace.workspaceId === workspaceId)
          if (index === -1) return null
          const anchor = half === 'before' ? workspaceId : siblings[index + 1]?.workspaceId
          const source = model.workspaceDrag.workspaceId
          if (anchor === source) return null
          const sourceIndex = siblings.findIndex(workspace => workspace.workspaceId === source)
          const anchorIndex = anchor === undefined ? siblings.length : siblings.findIndex(workspace => workspace.workspaceId === anchor)
          if (sourceIndex !== -1 && (anchorIndex === sourceIndex || anchorIndex === sourceIndex + 1)) return null
          return anchor ?? null
        }
        const section = h.div
          .key(group.key)
          .style({ '--dsh-workspace-indent': `${String(depth * 12)}px` })
          .class(
            css.groupSection,
            model.workspaceDrag?.over?.id === group.key && model.workspaceDrag.over.half === 'before' && css.workspaceDropBefore,
            model.workspaceDrag?.over?.id === group.key && model.workspaceDrag.over.half === 'after' && css.workspaceDropAfter,
          )
          .children(
            ProjectRowItem(h, {
              key: `workspace:${group.key}`,
              props: {
                group,
                newShortcut: shortcuts.find(row => row.id === 'session.new'),
                containsCurrentDescendant: (() => {
                  for (let key = currentGroup === undefined
                    ? undefined : parents.get(currentGroup); key !== undefined; key = parents.get(key)) {
                    if (key === group.key) return true
                  }
                  return false
                })(),
                onToggle: () => { props.actions.setGroupExpanded(group.key, !group.expanded) },
                onCreate: (id) => { props.actions.setGroupExpanded(group.key, true); props.startSession(id) },
                drag: workspaceId !== undefined,
                home,
                t: props.t,
                createAllowed: workspaceId === undefined
                  ? NEVER
                  : props.keyedSources.workspaceAccess(workspaceId, 'session/create'),
                reorderAllowed: workspaceId === undefined
                  ? NEVER
                  : props.keyedSources.workspaceAccess(workspaceId, 'workspace/insertBefore'),
                menuTarget: props.sources.contextMenuTarget,
                contextMenuPart: props.contextMenuPart,
                renderFactorySlot: props.renderFactorySlot,
              },
              onEmit: {
                DragStart: () => Message.WorkspaceDragStart({ workspaceId: String(workspaceId) }),
                DragEnd: () => Message.WorkspaceDragEnd(),
              },
            }),
            childRows.length > 0 ? h.div.attr('role', 'group').children(childRows) : null,
            ...visible.rows.map(node => renderSessionRow(node, {
              accountKey: group.key,
              order: accountOrder,
              rows: visible.rows,
              currentId,
              marker: dragMarker(model.drag, node.id),
              active: model.drag !== null && model.drag.accountKey === group.key && model.drag.pinned === node.pinned,
            })),
            overflowButton,
          )
        if (model.workspaceDrag === null || workspaceId === undefined) return section
        return section
          .dropTarget({ accepts: ['text/plain'], dropEffect: 'move' })
          .on('dragover', ({ y, height }) => {
            if (!compatibleDrag) return Message.WorkspaceDragClear()
            const half: RowHalf = y < height / 2 ? 'before' : 'after'
            return Message.WorkspaceDragOver({ overId: group.key, half, before: anchorBefore(half) })
          })
          .on('drop', ({ y, height }) => {
            if (!compatibleDrag) return Message.WorkspaceDragClear()
            const half: RowHalf = y < height / 2 ? 'before' : 'after'
            return Message.WorkspaceDrop({ overId: group.key, half, before: anchorBefore(half) })
          })
      }
      const rootGroups = childrenByParent.get(undefined) ?? []
      const groupRows = rootGroups.map(group => renderGroup(group, 0))
      return WorkspaceCardGroup(h, AnimatedRows(h, {
        className: css.list ?? '',
        role: 'tree',
        label: props.t('section.sessions'),
        rowKeys,
        ready: list.phase === 'ready' && workspaceReady && model.drag === null && model.workspaceDrag === null,
        resetKey: JSON.stringify([`${viewState.groupBy}/${viewState.orderBy}/${archivedFilter}`, model.watermarkMotionKey]) ?? '',
      }, h.div.style({ display: 'contents' }).children(
        groups.length === 0 ? emptySessions(rowState) : null,
        groupRows,
      )))
    }

    const renderFlat = () => {
      const rows = deriveFlat(list, flatSessionIds, rowState, statuses)
      return WorkspaceCardGroup(h, AnimatedRows(h, {
        className: `${css.list} ${css.flatList}`,
        role: 'tree',
        label: props.t('section.sessions'),
        rowKeys: rows.length === 0 ? ['empty'] : rows.map(row => `session:${row.id}`),
        ready: list.phase === 'ready' && workspaceReady && model.drag === null,
        resetKey: `${viewState.groupBy}/${viewState.orderBy}/${archivedFilter}`,
      }, h.div.style({ display: 'contents' }).children(
        rows.length === 0 ? emptySessions(rowState) : null,
        ...rows.map(node => renderSessionRow(node, {
          accountKey: FLAT_SESSION_ORDER_KEY,
          order: flatSessionIds,
          rows,
          currentId,
          marker: model.drag?.over?.id === node.id ? model.drag.over.half : null,
          active: model.drag !== null && model.drag.pinned === node.pinned,
        })),
      )))
    }

    const renderSearch = () => h.div.class(css.treeBody, css.wide).children(
      h.div.class(css.list).children(
        h.div.class(css.searchTree).attr('role', 'tree').attr('aria-label', props.t('search.results.aria')).children(
          ...searched.items.map(result => SearchResultItem(h, {
            key: result.id,
            props: {
              result,
              currentId,
              onUnarchive: (id) => {
                props.unarchiveSession(id).catch((reason: unknown) => { console.warn('session unarchive rejected:', reason) })
              },
              canUnarchive: props.keyedSources.sessionAccess(result.id, 'workspace/unarchiveSession'),
              t: props.t,
            },
          })),
        ),
        searchPending
          ? h.div.attr('role', 'status').attr('aria-label', props.t('search.pending')).children(
            skeletonIndexes(searched.items.length).map(i => h.div.class(css.skeletonRow).key(String(i)).attr('aria-hidden', 'true').children(
              h.span.class(css.skeletonDot),
              h.span.class(css.skeletonBars).children(
                h.span.class(css.skeletonBar),
                h.span.class(css.skeletonBar, css.skeletonBarWide),
              ),
            )),
          )
          : null,
        !searchPending && searched.items.length === 0
          ? h.div.class(css.empty).children(props.t('search.noMatches'))
          : null,
        searched.hasMore
          ? h.div.class(css.searchStatus).children(props.t('search.hasMore', { n: props.searchResultLimit }))
          : null,
      ),
    )

    const searchShortcut = shortcuts.find(row => row.id === 'session.search')
    const addShortcut = shortcuts.find(row => row.id === 'workspace.add')
    const searchInput = h.input
      .class(css.searchInput)
      .attr('type', 'text').attr('placeholder', props.t('search.placeholder'))
      .attr('maxlength', String(SEARCH_QUERY_MAX_CODE_UNITS))
      .attr('tabindex', model.searchExpanded ? '0' : '-1')
      .value(model.query)
      .onMount(FocusSearch({ token: model.focusToken, active: props.wide && model.searchExpanded && !model.searchOnExpand }) as never)
      .on('input', ({ value }) => Message.Query({ value: sanitizeSearchQuery(value) }))
      .on('keydown', ({ key }) => key === 'Escape' ? Message.ClearSearch() : undefined)
    const wsPickerOpen = shortcutState.addRequested
    const flowWorkspaces: Atom.Atom<WorkspaceSnapshot> = props.sources.workspaces
    const flow = (anchor: HTMLElement | null) => WorkspacePickFlow(h, {
      props: {
        t: props.t, open: wsPickerOpen, anchor,
        workspaces: flowWorkspaces, directoryFlow: props.sources.directoryFlow,
        createWorkspace: props.createWorkspace,
        renderFlow: (mh, owner) => props.renderSlot(mh as never, 'sidebar.workspaces.directoryFlow', owner),
        addOnly: true, side: 'right',
        onPick: (workspaceId) => { props.closeAddWorkspace(); props.startSession(workspaceId, { clearPreviousDraft: false }) },
        onClose: () => { props.closeAddWorkspace() },
        onBusyChange: props.setDirectoryBusy,
      },
    })

    // Store-backed maintenance and auto-expansion, driven by render-time facts.
    const expansionRun = () => {
      if (currentId !== undefined && currentGroup !== undefined && !Object.hasOwn(viewState.groupExpansion, currentGroup)) {
        props.actions.setGroupExpanded(currentGroup, true)
      }
      for (let key = revealGroup; key !== undefined; key = parents.get(key)) {
        if (viewState.groupExpansion[key] === false || (key === revealGroup && viewState.groupExpansion[key] !== true)) {
          props.actions.setGroupExpanded(key, true)
        }
      }
    }
    const orderRun = () => {
      if (snapshot.phase === 'ready') {
        props.actions.retainAccountKeys([
          UNGROUPED_KEY, FLAT_SESSION_ORDER_KEY,
          ...workspaces.map(workspace => workspace.workspaceId),
        ])
      }
      if (list.phase !== 'ready' || viewState.orderBy !== 'manual' || projection.activeOrders[FLAT_SESSION_ORDER_KEY]?.[0] === undefined) return
      const currentBlank = Object.values(list.byId).find(session => session.blank && (session.retainedBy.mainView ?? 0) > 0)?.id
      if (currentBlank === undefined) return
      if (!workspaceReady) {
        const changed: Record<string, readonly string[]> = {}
        for (const [key, ids] of Object.entries(activeOrders)) {
          if (key !== FLAT_SESSION_ORDER_KEY && snapshot.phase !== 'ready') continue
          const saved = viewState.sessionOrderByAccount[key] ?? []
          if (ids[0] !== currentBlank || saved[0] === currentBlank) continue
          changed[key] = [currentBlank, ...saved.filter(id => id !== currentBlank)]
        }
        if (Object.keys(changed).length > 0) props.actions.syncSessionOrders(changed)
        return
      }
      const moved = Object.entries(activeOrders).some(([key, ids]) =>
        ids[0] === currentBlank && viewState.sessionOrderByAccount[key]?.[0] !== currentBlank)
      if (moved) props.actions.syncSessionOrders(activeOrders)
    }

    const sectionText = viewState.groupBy === 'flat' ? props.t('section.sessions') : props.t('section.workspaces')
    const sectionLabel = props.wide
      ? h.span.class(css.sectionLabel, css.wide, model.searchExpanded && css.sectionLabelHidden).children(sectionText)
      : null
    const flatOrGroups = viewState.groupBy === 'flat' ? renderFlat() : renderGroups()
    const body = normalizedQuery !== ''
      ? renderSearch()
      : h.div.class(css.treeBody, css.wide).children(flatOrGroups)
    // The rail shows no list; only the wide layout mounts one.
    const listArea = props.wide ? body : null
    const clearSearchButton = model.searchExpanded
      ? h.button
        .attr('type', 'button').class(css.clearButton)
        .attr('aria-label', props.t('search.clear'))
        .on('click', () => Message.ClearSearch())
        .children(IconCloseFillRegular(h, {}))
      : null
    const root = h.div.class(css.root, !props.wide && css.rail).children(
      h.div
        .class(css.sectionHeader, props.wide && model.searchSpacingMotion && css.searchSpacingMotion)
        .attr('data-sidebar-workspace-header', '')
        .children(
          h.span.attr('hidden', '').onMount(SearchRequest({ request: shortcutState.searchRequest }) as never),
          h.span.attr('hidden', '').onMount(Watch({
            key: JSON.stringify([currentId, currentGroup, revealGroup, viewState.groupExpansion]),
            run: expansionRun,
          }) as never),
          h.span.attr('hidden', '').onMount(Watch({
            key: JSON.stringify([
              snapshot.phase, list.phase, viewState.orderBy, viewState.sessionOrderByAccount,
              workspaces.map(workspace => workspace.workspaceId), workspaceReady,
              Object.values(list.byId).find(session => session.blank && (session.retainedBy.mainView ?? 0) > 0)?.id,
            ]),
            run: orderRun,
          }) as never),
          sectionLabel,
          props.wide
            ? h.div.class(css.searchSlot, model.searchExpanded && css.searchSlotExpanded).children(
              h.div
                .class(css.search, model.searchExpanded && css.searchExpanded)
                .onMount(SearchOutside({
                  active: props.wide && model.searchExpanded && !model.searchOnExpand,
                  query: normalizedQuery,
                }) as never)
                .on('click', () => Message.ExpandSearch())
                .children(
                  Tooltip(h, { key: 'tooltip-WorkspaceBrowser-2',
                    props: {
                      label: props.t('search'),
                      ...shortcutKeysProp(searchShortcut),
                      side: 'bottom', delayMs: 500, disabled: model.searchExpanded, portal: true,
                    },
                    view: tip => h.span.style({ display: 'contents' }).children(
                      tip.trigger(h.button
                        .attr('type', 'button').class(css.searchButton)
                        .attr('aria-label', props.t('search.sessions.aria'))
                        .attr('aria-keyshortcuts', searchShortcut?.aria)
                        .attr('aria-expanded', model.searchExpanded ? 'true' : 'false')
                        .on('click', () => Message.SearchRequested())
                        .children(IconSearchOutlineRegular(h, { props: { size: model.searchExpanded ? 11 : 14 } }))),
                      tip.open ? tip.popup(h.span) : null,
                    ),
                  }),
                  searchInput,
                  clearSearchButton,
                ),
            )
            : null,
          h.div.class(css.headerActions, props.wide && model.searchExpanded && css.headerActionsHidden).children(
            props.wide
              ? ViewOptionsMenu(h, {
                props: {
                  groupBy: viewState.groupBy, orderBy: viewState.orderBy, archivedFilter,
                  onGroupPick: props.actions.setGroupBy,
                  onOrderPick: (mode) => { props.actions.setOrderBy(mode, activeOrders) },
                  onArchivedFilterPick: props.actions.setArchivedFilter,
                  t: props.t,
                },
              })
              : null,
            // Adding is the button's one action, so a composition with no
            // picking affordance has nothing to offer here: the region hides the
            // button rather than leaving a dead one in the header.
            directoryFlowAvailable
              ? Tooltip(h, { key: 'tooltip-WorkspaceBrowser-3',
                props: {
                  label: props.t('workspace.add'),
                  ...shortcutKeysProp(addShortcut),
                  side: 'bottom', delayMs: 500, portal: true,
                },
                view: tip => h.span.style({ display: 'contents' }).children(
                  tip.trigger(h.button
                    .attr('type', 'button').class(css.iconButton).attr('data-sidebar-workspace-add', '')
                    .attr('aria-label', props.t('workspace.add'))
                    .attr('aria-keyshortcuts', addShortcut?.aria)
                    .onMount(AnchorCapture({ anchorRef: model.anchorRef }) as never)
                    .on('click', () => { props.requestAddWorkspace(); return undefined })
                    .children(IconProjectAddOutlineRegular(h, { props: { size: props.wide ? 16 : 18 } }))),
                  tip.open ? tip.popup(h.span) : null,
                ),
              })
              : null,
          ),
          flow(props.wide ? model.anchorRef.current : null),
        ),
      // The collapsed rail keeps search as its own 36px control.
      !props.wide
        ? h.div.class(css.search).children(
          Tooltip(h, { key: 'tooltip-WorkspaceBrowser-4',
            props: {
              label: props.t('search'),
              ...shortcutKeysProp(searchShortcut),
              portal: true,
            },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(h.button
                .attr('type', 'button').class(css.searchButton)
                .attr('aria-label', props.t('search.sessions.aria'))
                .attr('aria-keyshortcuts', searchShortcut?.aria)
                .on('click', () => Message.SearchRequested())
                .children(IconSearchOutlineRegular(h, { props: { size: 18 } }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        )
        : null,
      // Always-mounted seat keeps the region's flex slot while the list
      // itself is wide-only.
      h.div
        .class(css.listArea)
        .attr('data-sidebar-list-area', '')
        .onMount(BindScroller({ bind: props.sectionScroller.bindScrollerRef, active: props.wide }) as never)
        .children(listArea),
      workspaceActionRequest !== null
        ? WorkspaceDialogs(h, {
          key: `${workspaceActionRequest.action}/${workspaceActionRequest.workspaceId}`,
          props: {
            request: workspaceActionRequest,
            workspaces,
            renameWorkspace: props.renameWorkspace,
            deleteWorkspace: props.deleteWorkspace,
            settleWorkspaceAction: props.settleWorkspaceAction,
            t: props.t,
          },
        })
        : null,
    )
    return root
  },
})

/** Atom that never allows an action; the ungrouped bucket has no backing Workspace. */
const NEVER = Atom.make(false)

/** Capture the add button as the picker's menu anchor. */
const AnchorCapture = Mount.make('WorkspaceBrowser.anchor', {
  args: { anchorRef: componentProps<{ current: HTMLElement | null }>() },
}, (node: HTMLElement, initial) => Effect.acquireRelease(
  Effect.sync(() => { initial.anchorRef.current = node }),
  () => Effect.sync(() => { if (initial.anchorRef.current === node) initial.anchorRef.current = null }),
).pipe(Effect.andThen(Effect.never), Effect.as(Component.noop)) as never)

/** One side-effect Command without a message result. */
function sideEffect(name: string, run: () => void) {
  return Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})
}
