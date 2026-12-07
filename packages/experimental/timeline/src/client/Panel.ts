/** Right-sidebar Timeline page: task tree, reports, and detail history. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { PropsStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { Config } from '../config.ts'
import { defaultReportCadence } from '../policy.ts'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { createViewStore, ViewState } from './store.ts'
import { emptyDraft } from './store.ts'
import { Schedule } from './Schedule.ts'
import { TaskTree } from './TaskTree.ts'
import { Details } from './Details.ts'
import type { DetailTarget } from './navigation.ts'
import type { AnnotationRequest, PriorityRequest, TaskRequest } from './actions.ts'
import { DiscussionHistory } from './Annotations.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TreeTransferActions } from './TreeTransfer.ts'
import type { TimelineView } from '../records.ts'

/** Sources and actions injected by the client plugin. */
export interface PanelInjected extends TreeTransferActions {
  sources: {
    clock: HostObservable<number>
    locale: HostObservable<{ active: string }>
    settings: HostObservable<ConfigFormSnapshot<Config>>
    selection: HostObservable<SessionId | null>
  }
  requestTask: (request: TaskRequest) => Promise<void>
  setPriority: (request: PriorityRequest) => Promise<void>
  annotate: (request: AnnotationRequest) => Promise<{ notified: boolean }>
  consumeSelection: () => void
}

/** Full props of the Timeline sidebar page. */
export type PanelProps = PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'timeline'>
  & PropsStore<ReturnType<typeof createViewStore>>
  & InjectFace<PanelInjected>

interface PanelHandles {
  container?: HTMLElement
  restore?: { scrollTop: number; target: DetailTarget | null } | null
}

const ClockRead = atomRead('TimelinePanel.clock', (value: number) => value)
const LocaleRead = atomRead('TimelinePanel.locale', (value: { active: string }) => value)
const SettingsRead = atomRead('TimelinePanel.settings', (value: ConfigFormSnapshot<Config>) => value)
const SelectionRead = atomRead('TimelinePanel.selection', (value: SessionId | null) => value)
const TabInfoRead = atomRead('TimelinePanel.tabInfo', (value: SidebarRightTabInfo | undefined) => value)
const StoreRead = atomRead('TimelinePanel.store', (value: ViewState) => value)
const ProjectionRead = atomRead('TimelinePanel.projection', (value: TimelineView | undefined) => value)
const SessionRead = atomRead('TimelinePanel.session', (value: SessionSnapshot) => value)

/** Focus and scroll the restored page position after navigation. */
const Message = UiSchema.TaggedEnum({ Lifecycle: {} })

const PanelLifecycle = Mount.makeStream('TimelinePanel.lifecycle', {
  args: {
    selection: Schema.Boolean,
    pages: Schema.Number,
    handles: componentProps<PanelHandles>(),
    reset: componentProps<() => void>(),
    apply: componentProps<() => void>(),
  },
}, (node, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  initial.handles.container = node as HTMLElement
  const run = (current: typeof initial): void => {
    if (current.selection) current.reset()
    current.apply()
  }
  run(initial)
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    run(next)
    Queue.offerUnsafe(queue, Message.Lifecycle())
  }))
})))

