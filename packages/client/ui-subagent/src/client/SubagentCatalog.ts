/** Subagent catalog tree shared by the Session panel section and the breadcrumb switcher. */
import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import type {
  SessionListState, SessionProjectionMap, SessionProjectionSnapshot, SessionSummary,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SubagentAddress } from '@deepseek-ai/dsh-subagent/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  componentProps, HoverCard, IconCheckOutlineRegular, IconChevronRightOutlineRegular, IconRefreshOutlineRegular, StateDot, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PanelDetailsProps } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { PropsLocale, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import type {} from '@deepseek-ai/dsh-token-meter/client'
import css from './SubagentCatalog.module.css'

/** One Session's direct subagents with their live activity. */
export type SubagentCatalogSnapshot = Omit<SessionProjectionSnapshot, 'values' | 'state'> & {
  state: 'idle' | 'loading' | 'ready' | 'migration-required' | 'error'
  entries: (SessionProjectionMap['subagentCatalog'][number] & { activity: 'running' | 'inactive' })[]
}

/** One entry of a catalog snapshot. */
type CatalogEntry = SubagentCatalogSnapshot['entries'][number]

/** Catalogs of every Session whose projections the Client holds. */
export type Catalogs = Readonly<Record<SessionId, SubagentCatalogSnapshot>>

/** Business actions supplied by the slot registrations. */
export type SubagentCatalogInjected = {
  openChild: (address: SubagentAddress) => void
  openChildAside: (address: SubagentAddress) => void
  refreshProjection: (parentSessionId: SessionId) => void
  /** Read this catalog and its direct children after explicit activation or retry. */
  prepareCatalog: (parentSessionId: SessionId) => Promise<void>
}

/**
 * List the focusable rows of a catalog tree in display order.
 * @param root - the tree or an element that contains it.
 * @returns the rows that accept focus.
 */
export function treeItems(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="treeitem"]:not([aria-disabled="true"])'))
}

/** Compact token count shared in shape with the conversation stats strip. */
function formatTokens(value: number, t: TranslateNS<typeof NS>): string {
  const scaled = (next: number): string => next >= 100
    ? String(Math.round(next))
    : String(Math.round(next * 10) / 10)
  if (value < 1_000) return String(value)
  if (value < 1_000_000) return t('tokens.thousand', { value: scaled(value / 1_000) })
  return t('tokens.million', { value: scaled(value / 1_000_000) })
}

/** Sum the four disjoint durable provider-usage buckets. */
function tokenTotal(usage: SessionProjectionMap['tokenUsage'] | undefined): number | undefined {
  return usage === undefined
    ? undefined
    : usage.uncachedInputTokens + usage.outputTokens
      + usage.cacheReadTokens + usage.cacheWriteTokens
}

/** Exact whole-second active-turn duration for one catalog row. */
function activityDuration(
  summary: SessionSummary | undefined,
  activity: 'running' | 'inactive',
  now: number,
): number | undefined {
  if (summary === undefined) return undefined
  const timing: SessionProjectionMap['subagentTiming'] | undefined = summary.projectionValues?.subagentTiming
  if (timing === undefined) return undefined
  if (timing.active === undefined) return timing.settledMs
  const end = activity === 'running' ? now : timing.active.through
  return timing.settledMs + Math.max(0, end - timing.active.since)
}

interface DurationParts {
  seconds: number
  minutes: number
  hours: number
  days: number
  totalMinutes: number
  totalHours: number
}

function splitDuration(ms: number): DurationParts {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1_000)
  const totalMinutes = Math.floor(totalSeconds / 60)
  const totalHours = Math.floor(totalMinutes / 60)
  return {
    seconds: totalSeconds % 60,
    minutes: totalMinutes % 60,
    hours: totalHours % 24,
    days: Math.floor(totalHours / 24),
    totalMinutes,
    totalHours,
  }
}

