/** Cross-session retained reminders with local search and selection. */
import { Component, Command, Mount, Subscription } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ScheduleId, ScheduleCatalogEntry, ScheduleCreateRequest } from '@deepseek-ai/dsh-schedule/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import {
  Button, IconChevronDownOutlineRegular, IconClockOutlineRegular, IconCloseOutlineRegular,
  IconEditOutlineRegular, IconEllipsisOutlineRegular, IconPlusOutlineRegular, IconSearchOutlineRegular,
  Input, Menu, MenuPopup, Modal, ReferenceIconRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaskManagerKey } from './task-manager-locales.ts'
import type { StoredEditorDraft, TaskCreateOutcome, TaskDetailInjected, TaskDetailTab } from './TaskDetail.ts'
import { TaskDetail, resolveTaskDetail } from './TaskDetail.ts'
import type { createEditorStore } from './editor-store.ts'
import { taskNextRunAt, taskSessionId } from './task-record.ts'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { CatalogSnapshot } from './catalog-source.ts'
import { CatalogFeedback } from './CatalogFeedback.ts'
import { RELATIVE_CLOCK_PERIOD_MS } from './relative-clock.ts'
import { formatScheduleFrequency, nextRunParts, taskName, zoneLabel } from './schedule-format.ts'
import type { FrequencyZone } from './schedule-format.ts'
import { ScheduleEmptyIllustration } from './ScheduleEmptyIllustration.ts'
import { ScheduleRecommendations } from './ScheduleRecommendations.ts'
import css from './TaskManagerPage.module.css'

/** Injected catalog and task actions for the management page. */
export interface TaskManagerInjected extends TaskDetailInjected {
  /** Shared task catalog and the Session/Workspace lists the detail reads. */
  readonly sources: {
    readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>>
    readonly sessions: HostObservable<SessionListState>
    readonly workspaces: HostObservable<WorkspaceSnapshot>
  }
  /**
   * Start a new Session, where a reminder is created by asking the model to
   * schedule it, using the existing new-conversation action.
   */
  readonly onNewTask: () => void
  /**
   * Start a new Session with a recommended task's request prefilled, through
   * the same new-conversation action as `onNewTask`.
   * @param prompt - the recommendation's localized request.
   */
  readonly onUseRecommendation: (prompt: string) => void
  /**
   * Remove every ended Host task, after this page has confirmed the action.
   * @returns resolution after the outcome is reported.
   */
  readonly onClearEnded: () => Promise<void>
  /** Create a task directly through the Host, without a model request. */
  readonly onCreateTask: (request: ScheduleCreateRequest) => Promise<TaskCreateOutcome>
}

/** Root-scoped task catalog props derived from the framework and injected actions. */
export type TaskManagerPageProps = ComposedProps<'main', MainPanelId, never, ReturnType<typeof createEditorStore>, TaskManagerInjected, never, 'schedule.manager'>

type StatusFilter = 'all' | ScheduleCatalogEntry['status']

interface PageDom {
  rows: Map<string, HTMLElement>
  heading: HTMLElement | null
  clearTrigger: HTMLElement | null
  createTrigger: HTMLElement | null
}

interface TaskManagerModel {
  readonly search: string
  readonly statusFilter: StatusFilter
  readonly selectedId: ScheduleId | null
  readonly manualOpen: boolean
  readonly createMenuOpen: boolean
  readonly clearMenuOpen: boolean
  readonly clearConfirm: boolean
  readonly clearing: boolean
  readonly retained: ScheduleCatalogEntry | null
  readonly tab: TaskDetailTab
  readonly confirmId: ScheduleId | null
  readonly now: number
  readonly dom: PageDom
}

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('SetSearch'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('SetFilter'), value: Schema.Literals(['active', 'paused', 'ended', 'all']) }),
  Schema.Struct({ _tag: Schema.Literal('SelectRecord'), id: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('ClearSelection') }),
  Schema.Struct({ _tag: Schema.Literal('CloseDetail') }),
  Schema.Struct({ _tag: Schema.Literal('CreateManual') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleCreateMenu') }),
  Schema.Struct({ _tag: Schema.Literal('CloseCreateMenu') }),
  Schema.Struct({ _tag: Schema.Literal('OpenClearMenu') }),
  Schema.Struct({ _tag: Schema.Literal('CloseClearMenu') }),
  Schema.Struct({ _tag: Schema.Literal('AskClear') }),
  Schema.Struct({ _tag: Schema.Literal('DismissClear') }),
  Schema.Struct({ _tag: Schema.Literal('ConfirmClear') }),
  Schema.Struct({ _tag: Schema.Literal('ClearDone') }),
  Schema.Struct({ _tag: Schema.Literal('SetTab'), tab: Schema.Literals(['rule', 'records']) }),
  Schema.Struct({ _tag: Schema.Literal('SetConfirm'), id: Schema.NullOr(componentProps<ScheduleId>()) }),
  Schema.Struct({ _tag: Schema.Literal('SetRetained'), task: Schema.NullOr(componentProps<ScheduleCatalogEntry>()) }),
  Schema.Struct({ _tag: Schema.Literal('Created'), task: componentProps<ScheduleCatalogEntry>() }),
  Schema.Struct({ _tag: Schema.Literal('Retry') }),
  Schema.Struct({ _tag: Schema.Literal('Now') }),
])

