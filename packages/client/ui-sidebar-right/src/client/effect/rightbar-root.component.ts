/**
 * Effect twin of {@link ../RightbarRoot.tsx | RightbarRoot}: the
 * root-scoped controller that keeps independent Session subtrees and hides
 * those outside the selected Conversation.
 *
 * The React twin resolves `visible` and the view list through framework
 * hooks; an Effect component cannot host those hooks, so both arrive as
 * props alongside the slot renderer (`renderSession`) and the owner's
 * `mountView` face. The twin mounts the React SessionProvider-equivalent
 * through the `sessionProvider` render callback so the retained subtrees
 * keep their session scope until the close-out flip owns the wiring.
 */
import { Effect, Schema } from 'effect'
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { css } from './shared.ts'
import type { SidebarSessionViewSnapshot } from '../session-views.ts'

/** What the twin receives instead of the React hooks: resolved root state and seat renderers. */
export interface RightbarRootEffectProps {
  /** Retained view targets in mount order. */
  readonly views: readonly SidebarSessionViewSnapshot[]
  /** Whether no panel covers the frame's right column right now. */
  readonly visible: boolean
  /** Owner face: retained mount lifetime for one view's reference; returns its disposer. */
  readonly mountView: (reference: SidebarSessionViewSnapshot['reference']) => () => void
  /** One view's SessionProvider-equivalent renderer. */
  readonly sessionProvider: (reference: SidebarSessionViewSnapshot['reference'], content: unknown) => unknown
  /** The `rightbar.session` slot's renderer. */
  readonly renderSession: (props: {
    readonly width: number
    readonly viewportWidth: number
    readonly canShow: boolean
    readonly active: boolean
    readonly retainTab: SidebarSessionViewSnapshot['retainTab'] | undefined
  }) => unknown
  /** Frame geometry shared by every retained session seat. */
  readonly width: number
  readonly viewportWidth: number
  readonly canShow: boolean
}

/** View mounting is a side effect, not state: the model stays empty. */
export const RightbarRootEffect = Html.component({
  name: 'RightbarRootEffect',
  props: Schema.Struct({
    views: Schema.Unknown,
    visible: Schema.Boolean,
    mountView: Schema.Unknown,
    sessionProvider: Schema.Unknown,
    renderSession: Schema.Unknown,
    width: Schema.Number,
    viewportWidth: Schema.Number,
    canShow: Schema.Boolean,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const props = h.props as unknown as RightbarRootEffectProps
    const mountView = props.mountView
    const sessionProvider = props.sessionProvider
    const renderSession = props.renderSession
    // The React twin mounts views in a layout effect and disposes them on
    // unmount; the twin attaches a per-view element mount whose release
    // runs the disposer exactly when the view element leaves the DOM.
    const MountDisposer = Mount.make(
      'MountDisposer',
      { args: { reference: Schema.Unknown } },
      (_node: HTMLDivElement, initial, _changes) =>
        Effect.as(
          Effect.acquireRelease(
            Effect.sync(() => mountView(initial.reference as SidebarSessionViewSnapshot['reference'])),
            disposer => Effect.sync(disposer),
          ),
          Component.noop,
        ),
    )
    return h.div.children(...props.views.map((view) => {
      const active = props.visible && view.selected
      return h.div
        .key(view.sessionId)
        .class(css.session)
        .attr('hidden', active ? undefined : 'hidden')
        .attr('data-sidebar-right-session', view.sessionId)
        .onMount(MountDisposer({ reference: view.reference }))
        .children(
          sessionProvider(view.reference, renderSession({
            width: props.width,
            viewportWidth: props.viewportWidth,
            canShow: props.canShow,
            active,
            retainTab: view.retainTab,
          }) as never) as never,
        )
    }))
  },
})