/** Format a duration with decreasing visual precision at larger scales. */
function formatDuration(ms: number, t: TranslateNS<typeof NS>): string {
  const { seconds, minutes, hours, days, totalMinutes, totalHours } = splitDuration(ms)
  if (days >= 365) {
    const years = Math.floor(days / 365)
    const months = Math.floor((days % 365) / 30)
    return months === 0 ? t('duration.years', { years }) : t('duration.yearsMonths', { years, months })
  }
  if (days >= 30) {
    const months = Math.floor(days / 30)
    const remainingDays = days % 30
    return remainingDays === 0
      ? t('duration.months', { months })
      : t('duration.monthsDays', { months, days: remainingDays })
  }
  if (days > 0) {
    return hours === 0
      ? t('duration.days', { days })
      : t('duration.daysHours', { days, hours })
  }
  if (totalHours > 0) {
    return t('duration.hours', {
      hours: totalHours,
      minutes: String(minutes).padStart(2, '0'),
      seconds: String(seconds).padStart(2, '0'),
    })
  }
  if (totalMinutes > 0) {
    return t('duration.minutes', { minutes: totalMinutes, seconds: String(seconds).padStart(2, '0') })
  }
  return t('duration.seconds', { seconds })
}

/** Preserve exact whole seconds for hover and accessible naming. */
function formatExactDuration(ms: number, t: TranslateNS<typeof NS>): string {
  const { seconds, minutes, hours, days } = splitDuration(ms)
  return days === 0
    ? formatDuration(ms, t)
    : t('duration.exactDays', {
      days,
      hours: String(hours).padStart(2, '0'),
      minutes: String(minutes).padStart(2, '0'),
      seconds: String(seconds).padStart(2, '0'),
    })
}

/** Only confirmed child membership exposes a branch disclosure. */
function canExpandCatalog(
  entry: SubagentCatalogSnapshot['entries'][number],
  catalogs: Catalogs,
  summaries: Readonly<Record<SessionId, SessionSummary>>,
): boolean {
  return entry.mode !== 'external' && (catalogs[entry.id]?.entries.length ?? 0) > 0
    && summaries[entry.id]?.formatStatus !== 'migration-required'
    && catalogs[entry.id]?.state !== 'migration-required'
}

/**
 * Name a catalog entry when it has no description.
 * @param entry - catalog entry.
 * @returns the entry's display name.
 */
export function entryName(entry: SubagentCatalogSnapshot['entries'][number]): string {
  return entry.mode === 'continuable' || entry.mode === 'external' ? entry.name ?? entry.id : entry.id
}

/** Only a local child's last closed, normally completed turn receives the completed marker. */
function completedEntry(
  entry: SubagentCatalogSnapshot['entries'][number],
  summary: SessionSummary | undefined,
): boolean {
  return entry.mode !== 'external' && entry.activity === 'inactive'
    && summary?.projectionValues?.subagentTiming?.lastTurnCompleted === true
}

/**
 * Build every held Session's catalog from its projection and live status.
 * @param projections - projection snapshots by Session.
 * @param summaries - Session list rows by id.
 * @param statuses - live Session statuses.
 * @returns catalogs keyed by parent Session.
 */
/** The catalog state to report: an idle or migrated snapshot with a projection has one to show. */
function catalogState(
  state: SubagentCatalogSnapshot['state'],
  hasProjection: boolean,
): SubagentCatalogSnapshot['state'] {
  if (state === 'idle') return hasProjection ? 'ready' : 'idle'
  return state === 'migration-required' && hasProjection ? 'ready' : state
}

/** The mode note a row shows: external children have no mode of their own. */
function modeLabel(
  entry: { readonly mode: CatalogEntry['mode'] },
  external: boolean,
  t: PropsLocale<typeof NS>['t'],
): string {
  if (external) return t('mode.external')
  if (entry.mode === 'unknown') return t('mode.unknown')
  return entry.mode === 'one-shot' ? t('mode.oneShot') : t('mode.continuable')
}

/** The activity note a row shows, or nothing at all for an external child. */
function activityLabel(
  activity: string,
  completed: boolean,
  t: PropsLocale<typeof NS>['t'],
): string | undefined {
  if (activity === 'running') return t('activity.running')
  return completed ? t('activity.completed') : t('activity.inactive')
}

/** The state dot a row draws: a running child is ongoing, a finished one done, the rest idle. */
function dotStateOf(activity: string, completed: boolean): 'ongoing' | 'done' | 'idle' {
  if (activity === 'running') return 'ongoing'
  return completed ? 'done' : 'idle'
}

/**
 * Combine each Session's projected subagent catalog with live Session status.
 * @param projections - projections held by the Client, by Session id.
 * @param summaries - Session list rows by Session id.
 * @param statuses - latest Session status snapshot.
 * @returns the catalog map keyed by parent Session id.
 */
