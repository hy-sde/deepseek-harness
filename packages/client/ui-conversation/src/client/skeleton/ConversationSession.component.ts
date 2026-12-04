/**
 * Effect UI port of the conversation view host: same DOM shape as the React
 * {@link ./DefaultConversationViews.tsx | DefaultConversationViews} — a
 * `div.viewArea` around the selected `conversation.view` entry — class-for-class
 * over the shared {@link ./ConversationRoot.module.css | ConversationRoot.module.css}.
 *
 * Differences from React (documented for M6): the blank-session gate and the
 * selected view id are owner-derived (the Effect face cannot subscribe to the
 * conversation store), and the view list mounts at the owner; the twin renders
 * the frame only, or an empty span when the session is blank (the Html view
 * face requires one element). The draft-persistence effect stays owner-side.
 * Close-out wiring flips 'conversation.session' to this twin.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ConversationRoot.module.css'

/** Props the Effect mount binds for the view host. */
export interface ConversationSessionEffectProps {
  /** True when the owner resolved the blank-session gate (twin renders nothing). */
  readonly blank: boolean
}

/** The twin carries no messages; the owner recomputes the gate per change. */
export const ConversationSessionEffect = Html.component({
  name: 'ConversationSessionEffect',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({ blank: Schema.Boolean }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props: ConversationSessionEffectProps = h.props
    if (props.blank) {
      return h.el('span', '')
    }
    return h.div.class(css.viewArea)
  },
})
