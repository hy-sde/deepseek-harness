/**
 * The task tab's body: one retained task's detail in the right Sidebar.
 *
 * The tab's layout record stores nothing durable. It selects its task from the
 * shared Host catalog by the navigation parameters it was opened with and
 * renders the same `TaskDetail` component the Tasks page renders. A record
 * restored by a reload carries no parameters, so the body falls back to the
 * provider-owned binding the navigation wrote.
 */
import { Component, Command, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { Atom } from 'effect/reactivity'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { IconClockOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { CatalogSnapshot } from './catalog-source.ts'
import { CatalogFeedback } from './CatalogFeedback.ts'
import type { StoredEditorDraft, TaskDetailInjected, TaskDetailTab } from './TaskDetail.ts'
import { TaskDetail, resolveTaskDetail } from './TaskDetail.ts'
import type { TaskTabBindings, TaskTabPage, TaskTabTarget } from './task-tab-bindings.ts'
import type { createEditorStore } from './editor-store.ts'
import { resolveTaskTabTarget } from './task-tab-target.ts'
import css from './TaskManagerPage.module.css'

/** The Host task catalog the body, its chip, and the Tasks page all read. */
export interface ScheduleTaskCatalogInjected {
  /** Shared Host task catalog with its query and deletion state, plus the lists the detail reads. */
  readonly sources: {
    readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>>
    readonly sessions: HostObservable<SessionListState>
    readonly workspaces: HostObservable<WorkspaceSnapshot>
  }
}

/** The provider-owned recovery a restored tab page resolves its task through. */
export interface ScheduleTaskBindingInjected {
  /** Durable binding from one task tab page to the task it last showed. */
  readonly taskBindings: TaskTabBindings
}

/** Everything the task tab's body needs injected. */
export interface ScheduleTaskTabInjected extends TaskDetailInjected, ScheduleTaskCatalogInjected, ScheduleTaskBindingInjected {}

/** Props of the task tab's body: the tab it draws, localized copy, and its catalog face. */
export type ScheduleTaskTabProps = ComposedProps<
  'sidebar.right.pane.tab',
  string,
  never,
  ReturnType<typeof createEditorStore>,
  ScheduleTaskTabInjected,
  never,
  'schedule.manager'
> & { readonly sources: { readonly tabInfo: Atom.Atom<SidebarRightTabInfo | undefined> } }

interface TaskTabModel {
  readonly tab: TaskDetailTab
  readonly confirmId: ScheduleCatalogEntry['id'] | null
  readonly retained: ScheduleCatalogEntry | null
  readonly baseline: { revision: number | undefined; request: number }
  readonly capture: { initialized: boolean }
}

const StoredCatalog = atomRead('ScheduleTaskTab.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)
const StoredTabInfo = atomRead('ScheduleTaskTab.tabInfo', (value: SidebarRightTabInfo | undefined) => value)
const StoredDrafts = atomRead('ScheduleTaskTab.drafts', (value: { readonly drafts: Record<string, unknown> }) => value.drafts)

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('SetTab'), tab: Schema.Literals(['rule', 'records']) }),
  Schema.Struct({ _tag: Schema.Literal('SetConfirm'), id: Schema.NullOr(componentProps<ScheduleCatalogEntry['id']>()) }),
  Schema.Struct({ _tag: Schema.Literal('SetRetained'), task: Schema.NullOr(componentProps<ScheduleCatalogEntry>()) }),
  Schema.Struct({ _tag: Schema.Literal('CloseTab') }),
  Schema.Struct({ _tag: Schema.Literal('Retry') }),
])

const Retry = Command.make(
  'ScheduleTaskTab.Retry',
  { args: { run: componentProps<() => Promise<void>>() } },
  ({ run }) => Effect.promise(run).pipe(Effect.catch(() => Effect.void), Effect.as(Component.noop)),
)

const CloseTab = Command.make(
  'ScheduleTaskTab.CloseTab',
  { args: { run: componentProps<() => void>() } },
  ({ run }) => Effect.sync(() => { run(); return Component.noop }),
)

/** Persist or forget this tab's navigation binding without a render-looping effect. */
const SyncBinding = Mount.makeStream(
  'ScheduleTaskTab.SyncBinding',
  {
    args: {
      taskBindings: componentProps<TaskTabBindings>(),
      sessionId: componentProps<SessionId>(),
      page: componentProps<TaskTabPage>(),
      navigated: Schema.Boolean,
      navigation: Schema.optional(componentProps<NonNullable<TaskTabTarget>>()),
      recovered: Schema.Boolean,
      answered: Schema.Boolean,
      hasRecord: Schema.Boolean,
      retrying: Schema.Boolean,
      request: Schema.Number,
      onRetry: componentProps<(since?: number) => Promise<void>>(),
    },
  },
  (_element, initial) => Stream.fromEffect(Effect.sync(() => {
    if (initial.navigation !== undefined && initial.navigated) {
      initial.taskBindings.write(initial.sessionId, initial.page, initial.navigation)
    }
    if (initial.recovered && ! initial.navigated && initial.answered && ! initial.hasRecord) {
      initial.taskBindings.forget(initial.sessionId, initial.page)
    }
    if (initial.retrying) void initial.onRetry(initial.request)
    return Component.noop
  })),
)

