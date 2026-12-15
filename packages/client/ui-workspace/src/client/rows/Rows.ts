/**
 * Workspace browser tree row components (figma Cell set 14:3080): pure presentational —
 * all data and callbacks arrive via props. Hover swaps (folder->chevron,
 * time->ellipsis, action buttons) are CSS-only, and a session row's clipped
 * title marquees while the row is hovered or its menu is open. Workspace row
 * menus share captured Workspace actions with right-click. Both row types
 * render the shared `contextMenu.button` factory for their menu trigger, and
 * bind their own right-click/keyboard menu gesture through `contextMenuPart`.
 * Session hover buttons use the browser's `renderSlot` for the
 * `sidebar.workspaces.session.row.action` list. Session and Workspace
 * hover cards are suppressed while their menu is open.
 */
import { Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { Atom } from 'effect/reactivity'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { ContextMenuPartFactory, ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { abbreviateHomePath } from '@deepseek-ai/dsh-util-workspace-path'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  HoverCard, HoverCardGroup, HoverMarquee, IconArchiveOutlineRegular, IconNewChatOutlineRegular,
  IconFolderCloseRegular, IconFolderOpenRegular, IconPinFillRegular, IconTriangleRightFillRegular,
  IconUnarchiveOutlineRegular, MarqueeText, StateDot, Tooltip, componentProps, relativeTime,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionDragType } from '../contract/slots.ts'
import type { GroupNode, SearchResultNode, SessionNode } from '../tree.ts'
import css from './Rows.module.css'

/** Drag data type carrying a dragged Session row's id. */
const SESSION_DRAG_TYPE: SessionDragType = 'application/x-dsh-session'

/** The standard locale seat, prop-passed from the browser root. */
type RowTranslate = PropsLocale<'workspace'>['t']

type RowSlotName =
  | 'sidebar.workspaces.session.row.action'
  | 'sidebar.session.row.trailing'
  | 'sidebar.session.row.leading'
  | 'sidebar.session.row.hover'

/**
 * Child-seat renderer threaded from the browser root: the row's action lists,
 * its leading and trailing decorations, and its hover-card section. The leading
 * seat is rendered only while the row's primary state is idle, so a status dot and a
 * leading occupant never share the row; the hover seat only while the row's
 * card is open.
 */
type RowRenderSlots = PropsRenderSlots<RowSlotName>['renderSlot']

const projectCreateRead = atomRead('WorkspaceProjectRow.create', (value: boolean) => value)
const projectReorderRead = atomRead('WorkspaceProjectRow.reorder', (value: boolean) => value)
const sessionRenameRead = atomRead('WorkspaceSessionRow.rename', (value: boolean) => value)
const sessionReorderRead = atomRead('WorkspaceSessionRow.reorder', (value: boolean) => value)
const searchCanUnarchiveRead = atomRead('WorkspaceSearchResult.canUnarchive', (value: boolean) => value)
const menuTargetRead = atomRead('WorkspaceRows.menuTarget', (value: ContextMenuTarget | null) => value)

/** Row display title: blank rows show the localized New Session label. */
function displayTitle(node: SessionNode, t: RowTranslate): string {
  return node.blank ? t('session.new') : (node.title || t('session.untitled'))
}

/** Localized compact relative time ("刚刚"/"5分钟" in zh, "now"/"5min" in en). */
function timeLabel(updatedAt: number, now: number, t: RowTranslate): string {
  const { unit, n } = relativeTime(updatedAt, now)
  return unit === 'now' ? t('time.now') : t(`time.${unit}`, { n })
}

/** Hover-card variant: distances wrap in the ago template; the now bucket stays bare (no "now ago"). */
function hoverTimeLabel(updatedAt: number, now: number, t: RowTranslate): string {
  const { unit, n } = relativeTime(updatedAt, now)
  return unit === 'now' ? t('time.now') : t('time.ago', { t: t(`time.${unit}`, { n }) })
}

/**
 * Absolute creation time through the dictionary's date template (the message
 * clock pattern): `toLocaleString` would follow the browser language, not the
 * app locale, and produce mixed-language text after a switch.
 */
function createdLabel(createdAt: number, t: RowTranslate): string {
  const d = new Date(createdAt)
  const pad2 = (v: number): string => String(v).padStart(2, '0')
  const date = t('date.ymd', { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() })
  return t('hover.created', { time: `${date} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` })
}

/** Hover-card body: workspace title, display directory path, absolute creation time. */
function workspaceHoverContent<Msg>(h: Html.H<Msg>, props: {
  label: string
  cwd: string | undefined
  createdAt: number
  t: RowTranslate
}) {
  return h.div.class(css.hoverContent).children(
    h.div.class(css.hoverTitle).children(props.label),
    h.div.class(css.hoverPath).children(props.cwd ?? ''),
    h.div.class(css.hoverTime).children(createdLabel(props.createdAt, props.t)),
  )
}

/** Half of a row the pointer reports for an insertion marker. */
export type RowHalf = 'before' | 'after'

/** The tree owner's drag facts for one Session row; the row reports its own gestures. */
export interface RowDragProps {
  /** A compatible row drag is in flight. */
  active: boolean
  /** Current marker on this row: insert line above, below, or none. */
  marker: RowHalf | null
}

/** Events one Session row reports to its tree owner. */
export const SessionRowEvents = UiSchema.TaggedEnum({
  DragStart: {},
  DragOver: { half: Schema.Literals(['before', 'after']) },
  Drop: { half: Schema.Literals(['before', 'after']) },
  DragEnd: { claimed: Schema.Boolean },
  Revealed: {},
})

/** Events one Workspace row reports to its tree owner. */
export const WorkspaceRowEvents = UiSchema.TaggedEnum({ DragStart: {}, DragEnd: {} })

/** Owner props of one Workspace header row. */
export interface ProjectRowItemProps {
  group: GroupNode
  newShortcut?: ShortcutCatalogEntry | undefined
  containsCurrentDescendant?: boolean
  onToggle: () => void
  onCreate: (workspaceId: WorkspaceId) => void
  /** Whether the row may be reordered by a drag. */
  drag?: boolean | undefined
  /** Host account home; POSIX home-rooted hover paths display as `~`. */
  home?: string | undefined
  t: RowTranslate
  /** This Workspace may create a Session. */
  createAllowed: Atom.Atom<boolean>
  /** This Workspace may be reordered. */
  reorderAllowed: Atom.Atom<boolean>
  /** The context menu's current target, so the row can suppress its card. */
  menuTarget: Atom.Atom<ContextMenuTarget | null>
  /** Right-click/keyboard menu gesture decorator for the row. */
  contextMenuPart?: ContextMenuPartFactory | undefined
  renderFactorySlot: PropsRenderFactories['renderFactorySlot']
}

/** The header actions one row offers; an absent create offers no New Session button. */
interface ProjectRowActions {
  readonly create?: (() => void) | undefined
  readonly reorder: boolean
}

/** Decorate a row with the Workspace menu gesture when its target exists. */
function workspaceMenuTarget(
  group: GroupNode,
  label: string,
): { kind: 'workspace'; value: { workspaceId: WorkspaceId; path: string; displayTitle: string } } | undefined {
  return group.workspaceId !== undefined && group.cwd !== undefined
    ? { kind: 'workspace', value: { workspaceId: group.workspaceId, path: group.cwd, displayTitle: label } }
    : undefined
}

/** Mount that starts the rename gesture from a title press, mirroring the window-blur disarm. */
const RenameArm = Mount.make('WorkspaceSessionRow.RenameArm', {
  args: { enabled: Schema.Boolean, onRename: componentProps<() => void>() },
}, (node: HTMLElement, initial: { readonly enabled: boolean; readonly onRename: () => void }, changes) =>
  Effect.scoped(Effect.gen(function*() {
    let current = initial
    let armed = false
    const window = node.ownerDocument.defaultView
    if (window === null) throw new Error('workspace row requires a window')
    const disarm = () => { armed = false }
    const down = (event: MouseEvent) => {
      if (!current.enabled || event.detail !== 1) return
      armed = true
      window.addEventListener('blur', disarm, { once: true })
    }
    const dblclick = () => {
      if (!current.enabled || !armed) return
      armed = false
      current.onRename()
    }
    node.addEventListener('mousedown', down)
    node.addEventListener('dblclick', dblclick)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      node.removeEventListener('mousedown', down)
      node.removeEventListener('dblclick', dblclick)
      window.removeEventListener('blur', disarm)
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
    yield* Effect.never
  })) as never)

/** Events the row lifecycle mount reports back to its owning component. */
const RowLifecycleEvents = UiSchema.TaggedEnum({ Revealed: {} })

/**
 * Mount that opens the row on its own unmodified Enter or Space, never on a
 * descendant control's key press, and reports each reveal request.
 */
const RowLifecycle = Mount.makeStream('WorkspaceSessionRow.Lifecycle', {
  args: { onOpen: componentProps<() => void>(), reveal: Schema.Boolean },
}, (node: unknown, initial: { readonly onOpen: () => void; readonly reveal: boolean }, changes) =>
  Stream.callback<typeof RowLifecycleEvents.Type>(queue => Effect.scoped(Effect.gen(function*() {
    const row = node as HTMLElement
    let current = initial
    let handedReveal = initial.reveal
    const reveal = () => {
      row.scrollIntoView({ block: 'nearest' })
      Queue.offerUnsafe(queue, RowLifecycleEvents.Revealed())
    }
    const key = (event: KeyboardEvent) => {
      if (event.target !== row || (event.key !== 'Enter' && event.key !== ' ')) return
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      current.onOpen()
    }
    row.addEventListener('keydown', key)
    yield* Effect.addFinalizer(() => Effect.sync(() => { row.removeEventListener('keydown', key) }))
    if (handedReveal) reveal()
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      current = next
      if (next.reveal && !handedReveal) reveal()
      handedReveal = next.reveal
    }))
  }))))

