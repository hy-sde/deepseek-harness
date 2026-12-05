/**
 * Effect UI port of the conversation header: same DOM shape as the React
 * {@link ./ConversationHeader.tsx | ConversationHeader} — a `header.header`
 * with `data-window-drag`, the leading slot strip, and either the empty title
 * row or the session header seat — class-for-class over the shared
 * {@link ./ConversationRoot.module.css | ConversationRoot.module.css}.
 *
 * Differences from React (documented for M6): the blank derivation reads the
 * live Session/Conversation snapshots through owner hooks; the Effect face
 * receives the resolved `blank` flag as a plain prop, and both declared slot
 * children mount at the owner (the twin renders the frame only). Close-out
 * wiring flips 'conversation.header' to this twin.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ConversationRoot.module.css'

/** Props the Effect mount binds for the header frame. */
export interface ConversationHeaderEffectProps {
  /** The already-resolved blank-session flag driving the `headerBlank` class. */
  readonly blank: boolean
}

/** The twin carries no messages; the owner recomputes `blank` per change. */
export const ConversationHeaderEffect = Html.component({
  name: 'ConversationHeaderEffect',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({ blank: Schema.Boolean }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props: ConversationHeaderEffectProps = h.props
    return h.header
      .class(props.blank ? `${css.header} ${css.headerBlank}` : css.header)
      .attr('data-window-drag', '')
  },
})
