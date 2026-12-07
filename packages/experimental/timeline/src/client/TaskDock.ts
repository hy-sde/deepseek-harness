/** Keep the active plan visible beside the composer. */
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { PropsStore } from '@deepseek-ai/dsh-client-store'
import { Button, IconCloseOutlineRegular, IconRightUpOutlineRegular, Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'


import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { Config } from '../config.ts'
import type { Tree, TimelineView } from '../records.ts'
import { measureAll } from '../tasks.ts'
import { Progress, formatProgress } from './Progress.ts'
import type { createViewStore, ViewState } from './store.ts'
import type { TreeTransferActions } from './TreeTransfer.ts'

/** Settings source and the tree-removal/toggle actions the dock calls. */
export interface TaskDockInjected extends Pick<TreeTransferActions, 'removeTree'> {
  sources: { settings: HostObservable<ConfigFormSnapshot<Config>> }
  toggleSidebar: (showingTree: boolean) => void
}

/** Full props of the composer task strip. */
export type TaskDockProps = PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'timeline'>
  & PropsStore<ReturnType<typeof createViewStore>>
  & InjectFace<TaskDockInjected>

const SettingsRead = atomRead('TimelineTaskDock.settings', (value: ConfigFormSnapshot<Config>) => value)
const StoreRead = atomRead('TimelineTaskDock.store', (value: ViewState) => value)
const ProjectionRead = atomRead('TimelineTaskDock.projection', (value: TimelineView | undefined) => value)
const SessionRead = atomRead('TimelineTaskDock.session', (value: SessionSnapshot) => value)

const Message = UiSchema.TaggedEnum({
  Toggle: { tree: componentProps<Tree>(), showingTree: Schema.Boolean },
  Remove: { tree: componentProps<Tree>() },
  RemoveFailed: { tree: componentProps<Tree['id']>() },
  RemoveDone: {},
})

const RemoveTree = Command.make('TimelineTaskDock.remove', {
  args: {
    tree: componentProps<Tree['id']>(),
    removeTree: componentProps<TreeTransferActions['removeTree']>(),
    forgetTree: componentProps<(tree: Tree['id']) => void>(),
  },
}, ({ tree, removeTree, forgetTree }) => Effect.match(Effect.tryPromise(() => removeTree(tree)), {
  onFailure: (): typeof Message.Type => Message.RemoveFailed({ tree }),
  onSuccess: () => { forgetTree(tree); return Message.RemoveDone() },
}))

/** Strip beside the composer: title, progress, open/close, and draft removal. */
export const TaskDock = Html.component({
  name: 'TimelineTaskDock',
  props: componentProps<TaskDockProps>(),
  model: Schema.Struct({
    removing: Schema.Boolean,
    failed: Schema.NullOr(componentProps<{ sessionId: string; tree: Tree['id'] }>()),
  }),
  message: Message,
  reads: {
    settings: { owner: SettingsRead, select: (_model, props) => props.sources.settings },
    store: { owner: StoreRead, select: (_model, props) => props.store },
    timeline: { owner: ProjectionRead, select: (_model, props) => props.keyedSources.projection('timeline') },
    session: { owner: SessionRead, select: (_model, props) => props.sources.session },
  },
}).make({
  init: () => ({ removing: false, failed: null }),
  update: ($, message) => {
    const model = $.model
    if (message._tag === 'Toggle') {
      $.props.actions.update({
        tree: message.tree.id,
        tab: 'tasks',
        details: { ...$.reads.store.details, tasks: [] },
      })
      $.props.toggleSidebar(message.showingTree)
      return model
    }
    if (message._tag === 'Remove') {
      if (model.removing) return model
      return $.set({ removing: true, failed: null }).run(RemoveTree.make({
        tree: message.tree.id,
        removeTree: $.props.removeTree,
        forgetTree: $.props.actions.forgetTree,
      }))
    }
    if (message._tag === 'RemoveFailed') {
      return { ...model, removing: false, failed: { sessionId: $.props.sessionId, tree: message.tree } }
    }
    return { ...model, removing: false, failed: null }
  },
  view: (h, model) => {
    const { sessionId, t } = h.props
    const view = h.reads.timeline
    const tree = view?.trees.find(item => item.id === view.activeTreeId)
    const state = h.reads.store
    const settings = h.reads.settings
    const decimals = settings.value?.progressDecimals ?? 2
    const segmented = settings.value?.segmentedProgress ?? true
    const overall = tree === undefined ? undefined : measureAll(tree.tasks, segmented).get(null)
    const session = h.reads.session
    const draft = session.blank && !session.running && !session.awaitingFirstTurn
      && session.pendingSubmissions.length === 0
    const removeFailed = model.failed?.sessionId === sessionId && model.failed.tree === tree?.id
    const showingTree = tree !== undefined
      && (state.tree ?? view?.activeTreeId) === tree.id
      && state.tab === 'tasks'
      && state.details.tasks.length === 0
    if (view === undefined || tree === undefined) return h.span.attr('hidden', '')
    const progress = overall?.progress ?? 0
    return h.section.class('timeline-dock').attr('aria-label', t('tasks'))
      .attr('data-current-tree', showingTree ? 'true' : 'false').children(
        h.div.class('timeline-dock-bar').attr('data-status', overall?.status ?? 'pending')
          .on('click', Message.Toggle({ tree, showingTree })).children(
            Tooltip(h, {
              key: 'title',
              props: { label: tree.title, side: 'top', portal: true, delayMs: 500 },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.span.class('timeline-dock-title').children(tree.title)),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
            Progress(h, {
              props: { value: progress, status: overall?.status ?? 'pending', label: t('progress'), decimals, parts: overall?.parts, t },
            }),
            h.span.class('timeline-dock-percent').children(`${formatProgress(progress, decimals)}%`),
            Tooltip(h, {
              key: 'open',
              props: { label: t('tasks'), side: 'top', align: 'end', portal: true, delayMs: 500 },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(Button(h, { size: 'sm', className: 'timeline-dock-action timeline-dock-toggle' })
                  .children(
                    h.span.class('timeline-dock-label timeline-dock-open').children(t('openTaskTree')),
                    h.span.class('timeline-dock-label timeline-dock-close').children(t('closeTaskTree')),
                    IconRightUpOutlineRegular(h, { props: { size: 16 } }),
                  )),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
            draft && h.span.style({ display: 'contents' })
              .on('click', Message.Remove({ tree })).children(
                Tooltip(h, {
                  key: 'remove',
                  props: { label: t(removeFailed ? 'draftRemoveFailed' : 'removeDraftTree'), side: 'top', portal: true },
                  view: tip => h.span.style({ display: 'contents' }).children(
                    tip.trigger(Button(h, { size: 'sm', className: 'timeline-dock-action timeline-dock-remove' })
                      .attr('aria-label', t(removeFailed ? 'draftRemoveFailed' : 'removeDraftTree'))
                      .attr('disabled', model.removing ? 'true' : undefined)
                      .children(IconCloseOutlineRegular(h, { props: { size: 16 } }))),
                    tip.open ? tip.popup(h.span) : null,
                  ),
                }),
              ),
            h.span.class('timeline-dock-highlight').attr('aria-hidden', 'true'),
          ),
      )
  },
})