/**
 * Owns the row lifecycle mount as an element part: the shipped Web
 * composition already gives the row element's own mount to the context-menu
 * trigger, and an element takes one own mount.
 */
const RowLifecycleHost = Html.component({
  name: 'WorkspaceSessionRowLifecycle',
  props: componentProps<{ onOpen: () => void; reveal: boolean }>(),
  model: Schema.Null,
  message: RowLifecycleEvents,
  events: RowLifecycleEvents,
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  parts: p => ({
    row: p.part(builder => builder.onMount(RowLifecycle({
      onOpen: p.props.onOpen,
      reveal: p.props.reveal,
    }))),
  }),
})

/* v8 ignore next 3 -- closed-union backstop; only reached if the status is forged */
function assertNever(value: never): never {
  throw new Error(`unknown pending interaction: ${String(value)}`)
}

interface SessionStatus {
  state: StateDotState
  label: string
  /** Compact text that replaces the Session row's update time. */
  trailingLabel?: string
}

/**
 * Session status presentation; pending interaction is primary and live activity
 * outranks completion reminders.
 */
/** The status line naming how many subagents run for a Session. */
function subagentStatusLabel(count: number, t: RowTranslate): string {
  return t(count === 1 ? 'status.subagentsRunning.one' : 'status.subagentsRunning.other', { n: count })
}