export function deriveCatalogs(
  projections: SessionListState['projectionsBySession'],
  summaries: SessionListState['byId'],
  statuses: SessionStatusSnapshot,
): Catalogs {
  return Object.fromEntries(Object.entries(projections).map(([id, snapshot]) => {
    const projected = snapshot.values.subagentCatalog
    const state = catalogState(snapshot.state, projected !== undefined)
    return [id, {
      state,
      error: snapshot.error,
      entries: (projected ?? []).map(entry => ({
        ...entry,
        activity: (statuses.get(entry.id)?.running ?? summaries[entry.id]?.running) === true
          ? 'running' as const : 'inactive' as const,
      })),
    } satisfies SubagentCatalogSnapshot]
  }))
}

/**
 * The direct subagents of `catalog`'s Session plus progress, as one phrase.
 * @param catalog - catalog whose entries are counted.
 * @param summaries - Session list rows by id.
 * @param t - subagent copy.
 * @returns the progress phrase, or an empty string without entries.
 */
export function progressOf(
  catalog: SubagentCatalogSnapshot,
  summaries: Readonly<Record<SessionId, SessionSummary>>,
  t: TranslateNS<typeof NS>,
): string {
  let completed = 0
  let active = 0
  let inactive = 0
  let external = 0
  for (const entry of catalog.entries) {
    if (entry.mode === 'external') external++
    else if (entry.activity === 'running') active++
    else if (completedEntry(entry, summaries[entry.id])) completed++
    else inactive++
  }
  return [
    ...completed > 0 ? [t('progress.completed', { count: completed })] : [],
    ...active > 0 ? [t('progress.active', { count: active })] : [],
    ...inactive > 0 ? [t('progress.inactive', { count: inactive })] : [],
    ...external > 0 ? [t('progress.external', { count: external })] : [],
  ].join('\u2002·\u2002')
}

/**
 * Bind catalog preparation as a fire-and-forget level read.
 * @param prepareCatalog - the injected catalog action.
 * @returns a callback that prepares one level.
 */
export function levelPreparer(prepareCatalog: SubagentCatalogInjected['prepareCatalog']): (sessionId: SessionId) => void {
  return (sessionId) => {
    void prepareCatalog(sessionId).catch((error: unknown) => {
      console.error('[ui-subagent] catalog discovery failed:', error)
    })
  }
}

/** Props of one subagent tree. */
export interface CatalogTreeProps {
  readonly rootSessionId: SessionId
  readonly currentSessionId?: SessionId | undefined
  readonly catalog: SubagentCatalogSnapshot
  readonly catalogs: Catalogs
  readonly summaries: Readonly<Record<SessionId, SessionSummary>>
  readonly openChild: (address: SubagentAddress) => void
  readonly openChildAside: (address: SubagentAddress) => void
  readonly prepareLevel: (parentSessionId: SessionId) => void
  readonly onOpened: () => void
  readonly focusFirst?: boolean
  readonly panelDetails?: ((details: PanelDetailsProps) => View.Content<never>) | undefined
  readonly t: TranslateNS<typeof NS>
}

type TreeMessage =
  | { readonly _tag: 'ToggleBranch'; readonly id: SessionId }
  | { readonly _tag: 'Tick'; readonly now: number }

interface TreeModel {
  readonly expanded: ReadonlySet<SessionId>
  readonly now: number
}

const FocusFirst = Mount.make('SubagentCatalog.focus', { args: { active: Schema.Boolean } }, (node, initial: { readonly active: boolean }, changes: Stream.Stream<{ readonly active: boolean }>) =>
  Effect.gen(function*() {
    let active = false
    const apply = (args: { readonly active: boolean }): void => {
      if (args.active && !active) treeItems(node as HTMLElement)[0]?.focus()
      active = args.active
    }
    apply(initial)
    yield* Stream.runForEach(changes, args => Effect.sync(() => { apply(args) }))
    return Component.noop
  }))

/** Wire message ids: the schema emits strings; models brand them as SessionId. */
type CatalogMessage =
  | { readonly _tag: 'ToggleBranch'; readonly id: string }
  | { readonly _tag: 'Tick'; readonly now: number }

/**
 * Build one row and its optional nested level.
 * @param h - the tree's HTML helper.
 * @param props - row inputs and the tree's actions.
 * @returns the row node.
 */
