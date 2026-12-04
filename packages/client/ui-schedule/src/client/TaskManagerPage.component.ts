/** Effect twin of TaskManagerPage: the retained-task management page shell. */
import { Effect, Schema } from 'effect'
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaskManagerKey } from './task-manager-locales.ts'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import { taskNextRunAt, taskSessionId } from './task-record.ts'
import { formatScheduleFrequency, nextRunParts, taskName, zoneLabel } from './schedule-format.ts'
import type { FrequencyZone } from './schedule-format.ts'
import css from './TaskManagerPage.module.css'

/** Catalog record the twin renders: the full retained-task record. */
export type TaskManagerRecordLike = ScheduleCatalogEntry

/** Catalog query state the twin renders. */
export type TaskManagerStatus = 'loading' | 'ready' | 'error'

/** Props face of the twin: plain data the registration wiring composes from the shares. */
export interface TaskManagerPageEffectProps {
  /** Catalog snapshot rows the list renders. */
  readonly records: readonly TaskManagerRecordLike[]
  /** Catalog query state; loading and a failed read render their own states. */
  readonly status: TaskManagerStatus
  /** Localized copy from the `schedule.manager` namespace. */
  readonly t: TranslateNS<'schedule.manager'>
  /** Start a new Session, where a reminder is created by asking the model to schedule it. */
  readonly onNewTask: () => void
  /**
   * Start a new Session with a recommendation's request prefilled.
   * @param prompt - the recommendation's localized request.
   */
  readonly onUseRecommendation: (prompt: string) => void
  /** Reload the catalog after a query failure. */
  readonly onRetry: () => Promise<void>
}

/** Twin-local view state kept in the component model. */
export interface TaskManagerPageEffectModel {
  readonly search: string
  readonly statusFilter: 'all' | ScheduleCatalogEntry['status']
  readonly selectedId: string | null
}

/** Initial model: no search, active filter, no selection. */
export const TaskManagerPageEffectModelInit: TaskManagerPageEffectModel = {
  search: '',
  statusFilter: 'active',
  selectedId: null,
}

/** Messages the view dispatches; side-effecting actions ride the props callbacks. */
export type TaskManagerPageMessage =
  | { readonly _tag: 'SetSearch'; readonly value: string }
  | { readonly _tag: 'SetStatusFilter'; readonly value: TaskManagerPageEffectModel['statusFilter'] }
  | { readonly _tag: 'SelectRecord'; readonly value: string | null }
  | { readonly _tag: 'NewTask' }
  | { readonly _tag: 'Retry' }

export const TaskManagerPageMessageSchema = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('SetSearch'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('SetStatusFilter'), value: Schema.Literals(['active', 'paused', 'ended', 'all']) }),
  Schema.Struct({ _tag: Schema.Literal('SelectRecord'), value: Schema.NullOr(Schema.String) }),
  Schema.Struct({ _tag: Schema.Literal('NewTask') }),
  Schema.Struct({ _tag: Schema.Literal('Retry') }),
])

/** Shared row-builder helper type (ContextBody.component.ts idiom). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- shared row-builder helper type (ContextBody.component.ts idiom)
type TableViewHelper = any

const STATUS_FILTERS = ['active', 'paused', 'ended', 'all'] as const

function emptyTitleKey(filter: TaskManagerPageEffectModel['statusFilter'], hasSearch: boolean): TaskManagerKey {
  if (hasSearch) return 'list.noMatches'
  switch (filter) {
    case 'paused': return 'list.emptyPaused'
    case 'ended': return 'list.emptyInactive'
    case 'active': return 'list.emptyActive'
    case 'all': return 'list.empty'
  }
}

/** Ordering shared with the React page: soonest next run first. */
function orderedRows(
  records: readonly TaskManagerRecordLike[],
  filter: TaskManagerPageEffectModel['statusFilter'],
): TaskManagerRecordLike[] {
  return records
    .filter(record => filter === 'all' || record.status === filter)
    .toSorted((left, right) => Date.parse(taskNextRunAt(left)) - Date.parse(taskNextRunAt(right)))
}
/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})
/** Client search-rule matcher: every term must hit name or copy as substring. */
function matches(record: TaskManagerRecordLike, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(term => term !== '')
  if (terms.length === 0) return true
  const haystack = [
    taskName(record),
    taskSessionId(record) ?? '',
    record.prompt,
  ].join('\n').toLowerCase()
  return terms.every(term => haystack.includes(term))
}

