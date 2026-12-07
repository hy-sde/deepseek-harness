/** One task's rule, saved deliveries, edits, runs, and linked Session. */
import { Component, Command, Mount, Subscription, UiAtom, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { Effect, Schema, Stream } from 'effect'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import type { SessionSummary, SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ScheduleCatalogEntry, ScheduleCreateRequest, ScheduleEditRequest, ScheduleId, SchedulePatch } from '@deepseek-ai/dsh-schedule/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  Button, IconChevronRightOutlineRegular, IconCloseOutlineRegular, IconEllipsisOutlineRegular,
  IconPauseOutlineRegular, IconPlayOutlineRegular, Menu, MenuPopup, Modal, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { CatalogFeedback } from './CatalogFeedback.ts'
import { DeliveryHistory, type DeliveryHistoryInjected } from './DeliveryHistory.ts'
import type { CatalogDeleteOutcome, CatalogSnapshot } from './catalog-source.ts'
import {
  TaskEditorFields, draftTarget, newTaskDraft, projectChoices, reapplyTaskDraft, taskDraft, taskDraftIssue,
  taskDraftPatch,
} from './TaskEditorFields.ts'
import type { TaskEditorDraft } from './TaskEditorFields.ts'
import type { TaskEditorStoreProps } from './editor-store.ts'
import { timingFromDraft } from './editor-timing.ts'
import { formatAvailableAt, nextRunParts, recordTimeZone } from './schedule-format.ts'
import { sessionLinkState } from './session-link.ts'
import { taskNextRunAt, taskSessionId } from './task-record.ts'
import { NewSessionLimit } from './NewSessionLimit.ts'
import { RELATIVE_CLOCK_PERIOD_MS } from './relative-clock.ts'
import css from './TaskManagerPage.module.css'

/** Localized reason the Host refused an edit, or reason the wiring could not confirm it. */
export type HostEditFailure = 'host.saveError' | 'host.conflict' | 'host.notFuture' | 'host.invalidRule' | 'detail.missing'

/** Localized reason the Host refused a run, or reason the wiring could not confirm it. */
export type HostRunFailure = 'host.runError' | 'host.executionPending' | 'detail.missing'

/** Creation keeps a failed draft and never creates or activates its destination Session. */
export type TaskCreateOutcome = { readonly created: ScheduleCatalogEntry }
  | { readonly failed: 'host.createError' | 'host.notFuture' | 'host.invalidRule' }

/** Target-based mutations supplied by the owning plugin's Remote wiring. */
export interface HostTaskActions {
  /**
   * Apply one edit and refresh the catalog after the Host answers.
   * @param request - task, change, and the `updatedAt` value that the change started from.
   * @returns `saved`, or the localized reason the edit did not take effect.
   */
  readonly edit: (request: ScheduleEditRequest) => Promise<'saved' | { readonly failed: HostEditFailure }>
  /**
   * Queue one run now and refresh the catalog after the Host answers.
   * @param id - task to run.
   * @returns `queued`, or the localized reason the run did not start.
   */
  readonly run: (id: ScheduleId) => Promise<'queued' | { readonly failed: HostRunFailure }>
  /** Read the configured minimum new-conversation interval; undefined means the read failed. */
  readonly loadNewSessionInterval: () => Promise<number | undefined>
}

/** The two views of one task's detail: its rule, or its saved delivery records. */
export type TaskDetailTab = 'rule' | 'records'

/** Deletion, Host edit and run, saved-history, and linked-Session actions one task's detail calls. */
export interface TaskDetailInjected extends DeliveryHistoryInjected {
  /** Host-owned edit, run, and new-Session interval actions. */
  readonly hostActions: HostTaskActions
  /**
   * Delete one task.
   * @param id - Task shown in this detail.
   * @returns The deletion's outcome after the Remote acknowledgement and
   * authoritative refresh; the wiring reports it as the app-wide toast.
   */
  readonly onDelete: (id: ScheduleId) => Promise<CatalogDeleteOutcome>
  /**
   * Reload the catalog after a query failure or an acknowledged edit,
   * and from a surface that needs a read newer than its own record.
   * @param since - request ordinal the caller last observed, 0 to share any read in flight.
   * @returns Resolution after publishing the read result; failures remain in catalog state.
   */
  readonly onRetry: (since?: number) => Promise<void>
  /**
   * Open an available, unarchived linked conversation after rechecking current metadata.
   * @param id - Session linked to the shown task.
   */
  readonly onOpenSession: (id: SessionId) => void
}

/** Data sources the detail, its page, and its tab share. */
export interface TaskDetailSources {
  readonly sources: {
    readonly sessions: Atom.Atom<SessionListState>
    readonly workspaces: Atom.Atom<WorkspaceSnapshot>
  }
}

/** One task's detail, as the Tasks page and the task tab both compose it. */
export type TaskDetailProps = TaskDetailInjected
  & TaskDetailSources
  & TaskEditorStoreProps
  & PropsLocale<'schedule.manager'>
  & {
    /** Element id shared by the detail panels and any control that points at them. */
    readonly id: string
    /** Catalog query state; loading disables saved-task actions. */
    readonly status: 'loading' | 'ready' | 'error'
    /** Tasks with a deletion in flight. */
    readonly deleting: readonly ScheduleId[]
    /** Active detail view; the owner resets it to Rules when it selects another task. */
    readonly tab: TaskDetailTab
    /** Task whose deletion confirmation the owner asked for, or null when none is open. */
    readonly confirmId: ScheduleId | null
    /** Whether this detail can be closed (a list to return to). */
    readonly closable?: boolean | undefined
  }
  & ({
    readonly task: ScheduleCatalogEntry
    readonly authoritative: boolean
    readonly onCreateTask?: never
  } | {
    readonly task?: undefined
    readonly authoritative?: never
    readonly onCreateTask: (request: ScheduleCreateRequest) => Promise<TaskCreateOutcome>
  })

/** Catalog row and shown task one selection resolves to. */
export interface TaskDetailResolution {
  /** Catalog row the shown id resolves to, or undefined when the read has no such row. */
  readonly record: ScheduleCatalogEntry | undefined
  /** Task to show: the catalog row, an unsaved draft's baseline, or a confirmed deletion's retained row. */
  readonly task: ScheduleCatalogEntry | undefined
}

/** One entry's stored draft record, as the editor store keeps it. */
export interface StoredEditorDraft {
  readonly draft: TaskEditorDraft
  readonly base: ScheduleCatalogEntry | undefined
  readonly initial?: TaskEditorDraft | undefined
  readonly pending?: boolean | undefined
  readonly failure?: HostEditFailure | Extract<TaskCreateOutcome, { failed: string }>['failed'] | undefined
}

/**
 * Resolve the task one selected id shows from the catalog, an unsaved draft's
 * baseline, or a confirmed deletion's retained row.
 * @param catalog - owner's authoritative catalog snapshot.
 * @param taskId - task the owner selected, or undefined when it selected none.
 * @param stored - entry store's saved draft record for that task, when any.
 * @param retained - row retained while a confirmed deletion settles.
 * @returns the catalog row and the task to show.
 */
export function resolveTaskDetail(
  catalog: CatalogSnapshot<ScheduleCatalogEntry>,
  taskId: ScheduleId | undefined,
  stored: StoredEditorDraft | undefined,
  retained: ScheduleCatalogEntry | null,
): TaskDetailResolution {
  const record = taskId === undefined ? undefined : catalog.records.find(item => item.id === taskId)
  const edited = record === undefined && stored?.base !== undefined
    && Object.keys(taskDraftPatch(stored.draft, stored.base)).length > 0
    ? stored.base : undefined
  const task = record ?? edited ?? (retained !== null && retained.id === taskId ? retained : undefined)
  return { record, task }
}

const Message = UiSchema.TaggedEnum({
  ToggleRequested: { busy: Schema.Boolean, task: componentProps<ScheduleCatalogEntry>() },
  RunRequested: { task: componentProps<ScheduleCatalogEntry>(), deliveryFloor: Schema.Boolean },
  DeleteRequested: {
    task: componentProps<ScheduleCatalogEntry>(),
    busy: Schema.Boolean,
  },
  SaveRequested: {
    draft: componentProps<TaskEditorDraft>(),
    base: Schema.optional(componentProps<ScheduleCatalogEntry>()),
    authoritative: Schema.Boolean,
  },
  ReapplyRequested: {
    task: componentProps<ScheduleCatalogEntry>(),
    draft: componentProps<TaskEditorDraft>(),
    changes: componentProps<SchedulePatch>(),
  },
  CancelRequested: { dirty: Schema.Boolean, canClose: Schema.Boolean },
  MenuOpen: {},
  MenuClose: {},
  TabRequested: { tab: Schema.Literals(['rule', 'records']), focus: Schema.Boolean },
  ConfirmRequested: { task: componentProps<ScheduleCatalogEntry>(), busy: Schema.Boolean },
  ConfirmDismiss: {},
  ConfirmDelete: { task: componentProps<ScheduleCatalogEntry>(), busy: Schema.Boolean },
  ActionStarted: { action: Schema.Literals(['toggle', 'run', 'delete', 'save']) },
  ActionDone: {
    failure: Schema.NullOr(Schema.Literals([
      'host.saveError', 'host.conflict', 'host.notFuture', 'host.invalidRule', 'detail.missing',
      'host.runError', 'host.executionPending', 'host.createError',
    ])),
    refocus: Schema.Boolean,
    created: Schema.optional(componentProps<ScheduleCatalogEntry>()),
    deleted: Schema.Boolean,
  },
  Retry: {},
  Now: {},
  FocusPanel: {},
})

interface AsyncResult {
  readonly failure: HostEditFailure | HostRunFailure | 'host.createError' | null
  readonly refocus: boolean
  readonly created?: ScheduleCatalogEntry | undefined
  readonly deleted?: boolean | undefined
}

/** One owner action awaited by the detail; its effect reports the localized outcome. */
const Call = Command.make(
  'TaskDetail.Call',
  { args: { run: componentProps<() => void>() } },
  ({ run }) => Effect.sync(() => { run(); return Component.noop }),
)

const AsyncAction = Command.make(
  'TaskDetail.AsyncAction',
  { args: { run: componentProps<() => Promise<AsyncResult>>() } },
  ({ run }) => Effect.promise(run).pipe(Effect.map(result => ({
    _tag: 'ActionDone' as const, failure: result.failure, refocus: result.refocus,
    created: result.created, deleted: result.deleted === true,
  }))),
)

const FocusPanel = Mount.make(
  'TaskDetail.FocusPanel',
  { args: { token: Schema.Number } },
  (element: HTMLElement, _initial, changes) => Effect.gen(function*() {
    element.focus({ preventScroll: true })
    yield* Stream.runForEach(changes, () => Effect.sync(() => { element.focus({ preventScroll: true }) }))
    return Component.noop
  }),
)

const MeasureScrollbar = Mount.make(
  'TaskDetail.MeasureScrollbar',
  { args: { tab: Schema.String } },
  (element: HTMLElement) => Effect.acquireRelease(
    Effect.sync(() => {
      const measure = (): void => {
        element.style.setProperty('--detail-scrollbar-space', `${element.offsetWidth - element.clientWidth}px`)
      }
      measure()
      const observer = new ResizeObserver(measure)
      observer.observe(element)
      return () => { observer.disconnect() }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

const CaptureMenuTrigger = Mount.make(
  'TaskDetail.CaptureMenuTrigger',
  { args: { model: componentProps<{ menuTrigger: HTMLButtonElement | null }>() } },
  (element: HTMLButtonElement, initial) => Effect.acquireRelease(
    Effect.sync(() => {
      initial.model.menuTrigger = element
      return () => { if (initial.model.menuTrigger === element) initial.model.menuTrigger = null }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

const StoredDraft = UiAtom.family(propsFamily((props: TaskDetailProps) => {
  const key = props.task === undefined ? 'new' : `task:${props.task.id}`
  return Atom.map(props.store, state => state.drafts[key])
}), { name: 'TaskDetail.stored' })

const SESSIONS = atomRead('TaskDetail.sessions', (value: SessionListState) => value)
const WORKSPACES = atomRead('TaskDetail.workspaces', (value: WorkspaceSnapshot) => value)

const TAB_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'] as const

/**
 * Render one new or existing task's editable rule or saved deliveries.
 */
export const TaskDetail = Html.component({
  name: 'TaskDetail',
  props: componentProps<TaskDetailProps>(),
  model: Schema.Struct({
    seed: componentProps<TaskEditorDraft>(),
    pending: Schema.NullOr(Schema.Literals(['toggle', 'run', 'delete', 'save'])),
    failure: Schema.NullOr(Schema.Literals([
      'host.saveError', 'host.conflict', 'host.notFuture', 'host.invalidRule', 'detail.missing',
      'host.runError', 'host.executionPending', 'host.createError',
    ])),
    menuOpen: Schema.Boolean,
    now: Schema.Number,
    focusToken: Schema.Number,
    menuTrigger: Schema.NullOr(componentProps<HTMLButtonElement>()),
  }),
  message: Message,
  events: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Closed') }),
    Schema.Struct({ _tag: Schema.Literal('Deleted') }),
    Schema.Struct({ _tag: Schema.Literal('Created'), task: componentProps<ScheduleCatalogEntry>() }),
    Schema.Struct({ _tag: Schema.Literal('TabChanged'), tab: Schema.Literals(['rule', 'records']) }),
    Schema.Struct({ _tag: Schema.Literal('ConfirmRequested'), id: componentProps<ScheduleId>() }),
    Schema.Struct({ _tag: Schema.Literal('ConfirmDismissed') }),
    Schema.Struct({ _tag: Schema.Literal('RetainChanged'), task: Schema.NullOr(componentProps<ScheduleCatalogEntry>()) }),
  ]),
  reads: {
    stored: { owner: StoredDraft, select: (_model, props) => props },
    sessions: { owner: SESSIONS, select: (_model, props) => props.sources.sessions },
    workspaces: { owner: WORKSPACES, select: (_model, props) => props.sources.workspaces },
  },
}).make({
  subscriptions: ($) => {
    const floor = ($.props).task?.deliveryFloorEndsAt
    const floorAt = floor === undefined ? undefined : Date.parse(floor)
    const at = floorAt ?? 0
    const delay = floorAt === undefined ? 0 : floorAt - Date.now()
    return [
      Subscription.make(
        'task-detail/clock',
        Stream.tick(`${RELATIVE_CLOCK_PERIOD_MS} millis`).pipe(Stream.map(() => Message.Now())),
      ),
      delay > 0
        ? Subscription.make(
          'task-detail/floor',
          [at],
          () => Stream.fromEffect(Effect.sleep(`${delay} millis`)).pipe(Stream.map(() => Message.Now())),
        )
        : undefined,
    ]
  },
  init: () => ({
    seed: newTaskDraft(), pending: null, failure: null, menuOpen: false, now: Date.now(), focusToken: 0, menuTrigger: null,
  }),
  update: ($, message) => {
    const props = $.props
    switch (message._tag) {
      case 'ToggleRequested': {
        if (message.busy) return $.model
        const task = message.task
        const run = async (): Promise<AsyncResult> => {
          const outcome = await props.hostActions.edit({
            id: task.id, action: 'update', patch: { active: task.status !== 'active' },
            expectedUpdatedAt: task.updatedAt ?? null,
          })
          return { failure: outcome === 'saved' ? null : outcome.failed, refocus: false }
        }
        return $.evolve({ pending: 'toggle', failure: null }).run(AsyncAction.make({ run }))
      }
      case 'RunRequested': {
        const task = message.task
        const run = async (): Promise<AsyncResult> => {
          const outcome = await props.hostActions.run(task.id)
          return { failure: outcome === 'queued' ? null : outcome.failed, refocus: false }
        }
        return $.evolve({ pending: 'run', failure: null, menuOpen: false }).run(AsyncAction.make({ run }))
      }
      case 'DeleteRequested': {
        if (message.busy) return $.model
        $.model.menuTrigger?.focus()
        const task = message.task
        $.emit({ _tag: 'ConfirmRequested', id: task.id })
        return $.evolve({ menuOpen: false })
      }
      case 'SaveRequested': {
        const { draft, base, authoritative } = message
        const task = props.task
        const run = async (): Promise<AsyncResult> => {
          if (task === undefined) {
            if (props.onCreateTask === undefined) return { failure: 'detail.missing', refocus: false }
            const outcome = await props.onCreateTask({
              title: draft.title.trim(), prompt: draft.prompt.trim(),
              timing: timingFromDraft(draft, true), target: draftTarget(draft),
            })
            if ('created' in outcome) {
              props.actions.clearDraft('new')
              return { failure: null, refocus: false, created: outcome.created }
            }
            return { failure: outcome.failed, refocus: false }
          }
          const existingBase = base as ScheduleCatalogEntry
          const outcome = await props.hostActions.edit({
            id: task.id, action: 'update', patch: taskDraftPatch(draft, existingBase, true),
            expectedUpdatedAt: existingBase.updatedAt ?? null,
          })
          if (outcome === 'saved') {
            props.actions.clearDraft(`task:${task.id}`)
            return { failure: null, refocus: authoritative }
          }
          return { failure: outcome.failed, refocus: false }
        }
        return $.evolve({ pending: 'save', failure: null }).run(AsyncAction.make({ run }))
      }
      case 'ReapplyRequested': {
        props.actions.setDraft(`task:${message.task.id}`, {
          base: message.task,
          draft: reapplyTaskDraft(message.draft, message.task, message.changes),
        })
        return $.evolve({ failure: null, focusToken: $.model.focusToken + 1 })
      }
      case 'CancelRequested': {
        props.actions.clearDraft(props.task === undefined ? 'new' : `task:${props.task.id}`)
        if (props.task === undefined) return $.evolve({ failure: null }).emit({ _tag: 'Closed' })
        return $.evolve({ failure: null })
      }
      case 'MenuOpen': return $.evolve({ menuOpen: !$.model.menuOpen })
      case 'MenuClose': return $.evolve({ menuOpen: false })
      case 'TabRequested': return $.emit({ _tag: 'TabChanged', tab: message.tab })
      case 'ConfirmRequested': {
        if (message.busy) return $.model
        return $.emit({ _tag: 'ConfirmRequested', id: message.task.id })
      }
      case 'ConfirmDismiss': return $.emit({ _tag: 'ConfirmDismissed' })
      case 'ConfirmDelete': {
        if (message.busy) return $.model
        const task = message.task
        const run = async (): Promise<AsyncResult> => {
          const outcome = await props.onDelete(task.id)
          if (outcome === 'deleted') {
            props.actions.clearDraft(`task:${task.id}`)
            return { failure: null, refocus: false, deleted: true }
          }
          return { failure: null, refocus: false }
        }
        return $.evolve({ pending: 'delete' })
          .emit({ _tag: 'ConfirmDismissed' }, { _tag: 'RetainChanged', task })
          .run(AsyncAction.make({ run }))
      }
      case 'ActionStarted': return $.evolve({ pending: message.action })
      case 'ActionDone': {
        const state = $.evolve({
          pending: null, failure: message.failure,
          ...(message.refocus ? { focusToken: $.model.focusToken + 1 } : {}),
        })
        if (message.created !== undefined) return state.emit({ _tag: 'Created', task: message.created })
        if (message.deleted) return state.emit({ _tag: 'Deleted' })
        if ($.model.pending === 'delete') return state.emit({ _tag: 'RetainChanged', task: null })
        return state
      }
      case 'Retry': return $.run(Call.make({ run: () => { void props.onRetry() } }))
      case 'Now': return $.evolve({ now: Date.now() })
      case 'FocusPanel': return $.evolve({ focusToken: $.model.focusToken + 1 })
    }
  },
  view: (h, model) => {
    const props = h.props
    const task = props.task
    const { id, tab, confirmId, onRetry, onOpenSession, status, deleting, t } = props
    const sessions = h.reads.sessions
    const workspaces = h.reads.workspaces
    const key = task === undefined ? 'new' : `task:${task.id}`
    const stored = h.reads.stored
    const initial = stored?.initial ?? model.seed
    const changes = stored?.base === undefined ? undefined : taskDraftPatch(stored.draft, stored.base)
    const storedDirty = changes !== undefined && Object.keys(changes).length > 0
    const cached = stored?.base !== undefined && !storedDirty && !stored.pending && stored.failure === undefined
      && stored.base.updatedAt !== task?.updatedAt ? undefined : stored
    const base = cached?.base ?? task
    const input = cached?.draft ?? (task === undefined ? initial : taskDraft(task))
    const projects = projectChoices(workspaces.items, t('host.defaultProject'))
    // Until a directory is chosen, a new form follows the Workspace list as it arrives.
    const draft = task === undefined && input.cwd === '' ? { ...input, cwd: projects.defaultCwd } : input
    const dirty = base === undefined
      ? JSON.stringify(draft) !== JSON.stringify({ ...initial, cwd: initial.cwd || projects.defaultCwd }) : storedDirty
    const issue = dirty ? taskDraftIssue(draft, changes) : undefined
    const valid = issue === undefined
    const saving = cached?.pending === true
    const pending = model.pending !== null || saving
    // A pause, resume, or run would otherwise flash its controls grey between two enabled states.
    const actionHold = model.pending === 'toggle' || model.pending === 'run'
    const nativeHold = pending && !actionHold
    const failure = !pending && dirty && base !== undefined && task !== undefined && base.updatedAt !== task.updatedAt
      ? 'host.conflict' : model.failure ?? cached?.failure ?? null
    const floorEndsAt = task?.deliveryFloorEndsAt === undefined ? undefined : Date.parse(task.deliveryFloorEndsAt)
    const now = model.now
    const deletingTask = task !== undefined && deleting.includes(task.id)
    const busy = pending || deletingTask || task !== undefined && status === 'loading'
    const executionActive = task?.executionActive === true
    const deliveryFloor = floorEndsAt !== undefined && floorEndsAt > now
    const linkedId = task === undefined ? undefined : taskSessionId(task)
    const linkedText = linkedId === undefined ? '' : sessions.byId[linkedId]?.displayTitle ?? linkedId
    const linkedState = linkedId === undefined ? 'unavailable' : sessionLinkState(linkedId, sessions, workspaces)
    // The Host refuses to deliver to an archived target Session.
    const targetArchived = task?.target.kind !== 'new' && linkedState === 'archived'
    // Only the interval needs the row to explain itself: each other cause shows in the detail or is transient.
    const runHeld = busy || dirty || executionActive || targetArchived || !props.authoritative
    const nextRunAt = task === undefined ? '' : taskNextRunAt(task)
    const next = task === undefined ? undefined : nextRunParts(nextRunAt, t('time.locale'), now, t)
    // SessionListState gives every listed id a byId row.
    const choices = sessions.ids.map(value => ({ value, label: (sessions.byId[value] as SessionSummary).displayTitle }))
    return h.div.style({ display: 'contents' }).children(
      h.aside
        .attr('tabindex', '-1')
        .class(css.detail ?? false)
        .id(id)
        .attr('aria-busy', pending || deletingTask ? 'true' : 'false')
        .attr('aria-label', t(task === undefined ? 'host.manualCreate' : 'detail.label'))
        .onMount(FocusPanel({ token: model.focusToken }))
        .on('keydown', ({ key }) => {
          if (pending && key === 'Escape') return { _tag: 'FocusPanel' }
          return undefined
        }, { preventDefault: true })
        .children(
          h.div.class(css.detailTabsBar ?? false).children(
            task === undefined
              ? h.h2.class(css.createTitle ?? false).children(t('host.manualCreate'))
              : h.div.class(css.detailTabs ?? false).attr('role', 'tablist').attr('aria-label', t('detail.tabs')).children(
                (['rule', 'records'] as const).map(value => h.button
                  .key(value)
                  .attr('type', 'button')
                  .attr('role', 'tab')
                  .id(`${id}-${value}-tab`)
                  .attr('aria-controls', `${id}-${value}-panel`)
                  .attr('tabindex', tab === value ? '0' : '-1')
                  .attr('aria-selected', tab === value ? 'true' : 'false')
                  .class(css.detailTab ?? false)
                  .on('keydown', ({ key }) => {
                    if (!TAB_KEYS.includes(key as typeof TAB_KEYS[number])) return undefined
                    const next = key === 'Home' ? 0 : key === 'End' ? 1 : value === 'rule' ? 1 : 0
                    const tab = next === 0 ? 'rule' : 'records'
                    document.getElementById(`${id}-${tab}-tab`)?.focus()
                    return { _tag: 'TabRequested', tab, focus: true }
                  }, { preventDefault: true })
                  .on('click', () => ({ _tag: 'TabRequested', tab: value, focus: false }))
                  .children(t(value === 'rule' ? 'detail.rule' : 'detail.records')),
                )),
            h.div.class(css.detailActions ?? false).children(
              task !== undefined
                ? [
                  Tooltip(h, {
                    props: {
                      label: t(task.status === 'active' ? 'host.pause' : 'host.resume'),
                      side: 'bottom', delayMs: 500, portal: true,
                    },
                    view: tip => h.span.style({ display: 'contents' }).children(
                      tip.trigger(h.span.children(
                        Button(h, {
                          size: 'sm', className: css.detailIconButton,
                        })
                          .prop('disabled', dirty || executionActive || task.status === 'ended' || !props.authoritative)
                          .attr('aria-disabled', busy ? 'true' : undefined)
                          .attr('aria-label', t(task.status === 'active' ? 'host.pause' : 'host.resume'))
                          .on('click', () => ({ _tag: 'ToggleRequested', busy, task }))
                          .children(task.status === 'active'
                            ? IconPauseOutlineRegular(h, {})
                            : IconPlayOutlineRegular(h, {})),
                      )),
                      tip.open ? tip.popup(h.span) : null,
                    ),
                  }),
                  Menu(h, {
                    props: {
                      open: model.menuOpen, align: 'end', portal: true, autoFocus: true,
                      items: [
                        {
                          id: 'run', label: t('host.run'),
                          disabled: runHeld || deliveryFloor,
                          ...(deliveryFloor && !runHeld
                            ? { disabledReason: t('host.runAfterInterval', { time: formatAvailableAt(floorEndsAt, t('time.locale'), now) }) }
                            : {}),
                        },
                        {
                          id: 'delete', label: t('delete.action'),
                          disabled: busy || dirty || executionActive || !props.authoritative,
                        },
                      ],
                    },
                    onEmit: {
                      RequestedClose: () => ({ _tag: 'MenuClose' }),
                      Selected: ({ id: action }) => action === 'run'
                        ? { _tag: 'RunRequested', task, deliveryFloor }
                        : { _tag: 'DeleteRequested', task, busy },
                      SearchChanged: () => undefined,
                    },
                    view: menu => h.span.style({ display: 'contents' }).children(
                      menu.trigger(
                        Button(h, { size: 'sm', className: css.detailIconButton })
                          .attr('aria-label', t('detail.more'))
                          .attr('aria-haspopup', 'menu')
                          .attr('aria-expanded', model.menuOpen ? 'true' : 'false')
                          .on('click', { _tag: 'MenuOpen' })
                          .onMount(CaptureMenuTrigger({ model }))
                          .children(IconEllipsisOutlineRegular(h, {})),
                      ),
                      MenuPopup(h, menu),
                    ),
                  }),
                ]
                : [],
              props.closable === true
                ? Button(h, { size: 'sm', className: css.detailIconButton })
                  .attr('aria-label', t(task === undefined ? 'host.closeCreate' : 'detail.close'))
                  .prop('disabled', nativeHold)
                  .attr('aria-disabled', actionHold ? 'true' : undefined)
                  .on('click', () => ({ _tag: 'CancelRequested', dirty, canClose: true }))
                  .children(IconCloseOutlineRegular(h, {}))
                : null,
            ),
          ),
          h.div
            .class(css.detailScroll ?? false)
            .class(tab === 'records' && (css.detailRecords ?? false))
            .attr('role', task === undefined ? undefined : 'tabpanel')
            .id(`${id}-${tab}-panel`)
            .attr('aria-labelledby', task === undefined ? undefined : `${id}-${tab}-tab`)
            .attr('tabindex', '0')
            .onMount(MeasureScrollbar({ tab }))
            .children(
              CatalogFeedback(h, { status, populated: true, onRetry, t }),
              tab === 'rule'
                ? [
                  ...(task !== undefined
                    ? [
                      h.header.class(css.detailHeader ?? false)
                        .children(h.h2.class(css.readonlyName ?? false).children(task.title)),
                      h.div.class(css.nextRun ?? false).children(h.p.children(
                        task.status === 'active'
                          ? [
                            t('detail.nextRun'), ' ',
                            h.time.attr('datetime', nextRunAt).children(next?.absolute ?? ''),
                            ' ',
                            h.span.class(css.nextRunRelative ?? false).children(next?.relative ?? ''),
                          ]
                          : t(`status.${task.status}`),
                      )),
                      linkedId !== undefined && linkedState !== 'available' && task.target.kind === 'session'
                        ? h.p.class(css.detailNotice ?? false).attr('role', 'status').children(t(
                          linkedState === 'archived' ? 'detail.sessionArchived'
                            : linkedState === 'loading' ? 'detail.sessionLoading' : 'detail.sessionUnavailable',
                        ))
                        : null,
                      // A refused run states the same cause, so it alone reports a queued or running execution.
                      executionActive && failure !== 'host.executionPending'
                        ? h.p.class(css.detailNotice ?? false).attr('role', 'status').children(t('host.executionActive'))
                        : null,
                      dirty && !props.authoritative && status === 'ready' && !deletingTask && failure !== 'detail.missing'
                        ? h.p.class(css.detailNotice ?? false).attr('role', 'status').children(t('detail.missing'))
                        : null,
                    ]
                    : []),
                  // A refused run is an expected wait, not a failure of the Host or of the user's input.
                  failure === 'host.conflict'
                    ? h.div.class(css.notice ?? false).class(css.conflictNotice ?? false).children(
                      h.p.attr('role', 'alert').children(t(failure)),
                      changes !== undefined && dirty && task !== undefined && props.authoritative && status === 'ready'
                        ? Button(h, { variant: 'outline', size: 'sm' })
                          .prop('disabled', busy)
                          .on('click', () => ({
                            _tag: 'ReapplyRequested', task, draft, changes: changes as Record<string, unknown>,
                          }))
                          .children(t('host.reapply'))
                        : null,
                    )
                    : failure === 'host.executionPending'
                      ? h.p.class(css.detailNotice ?? false).attr('role', 'status').children(t(failure))
                      : failure !== null
                        ? h.p.class(css.saveFailure ?? false).attr('role', 'alert').children(t(failure))
                        : null,
                  TaskEditorFields(h, {
                    key: 'editor',
                    props: {
                      draft,
                      onChange: (value: TaskEditorDraft) => {
                        props.actions.setDraft(key, {
                          base, draft: value, ...(task === undefined ? { initial } : {}),
                        })
                      },
                      projects,
                      disabled: pending || executionActive || deletingTask,
                      held: actionHold,
                      original: base,
                      t,
                    },
                  }),
                  draft.target === 'new'
                    ? NewSessionLimit(h, {
                      key: 'new-session-limit',
                      props: { load: props.hostActions.loadNewSessionInterval, t },
                    })
                    : null,
                  failure === null && issue !== undefined && issue !== 'incomplete'
                    ? h.p.class(css.saveFailure ?? false).attr('role', 'status').children(t(issue))
                    : null,
                ]
                : [],
              tab === 'records' && task !== undefined
                ? DeliveryHistory(h, {
                  key: `history-${task.id}`,
                  props: {
                    id: task.id,
                    latestMessageId: task.lastDelivery?.messageId,
                    timeZone: recordTimeZone(task),
                    loadHistory: props.loadHistory,
                    onOpenSession,
                    sessionTitles: Object.fromEntries(choices.map(choice => [choice.value, choice.label])),
                    availableSessionIds: sessions.ids.filter(
                      value => sessionLinkState(value, sessions, workspaces) === 'available',
                    ),
                    t,
                  },
                })
                : null,
            ),
          task !== undefined && (task.target.kind !== 'new' || linkedId !== undefined)
            ? h.footer.class(css.hostSessionFooter ?? false).children(
              h.span.children(t(task.target.kind === 'new' ? 'host.latestConversation' : 'detail.session')),
              linkedId === undefined || (task.target.kind === 'new_once' && linkedState === 'unavailable')
                ? h.span.class(css.hostSessionEmpty ?? false).children(t('host.sessionAfterFirstRun'))
                : Button(h, { variant: 'outline' })
                  .prop('disabled', linkedState !== 'available')
                  .attr('aria-label', linkedText === linkedId
                    ? t('detail.openSession') : t('detail.openSessionTitle', { title: linkedText }))
                  .on('click', () => { onOpenSession(linkedId) })
                  .children(linkedText, IconChevronRightOutlineRegular(h, {})),
            )
            : null,
          (tab === 'rule' || dirty)
            ? h.footer.class(css.saveFooter ?? false).children(
              h.span.class(css.saveNotice ?? false).children(dirty ? t('rule.unsaved') : ''),
              Button(h, {})
                .prop('disabled', nativeHold || task !== undefined && !dirty && failure === null)
                .attr('aria-disabled', actionHold ? 'true' : undefined)
                .on('click', () => ({ _tag: 'CancelRequested', dirty: false, canClose: true }))
                .children(t('rule.cancel')),
              Button(h, { variant: 'primary' })
                .prop('disabled', busy || !dirty || !valid || failure === 'host.conflict'
                  || task !== undefined && (!props.authoritative || executionActive))
                .on('click', () => ({ _tag: 'SaveRequested', draft, base, authoritative: props.authoritative === true }))
                .children(t(saving
                  ? task === undefined ? 'host.creating' : 'rule.saving'
                  : task === undefined ? 'host.create' : 'rule.save')),
            )
            : null,
        ),
      task !== undefined
        ? Modal(h, ({
          props: {
            open: confirmId === task.id,
            title: t('delete.title'),
            description: t('delete.description'),
            closeLabel: t('delete.close'),
            ...(css.confirmDialog === undefined ? {} : { className: css.confirmDialog }),
            ...(css.confirmContent === undefined ? {} : { contentClassName: css.confirmContent }),
          },
          onEmit: { RequestedClose: () => ({ _tag: 'ConfirmDismiss' }) },
          slots: {
            body: h.p.class(css.confirmPrompt ?? false).children(task.prompt),
            footer: h.div.class(css.confirmActions ?? false).children(
              Button(h, {})
                .attr('data-modal-autofocus', 'true')
                .on('click', () => ({ _tag: 'ConfirmDismiss' }))
                .children(t('delete.cancel')),
              Button(h, {})
                .prop('disabled', busy)
                .on('click', () => ({ _tag: 'ConfirmDelete', task, busy }))
                .children(t('delete.confirm')),
            ),
          },
        } as never))
        : null,
    )
  },
})