function CatalogRow(
  h: Html.H<CatalogMessage>,
  props: {
    readonly parentSessionId: SessionId
    readonly currentSessionId: SessionId | undefined
    readonly entry: SubagentCatalogSnapshot['entries'][number]
    readonly catalog: Catalogs[SessionId]
    readonly catalogs: Catalogs
    readonly summaries: Readonly<Record<SessionId, SessionSummary>>
    readonly expanded: ReadonlySet<SessionId>
    readonly level: number
    readonly now: number
    readonly dense: boolean
    readonly reserveDisclosure: boolean
    readonly t: TranslateNS<typeof NS>
    readonly openChild: CatalogTreeProps['openChild']
    readonly openChildAside: CatalogTreeProps['openChildAside']
    readonly prepareLevel: CatalogTreeProps['prepareLevel']
    readonly onOpened: CatalogTreeProps['onOpened']
    readonly panelDetails: CatalogTreeProps['panelDetails']
    readonly navigate: (key: string) => void
  },
): View.Content<CatalogMessage> {
  const { entry, summaries, catalogs, currentSessionId, expanded, level, now, dense, t } = props
  const external = entry.mode === 'external'
  const childCatalog = catalogs[entry.id]
  const isCurrent = entry.id === currentSessionId
  const requiresOpening = summaries[entry.id]?.formatStatus === 'migration-required'
    || childCatalog?.state === 'migration-required'
  const canExpand = canExpandCatalog(entry, catalogs, summaries)
  const isExpanded = canExpand && expanded.has(entry.id)
  const summary = summaries[entry.id]
  const description = entry.label || summary?.title
  const name = entryName(entry)
  const primaryLabel = description || name
  const secondaryLabel = description ? name : undefined
  const mode = modeLabel(entry, external, t)
  const completed = completedEntry(entry, summary)
  const activity = external ? undefined : activityLabel(entry.activity, completed, t)
  const secondary = [secondaryLabel, mode, activity].filter(value => value !== undefined).join(' · ')
  const totalTokens = tokenTotal(summary?.projectionValues?.tokenUsage)
  const durationMs = activityDuration(summary, entry.activity, now)
  const tokenMetric = totalTokens === undefined ? undefined : t('tokens.total', { value: formatTokens(totalTokens, t) })
  const durationMetric = durationMs === undefined ? undefined : {
    compact: formatDuration(durationMs, t),
    exact: formatExactDuration(durationMs, t),
  }
  const metrics = [tokenMetric, durationMetric?.exact].filter(value => value !== undefined).join(' · ')
  const dotState = dotStateOf(entry.activity, completed)
  const address: SubagentAddress = { parentSessionId: props.parentSessionId, childSessionId: entry.id, mode: entry.mode as SubagentAddress['mode'] }
  const open = (): void => {
    if (external) return
    props.openChild(address)
    props.onOpened()
  }
  // Only opening a branch reads its children; collapsing one reads nothing.
  const toggle = (): TreeMessage => {
    if (!isExpanded) props.prepareLevel(entry.id)
    return { _tag: 'ToggleBranch', id: entry.id }
  }
  const asideSlot = Tooltip(h, {
    key: `${entry.id}:aside`,
    props: { label: t('open.sidebar'), delayMs: 500, side: 'bottom', align: 'end' },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(h.button
        .class(css.sidebarButton)
        .attr('type', 'button')
        .attr('aria-label', t('open.sidebar.aria', { label: primaryLabel }))
        .on('click', () => {
          props.openChildAside(address)
          props.onOpened()
          return undefined
        }, { preventDefault: true })
        .on('keydown', () => undefined))
        .children(IconChevronRightOutlineRegular(h, {})),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
  const currentSlot = h.span.class(css.sidebarSpace, css.currentCheck).attr('aria-hidden', 'true')
    .attr('data-subagent-current', '').children(IconCheckOutlineRegular(h, { props: { size: 16 } }))
  const plainSpaceSlot = h.span.class(css.sidebarSpace)
  const externalSlot = external ? plainSpaceSlot : asideSlot
  const trailingSlot = isCurrent ? currentSlot : externalSlot
  const tokenSlot = tokenMetric === undefined ? undefined : h.span.class(css.metricToken).children(tokenMetric)
  const durationSlot = durationMetric === undefined ? undefined : h.span.class(css.metricDuration).children(durationMetric.compact)
  const compactDuration = durationMetric === undefined ? undefined : h.span.class(css.duration).children(durationMetric.compact)
  const fullMetricsSlot = metrics === '' ? undefined : h.span.class(css.metrics).children(tokenSlot, durationSlot)
  const metricsSlot = dense ? compactDuration : fullMetricsSlot
  const tokenFacts = tokenMetric === undefined ? [] : [{ kind: 'tokens' as const, label: tokenMetric }]
  const durationFacts = durationMetric === undefined ? [] : [{ kind: 'duration' as const, label: durationMetric.exact }]
  const expansionState = isExpanded ? 'true' as const : 'false' as const
  const expandedAttr = canExpand ? expansionState : undefined
  const disclosureButton = h.button
    .class(css.disclosure, isExpanded && css.disclosureOpen)
    .attr('type', 'button')
    .attr('tabindex', '-1')
    .attr('aria-label', t(isExpanded ? 'branch.collapse' : 'branch.expand', { label: primaryLabel }))
    .on('click', () => toggle(), { preventDefault: true })
    .children(IconChevronRightOutlineRegular(h, {}))
  // Leaves show nothing, or a placeholder that keeps dense rows aligned with branches.
  const reservedSpace = props.reserveDisclosure ? h.span.class(css.disclosureSpace) : undefined
  const disclosureSlot = canExpand ? disclosureButton : reservedSpace
  const row = h.div
    .class(css.row)
    .attr('role', 'treeitem')
    .attr('tabindex', external ? '-1' : '0')
    .attr('aria-disabled', external ? 'true' : undefined)
    .attr('aria-level', String(level))
    .attr('aria-current', isCurrent ? 'true' : undefined)
    .attr('aria-label', [primaryLabel, secondary, metrics].filter(value => value !== '').join(' '))
    .attr('aria-expanded', expandedAttr)
    .on('click', () => { open(); return undefined })
    .on('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        open()
      } else if ((event.key === 'ArrowRight' && canExpand && !isExpanded)
        || (event.key === 'ArrowLeft' && isExpanded)) {
        return toggle()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
        props.navigate(event.key)
      }
      return undefined
    }, { preventDefault: true })
    .children(
      disclosureSlot,
      h.div.class(css.clickarea).children(
        h.span.class(css.rowActivitySlot).children(StateDot(h, { key: `${entry.id}:dot`, props: { state: dotState } })),
        h.span.class(css.content).children(
          h.span.class(css.label, isCurrent && css.currentLabel).children(primaryLabel),
          !dense && secondaryLabel !== undefined ? h.span.class(css.secondaryLabel).children(secondaryLabel) : undefined,
        ),
        metricsSlot,
        trailingSlot,
      ),
    )
  const status = [activity, mode].filter(value => value !== undefined).join(' · ')
  const ownerLine = secondaryLabel === undefined ? [] : [t('hover.owner', { name: secondaryLabel })]
  const details = props.panelDetails === undefined ? undefined : props.panelDetails({
    title: primaryLabel,
    lines: ownerLine,
    status: { state: dotState, label: status },
    facts: [...tokenFacts, ...durationFacts],
  })
  const childList = childCatalog === undefined || childCatalog.entries.length === 0
    ? h.div.class(css.notice).children(t('load.idle'))
    : childCatalog.entries.map(child => CatalogRow(h, {
      ...props,
      parentSessionId: entry.id,
      entry: child,
      catalog: childCatalog,
      level: level + 1,
    }))
  const childGroup = childCatalog !== undefined && isExpanded
    ? h.div.attr('role', 'group').class(css.children).children(childList)
    : undefined
  const rowNode = dense && details !== undefined
    ? HoverCard(h, {
      key: entry.id,
      props: { grouped: true },
      view: card => h.span.style({ display: 'contents' }).children(
        card.trigger(row),
        card.open ? card.popup(h.div).children(details) : null,
      ),
    })
    : row
  return h.div.key(entry.id).class(css.node).children(
    rowNode,
    !isExpanded && !external && !requiresOpening && childCatalog?.state === 'error'
      ? h.div.class(css.error).attr('role', 'alert').children(
        h.span.children(t('load.error')),
        h.button
          .class(css.refresh)
          .attr('type', 'button')
          .on('click', () => { props.prepareLevel(entry.id); return undefined })
          .children(IconRefreshOutlineRegular(h, { props: { size: 14 } }), t('retry')),
      )
      : undefined,
    childGroup,
  )
}

