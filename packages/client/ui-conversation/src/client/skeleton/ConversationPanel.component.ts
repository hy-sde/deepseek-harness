/**
 * Effect UI port of the root main occupant: same DOM shape as the React
 * {@link ./ConversationPanel.tsx | ConversationPanel} — the `main` slot's
 * keyed `conversation` registrant that renders the single
 * `main.conversation` child — class-for-class over the shared
 * {@link ./ConversationRoot.module.css | ConversationRoot.module.css}.
 *
 * Differences from React (documented for M6): the single slot child mounts at
 * the owner (the seat renderer arrives as an opaque prop, mirroring the
 * AppFrame twin's seat contract), and the twin renders only the mount frame.
 * Close-out wiring flips the `main` registrant's component to this twin while
 * the `main.conversation` registration flips to {@link ConversationRootEffect}.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'

/** Props the Effect mount binds for the main occupant. */
export interface ConversationPanelEffectProps {
  /** Owner-side seat renderer for the single `main.conversation` child. */
  readonly renderConversation: () => unknown
}

/** The twin carries no messages; the owner rebinds the seat per change. */
export const ConversationPanelEffect = Html.component({
  name: 'ConversationPanelEffect',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({ renderConversation: Schema.Unknown }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props as unknown as ConversationPanelEffectProps
    return h.div.class('').children(props.renderConversation() as never)
  },
})