/** The shortcut props a new-session tooltip shows, or nothing when the target has no shortcut. */
function newShortcutProps(shortcut: { readonly keys: readonly string[] } | undefined): { shortcutKeys?: readonly string[] } {
  return shortcut?.keys === undefined ? {} : { shortcutKeys: shortcut.keys }
}

/** A path abbreviated against the home directory, or nothing when the target has no path. */
function homePath(path: string | undefined, home?: string): string | undefined {
  return path === undefined ? undefined : abbreviateHomePath(path, home)
}

function sessionStatuses(
  node: Pick<SessionNode, 'pendingInteraction' | 'running' | 'runningSubagentCount' | 'completed' | 'failed'>,
  t: RowTranslate,
): readonly [SessionStatus, ...SessionStatus[]] {
  const subagents: SessionStatus | undefined = node.runningSubagentCount === 0
    ? undefined
    : { state: 'ongoing', label: subagentStatusLabel(node.runningSubagentCount, t) }
  let pending: SessionStatus | undefined
  switch (node.pendingInteraction) {
    case 'approval':
      pending = {
        state: 'warning',
        label: t('status.waitingApproval'),
        trailingLabel: t('status.compact.approval'),
      }
      break
    case 'plan-review':
      pending = {
        state: 'warning',
        label: t('status.planReview'),
        trailingLabel: t('status.compact.planReview'),
      }
      break
    case 'question':
      pending = {
        state: 'warning',
        label: t('status.waitingAnswer'),
        trailingLabel: t('status.compact.answer'),
      }
      break
    case undefined: break
    /* v8 ignore next -- closed PendingInteractionStatus union */
    default: return assertNever(node.pendingInteraction)
  }
  const completion: SessionStatus = node.failed
    ? { state: 'error', label: t('status.failed') }
    : { state: 'done', label: t('status.unread') }
  const unread: SessionStatus[] = node.completed ? [completion] : []
  if (pending !== undefined) return subagents === undefined ? [pending, ...unread] : [pending, subagents, ...unread]
  if (node.running) {
    const primary: SessionStatus = { state: 'ongoing', label: t('status.running') }
    return subagents === undefined ? [primary, ...unread] : [primary, subagents, ...unread]
  }
  if (subagents !== undefined) return [subagents, ...unread]
  if (node.completed) return [completion]
  return [{ state: 'idle', label: t('status.idle') }]
}