/**
 * Render one catalog level's notices and rows.
 * @param h - the tree's HTML helper.
 * @param props - catalog level inputs and actions.
 * @returns the level contents.
 */
function CatalogRows(
  h: Html.H<CatalogMessage>,
  props: CatalogTreeProps & {
    readonly expanded: ReadonlySet<SessionId>
    readonly now: number
    readonly dense: boolean
    /** Move focus among the tree's rows; each row owns the keys because the row's own handler shadows the tree's. */
    readonly navigate: (key: string) => void
  },
): View.Input<CatalogMessage> {
  const { catalog, t } = props
  const running = catalog.entries.some(entry => entry.activity === 'running')
  void running
  const reserveDisclosure = catalog.entries.some(entry => canExpandCatalog(entry, props.catalogs, props.summaries))
  if (catalog.state === 'idle' && catalog.entries.length === 0) {
    return h.div.class(css.notice).children(t('load.idle'))
  }
  if (catalog.state === 'loading' && catalog.entries.length === 0) {
    return h.div.class(css.notice).children(t('loading.label'))
  }
  return [
    catalog.state === 'error'
      ? h.div.class(css.error).children(
        h.span.children(catalog.error?.message ?? t('load.error')),
        h.button
          .class(css.refresh)
          .attr('type', 'button')
          .on('click', () => { props.prepareLevel(props.rootSessionId); return undefined })
          .children(IconRefreshOutlineRegular(h, { props: { size: 14 } }), t('retry')),
      )
      : undefined,
    ...catalog.entries.map(entry => CatalogRow(h, {
      parentSessionId: props.rootSessionId,
      currentSessionId: props.currentSessionId,
      entry,
      catalog,
      catalogs: props.catalogs,
      summaries: props.summaries,
      expanded: props.expanded,
      level: 1,
      now: props.now,
      dense: props.dense,
      reserveDisclosure,
      t,
      openChild: props.openChild,
      openChildAside: props.openChildAside,
      prepareLevel: props.prepareLevel,
      onOpened: props.onOpened,
      panelDetails: props.panelDetails,
      navigate: props.navigate,
    })),
  ]
}