function filterTab(h: TableViewHelper, filter: TaskManagerPageEffectModel['statusFilter'], value: (typeof STATUS_FILTERS)[number], t: TranslateNS<'schedule.manager'>): unknown {
  const active = filter === value
  return h.button
    .key(value)
    .class(active ? `${css.filterTab} ${css.filterTabActive}` : css.filterTab ?? '')
    .attr('type', 'button')
    .attr('aria-pressed', String(active))
    .on('click', () => ({ _tag: 'SetStatusFilter', value }))
    .children(t(value === 'all' ? 'statusFilter.all' : `status.${value}`))
}

function rowView(
  h: TableViewHelper,
  record: TaskManagerRecordLike,
  model: TaskManagerPageEffectModel,
  props: TaskManagerPageEffectProps,
  now: number,
  zone: FrequencyZone,
): unknown {
  const nextRunAt = taskNextRunAt(record)
  const nextRun = nextRunParts(nextRunAt, props.t('time.locale'), now, props.t as never)
  const selected = model.selectedId === record.id
  return h.li
    .key(record.id)
    .children(
      h.button
        .class([
          css.row ?? '',
          selected ? css.selectedRow ?? '' : '',
          record.status !== 'active' ? css.endedRow ?? '' : '',
        ].filter(Boolean).join(' '))
        .attr('type', 'button')
        .attr('aria-label', taskName(record))
        .attr('aria-expanded', String(selected))
        .on('click', () => ({ _tag: 'SelectRecord', value: record.id }))
        .children(
          h.svg
            .class(css.rowGlyph ?? '')
            .attr('width', '16')
            .attr('height', '16')
            .attr('data-icon', 'dsw-icon-clock-outline-regular')
            .attr('aria-hidden', 'true')
            .children(h.use.attr('href', '#dsw-icon-clock-outline-regular')),
          h.span.class(css.rowContent ?? '').children(
            h.span.class(css.rowTitle ?? '').children(taskName(record)),
            h.span.class(css.rowSummary ?? '').children([
              record.status !== 'active'
                ? h.span.class(css.metadata ?? '').children(props.t(`status.${record.status}`))
                : undefined,
              h.span.class(css.metadata ?? '').children(formatScheduleFrequency(record, props.t as never, zone)),
              record.status === 'active'
                ? h.span.class(css.metadata ?? '').children([
                  props.t('list.nextPrefix'),
                  h.time.attr('datetime', nextRunAt).children(nextRun.absolute),
                  ' ',
                  h.span.class(css.nextRunRelative ?? '').children(nextRun.relative),
                ])
                : undefined,
            ]),
          ),
        ),
    )
}

