/**
 * Effect twin of {@link ../TabMenuContent.tsx | TabMenuContent}: the tab
 * context menu's content seat, the owning session's tab-menu-item entries.
 *
 * The React twin reads the views list through the injected `hooks.views`
 * face; the twin receives the resolved list as a prop. The session scope
 * stays React-owned until close-out: the twin renders the entries directly
 * beside a `sessionProvider` callback the owner supplies (the React twin
 * wraps its slot in `SessionProvider`).
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { SidebarSessionViewSnapshot } from '../session-views.ts'

/** The menu seat's resolved faces. */
export interface TabMenuContentEffectProps {
  /** The context-menu target the seat renders for; non-tab targets render nothing. */
  readonly target:
    | { readonly kind: 'tab'; readonly value: { readonly sessionId: string; readonly tab: { readonly id: string } } }
    | { readonly kind: string }
  /** Resolved view snapshots in mount order. */
  readonly views: readonly SidebarSessionViewSnapshot[]
  /** One view's SessionProvider-equivalent renderer. */
  readonly sessionProvider: (reference: SidebarSessionViewSnapshot['reference'], content: unknown) => unknown
  /** The tab-menu-item slot's renderer. */
  readonly renderItems: (props: { readonly tab: { readonly id: string }; readonly dismiss: () => void }) => unknown
  /** The context menu's dismissal callback. */
  readonly dismiss: () => void
}

/** The owning session's tab menu entries for a tab target; nothing for other targets. */
export const TabMenuContentEffect = Html.component({
  name: 'TabMenuContentEffect',
  props: Schema.Struct({
    target: Schema.Unknown,
    views: Schema.Unknown,
    sessionProvider: Schema.Unknown,
    renderItems: Schema.Unknown,
    dismiss: Schema.Unknown,
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: (h, _model) => {
    const props = h.props as unknown as TabMenuContentEffectProps
    if (props.target.kind !== 'tab') return h.span
    const target = props.target as Extract<TabMenuContentEffectProps['target'], { readonly kind: 'tab' }>
    const view = props.views.find(candidate => candidate.sessionId === target.value.sessionId)
    if (view === undefined) return h.span
    const sessionProvider = props.sessionProvider
    const renderItems = props.renderItems
    const dismiss = props.dismiss
    return h.span.children(
      sessionProvider(view.reference, renderItems({ tab: target.value.tab, dismiss }) as never) as never,
    )
  },
})