const StoredCatalog = atomRead('TaskManagerPage.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)
const StoredDrafts = atomRead('TaskManagerPage.drafts', (value: { readonly drafts: Record<string, unknown> }) => value.drafts)

const ClearEnded = Command.make(
  'TaskManagerPage.ClearEnded',
  { args: { run: componentProps<() => Promise<void>>() } },
  ({ run }) => Effect.promise(run).pipe(
    Effect.catch(() => Effect.void),
    Effect.map(() => ({ _tag: 'ClearDone' as const })),
  ),
)

const Retry = Command.make(
  'TaskManagerPage.Retry',
  { args: { run: componentProps<() => Promise<void>>() } },
  ({ run }) => Effect.promise(run).pipe(Effect.catch(() => Effect.void), Effect.as(Component.noop)),
)

/** Attach one row's element to the page's focus table. */
const CaptureRow = Mount.make(
  'TaskManagerPage.CaptureRow',
  { args: { id: Schema.String, dom: componentProps<PageDom>() } },
  (element: HTMLElement, initial) => Effect.acquireRelease(
    Effect.sync(() => {
      initial.dom.rows.set(initial.id, element)
      return () => { if (initial.dom.rows.get(initial.id) === element) initial.dom.rows.delete(initial.id) }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

/** Record a single focus target on the page. */
const CaptureElement = Mount.make(
  'TaskManagerPage.CaptureElement',
  { args: { slot: Schema.Literals(['heading', 'clear', 'create']), dom: componentProps<PageDom>() } },
  (element: HTMLElement, initial) => Effect.acquireRelease(
    Effect.sync(() => {
      let key: keyof PageDom
      if (initial.slot === 'heading') key = 'heading'
      else if (initial.slot === 'clear') key = 'clearTrigger'
      else key = 'createTrigger'
      initial.dom[key] = element
      return () => { if (initial.dom[key] === element) initial.dom[key] = null }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

const Call = Command.make(
  'TaskManagerPage.Call',
  { args: { run: componentProps<() => void>() } },
  ({ run }) => Effect.sync(() => { run(); return Component.noop }),
)

const emptyTitleKey = (filter: StatusFilter, hasSearch: boolean): TaskManagerKey => {
  if (hasSearch) return 'list.noMatches'
  switch (filter) {
    case 'paused': return 'list.emptyPaused'
    case 'ended': return 'list.emptyInactive'
    case 'active': return 'list.emptyActive'
    case 'all': return 'list.empty'
  }
}

/**
 * Render retained tasks with manual creation, inline editing, and authoritative deletion.
 */
export const TaskManagerPage = Html.component({
  name: 'TaskManagerPage',
  props: componentProps<TaskManagerPageProps>(),
  model: componentProps<TaskManagerModel>(),
  message: Message,
  reads: {
    catalog: {
      owner: StoredCatalog,
      select: (_model, props) => props.sources.catalog,
    },
    drafts: { owner: StoredDrafts, select: (_model, props) => props.store },
  },
}).make({
  subscriptions: _$ => [
    Subscription.make(
      'task-manager/clock',
      Stream.tick(`${RELATIVE_CLOCK_PERIOD_MS} millis`).pipe(Stream.map(() => ({ _tag: 'Now' as const }))),
    ),
  ],
  init: () => ({
    search: '', statusFilter: 'active', selectedId: null, manualOpen: false,
    createMenuOpen: false, clearMenuOpen: false, clearConfirm: false, clearing: false,
    retained: null, tab: 'rule', confirmId: null, now: Date.now(),
    dom: { rows: new Map(), heading: null, clearTrigger: null, createTrigger: null },
  }),
  update: ($, message) => {
    const props = $.props
    const dom = $.model.dom
    switch (message._tag) {
      case 'SetSearch': return $.evolve({ search: message.value })
      case 'SetFilter': return $.evolve({ statusFilter: message.value, selectedId: null, manualOpen: false })
      case 'SelectRecord': return $.evolve({
        selectedId: message.id as ScheduleId, manualOpen: false, tab: 'rule', confirmId: null, retained: null,
      })
      case 'ClearSelection': return $.evolve({ selectedId: null, manualOpen: false, confirmId: null, retained: null })
      case 'CloseDetail':
        return $.evolve({
          selectedId: null, manualOpen: false, confirmId: null, retained: null, clearConfirm: false,
        }).run(Call.make({ run: () => {
          const row = $.model.selectedId === null ? undefined : dom.rows.get($.model.selectedId)
          if (row?.isConnected === true) row.focus()
          else dom.heading?.focus()
        } }))
      case 'CreateManual': return $.evolve({
        selectedId: null, manualOpen: true, tab: 'rule', createMenuOpen: false, confirmId: null, retained: null,
      })
      case 'ToggleCreateMenu': return $.evolve({ createMenuOpen: !$.model.createMenuOpen })
      case 'CloseCreateMenu': return $.evolve({ createMenuOpen: false })
      case 'OpenClearMenu': return $.evolve({ clearMenuOpen: !$.model.clearMenuOpen })
      case 'CloseClearMenu': return $.evolve({ clearMenuOpen: false })
      case 'AskClear': return $.evolve({ clearMenuOpen: false, clearConfirm: true })
      case 'DismissClear': return $.model.clearing ? $.model : $.evolve({ clearConfirm: false })
      case 'ConfirmClear':
        if ($.model.clearing) return $.model
        return $.evolve({ clearing: true }).run(ClearEnded.make({ run: props.onClearEnded }))
      case 'ClearDone':
        return $.evolve({ clearing: false, clearConfirm: false }).run(Call.make({ run: () => {
          const trigger = dom.clearTrigger
          if (trigger?.isConnected === true) trigger.focus()
          else dom.heading?.focus()
        } }))
      case 'SetTab': return $.evolve({ tab: message.tab })
      case 'SetConfirm': return $.evolve({ confirmId: message.id })
      case 'SetRetained': return $.evolve({ retained: message.task })
      case 'Created': return $.evolve({
        selectedId: message.task.id, manualOpen: false, search: '', statusFilter: 'all',
        tab: 'rule', confirmId: null, retained: null,
      })
      case 'Retry': return $.run(Retry.make({ run: () => props.onRetry() }))
      case 'Now': return $.evolve({ now: Date.now() })
    }
  },
  view: (h, model) => {
    const props = h.props
    const { onCreateTask, ...detailFaces } = props
    const { records, status } = h.reads.catalog
    const drafts = h.reads.drafts
    const stored: StoredEditorDraft | undefined = model.selectedId === null
      ? undefined
      : drafts[`task:${model.selectedId}`] as StoredEditorDraft | undefined
    const detail = resolveTaskDetail(h.reads.catalog, model.selectedId ?? undefined, stored, model.retained)
    const detailId = `${h.id('task-manager')}-detail`
    const frequencyZone: FrequencyZone = {
      system: Intl.DateTimeFormat().resolvedOptions().timeZone,
      label: zone => zoneLabel(zone, props.t),
    }
    const endedCount = records.filter(record => record.status === 'ended').length
    const rowIndex = new TextSearchIndex(
      records.filter(record => model.statusFilter === 'all' || record.status === model.statusFilter)
        .toSorted((left, right) => Date.parse(taskNextRunAt(left)) - Date.parse(taskNextRunAt(right))),
      record => ({ fuzzy: [taskName(record)], substring: [taskSessionId(record) ?? '', record.prompt] }),
    )
    const rows = rowIndex.search(model.search)
    const showRecommendations = status === 'ready' && rows.length === 0 && model.search.trim() === ''
      && (model.statusFilter === 'active' || model.statusFilter === 'all')
    const emptyTitle = emptyTitleKey(model.statusFilter, model.search.trim() !== '')
    const clearLabel = props.t(model.clearing ? 'clear.pending' : 'clear.action')
    const detailPanel = (() => {
      if (model.manualOpen) {
        return TaskDetail(h, {
          key: 'new',
          props: {
            ...detailFaces,
            id: detailId,
            status,
            deleting: h.reads.catalog.deleting,
            tab: model.tab,
            confirmId: model.confirmId,
            closable: true,
            onCreateTask,
          },
          onEmit: {
            Closed: () => ({ _tag: 'CloseDetail' as const }),
            Deleted: () => ({ _tag: 'CloseDetail' as const }),
            Created: ({ task }) => ({ _tag: 'Created' as const, task }),
            TabChanged: ({ tab }) => ({ _tag: 'SetTab' as const, tab }),
            ConfirmRequested: ({ id }) => ({ _tag: 'SetConfirm' as const, id }),
            ConfirmDismissed: () => ({ _tag: 'SetConfirm' as const, id: null }),
            RetainChanged: ({ task }) => ({ _tag: 'SetRetained' as const, task }),
          },
        })
      }
      if (detail.task !== undefined) {
        return TaskDetail(h, {
          key: `task:${detail.task.id}`,
          props: {
            ...detailFaces,
            id: detailId,
            status,
            deleting: h.reads.catalog.deleting,
            tab: model.tab,
            confirmId: model.confirmId,
            closable: true,
            task: detail.task,
            authoritative: detail.record !== undefined,
          },
          onEmit: {
            Closed: () => ({ _tag: 'CloseDetail' as const }),
            Deleted: () => ({ _tag: 'CloseDetail' as const }),
            Created: ({ task }) => ({ _tag: 'Created' as const, task }),
            TabChanged: ({ tab }) => ({ _tag: 'SetTab' as const, tab }),
            ConfirmRequested: ({ id }) => ({ _tag: 'SetConfirm' as const, id }),
            ConfirmDismissed: () => ({ _tag: 'SetConfirm' as const, id: null }),
            RetainChanged: ({ task }) => ({ _tag: 'SetRetained' as const, task }),
          },
        })
      }
      return null
    })()
    return h.div.style({ display: 'contents' }).children(
      h.section
        .class(css.page ?? false)
        .class((detail.task !== undefined || model.manualOpen) && (css.hasDetails ?? false))
        .attr('aria-label', props.t('title'))
        .attr('data-testid', 'task-manager-page')
        .on('keydown', ({ key }) => {
          if (key !== 'Escape' || model.confirmId !== null || model.clearConfirm) return undefined
          if (model.selectedId === null && !model.manualOpen) return undefined
          return { _tag: 'CloseDetail' }
        }, { preventDefault: true })
        .children(
          h.div.class(css.listPane ?? false).children(
            h.div.class(css.pageScroll ?? false).children(
              h.div.class(css.pageContent ?? false).children(
                h.div.class(css.pageHeading ?? false).children(
                  h.h1.attr('tabindex', '-1').onMount(CaptureElement({ slot: 'heading', dom: model.dom }))
                    .children(props.t('title')),
                  h.div.class(css.creationActions ?? false).children(
                    h.span.class(css.createGroup ?? false).attr('role', 'group').attr('aria-label', props.t('host.create')).children(
                      Button(h, { variant: 'primary', size: 'sm', className: `${css.headerAction ?? ''} ${css.createPrimary ?? ''}` })
                        .on('click', () => { props.onNewTask() })
                        .children(IconPlusOutlineRegular(h, { props: { size: 13 } }), props.t('new.action')),
                      Menu(h, {
                        props: {
                          open: model.createMenuOpen, align: 'end', portal: true, autoFocus: true,
                          listClassName: css.createMenu,
                          items: [
                            { id: 'chat', label: props.t('host.chatCreate') },
                            { id: 'manual', label: props.t('host.manualCreate') },
                          ],
                        },
                        onEmit: {
                          RequestedClose: () => ({ _tag: 'CloseCreateMenu' }),
                          Selected: ({ id }) => id === 'manual' ? { _tag: 'CreateManual' } : { _tag: 'CloseCreateMenu' },
                          SearchChanged: () => undefined,
                        },
                        view: menu => h.span.style({ display: 'contents' }).children(
                          menu.trigger(
                            Button(h, { variant: 'primary', size: 'sm', className: css.createMore })
                              .attr('aria-label', props.t('host.createMethod'))
                              .attr('aria-haspopup', 'menu')
                              .attr('aria-expanded', model.createMenuOpen ? 'true' : 'false')
                              .on('click', { _tag: 'ToggleCreateMenu' })
                              .onMount(CaptureElement({ slot: 'create', dom: model.dom }))
                              .children(IconChevronDownOutlineRegular(h, { props: { size: 12 } })),
                          ),
                          MenuPopup(h, menu, {
                            icon: (h, item) => item.id === 'chat'
                              ? ReferenceIconRegular(h, { props: { kind: 'session', size: 14 } })
                              : IconEditOutlineRegular(h, { props: { size: 14 } }),
                          }),
                        ),
                      }),
                    ),
                  ),
                ),
                h.div.class(css.filters ?? false).children(
                  h.div.class(css.filterTabs ?? false).attr('role', 'group').attr('aria-label', props.t('statusFilter.label')).children(
                    (['active', 'paused', 'ended', 'all'] as const).map(value => h.button
                      .key(value)
                      .attr('type', 'button')
                      .class(css.filterTab ?? false)
                      .class(model.statusFilter === value && (css.filterTabActive ?? false))
                      .attr('aria-pressed', model.statusFilter === value ? 'true' : 'false')
                      .on('click', () => ({ _tag: 'SetFilter', value }))
                      .children(props.t(value === 'all' ? 'statusFilter.all' : `status.${value}`))),
                  ),
                ),
                h.div.class(css.searchTools ?? false).children(
                  h.div.class(css.searchField ?? false).children(
                    Input(h, {}, IconSearchOutlineRegular(h, {}))
                      .attr('type', 'search')
                      .attr('aria-label', props.t('search.label'))
                      .attr('placeholder', props.t('search.placeholder'))
                      .value(model.search)
                      .on('input', ({ value }) => ({ _tag: 'SetSearch', value })),
                    model.search !== ''
                      ? Button(h, { size: 'sm', className: css.searchClear })
                        .attr('aria-label', props.t('search.clear'))
                        .on('click', () => ({ _tag: 'SetSearch', value: '' }))
                        .children(IconCloseOutlineRegular(h, {}))
                      : null,
                  ),
                  model.statusFilter !== 'active' && endedCount > 0
                    ? Menu(h, {
                      props: {
                        open: model.clearMenuOpen, align: 'end', portal: true,
                        items: [{
                          id: 'clear-inactive',
                          label: clearLabel,
                          danger: true,
                          disabled: model.clearing || status !== 'ready',
                        }],
                      },
                      onEmit: {
                        RequestedClose: () => ({ _tag: 'CloseClearMenu' }),
                        Selected: ({ id }) => id === 'clear-inactive' ? { _tag: 'AskClear' } : { _tag: 'CloseClearMenu' },
                        SearchChanged: () => undefined,
                      },
                      view: menu => h.span.style({ display: 'contents' }).children(
                        menu.trigger(
                          h.span.children(Tooltip(h, {
                            props: { label: props.t('list.more'), side: 'bottom', portal: true, disabled: model.clearMenuOpen },
                            view: tip => h.span.style({ display: 'contents' }).children(
                              tip.trigger(
                                Button(h, { variant: 'outline', className: css.catalogMore })
                                  .attr('aria-label', props.t('list.more'))
                                  .attr('aria-haspopup', 'menu')
                                  .attr('aria-expanded', model.clearMenuOpen ? 'true' : 'false')
                                  .attr('aria-busy', model.clearing ? 'true' : 'false')
                                  .on('click', { _tag: 'OpenClearMenu' })
                                  .onMount(CaptureElement({ slot: 'clear', dom: model.dom }))
                                  .children(IconEllipsisOutlineRegular(h, {})),
                              ),
                              tip.open ? tip.popup(h.span) : null,
                            ),
                          })),
                        ),
                        MenuPopup(h, menu),
                      ),
                    })
                    : null,
                ),
                h.div.class(css.list ?? false).class(showRecommendations && (css.listWithRecommendations ?? false)).children(
                  detail.task === undefined && ! model.manualOpen
                    ? CatalogFeedback(h, { status, populated: rows.length > 0, onRetry: () => props.onRetry(), t: props.t })
                    : null,
                  status === 'ready' && rows.length === 0
                    ? h.div.class(css.empty ?? false).attr('role', 'status').children(
                      ScheduleEmptyIllustration(h, { className: css.emptyIllustration }),
                      h.h2.children(props.t(emptyTitle)),
                      Button(h, { variant: 'outline', className: css.emptyAction })
                        .on('click', { _tag: 'CreateManual' })
                        .children(props.t('empty.action')),
                    )
                    : null,
                  showRecommendations
                    ? ScheduleRecommendations(h, { props: { t: props.t, onUse: props.onUseRecommendation } })
                    : null,
                  h.ul.class(css.listRows ?? false)
                    .attr('aria-label', props.t('list.label'))
                    .attr('aria-busy', status === 'loading' ? 'true' : 'false')
                    .children(rows.map((record) => {
                      // One pair per row: the same absolute stamp and distance reach
                      // both halves, from one formatting call.
                      const nextRunAt = taskNextRunAt(record)
                      const nextRun = nextRunParts(nextRunAt, props.t('time.locale'), model.now, props.t)
                      return h.li.key(record.id).children(
                        Button(h, { className: `${css.row ?? ''} ${model.selectedId === record.id ? css.selectedRow ?? '' : ''} ${record.status !== 'active' ? css.endedRow ?? '' : ''}` })
                          .attr('aria-label', taskName(record))
                          .attr('aria-describedby', `${detailId}-metadata-${record.id}`)
                          .attr('aria-expanded', model.selectedId === record.id ? 'true' : 'false')
                          .attr('aria-controls', model.selectedId === record.id ? detailId : undefined)
                          .on('click', () => ({ _tag: 'SelectRecord', id: record.id }))
                          .onMount(CaptureRow({ id: record.id, dom: model.dom }))
                          .children(
                            IconClockOutlineRegular(h, { key: record.id, props: { className: css.rowGlyph } }),
                            h.span.class(css.rowContent ?? false).children(
                              h.span.class(css.rowTitle ?? false).children(taskName(record)),
                              h.span.id(`${detailId}-metadata-${record.id}`).class(css.rowSummary ?? false).children(
                                record.status !== 'active'
                                  ? h.span.class(css.metadata ?? false).children(props.t(`status.${record.status}`))
                                  : null,
                                h.span.class(css.metadata ?? false)
                                  .children(formatScheduleFrequency(record, props.t, frequencyZone)),
                                record.status === 'active'
                                  ? h.span.class(css.metadata ?? false).children(
                                    props.t('list.nextPrefix'),
                                    h.time.attr('datetime', nextRunAt).children(nextRun.absolute),
                                    ' ',
                                    h.span.class(css.nextRunRelative ?? false).children(nextRun.relative),
                                  )
                                  : null,
                              ),
                            ),
                          ),
                      )
                    })),
                ),
              ),
            ),
          ),
          detailPanel,
          Modal(h, ({
            props: {
              open: model.clearConfirm,
              title: props.t('clear.title', { count: endedCount }),
              description: props.t('clear.description'),
              closeLabel: props.t('clear.close'),
              className: css.confirmDialog,
              contentClassName: css.confirmContent,
            },
            onEmit: { RequestedClose: () => ({ _tag: 'DismissClear' }) },
            slots: {
              footer: h.div.class(css.confirmActions ?? false).children(
                Button(h, { variant: 'outline' })
                  .prop('disabled', model.clearing)
                  .on('click', () => ({ _tag: 'DismissClear' }))
                  .children(props.t('delete.cancel')),
                Button(h, { variant: 'outline', className: css.deleteButton })
                  .attr('aria-disabled', model.clearing ? 'true' : undefined)
                  .on('click', () => ({ _tag: 'ConfirmClear' }))
                  .children(props.t(model.clearing ? 'clear.pending' : 'clear.confirm')),
              ),
            },
          } as never)),
        ),
    )
  },
})
