/** Plan and task controls that express user intent without optimistic progress. */
import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import {
  Button, IconCheckOutlineRegular, IconChevronsUpDownOutlineRegular, IconListPenOutlineRegular,
  IconPauseOutlineRegular, IconPlayOutlineRegular, IconQueueOutlineRegular, Menu, MenuPopup, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { priorities } from '../records.ts'
import type { Annotation, Priority, Task, Tree } from '../records.ts'
import { CONTROL_WAIT_MS, latestControl, pendingControl } from '../controls.ts'
import { prioritiesOf } from '../tasks.ts'
import type { TaskRequest } from './actions.ts'

/** Live outputs the controls derive retry and pending state from. */
export interface PlaybackState {
  annotations: readonly Annotation[]
  trees: readonly Tree[]
  now: number
}

/** Props of the plan and task control rows. */
export interface TaskActionsProps extends PropsLocale<'timeline'> {
  readonly tree: Tree
  readonly task?: Task | undefined
  readonly status: Task['status']
  readonly playback: PlaybackState
  readonly request: (value: TaskRequest) => Promise<void>
  readonly setPriority?: ((value: Priority) => Promise<void>) | undefined
  readonly annotate?: (() => void) | undefined
  readonly annotationOpen?: boolean
  readonly children?: View.Content<never> | undefined
}

const resetSubscription = (status: string, updatedAt: number | undefined) =>
  Subscription.make('timeline-task-reset', [status, updatedAt ?? 0], () => Stream.fromEffect(
    Effect.succeed(Message.Reset()),
  ))

const Message = UiSchema.TaggedEnum({
  Reset: {},
  Play: {},
  Failed: { priority: Schema.Boolean },
  Done: {},
  ToggleMenu: {},
  CloseMenu: {},
  SelectPriority: { id: Schema.String },
})

const RunRequest = Command.make('TimelineTask.request', {
  args: {
    request: componentProps<TaskRequest>(),
    priority: Schema.Boolean,
    perform: componentProps<(value: TaskRequest) => Promise<void>>(),
  },
}, ({ request, perform }) => Effect.match(Effect.tryPromise(() => perform(request)), {
  onFailure: (): typeof Message.Type => Message.Failed({ priority: false }),
  onSuccess: () => Message.Done(),
}))

const RunPriority = Command.make('TimelineTask.priority', {
  args: {
    priority: Schema.NullOr(Schema.String),
    perform: componentProps<(value: Priority) => Promise<void>>(),
  },
}, ({ priority, perform }) => Effect.match(Effect.tryPromise(() => perform(priority as Priority)), {
  onFailure: (): typeof Message.Type => Message.Failed({ priority: true }),
  onSuccess: () => Message.Done(),
}))

function priorityLabel(t: PropsLocale<'timeline'>['t'], id: string): string {
  return id === 'P0' ? t('priorityP0') : id === 'P1' ? t('priorityP1') : id === 'P2' ? t('priorityP2') : t('priorityP3')
}

/** Plan-wide and task-local pause/resume, priority, and annotation controls. */
export const TaskActions = Html.component({
  name: 'TimelineTaskActions',
  props: componentProps<TaskActionsProps>(),
  model: Schema.Struct({
    message: Schema.NullOr(Schema.Literals(['taskRequestFailed', 'prioritySaveFailed'])),
    busy: Schema.Boolean,
    menu: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: () => ({ message: null, busy: false, menu: false }),
  subscriptions: $ => [
    resetSubscription($.props.status, $.props.task?.updatedAt),
  ],
  update: ($, message) => {
    const { task, tree, status, setPriority, request, playback } = $.props
    if (message._tag === 'Reset') return { ...$.model, message: null }
    if (message._tag === 'Done' || message._tag === 'Failed') {
      return {
        ...$.model,
        busy: false,
        message: message._tag === 'Failed'
          ? message.priority ? 'prioritySaveFailed' : 'taskRequestFailed'
          : null,
      }
    }
    if (message._tag === 'ToggleMenu') return { ...$.model, menu: !$.model.menu }
    if (message._tag === 'CloseMenu') return { ...$.model, menu: false }
    if (message._tag === 'SelectPriority') {
      const priority = priorities.find(item => item === message.id) ?? null
      if (priority === (task?.priority ?? null) || setPriority === undefined || $.model.busy) {
        return { ...$.model, menu: false }
      }
      return $.set({ ...$.model, menu: false, busy: true, message: null }).run(RunPriority.make({
        priority: priority, perform: setPriority,
      }))
    }
    if ($.model.busy) return $.model
    const wholePlan = task === undefined
    const parentPriority = task?.parent == null ? null : (prioritiesOf(tree.tasks).get(task.parent) ?? null)
    const priority = task?.priority ?? parentPriority
    const target = task === undefined
      ? { kind: 'tree' as const, tree: tree.id }
      : { kind: 'task' as const, tree: tree.id, task: task.id }
    const receipt = pendingControl(playback.annotations, target, playback.trees, playback.now)
      ?? latestControl(playback.annotations, target)
    const control = receipt?.control
    const unconfirmed = control?.outcome === null
    const retry = control !== undefined && unconfirmed || control?.outcome?.status === 'answered'
    const action = retry ? (control?.action ?? 'resume') : status === 'active' ? 'pause' : 'resume'
    void wholePlan
    void priority
    return $.set({ ...$.model, busy: true, message: null }).run(RunRequest.make({
      request: { action, tree, ...(task === undefined ? {} : { task }) },
      priority: false,
      perform: request,
    }))
  },
  view: (h, model) => {
    const { tree, task, status, playback, annotate, annotationOpen = false, children, t } = h.props
    const updatedAt = task?.updatedAt ?? Math.max(tree.createdAt, ...tree.tasks.map(item => item.updatedAt))
    void updatedAt
    const wholePlan = task === undefined
    const parentPriority = task?.parent == null ? null : (prioritiesOf(tree.tasks).get(task.parent) ?? null)
    const priority = task?.priority ?? parentPriority
    const target = task === undefined
      ? { kind: 'tree' as const, tree: tree.id }
      : { kind: 'task' as const, tree: tree.id, task: task.id }
    const receipt = pendingControl(playback.annotations, target, playback.trees, playback.now)
      ?? latestControl(playback.annotations, target)
    const control = receipt?.control
    const unconfirmed = control?.outcome === null
    const waiting = receipt !== undefined && unconfirmed && playback.now - receipt.createdAt < CONTROL_WAIT_MS
    const retry = unconfirmed || control?.outcome?.status === 'answered'
    const available = status !== 'done' && status !== 'retired'
      && tree.tasks.some(item => item.status !== 'retired')
    const action = retry ? (control?.action ?? 'resume') : status === 'active' ? 'pause' : 'resume'
    const requesting = status !== 'done' && !waiting && !retry
    const text = status === 'done'
      ? t('taskCompleted')
      : waiting
        ? t(action === 'pause' ? 'pausePending' : 'resumePending')
        : retry
          ? t(action === 'pause' ? 'retryPause' : 'retryResume')
          : t(action === 'pause' ? 'pauseTask' : 'resumeTask')
    const label = wholePlan && requesting ? t(action === 'pause' ? 'pausePlan' : 'resumePlan') : text
    const busy = model.busy
    const playbackButton = Button(h, { className: wholePlan ? 'timeline-playback' : 'timeline-task-action' })
      .attr('data-action', status === 'done' ? 'done' : action)
      .attr('data-pending', waiting ? 'true' : 'false')
      .attr('aria-label', label)
      .attr('disabled', busy || !available || waiting ? 'true' : undefined)
      .on('click', Message.Play())
      .children(
        status === 'done'
          ? IconCheckOutlineRegular(h, { props: { size: 18 } })
          : action === 'pause'
            ? IconPauseOutlineRegular(h, { props: { size: 18 } })
            : IconPlayOutlineRegular(h, { props: { size: 18 } }),
        h.span.children(text),
      )
    const tooltipLabel = busy
      ? t('sendingTaskRequest')
      : waiting
        ? `${label} · ${t(control?.delivery === 'unknown' ? 'controlDeliveryUnknown' : 'controlWaitingHint')}`
        : retry
          ? `${label} · ${t('controlUnconfirmedHint')}`
          : `${label} · ${t('taskControlsHint')}`
    const playbackControl = Tooltip(h, {
      props: { label: tooltipLabel, side: 'top', portal: true },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.span.class('timeline-playback-anchor')
          .attr('tabindex', waiting ? '0' : undefined)
          .attr('role', waiting ? 'group' : undefined)
          .attr('aria-label', waiting ? label : undefined)
          .children(playbackButton)),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
    const controls = wholePlan
      ? h.div.class('timeline-overall')
        .attr('role', available ? 'group' : undefined)
        .attr('aria-label', available ? t('taskControls') : undefined)
        .attr('aria-busy', busy || waiting ? 'true' : 'false')
        .children(available ? playbackControl : null, children)
      : h.div.class('timeline-task-grid').attr('role', 'group').attr('aria-label', t('taskControls'))
        .attr('aria-busy', busy || waiting ? 'true' : 'false')
        .children(
          Menu(h, {
            props: {
              open: model.menu,
              items: [
                ...priorities.map(value => ({ id: value, label: value })),
                { id: 'none', label: parentPriority === null ? t('noPriority') : `${t('inheritedPriority')}: ${parentPriority}` },
              ],
              selectedId: task?.priority ?? 'none',
              align: 'start',
              side: 'top',
              portal: true,
              compact: true,
              autoFocus: true,
            },
            onEmit: {
              RequestedClose: () => Message.CloseMenu(),
              Selected: ({ id }) => id === 'none' || priorities.some(value => value === id)
                ? Message.SelectPriority({ id })
                : Message.CloseMenu(),
              SearchChanged: () => Message.CloseMenu(),
            },
            view: menu => h.span.style({ display: 'contents' }).children(
              menu.trigger(Button(h, { className: 'timeline-task-action timeline-priority-trigger' })
                .attr('aria-label', `${t('priority')}: ${priority ?? t('noPriority')}`)
                .attr('title', t('priorityHint')).attr('aria-haspopup', 'menu')
                .attr('aria-expanded', model.menu ? 'true' : 'false')
                .attr('disabled', busy || status === 'retired' ? 'true' : undefined)
                .on('click', Message.ToggleMenu())
                .children(
                  IconQueueOutlineRegular(h, { props: { size: 16 } }),
                  h.span.class('timeline-priority-title').children(`${t('priority')}:`),
                  h.span.class('timeline-priority-badge')
                    .attr('data-priority', priority ?? 'none').children(priority ?? t('noPriority')),
                  IconChevronsUpDownOutlineRegular(h, { props: { size: 12 } }),
                )),
              MenuPopup(h, menu, {
                label: (_, item) => priorities.some(value => value === item.id)
                  ? h.span.class('timeline-priority-option').children(
                    h.span.class('timeline-priority-badge').attr('data-priority', item.id).children(item.id),
                    priorityLabel(t, item.id),
                  )
                  : h.span.children(item.label),
              }),
            ),
          }),
          playbackControl,
          Button(h, { className: 'timeline-task-action' })
            .attr('aria-label', t('addAnnotation'))
            .attr('aria-pressed', annotationOpen ? 'true' : 'false')
            .attr('aria-expanded', annotationOpen ? 'true' : 'false')
            .attr('disabled', busy || status === 'retired' ? 'true' : undefined)
            .on('click', () => { annotate?.() })
            .children(IconListPenOutlineRegular(h, { props: { size: 18 } }), h.span.children(t('addAnnotation'))),
        )
    return h.div.class(wholePlan ? 'timeline-plan-controls' : 'timeline-task-controls').children(
      controls,
      model.message !== null && h.small.class('timeline-error').attr('role', 'alert').children(t(model.message)),
    )
  },
})
