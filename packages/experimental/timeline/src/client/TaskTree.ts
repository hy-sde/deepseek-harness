/** Expandable task hierarchy with semantic status tags. */
import { Html } from '@effect/ui/html'
import { MessageBus } from './message-bus.ts'
import { Subscription, UiSchema } from '@effect/ui'

import type { View } from '@effect/ui'
import { Schema } from 'effect'
import {
  Button, IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconChevronRightOutlineRegular,
  IconChevronLeftOutlineRegular, IconEllipsisOutlineRegular, IconDownloadOutlineRegular, IconPlusOutlineRegular,
  IconTrashOutlineRegular, IconQuestionOutlineRegular, Menu, MenuPopup, Tag, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { Task, Tree, TimelineView } from '../records.ts'
import { measureAll, prioritiesOf } from '../tasks.ts'
import type { ViewState } from './store.ts'
import { Progress, formatProgress } from './Progress.ts'
import { MINUTE_MS } from '../policy.ts'
import type { ProgressPrecision } from '../policy.ts'
import { formatDuration } from '../periods.ts'
import { statusTones } from './status.ts'
import { TaskActions } from './TaskActions.ts'
import type { PlaybackState } from './TaskActions.ts'
import type { TaskRequest } from './actions.ts'
import { TreeTransfer, exportTree } from './TreeTransfer.ts'
import type { TreeTransferActions } from './TreeTransfer.ts'

/** Props of the task-tree page. */
export interface TaskTreeProps extends PropsLocale<'timeline'>, TreeTransferActions {
  readonly sessionId: string
  readonly view: TimelineView
  readonly state: ViewState
  readonly now: number
  readonly decimals: ProgressPrecision
  readonly segmented?: boolean
  readonly update: (patch: Partial<ViewState>) => void
  readonly toggle: (tree: Tree['id'], id: Task['id']) => void
  readonly openTask: (tree: Tree['id'], task: Task['id']) => void
  readonly requestTask: (request: TaskRequest) => Promise<void>
  readonly playback: PlaybackState
  readonly running: boolean
}

const Message = UiSchema.TaggedEnum({
  ToggleMenu: {},
  CloseMenu: {},
  Select: { id: Schema.String },
  Transfer: { mode: Schema.Literal('import') },
  Remove: {},
  CloseTransfer: {},
  Imported: { tree: componentProps<Tree['id']>(), warning: Schema.Boolean },
  Removed: { warning: Schema.Boolean },
  Message: { message: Schema.NullOr(Schema.String) },
})

/** Whole minutes in the units of formatDuration; less than one minute reads `<1m`. */
function formatMinutes(minutes: number): string {
  return minutes < 1 ? '<1m' : minutes < 60 ? `${minutes}m` : formatDuration(minutes * MINUTE_MS)
}

/** Props the row renderer needs from the owning page. */
type RowContext = Pick<TaskTreeProps, 'update' | 'toggle' | 'openTask' | 'decimals' | 't'> & {
  readonly tree: Tree
  readonly measures: ReturnType<typeof measureAll>
  readonly parents: ReadonlySet<Task['id'] | null>
  readonly priorities: ReturnType<typeof prioritiesOf>
  readonly collapsed: readonly Task['id'][] | undefined
}

function taskRows<Msg>(h: Html.H<Msg>, ctx: RowContext, parent: Task['id'] | null): (View.Content<Msg> | null)[] {
  const { tree, measures, parents, priorities, collapsed, toggle, openTask, decimals, t } = ctx
  return tree.tasks
    .filter(item => item.parent === parent && item.status !== 'retired')
    .map((item) => {
      const measure = measures.get(item.id)
      if (measure === undefined) return null
      const nested = parents.has(item.id)
      const expanded = !collapsed?.includes(item.id)
      const status = measure.status
      const priority = priorities.get(item.id) ?? null
      return h.li.key(item.id).children(
        h.div.class('timeline-task').attr('data-status', status).children(
          nested
            ? h.button.class('timeline-disclosure').attr('aria-label', item.title)
              .attr('aria-expanded', expanded ? 'true' : 'false')
              .on('click', () => { toggle(tree.id, item.id) })
              .children(h.span.class('timeline-caret').attr('data-expanded', expanded ? 'true' : 'false')
                .children(IconChevronRightOutlineRegular(h, { props: { size: 14 } })))
            : h.span.class('timeline-leaf').attr('data-status', status).attr('aria-hidden', 'true')
              .children(status === 'done' ? IconCheckOutlineRegular(h, { props: { size: 14 } }) : h.span.class('timeline-status-dot')),
          h.button.class('timeline-task-title').attr('data-tree-id', tree.id).attr('data-task-id', item.id)
            .on('click', () => { openTask(tree.id, item.id) })
            .children(
              h.span.children(item.title),
              h.small.children(
                Tag(h, { tone: statusTones[status] }).children(t(status)),
                priority === null ? null : h.span.class('timeline-priority-badge').attr('data-priority', priority).children(priority),
                item.note ? h.span.class('timeline-task-note').children(item.note) : null,
              ),
            ),
          Progress(h, { props: { label: `${item.title} ${t('progress')}`, value: measure.progress, status, decimals, parts: measure.parts, t } }),
          h.span.class('timeline-percent').children(`${formatProgress(measure.progress, decimals)}%`),
        ),
        nested && expanded ? h.ul.children(taskRows(h, ctx, item.id)) : null,
      )
    })
}

/** Expandable task hierarchy with host-native semantic status tags. */
export const TaskTree = Html.component({
  name: 'TimelineTaskTree',
  props: componentProps<TaskTreeProps>(),
  model: Schema.Struct({
    menuOpen: Schema.Boolean,
    transfer: Schema.NullOr(Schema.Literals(['import', 'remove'])),
    deleteTarget: Schema.NullOr(componentProps<Tree>()),
    message: Schema.NullOr(Schema.String),
    bus: componentProps<MessageBus<typeof Message.Type>>(),
  }),
  message: Message,
}).make({
  init: () => ({
    menuOpen: false, transfer: null, deleteTarget: null, message: null,
    bus: new MessageBus<typeof Message.Type>(),
  }),
  subscriptions: $ => [Subscription.make('timeline-task-tree', $.model.bus.stream())],
  update: ($, message) => {
    const model = $.model
    const { view, state, sessionId, update, running } = $.props
    const tree = view.trees.find(item => item.id === (state.tree ?? view.activeTreeId))
    switch (message._tag) {
      case 'ToggleMenu': return { ...model, menuOpen: !model.menuOpen }
      case 'CloseMenu': return { ...model, menuOpen: false }
      case 'Select': {
        const id = message.id
        if (id === 'import') return { ...model, menuOpen: false, message: null, transfer: 'import' }
        if (id === 'remove') return { ...model, menuOpen: false, message: null, deleteTarget: tree ?? null, transfer: 'remove' }
        if (tree === undefined) return { ...model, menuOpen: false }
        if (id === 'export') {
          try {
            exportTree(tree, view.annotations, sessionId)
            return { ...model, menuOpen: false }
          } catch (error) {
            return { ...model, menuOpen: false, message: error instanceof Error ? error.message : $.props.t('treeTransferFailed') }
          }
        }
        const parents = new Set(tree.tasks.filter(task => task.status !== 'retired').map(task => task.parent))
        update({
          collapsed: {
            ...state.collapsed,
            [tree.id]: id === 'expand'
              ? []
              : tree.tasks.filter(task => parents.has(task.id)).map(task => task.id),
          },
        })
        return { ...model, menuOpen: false }
      }
      case 'Transfer': return running ? model : { ...model, transfer: 'import', message: null }
      case 'Remove': return running || tree === undefined ? model : { ...model, transfer: 'remove', deleteTarget: tree, message: null }
      case 'CloseTransfer': return { ...model, transfer: null, deleteTarget: null }
      case 'Imported':
        update({ tree: message.tree, tab: 'tasks', details: { ...state.details, tasks: [] } })
        return { ...model, transfer: null, message: message.warning ? $.props.t('treeNotifyUnknown') : null }
      case 'Removed': return { ...model, transfer: null, message: message.warning ? $.props.t('treeNotifyUnknown') : null }
      case 'Message': return { ...model, message: message.message }
    }
  },
  view: (h, model) => {
    const { sessionId, view, state, now, decimals, segmented = true, update, toggle, openTask, requestTask, playback, running,
      importTree, removeTree, t } = h.props
    const tree = view.trees.find(item => item.id === (state.tree ?? view.activeTreeId))
    const missing = state.tree !== null && tree === undefined
    const treeIndex = view.trees.findIndex(item => item.id === tree?.id)
    const single = view.trees.length === 1 && tree !== undefined
    const previous = view.trees[treeIndex - 1]
    const next = view.trees[treeIndex + 1]
    const select = (value: Tree) => { update({ tree: value.id }) }
    const measures = measureAll(tree?.tasks ?? [], segmented)
    const priorities = prioritiesOf(tree?.tasks ?? [])
    const parents = new Set(tree?.tasks.filter(task => task.status !== 'retired').map(task => task.parent))
    const overall = measures.get(null)
    const leaves = tree?.tasks.filter(item => item.status !== 'retired' && !parents.has(item.id)) ?? []
    const done = leaves.filter(item => item.status === 'done').length
    const working = overall?.status === 'active' && running
    const observedAt = !working && tree !== undefined
      ? Math.max(tree.createdAt, ...tree.tasks.map(item => item.updatedAt))
      : now
    const elapsed = tree === undefined ? 0 : Math.max(0, observedAt - tree.createdAt)
    const remaining = overall === undefined || overall.progress <= 0
      ? null
      : (elapsed * (1 - overall.progress)) / overall.progress
    const remainingText = remaining === null
      ? t('unknown')
      : `≈${formatMinutes(Math.max(1, Math.round(remaining / MINUTE_MS)))}`
    const estimateHint = `${t('estimateCalculated')}: ${remainingText}\n\n${t('estimateHint')}`
    const collapsed = tree !== undefined && Object.hasOwn(state.collapsed, tree.id) ? state.collapsed[tree.id] : undefined
    const rows = tree === undefined ? [] : taskRows(h, {
      update, toggle, openTask, decimals, t, tree, measures, parents, priorities, collapsed,
    }, null)
    return h.section.class('timeline-task-tree').attr('aria-label', t('tasks')).children(
      h.nav.class('timeline-tree-navigation').attr('aria-label', t('taskTreeChoice'))
        .attr('data-single', single ? 'true' : undefined).children(
          view.trees.length === 0 || missing ? null : h.span.style({ display: 'contents' }).children(
            single ? null : Button(h, { className: 'timeline-icon-button' })
              .attr('aria-label', t('previousTree')).attr('title', t('previousTree'))
              .attr('disabled', previous === undefined ? 'true' : undefined)
              .on('click', () => { if (previous !== undefined) select(previous) })
              .children(IconChevronLeftOutlineRegular(h, { props: { size: 18 } })),
            h.div.class('timeline-tree-label').children(
              h.div.class('timeline-tree-picker').children(
                h.select.attr('aria-label', t('taskTreeChoice')).prop('value', tree?.id ?? '')
                  .on('change', (event) => {
                    const selected = view.trees.find(item => item.id === event.value)
                    if (selected !== undefined) select(selected)
                    return undefined
                  })
                  .children(view.trees.map(item => h.option.key(item.id).attr('value', item.id).children(item.title))),
              ),
              single ? null : h.small.children(`${treeIndex + 1} / ${view.trees.length}`),
            ),
            single ? null : Button(h, { className: 'timeline-icon-button' })
              .attr('aria-label', t('nextTree')).attr('title', t('nextTree'))
              .attr('disabled', next === undefined ? 'true' : undefined)
              .on('click', () => { if (next !== undefined) select(next) })
              .children(IconChevronRightOutlineRegular(h, { props: { size: 18 } })),
          ),
          h.div.class('timeline-tree-actions').children(
            Menu(h, {
              props: {
                open: model.menuOpen,
                items: [
                  ...(tree?.tasks.some(task => parents.has(task.id))
                    ? [{ id: 'expand', label: t('expandAll') }, { id: 'collapse', label: t('collapseAll') }]
                    : []),
                  { id: 'import', label: t('importTree'), disabled: running },
                  ...(tree === undefined ? [] : [
                    { id: 'export', label: t('exportTree') },
                    { id: 'remove', label: t('deleteTree'), danger: true, disabled: running },
                  ]),
                ],
                align: 'end',
                portal: true,
                compact: true,
                autoFocus: true,
              },
              onEmit: {
                RequestedClose: () => Message.CloseMenu(),
                Selected: ({ id }) => Message.Select({ id }),
                SearchChanged: () => Message.CloseMenu(),
              },
              view: menu => h.span.style({ display: 'contents' }).children(
                menu.trigger(Button(h, { className: 'timeline-icon-button' })
                  .attr('aria-label', t('treeActions')).attr('title', t('treeActions'))
                  .attr('aria-haspopup', 'menu').attr('aria-expanded', model.menuOpen ? 'true' : 'false')
                  .on('click', Message.ToggleMenu())
                  .children(IconEllipsisOutlineRegular(h, { props: { size: 18 } }))),
                MenuPopup(h, menu, {
                  label: (_, item) => h.span.children(
                    item.id === 'import' ? IconPlusOutlineRegular(h, { props: { size: 16 } })
                      : item.id === 'export' ? IconDownloadOutlineRegular(h, { props: { size: 16 } })
                        : item.id === 'remove' ? IconTrashOutlineRegular(h, { props: { size: 16 } })
                          : item.id === 'expand' ? IconChevronDownOutlineRegular(h, { props: { size: 16 } })
                            : IconChevronRightOutlineRegular(h, { props: { size: 16 } }),
                    item.label,
                  ),
                }),
              ),
            }),
          ),
        ),
      model.message !== null && h.p.class('timeline-error').attr('role', 'alert').children(model.message),
      TreeTransfer(h, {
        key: String(model.transfer),
        props: {
          sessionId,
          mode: model.transfer,
          tree: model.transfer === 'remove'
            ? (view.trees.find(item => item.id === model.deleteTarget?.id) ?? model.deleteTarget ?? undefined)
            : tree,
          view,
          running,
          decimals,
          close: () => { model.bus.send(Message.CloseTransfer()) },
          importTree,
          removeTree,
          imported: (tree, warning) => { model.bus.send(Message.Imported({ tree, warning })) },
          removed: (warning) => { model.bus.send(Message.Removed({ warning })) },
          t,
        },
      }),
      tree === undefined
        ? h.div.class('timeline-empty').children(missing
          ? h.span.style({ display: 'contents' }).children(
            h.p.attr('role', 'status').children(t('treeUnavailable')),
            view.activeTreeId === null ? null : Button(h, { variant: 'outline' })
              .on('click', () => { update({ tree: null }) }).children(t('openActiveTree')),
          )
          : h.span.style({ display: 'contents' }).children(
            h.p.children(t('emptyTasks')),
            h.p.class('timeline-muted').children(t('planHint')),
            Button(h, { variant: 'outline' }).attr('disabled', running ? 'true' : undefined)
              .attr('title', running ? t('treeIdleRequired') : undefined)
              .on('click', Message.Transfer({ mode: 'import' })).children(t('importTree')),
          ))
        : h.span.style({ display: 'contents' }).children(
          h.div.class('timeline-overview').attr('data-status', overall?.status ?? 'pending').children(
            h.div.class('timeline-overview-title').children(
              h.strong.children(t('progress')),
              Tag(h, { tone: statusTones[overall?.status ?? 'pending'] }).children(t(overall?.status ?? 'pending')),
            ),
            TaskActions(h, {
              props: {
                playback,
                tree,
                status: overall?.status ?? 'pending',
                request: requestTask,
                t,
                children: h.span.style({ display: 'contents' }).children(
                  Progress(h, {
                    props: {
                      label: t('progress'), value: overall?.progress ?? 0, status: overall?.status ?? 'pending',
                      decimals, parts: overall?.parts, t,
                    },
                  }),
                  h.strong.children(
                    formatProgress(overall?.progress ?? 0, decimals),
                    h.span.children('%'),
                  ),
                ) as never,
              },
            }),
            h.div.class('timeline-task-stats').children(
              h.span.children(`${done}/${leaves.length} ${t('leafTasks')}`),
              h.span.children(
                `${t('elapsed')}: ${formatMinutes(Math.floor(elapsed / MINUTE_MS))}`,
                working && h.span.style({ display: 'contents' }).children(
                  ' · ',
                  h.span.class('timeline-eta').children(
                    `${t('remaining')}: ${remainingText}`,
                    Tooltip(h, {
                      props: { label: estimateHint, side: 'top', maxWidth: 320, portal: true, openOnClick: true },
                      view: tip => h.span.style({ display: 'contents' }).children(
                        tip.trigger(Button(h, { className: 'timeline-icon-button timeline-estimate-help' })
                          .attr('aria-label', t('estimateHelp'))
                          .children(IconQuestionOutlineRegular(h, { props: { size: 14 } }))),
                        tip.open ? tip.popup(h.span) : null,
                      ),
                    }),
                  ),
                ),
              ),
            ),
          ),
          h.ul.class('timeline-tasks').children(rows),
        ),
    )
  },
})