const TreeMessageSchema = UiSchema.TaggedEnum({
  ToggleBranch: { id: Schema.String },
  Tick: { now: Schema.Number },
})

/**
 * Render a subagent tree with expandable branches and roving arrow-key focus.
 * @returns the tree.
 */
export const CatalogTree = Html.component({
  name: 'SubagentCatalogTree',
  props: componentProps<CatalogTreeProps>(),
  model: componentProps<TreeModel>(),
  message: TreeMessageSchema,
}).make({
  init: () => ({ expanded: new Set<SessionId>(), now: Date.now() }),
  update: ($, message) => {
    if (message._tag === 'Tick') return { ...$.model, now: message.now }
    const id = message.id as SessionId
    if (!$.model.expanded.has(id)) return { ...$.model, expanded: new Set([...$.model.expanded, id]) }
    // Collapsing a branch takes its expanded descendants with it.
    const closing = new Set<SessionId>()
    const visit = (parentSessionId: SessionId): void => {
      if (closing.has(parentSessionId) || !$.model.expanded.has(parentSessionId)) return
      closing.add(parentSessionId)
      for (const entry of $.props.catalogs[parentSessionId]?.entries ?? []) visit(entry.id)
    }
    visit(id)
    return { ...$.model, expanded: new Set([...$.model.expanded].filter(expanded => !closing.has(expanded))) }
  },
  view: (h, model) => {
    const props = h.props
    const dense = props.panelDetails !== undefined
    const navigate = (key: string): undefined => {
      const tree = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[role="tree"]')
      const items = tree === null || tree === undefined ? [] : treeItems(tree)
      const index = items.indexOf(document.activeElement as HTMLElement)
      const focusAt = (next: number): void => { items[(next + items.length) % items.length]?.focus() }
      if (items.length === 0) return undefined
      if (key === 'Home') focusAt(0)
      else if (key === 'End') focusAt(items.length - 1)
      else if (key === 'ArrowDown') focusAt(index + 1)
      else if (key === 'ArrowUp') focusAt(index < 0 ? items.length - 1 : index - 1)
      else return undefined
      return undefined
    }
    return h.div
      .children(
        h.div
          .attr('role', 'tree')
          .attr('aria-label', props.t('tree.aria'))
          .children(
            CatalogRows(h, {
              ...props,
              expanded: model.expanded,
              now: model.now,
              dense,
              navigate,
            }),
          ),
      )
      .onMount(FocusFirst({ active: props.focusFirst === true }))
  },
  subscriptions: () => [Subscription.make('subagent-now',
    Stream.tick('1 second').pipe(Stream.map(() => ({ _tag: 'Tick' as const, now: Date.now() }))))],
})