/** The Timeline page; it owns only viewing choices, never the committed plan. */
export const Panel = Html.component({
  name: 'TimelinePanel',
  props: componentProps<PanelProps>(),
  model: Schema.Struct({ handles: componentProps<PanelHandles>() }),
  message: Message,
  reads: {
    clock: { owner: ClockRead, select: (_model, props) => props.sources.clock },
    locale: { owner: LocaleRead, select: (_model, props) => props.sources.locale },
    settings: { owner: SettingsRead, select: (_model, props) => props.sources.settings },
    selection: { owner: SelectionRead, select: (_model, props) => props.sources.selection },
    tabInfo: { owner: TabInfoRead, select: (_model, props) => props.sources.tabInfo },
    store: { owner: StoreRead, select: (_model, props) => props.store },
    timeline: { owner: ProjectionRead, select: (_model, props) => props.keyedSources.projection('timeline') },
    session: { owner: SessionRead, select: (_model, props) => props.sources.session },
  },
}).make({
  init: () => ({ handles: { restore: null } }),
  update: $ => $.model,
  view: (h, model) => {
    const { sessionId, actions, t, requestTask, setPriority, annotate, consumeSelection, importTree, removeTree } = h.props
    const locale = h.reads.locale.active
    const view = h.reads.timeline
    const settings = h.reads.settings.value
    const state = h.reads.store
    const now = h.reads.clock
    const playback = { annotations: view?.annotations ?? [], trees: view?.trees ?? [], now }
    const running = h.reads.session.running
    const selection = h.reads.selection === sessionId
    const tabInfo = h.reads.tabInfo
    const pages = state.details[state.tab]
    const page = pages.at(-1)
    const draftKey = JSON.stringify(page?.target)
    const reset = () => {
      actions.update({ tree: null, tab: 'tasks', details: { tasks: [], timeline: [] } })
      consumeSelection()
    }
    const apply = () => {
      const root = model.handles.container
      const restore = model.handles.restore
      if (root === undefined || restore === null || restore === undefined) return
      model.handles.restore = null
      const target = restore.target
      const control = target === null
        ? root.querySelector<HTMLButtonElement>('[data-detail-back]')
        : [...root.querySelectorAll<HTMLButtonElement>('[data-task-id],[data-report-id]')].find(button =>
          target.kind === 'task'
            ? button.dataset.taskId === target.task && button.dataset.treeId === target.tree
            : button.dataset.reportId === target.report)
      control?.closest('details')?.setAttribute('open', '')
      const scroller = root.querySelector<HTMLElement>('.timeline-detail-scroll') ?? root
      scroller.scrollTop = restore.scrollTop
      ;(control ?? root.querySelector<HTMLElement>('[role=tabpanel]'))?.focus({ preventScroll: true })
    }
    const open = (target: DetailTarget) => {
      const root = model.handles.container
      model.handles.restore = { scrollTop: 0, target: null }
      actions.update({
        details: {
          ...state.details,
          [state.tab]: [...pages, {
            target,
            scrollTop: (root?.querySelector<HTMLElement>('.timeline-detail-scroll') ?? root)?.scrollTop ?? 0,
          }],
        },
      })
    }
    const back = (previous: (typeof pages)[number]) => {
      model.handles.restore = previous
      actions.update({ details: { ...state.details, [state.tab]: pages.slice(0, -1) } })
    }
    const tabIds = ['tasks', 'timeline'] as const
    return h.div.class('dsh-timeline').attr('data-detail', page?.target.kind)
      .attr('data-timeline-dock-open', tabInfo?.sidebar.expanded === true && tabInfo.tab.visible ? 'true' : 'false')
      .onMount(PanelLifecycle({ selection, pages: pages.length, handles: model.handles, reset, apply }))
      .children(
        h.header.class('timeline-panel-header').children(
          h.span.children(h.strong.children(t('title')), h.small.children(t('guide'))),
        ),
        h.div.class('timeline-tabs').attr('role', 'tablist').attr('aria-label', t('title')).children(
          tabIds.map(tab => h.button.key(tab).attr('id', h.id(tab)).attr('data-tab', tab)
            .attr('role', 'tab').attr('type', 'button')
            .attr('aria-selected', state.tab === tab ? 'true' : 'false')
            .attr('aria-controls', h.id('content')).attr('tabindex', state.tab === tab ? '0' : '-1')
            .on('click', () => { actions.update({ tab }) })
            .on('keydown', (event) => {
              const index = tabIds.indexOf(tab)
              const next: ViewState['tab'] | undefined = event.key === 'Home'
                ? tabIds[0]
                : event.key === 'End'
                  ? tabIds[1]
                  : event.key === 'ArrowRight' || event.key === 'ArrowLeft'
                    ? tabIds[(index + 1) % tabIds.length]
                    : undefined
              if (next === undefined) return undefined
              actions.update({ tab: next })
              model.handles.container?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus()
              return undefined
            })
            .children(
              t(tab === 'tasks' ? 'tasks' : 'reports'),
              tab === 'timeline' && view !== undefined
                && h.span.class('timeline-tab-count').attr('aria-hidden', 'true')
                  .children(String(view.reports.filter(report => report.source !== 'no-activity').length)),
            )),
        ),
        view === undefined
          ? h.p.attr('role', 'status').children(t('loading'))
          : h.div.attr('role', 'tabpanel').attr('id', h.id('content'))
            .attr('aria-labelledby', h.id(state.tab)).attr('tabindex', '0').children(
              page !== undefined
                ? Details(h, {
                  locale,
                  view,
                  target: page.target,
                  decimals: settings?.progressDecimals ?? 2,
                  back: () => { back(page) },
                  open,
                  requestTask,
                  playback,
                  setPriority,
                  annotate,
                  annotationDraft: {
                    draft: state.drafts[draftKey] ?? emptyDraft,
                    update: (patch) => { actions.draft(draftKey, patch) },
                  },
                  t,
                })
                : state.tab === 'tasks'
                  ? TaskTree(h, {
                    props: {
                      sessionId,
                      view,
                      state,
                      now,
                      decimals: settings?.progressDecimals ?? 2,
                      segmented: settings?.segmentedProgress ?? true,
                      update: actions.update,
                      toggle: actions.toggle,
                      openTask: (tree, task) => { open({ kind: 'task', tree, task }) },
                      requestTask,
                      playback,
                      running,
                      importTree,
                      removeTree: async (tree) => {
                        const result = await removeTree(tree)
                        actions.forgetTree(tree)
                        return result
                      },
                      t,
                    },
                  })
                  : h.span.style({ display: 'contents' }).children(
                    settings?.reportsEnabled === false && h.p.class('timeline-notice').attr('role', 'status')
                      .children(t('reportsDisabled')),
                    view.error !== undefined && view.error !== '' && h.p.class('timeline-error').attr('role', 'alert')
                      .children(`${t('failed')} ${view.error}`),
                    Schedule(h, { props: {
                      locale,
                      cadence: settings ?? defaultReportCadence,
                      view,
                      state,
                      now,
                      update: actions.update,
                      openReport: (report) => { open({ kind: 'report', report }) },
                      t,
                    } }),
                  ),
              page === undefined && DiscussionHistory(h, {
                locale,
                view,
                open: state.historyOpen,
                onToggle: (historyOpen) => { actions.update({ historyOpen }) },
                t,
              }),
            ),
      )
  },
})