/** Effect twin of the task management page shell. */
export const TaskManagerPageEffect = Html.component({
  name: 'TaskManagerPage',
  model: Schema.Struct({
    search: Schema.String,
    statusFilter: Schema.Literals(['active', 'paused', 'ended', 'all']),
    selectedId: Schema.NullOr(Schema.String),
  }),
  message: TaskManagerPageMessageSchema,
  props: Schema.Unknown,
}).make({
  init: () => TaskManagerPageEffectModelInit,
  update: ($, message: TaskManagerPageMessage) => {
    switch (message._tag) {
      case 'SetSearch': return $.evolve({ search: message.value })
      case 'SetStatusFilter': return $.evolve({ statusFilter: message.value, selectedId: null })
      case 'SelectRecord': return $.evolve({ selectedId: message.value })
      case 'NewTask': return $.run(forwardVoid('TaskManagerPage.NewTask', () => { ($.props as TaskManagerPageEffectProps).onNewTask() }))
      case 'Retry': return $.run(forwardVoid('TaskManagerPage.Retry', () => { void ($.props as TaskManagerPageEffectProps).onRetry() }))
    }
  },
  view: (h, model) => {
    const props = h.props as TaskManagerPageEffectProps
    const t = props.t
    const now = Date.now()
    const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const frequencyZone: FrequencyZone = { system: systemZone, label: zone => zoneLabel(zone, t as never) }
    const rows = orderedRows(props.records, model.statusFilter).filter(record => matches(record, model.search))
    const hasSearch = model.search.trim() !== ''
    const showRecommendations = props.status === 'ready' && rows.length === 0 && !hasSearch
      && (model.statusFilter === 'active' || model.statusFilter === 'all')
    const emptyTitle = emptyTitleKey(model.statusFilter, hasSearch)
    const detailOpen = model.selectedId !== null

    return h.section
      .class([css.page ?? '', detailOpen ? css.hasDetails ?? '' : ''].filter(Boolean).join(' '))
      .attr('aria-label', t('title'))
      .attr('data-testid', 'task-manager-page')
      .on('keydown', (event: { key: string }) => {
        if (event.key !== 'Escape' || model.selectedId === null) return undefined
        return { _tag: 'SelectRecord', value: null }
      })
      .children(
        h.div.class(css.listPane ?? '').children(
          h.div.class(css.pageScroll ?? '').children(
            h.div.class(css.pageContent ?? '').children(
              h.div.class(css.pageHeading ?? '').children(
                h.h1.attr('tabindex', '-1').children(t('title')),
                h.div.class(css.creationActions ?? '').children(
                  h.span
                    .class(css.createGroup ?? '')
                    .attr('role', 'group')
                    .attr('aria-label', t('host.create'))
                    .children(
                      h.button
                        .class(`${css.headerAction ?? ''} ${css.createPrimary ?? ''}`.trim())
                        .attr('type', 'button')
                        .on('click', () => ({ _tag: 'NewTask' }))
                        .children(t('new.action')),
                      h.button
                        .class(css.createMore ?? '')
                        .attr('type', 'button')
                        .attr('aria-label', t('host.createMethod'))
                        .attr('aria-haspopup', 'menu')
                        .attr('aria-expanded', 'false')
                        .children(t('host.manualCreate')),
                    ),
                ),
              ),
              h.div.class(css.filters ?? '').children(
                h.div
                  .class(css.filterTabs ?? '')
                  .attr('role', 'group')
                  .attr('aria-label', t('statusFilter.label'))
                  .children(STATUS_FILTERS.map(value => filterTab(h, model.statusFilter, value, t)) as never),
              ),
              h.div.class(css.searchTools ?? '').children(
                h.div.class(css.searchField ?? '').children(
                  h.input
                    .class('')
                    .attr('type', 'search')
                    .attr('aria-label', t('search.label'))
                    .attr('placeholder', t('search.placeholder'))
                    .value(model.search)
                    .on('input', (event: { value: string }) => ({ _tag: 'SetSearch', value: event.value })),
                  hasSearch
                    ? h.button
                      .class(css.searchClear ?? '')
                      .attr('type', 'button')
                      .attr('aria-label', t('search.clear'))
                      .on('click', () => ({ _tag: 'SetSearch', value: '' }))
                      .children(t('search.clear'))
                    : undefined,
                ),
              ),
              h.div
                .class([css.list ?? '', showRecommendations ? css.listWithRecommendations ?? '' : ''].filter(Boolean).join(' '))
                .children([
                  props.status === 'loading' && rows.length === 0
                    ? h.div.class(css.empty ?? '').attr('role', 'status').attr('aria-label', t('list.loading'))
                    : undefined,
                  props.status === 'error'
                    ? h.div.class(css.empty ?? '').children([
                      h.p.attr('role', 'alert').children(t('list.error')),
                      h.button
                        .class(css.emptyAction ?? '')
                        .attr('type', 'button')
                        .on('click', () => ({ _tag: 'Retry' }))
                        .children(t('list.retry')),
                    ])
                    : undefined,
                  props.status === 'ready' && rows.length === 0
                    ? h.div.class(css.empty ?? '').attr('role', 'status').children([
                      h.h2.children(t(emptyTitle)),
                      h.button
                        .class(css.emptyAction ?? '')
                        .attr('type', 'button')
                        .on('click', () => ({ _tag: 'NewTask' }))
                        .children(t('empty.action')),
                    ])
                    : undefined,
                  h.ul
                    .class(css.listRows ?? '')
                    .attr('aria-label', t('list.label'))
                    .attr('aria-busy', props.status === 'loading' ? 'true' : 'false')
                    .children(rows.map(record => rowView(h, record, model, props, now, frequencyZone)) as never),
                ] as never),
            ),
          ),
        ),
      )
  },
})
