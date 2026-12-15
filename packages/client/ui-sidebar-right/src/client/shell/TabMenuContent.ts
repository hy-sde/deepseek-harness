/** Preserve existing tab-menu extensions under the clicked Session's retained scope. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { TabRecord } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SidebarSessionViewSnapshot } from '../session-views.ts'

/** Injected retained views for one menu seat. */
export interface TabMenuContentInjected {
  sources: { views: ObservableSnapshot<readonly SidebarSessionViewSnapshot[]> }
}

/** Full props of the tab-menu content seat. */
export type TabMenuContentProps =
  PropsRuntime<'contextMenu.content'>
  & PropsRenderSlots<'sidebar.right.tab.menu.item'>
  & InjectFace<TabMenuContentInjected>

const viewsRead = atomRead('TabMenuContent.views', (value: readonly SidebarSessionViewSnapshot[]) => value)

interface MenuTarget {
  readonly kind: string
}

/**
 * Render the existing plugin menu rows under the clicked Session's retained scope.
 * @param props - clicked tab and already retained view.
 * @returns existing plugin menu rows.
 */
export const TabMenuContent = Html.component({
  name: 'TabMenuContent',
  props: componentProps<TabMenuContentProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { views: { owner: viewsRead, select: (_model, props) => props.sources.views } },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const target = h.props.target as MenuTarget & {
      readonly value: { readonly sessionId: string; readonly tab: TabRecord }
    }
    if (target.kind !== 'tab') return h.span
    const view = h.reads.views.find(candidate => candidate.sessionId === target.value.sessionId)
    if (view === undefined) return h.span
    const dismiss = h.props.dismiss
    const tab = target.value.tab
    return h.span.children(
      h.props.SessionArea(h, {
        session: view.reference,
        owner: {},
        children: (inner, innerProps) => innerProps.renderSlot(inner, 'sidebar.right.tab.menu.item', { tab, dismiss }),
        empty: inner => inner.span,
      }),
    )
  },
})
