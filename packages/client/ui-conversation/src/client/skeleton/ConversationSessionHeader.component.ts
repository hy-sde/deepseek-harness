/**
 * Effect UI port of the Session header chrome: same DOM shape as the React
 * {@link ./ConversationSession.tsx | ConversationSessionHeader} — the
 * `div.titleRow` (breadcrumb cluster, action/utility strips, corner seat)
 * plus the `div.tabs` tab strip — class-for-class over the shared
 * {@link ./ConversationRoot.module.css | ConversationRoot.module.css}.
 *
 * Differences from React (documented for M6): the ancestry, tab ledger, pin
 * state, and resize-driven visible-tab limit stay owner-derived (the Effect
 * face cannot subscribe to stores or measure rows), so the twin receives the
 * resolved tabs as plain props and renders one unconditional root `div` (the
 * classless wrapper keeps the two sibling rows without a fragment seat); slot
 * seats and the context-menu factory mount at the owner, and the overflow
 * ViewsMoreMenu (a React Menu composite) stays React-side for the dual-runtime
 * period. Tab activation arrives as a `SelectTab` message for the owner's
 * selectView. Close-out wiring flips 'conversation.session.header' to this
 * twin.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ConversationRoot.module.css'

/** One resolved header tab the owner selected from the view ledger. */
export interface ConversationSessionHeaderTab {
  /** Stable view id (FIXED_VIEW_ID first in owner ordering). */
  readonly id: string
  /** Already-localized tab label. */
  readonly label: string
  /** True when this tab is the owner-selected active view. */
  readonly active: boolean
}

/** Props the Effect mount binds for the header chrome. */
export interface ConversationSessionHeaderEffectProps {
  /** True when the blank header suppresses breadcrumbs and the tab strip. */
  readonly hideChrome: boolean
  /** Resolved, owner-ordered tabs; at most one renders the strip. */
  readonly tabs: readonly ConversationSessionHeaderTab[]
}

/** Owner-selected tab activation message. */
export type ConversationSessionHeaderEffectMessage = {
  readonly _tag: 'SelectTab'
  readonly id: string
}

/** Events the twin reports to its owner. */
export type ConversationSessionHeaderEffectEvent = ConversationSessionHeaderEffectMessage

/** The twin forwards tab activation to the owner's selectView. */
export const ConversationSessionHeaderEffect = Html.component({
  name: 'ConversationSessionHeaderEffect',
  model: Schema.Struct({}),
  message: Schema.Struct({
    _tag: Schema.Literal('SelectTab'),
    id: Schema.String,
  }),
  events: Schema.Struct({
    _tag: Schema.Literal('SelectTab'),
    id: Schema.String,
  }),
  props: Schema.Struct({
    hideChrome: Schema.Boolean,
    tabs: Schema.Array(Schema.Unknown),
  }),
}).make({
  init: () => ({}),
  // The message union carries one tag, so every message forwards as the event.
  update: ($, message) => $.emit({ _tag: 'SelectTab', id: message.id }),
  view: (h) => {
    const props = h.props as unknown as ConversationSessionHeaderEffectProps
    const tabs = props.tabs
    return h.div.class('').children(
      h.div.class(css.titleRow).children(
        props.hideChrome
          ? undefined
          : h.div.class(css.titleCluster).children(
            h.nav.class(css.crumbs).attr('aria-label', ''),
          ),
        h.div.class(css.headerCorner).attr('data-conversation-header-corner', ''),
      ),
      tabs.length > 1 && !props.hideChrome
        ? h.div.class(css.tabs).children(
          h.div
            .class(css.viewTabs)
            .attr('role', 'tablist')
            .attr('data-conversation-tabs', '')
            .children(
              ...tabs.map(tab =>
                h.button
                  .key(tab.id)
                  .class(tab.active ? `${css.tab} ${css.tabActive}` : css.tab)
                  .attr('type', 'button')
                  .attr('role', 'tab')
                  .attr('aria-selected', tab.active ? 'true' : 'false')
                  .on('click', { _tag: 'SelectTab', id: tab.id })
                  .children(h.span.class(css.tabLabel).children(tab.label)),
              ),
            ),
        )
        : undefined,
    )
  },
})
