/**
 * The task tab's chip: the shown task's stored title, or the detail label while
 * the shared catalog has no row for it yet.
 *
 * A restored record carries no navigation parameters, so the chip resolves the
 * same provider-owned binding its body does and keeps naming the shown task.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { Atom } from 'effect/reactivity'
import { IconClockOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightNavigationParams, SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import type { CatalogSnapshot } from './catalog-source.ts'
import { taskName } from './schedule-format.ts'
import type { TaskTabBindings, TaskTabPage } from './task-tab-bindings.ts'
import { resolveTaskTabTarget } from './task-tab-target.ts'
import css from './TaskManagerPage.module.css'

/** One live tab record as the title seat receives it. */
export interface ScheduleTaskTabTitleRecord extends TaskTabPage {
  readonly navigation: { readonly params: SidebarRightNavigationParams; readonly revision: number }
}

/** The catalog row the chip reads. */
export interface ScheduleTaskTabTitleInjected {
  readonly sources: {
    readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>>
  }
  /** Durable binding from one task tab page to the task it last showed. */
  readonly taskBindings: TaskTabBindings
}

/** Props of the task tab's chip. */
export type ScheduleTaskTabTitleProps = ComposedProps<
  'sidebar.right.pane.tab.title',
  string,
  never,
  undefined,
  ScheduleTaskTabTitleInjected,
  never,
  'schedule.manager'
> & {
  readonly sources: { readonly tabInfo: Atom.Atom<SidebarRightTabInfo | undefined> }
  readonly tab?: ScheduleTaskTabTitleRecord | undefined
  readonly hookContext?: unknown
}

const StoredCatalog = atomRead('ScheduleTaskTabTitle.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)

/** Narrow a renderer-supplied hook context to this page's tab record. */
function tabOf(props: ScheduleTaskTabTitleProps): ScheduleTaskTabTitleRecord | undefined {
  if (props.tab !== undefined) return props.tab
  const context = props.hookContext
  if (typeof context !== 'object' || context === null) return undefined
  if ('tab' in context) {
    const tab = context.tab
    if (typeof tab === 'object' && tab !== null && 'id' in tab && 'kind' in tab && 'contentId' in tab
      && 'navigation' in tab) return tab as ScheduleTaskTabTitleRecord
  }
  return undefined
}

/**
 * Render the clock glyph and the named task's stored title as the chip text.
 */
export const ScheduleTaskTabTitle = Html.component({
  name: 'ScheduleTaskTabTitle',
  props: componentProps<ScheduleTaskTabTitleProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    catalog: { owner: StoredCatalog, select: (_model, props) => props.sources.catalog },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const target = tabOf(h.props)
    const records = h.reads.catalog.records
    const params = target === undefined
      ? undefined
      : resolveTaskTabTarget(h.props.sessionId, target, h.props.taskBindings).params
    const record = params === undefined ? undefined : records.find(item => item.id === params.id)
    return h.span.style({ display: 'contents' }).children(
      IconClockOutlineRegular(h, { props: { size: 16, className: css.tabTitleIcon } }),
      record === undefined ? h.props.t('detail.label') : taskName(record),
    )
  },
})