/** Primary status dot plus every status's screen-reader label, shared by the search and session rows. */
function sessionStatusDots<Msg>(h: Html.H<Msg>, statuses: readonly [SessionStatus, ...SessionStatus[]]) {
  return h.span.style({ display: 'contents' }).children(
    StateDot(h, { props: { state: statuses[0].state } }),
    ...statuses.map(status => h.span.class(css.visuallyHidden).key(status.label).children(status.label)),
  )
}

/** Non-interactive pinned-row marker; the enclosing row remains the only action. */
function pinnedIndicator<Msg>(h: Html.H<Msg>, t: RowTranslate) {
  const label = t('row.pinned')
  return h.span.class(css.pinIndicator).attr('role', 'img').attr('aria-label', label).attr('title', label)
    .children(IconPinFillRegular(h, { props: { size: 14 } }))
}

/**
 * Hover-card body: full title, display working directory, relative time, the Session's own scheduled-task
 * section, and every relevant live status. The task section sits above the
 * status lines so they stay the card's trailing status line.
 */
function sessionHoverContent<Msg>(h: Html.H<Msg>, props: {
  node: SessionNode
  cwd: string | undefined
  now: number
  renderSlot: RowRenderSlots
  t: RowTranslate
}) {
  const { node, cwd, now, renderSlot, t } = props
  // Archived rows show live activity but suppress idle and unread reminders.
  const statuses = sessionStatuses(node.archived ? { ...node, completed: false } : node, t)
    .filter(status => !(node.archived && status.state === 'idle'))
  return h.div.class(css.hoverContent).children(
    h.div.class(css.hoverTitle).children(displayTitle(node, t)),
    cwd !== undefined ? h.div.class(css.hoverPath).children(cwd) : null,
    // Same placeholder rule as the row's trailing cell: no timestamp
    // before the first prompt.
    !node.blank ? h.div.class(css.hoverTime).children(hoverTimeLabel(node.updatedAt, now, t)) : null,
    renderSlot(h, 'sidebar.session.row.hover', { sessionId: node.id }),
    ...statuses.map(status => h.div.class(css.hoverStatus).key(status.label).children(
      StateDot(h, { props: { state: status.state } }),
      h.span.children(status.label),
    )),
    node.archived
      ? h.div.class(css.hoverStatus, css.hoverArchived).children(
        IconArchiveOutlineRegular(h, { props: { size: 14 } }),
        h.span.children(t('row.archived')),
      )
      : null,
  )
}

/**
 * Header row for a Workspace group (or the ungrouped bucket): folder + title;
 * hover reveals the chevron and, on a real Workspace, the create button;
 * dwelling on a real Workspace shows its hover card. The ungrouped bucket
 * has neither, because it has no backing Workspace to start a Session in.
 */
