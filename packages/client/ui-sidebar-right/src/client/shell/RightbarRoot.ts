/** Retained Session subtrees keep their own authorized render capabilities. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SidebarSessionViewSnapshot } from '../session-views.ts'
import type {} from '../contract/slots.ts'
import css from './SidebarRight.module.css'

/** Registration-side session views and view-mount capability of the rightbar root. */
export interface RightbarRootInjected {
  readonly sources: { readonly views: HostObservable<readonly SidebarSessionViewSnapshot[]> }
  readonly mountView: (reference: SessionReference) => () => void
}
type RootProps = PropsRuntime<'rightbar'> & PropsRenderFactories & PropsRenderSlots<'rightbar.session'> & InjectFace<RightbarRootInjected>
const Views = atomRead('RightbarRoot.views', (views: readonly SidebarSessionViewSnapshot[]) => views)
const Visible = atomRead('RightbarRoot.visible', (info: { activePanelId: string | null }) => info.activePanelId === null)
const RetainView = Mount.make('RightbarRoot.retainView', {
  args: { reference: componentProps<SessionReference>(), mountView: componentProps<RightbarRootInjected['mountView']>() },
}, (_node: HTMLDivElement, { reference, mountView }) => Effect.acquireRelease(
  Effect.sync(() => mountView(reference)), release => Effect.sync(release),
).pipe(Effect.as(Component.noop)))

/** Rightbar root retaining one authorized render subtree per visible session view. */
export const RightbarRoot = Html.component({
  name: 'RightbarRoot', props: componentProps<RootProps>(), model: Schema.Null, message: Schema.Never,
  reads: {
    views: { owner: Views, select: (_model, props) => props.sources.views },
    visible: { owner: Visible, select: (_model, props) => props.sources.panelInfo },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.div.style({ display: 'contents' }).children(...h.reads.views.map((view) => {
    const { SessionArea, width, viewportWidth, canShow, mountView } = h.props
    const active = h.reads.visible && view.selected
    return h.div.key(view.sessionId).class(css.session).prop('hidden', !active)
      .attr('data-sidebar-right-session', view.sessionId)
      .onMount(RetainView({ reference: view.reference, mountView }))
      .children(SessionArea(h, {
        session: view.reference, owner: { width, viewportWidth, canShow, active, retainTab: view.retainTab },
        children: (scopedH, scoped) => scoped.renderSlot(scopedH, 'rightbar.session', {
          width: scoped.width, viewportWidth: scoped.viewportWidth, canShow: scoped.canShow,
          active: scoped.active, retainTab: scoped.retainTab,
        }),
      }))
  })),
})