/** The task tab's body. */
export const ScheduleTaskTab = Html.component({
  name: 'ScheduleTaskTab',
  props: componentProps<ScheduleTaskTabProps>(),
  model: componentProps<TaskTabModel>(),
  message: Message,
  reads: {
    catalog: { owner: StoredCatalog, select: (_model, props) => props.sources.catalog },
    drafts: { owner: StoredDrafts, select: (_model, props) => props.store },
    tabInfo: { owner: StoredTabInfo, select: (_model, props) => props.sources.tabInfo },
  },
}).make({
  init: () => ({
    tab: 'rule', confirmId: null, retained: null,
    baseline: { revision: undefined, request: 0 },
    capture: { initialized: false },
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'SetTab': return $.evolve({ tab: message.tab })
      case 'SetConfirm': return $.evolve({ confirmId: message.id })
      case 'SetRetained': return $.evolve({ retained: message.task })
      case 'CloseTab': {
        const info = $.reads.tabInfo
        if (info === undefined) return $.model
        return $.run(CloseTab.make({ run: () => { info.tab.actions.close() } }))
      }
      case 'Retry': return $.run(Retry.make({ run: () => $.props.onRetry() }))
    }
  },
  view: (h, model) => {
    const props = h.props
    const catalog = h.reads.catalog
    const info = h.reads.tabInfo
    if (info === undefined) {
      return h.div.class(css.tabBody ?? false).children(
        CatalogFeedback(h, { status: catalog.status, populated: false, onRetry: props.onRetry, t: props.t }),
      )
    }
    const tab = info.tab
    const page: TaskTabPage = { id: tab.id, kind: tab.kind, contentId: tab.contentId }
    const { navigated, navigation, recovered, params } = resolveTaskTabTarget(props.sessionId, tab, props.taskBindings)
    const navigationRevision = navigated ? tab.navigation.revision : undefined
    if (model.baseline.revision !== navigationRevision) {
      model.baseline.revision = navigationRevision
      model.baseline.request = catalog.readRequest
    }
    const answered = catalog.settled && catalog.readSettled > model.baseline.request
    const stored = params === undefined
      ? undefined
      : h.reads.drafts[`task:${params.id}`] as StoredEditorDraft | undefined
    const detail = resolveTaskDetail(catalog, params?.id, stored, model.retained)
    const catalogRecord = detail.record
    const retrying = detail.task === undefined && !answered
    return h.div
      .class(css.tabBody ?? false)
      .onMount(SyncBinding({
        taskBindings: props.taskBindings,
        sessionId: props.sessionId,
        page,
        navigated,
        navigation,
        recovered: recovered !== undefined,
        answered,
        hasRecord: catalogRecord !== undefined,
        retrying,
        request: model.baseline.request,
        onRetry: props.onRetry,
      }))
      .children((() => {
        if (detail.task !== undefined) {
          return TaskDetail(h, {
            key: `task:${detail.task.id}`,
            props: {
              ...props,
              id: `${h.id('task-tab')}-detail`,
              status: catalog.status,
              deleting: catalog.deleting,
              tab: model.tab,
              confirmId: model.confirmId,
              closable: false,
              task: detail.task,
              authoritative: catalogRecord !== undefined,
            },
            onEmit: {
              Closed: () => ({ _tag: 'CloseTab' }),
              Deleted: () => ({ _tag: 'CloseTab' }),
              Created: ({ task }) => ({ _tag: 'SetRetained', task }),
              TabChanged: ({ tab: next }) => ({ _tag: 'SetTab', tab: next }),
              ConfirmRequested: ({ id }) => ({ _tag: 'SetConfirm', id }),
              ConfirmDismissed: () => ({ _tag: 'SetConfirm', id: null }),
              RetainChanged: ({ task }) => ({ _tag: 'SetRetained', task }),
            },
          })
        }
        if (answered) {
          return h.div.class(css.empty ?? false).attr('role', 'status').children(
            IconClockOutlineRegular(h, { props: { size: 24, className: css.emptyGlyph } }),
            h.h3.children(props.t('detail.missing')),
          )
        }
        return CatalogFeedback(h, {
          status: catalog.status === 'ready' ? 'loading' : catalog.status,
          populated: false,
          onRetry: props.onRetry,
          t: props.t,
        })
      })())
  },
})