export const ProjectRowItem = Html.component({
  name: 'WorkspaceProjectRow',
  props: componentProps<ProjectRowItemProps>(),
  model: Schema.Null,
  message: WorkspaceRowEvents,
  events: WorkspaceRowEvents,
  reads: {
    create: { owner: projectCreateRead, select: (_model, props) => props.createAllowed },
    reorder: { owner: projectReorderRead, select: (_model, props) => props.reorderAllowed },
    menu: { owner: menuTargetRead, select: (_model, props) => props.menuTarget },
  },
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  view: (h) => {
    const row = h.props.group
    const allowed = h.reads
    // The ungrouped bucket has no backing Workspace: it offers neither a
    // create target nor an access question.
    const workspaceId = row.workspaceId
    const backing = workspaceId !== undefined
    const actions: ProjectRowActions = {
      create: backing && allowed.create ? () => { h.props.onCreate(workspaceId) } : undefined,
      reorder: backing && allowed.reorder,
    }
    const drag = actions.reorder ? h.props.drag === true : false
    const create = actions.create
    const label = row.workspaceId === undefined ? h.props.t('group.ungrouped') : row.label
    const active = h.props.containsCurrentDescendant === true || (row.expanded && row.containsCurrent)
    const target = h.reads.menu
    const menuOpen = target !== null && target.kind === 'workspace' && target.value.workspaceId === row.workspaceId
    const menu = workspaceMenuTarget(row, label)
    let ownRow = h.div
      .class(css.projectRow, menuOpen && css.menuOpen)
      .attr('data-row-key', `workspace:${row.key}`)
      .attr('role', 'treeitem')
      .attr('aria-expanded', row.expanded ? 'true' : 'false')
      .on('click', () => { h.props.onToggle(); return undefined })
      .children(
        h.span.class(css.slot, css.folder, active && css.folderActive).children(
          row.expanded ? IconFolderOpenRegular(h, { props: {} }) : IconFolderCloseRegular(h, { props: {} }),
        ),
        h.span.class(css.slot, css.chevron).children(
          IconTriangleRightFillRegular(h, { props: { className: [css.arrow, row.expanded && css.arrowOpen].filter(Boolean).join(' ') } }),
        ),
        h.span.class(css.projectText).children(h.span.class(css.title).children(label)),
        h.span.class(css.rowActions).on('click', () => undefined).children(
          menu === undefined ? null : h.props.renderFactorySlot(h, 'contextMenu.button', {
            target: menu,
            label: h.props.t('actions.workspace.aria', { name: label }),
            className: css.iconButton,
          }),
          create === undefined ? null : Tooltip(h, { key: 'tooltip-Rows-1',
            props: {
              label: h.props.t('actions.newSession'),
              ...newShortcutProps(h.props.newShortcut),
              side: 'bottom', align: 'end', delayMs: 500, portal: true,
            },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(h.button
                .attr('type', 'button').class(css.iconButton)
                .attr('aria-keyshortcuts', h.props.newShortcut?.aria)
                .attr('aria-label', h.props.t('actions.newSession.aria', { name: label }))
                .on('click', () => { create(); return undefined })
                .children(IconNewChatOutlineRegular(h, { props: { size: 14 } }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
      )
    if (menu !== undefined) {
      const part = h.props.contextMenuPart?.(menu)
      if (part !== undefined) ownRow = part(ownRow as never) as typeof ownRow
    }
    if (drag) {
      ownRow = ownRow
        .draggable({ 'text/plain': row.key }, { effectAllowed: 'move' })
        .on('dragstart', () => WorkspaceRowEvents.DragStart())
        .on('dragend', () => WorkspaceRowEvents.DragEnd())
    }
    // The ungrouped bucket has no backing Workspace: no card to show.
    if (row.createdAt === undefined) return ownRow
    return HoverCard(h, {
      props: {
        grouped: true, openDelayMs: 800, disabled: menuOpen,
        copyText: row.cwd ?? '', copyLabel: h.props.t('copy'), copiedLabel: h.props.t('hover.copied'),
      },
      view: (card: Component.Headless.Parts<typeof HoverCard>) => h.span.style({ display: 'contents' }).children(
        card.trigger(ownRow),
        card.open ? card.popup(h.div).children(workspaceHoverContent(h, {
          label: row.label,
          cwd: homePath(row.cwd, h.props.home),
          createdAt: row.createdAt as number,
          t: h.props.t,
        })) : null,
      ),
    })
  },
})

/** Owner props of one Session row. */
export interface SessionNodeItemProps {
  node: SessionNode
  currentId: string | undefined
  now: number
  onOpen: (id: SessionNode['id']) => void
  /** Open the rename dialog from a title double-click (id + current title). */
  onRenameRequest: (id: SessionNode['id'], currentTitle: string) => void
  /** Scroll this row into view after search navigation, then acknowledge it. */
  reveal?: boolean | undefined
  /** Present on reorderable-list rows so every row can remain a drop target. */
  drag?: RowDragProps | undefined
  /** Host account home; POSIX home-rooted hover paths display as `~`. */
  home?: string | undefined
  t: RowTranslate
  /** This Session may be renamed. */
  renamable: Atom.Atom<boolean>
  /** This Session may be reordered. */
  reorderable: Atom.Atom<boolean>
  /** The context menu's current target, so the row can suppress its card. */
  menuTarget: Atom.Atom<ContextMenuTarget | null>
  contextMenuPart?: ContextMenuPartFactory | undefined
  renderSlot: RowRenderSlots
  renderFactorySlot: PropsRenderFactories['renderFactorySlot']
}

/**
 * One top-level 32px session row: leading 16px cell (status dot, or the
 * leading seat while the row's primary state is idle), title, relative time or
 * compact pending label, and the row actions menu. A row that owns a state dot
 * keeps that cell and renders no seat, so an ambient automation mark never
 * appears beside the row's own state dot. An archived row keeps the cell blank:
 * neither marker renders there, and its live status stays on the hover card.
 * The row accepts Tab focus and opens with unmodified Enter or Space; descendant controls
 * handle their own activation without opening the row.
 */
export const SessionNodeItem = Html.component({
  name: 'WorkspaceSessionRow',
  props: componentProps<SessionNodeItemProps>(),
  model: Schema.Null,
  message: SessionRowEvents,
  events: SessionRowEvents,
  reads: {
    renamable: { owner: sessionRenameRead, select: (_model, props) => props.renamable },
    reorderable: { owner: sessionReorderRead, select: (_model, props) => props.reorderable },
    menu: { owner: menuTargetRead, select: (_model, props) => props.menuTarget },
  },
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  view: (h) => {
    const row = h.props.node
    const t = h.props.t
    const title = displayTitle(row, t)
    const selected = row.id === h.props.currentId
    const statuses = sessionStatuses(row, t)
    const primaryStatus = statuses[0]
    const showStatus = primaryStatus.state !== 'idle'
    // Archived rows hold their in-place grayed slot, so manual reorder cannot
    // move them. Pinned rows drag within the pinned block: the browser gates
    // their drop targets to fellow pinned rows.
    const renamable = h.reads.renamable
    const drag = h.props.drag
    const reorderDraggable = drag !== undefined && h.reads.reorderable
    const draggable = !row.blank && !row.archived
    const target = h.reads.menu
    const menuOpen = target !== null && target.kind === 'session' && target.value.sessionId === row.id
    const sameHalf = (y: number, height: number): 'before' | 'after' => {
      const half = y < height / 2 ? 'before' : 'after'
      return row.blank ? 'after' : half
    }
    const menuTarget = row.blank ? undefined : {
      kind: 'session' as const,
      value: { sessionId: row.id, displayTitle: row.title },
    }
    const restingTime = primaryStatus.trailingLabel === undefined
    const pinned = row.pinned && !row.archived ? pinnedIndicator(h, t) : null
    const buildRow = (titleElement: View.Content<never>) => {
      const restingHidden = restingTime ? undefined : 'true'
      const restingSpan = row.blank ? null : h.span.class(css.rowResting).children(
        h.span
          .class(css.time, restingTime && css.timestamp)
          .attr('aria-hidden', restingHidden)
          .children(primaryStatus.trailingLabel ?? timeLabel(row.updatedAt, h.props.now, t)),
        h.props.renderSlot(h, 'sidebar.session.row.trailing', { sessionId: row.id }),
        pinned,
      )
      // The strip's clicks stay in the strip: the trigger and every row.action entry act without
      // also opening the row, so an entry's button needs no propagation handling of its own.
      const menuButton = menuTarget === undefined ? null : h.props.renderFactorySlot(h, 'contextMenu.button', {
        target: menuTarget,
        label: t('actions.session.aria', { name: title }),
        className: css.iconButton,
      })
      const actionsSpan = row.blank ? null : h.span.class(css.rowActions).on('click', () => undefined).children(
        menuButton,
        h.span.class(css.rowQuickActions).children(
          h.props.renderSlot(h, 'sidebar.workspaces.session.row.action', {
            sessionId: row.id, displayTitle: row.title,
          }),
        ),
      )
      const slotContent = showStatus
        ? sessionStatusDots(h, statuses)
        : h.props.renderSlot(h, 'sidebar.session.row.leading', { sessionId: row.id })
      // Archived and blank rows show no leading status or slot.
      const leadingSlot = row.archived || row.blank ? false : slotContent
      const rowBuilder = h.div
        .attr('data-row-key', `session:${row.id}`)
        .class(
          css.sessionRow, selected && css.selected, menuOpen && css.menuOpen,
          row.archived && css.archived,
          drag?.marker === 'before' && css.dropBefore, drag?.marker === 'after' && css.dropAfter,
        )
        .attr('role', 'treeitem')
        .attr('aria-selected', selected ? 'true' : 'false')
        .attr('aria-description', row.archived ? t('toast.archivedNotOpenable') : undefined)
        .attr('tabindex', '0')
        .on('click', () => { h.props.onOpen(row.id); return undefined })
        .children(
          // Pending interaction and own or descendant activity outrank the
          // unread reminder, which returns after activity stops
          // and clears after the visible content is acknowledged. Archived rows keep the slot
          // blank — the grayed row carries the archived look — and their live
          // status stays on the hover card only.
          h.span.class(css.slot).children(leadingSlot),
          titleElement,
          restingSpan,
          actionsSpan,
        )
      let decorated: typeof rowBuilder = rowBuilder
      if (menuTarget !== undefined) {
        const part = h.props.contextMenuPart?.(menuTarget)
        if (part !== undefined) decorated = part(rowBuilder as never) as typeof rowBuilder
      }
      if (draggable) {
        decorated = decorated
          .draggable({
            [SESSION_DRAG_TYPE]: row.id,
            ...(reorderDraggable ? { 'text/plain': row.id } : {}),
          }, { effectAllowed: reorderDraggable ? 'copyMove' : 'copy' })
          .on('dragstart', () => reorderDraggable ? SessionRowEvents.DragStart() : undefined)
          .on('dragend', ({ dropped }) => SessionRowEvents.DragEnd({ claimed: dropped }))
      }
      if (drag !== undefined) {
        decorated = decorated
          .dropTarget({ accepts: [SESSION_DRAG_TYPE], dropEffect: 'move' })
          .on('dragover', ({ y, height }) => drag.active ? SessionRowEvents.DragOver({ half: sameHalf(y, height) }) : undefined)
          .on('drop', ({ y, height }) => drag.active ? SessionRowEvents.Drop({ half: sameHalf(y, height) }) : undefined)
      }
      return decorated
    }
    const withCard = (anchor: View.Content<never>) => HoverCard(h, {
      props: {
        grouped: true, openDelayMs: 800, disabled: menuOpen || drag?.active === true,
        copyText: row.blank || row.title === '' ? undefined : row.title,
        copyLabel: t('copy'), copiedLabel: t('hover.copied'),
      },
      view: (card: Component.Headless.Parts<typeof HoverCard>) => h.span.style({ display: 'contents' }).children(
        card.trigger(anchor as never),
        card.open ? card.popup(h.div).children(sessionHoverContent(h, {
          node: row,
          cwd: homePath(row.cwd, h.props.home),
          now: h.props.now,
          renderSlot: h.props.renderSlot,
          t,
        })) : null,
      ),
    }) as View.Content<never>
    return RowLifecycleHost(h, {
      props: {
        onOpen: () => { h.props.onOpen(row.id) },
        reveal: h.props.reveal === true,
      },
      onEmit: { Revealed: () => SessionRowEvents.Revealed() },
      view: (lifecycle: Component.Headless.Parts<typeof RowLifecycleHost>) => HoverMarquee(h, {
        props: { hold: menuOpen },
        view: (marquee: Component.Headless.Parts<typeof HoverMarquee>) => withCard(marquee.row(lifecycle.row(buildRow(
          marquee.text(MarqueeText(h, { className: css.title }, title)
            .onMount(RenameArm({
              enabled: !row.blank && renamable,
              onRename: () => { h.props.onRenameRequest(row.id, row.title) },
            }) as never) as never),
        ) as never))),
      }),
    })
  },
})

/**
 * Render one Workspace group's rows, sharing the hover-card handoff.
 * @param h - the owning view's HTML helper.
 * @param children - rows rendered inside the group.
 * @returns the grouped content.
 */
export function WorkspaceCardGroup<Msg, R = never>(h: Html.H<Msg>, children: View.Input<Msg, R>): View.Content<Msg, R> {
  return HoverCardGroup(h, {
    props: {},
    view: (group: Component.Headless.Parts<typeof HoverCardGroup>) => group.root(h.div.style({ display: 'contents' }).children(children)),
  })
}

/** Events one flat search result reports to its owner. */
export const SearchResultEvents = UiSchema.TaggedEnum({ Open: { id: Schema.String } })

/** Owner props of one flat search result row. */
export interface SearchResultItemProps {
  result: SearchResultNode
  currentId: string | undefined
  onUnarchive: (id: SearchResultNode['id']) => void
  canUnarchive: Atom.Atom<boolean>
  t: RowTranslate
}

/**
 * One flat search result: title, Workspace context, and optional content
 * excerpt. Search navigation opens the session only; it does not address an
 * event inside the conversation. Archived rows carry a hover unarchive
 * button, because search is where the filter surfaces them for recovery.
 */
export const SearchResultItem = Html.component({
  name: 'WorkspaceSearchResult',
  props: componentProps<SearchResultItemProps>(),
  model: Schema.Null,
  message: SearchResultEvents,
  events: SearchResultEvents,
  reads: {
    canUnarchive: { owner: searchCanUnarchiveRead, select: (_model, props) => props.canUnarchive },
  },
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  view: (h) => {
    const { result, t } = h.props
    const selected = result.id === h.props.currentId
    const statuses = sessionStatuses(result, t)
    const primaryStatus = statuses[0]
    return h.div
      .class(css.searchResultRow, selected && css.selected, result.archived && css.archived)
      .attr('role', 'treeitem')
      .attr('aria-selected', selected ? 'true' : 'false')
      .attr('aria-description', result.archived ? t('toast.archivedNotOpenable') : undefined)
      .on('click', () => SearchResultEvents.Open({ id: result.id }))
      .children(
        h.span.class(css.searchResultHeading).children(
          // Like session rows, the leading slot owns every row marker; on
          // archived rows it stays blank — the grayed row carries the
          // archived look.
          h.span.class(css.slot).children(
            !result.archived && primaryStatus.state !== 'idle' ? sessionStatusDots(h, statuses) : null,
          ),
          h.span.class(css.searchResultTitle).children(result.title || t('session.untitled')),
          result.archived && h.reads.canUnarchive
            ? h.span.class(css.rowActions).children(
              Tooltip(h, { key: 'tooltip-Rows-2',
                props: { label: t('actions.unarchive'), side: 'bottom', align: 'end', delayMs: 500, portal: true },
                view: tip => h.span.style({ display: 'contents' }).children(
                  tip.trigger(h.button
                    .attr('type', 'button').class(css.iconButton)
                    .attr('aria-label', t('menu.unarchiveSession'))
                    .on('click', () => { h.props.onUnarchive(result.id); return undefined })
                    .children(IconUnarchiveOutlineRegular(h, { props: { size: 14 } }))),
                  tip.open ? tip.popup(h.span) : null,
                ),
              }),
            )
            : null,
        ),
        h.span.class(css.searchResultMeta).children(
          h.span.class(css.searchResultWorkspace).children(result.workspace || t('group.ungrouped')),
          result.snippet !== undefined ? h.span.class(css.searchResultSnippet).children(result.snippet) : null,
        ),
      )
  },
})
