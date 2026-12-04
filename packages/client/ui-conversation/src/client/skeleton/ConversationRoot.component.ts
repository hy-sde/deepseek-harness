/**
 * Effect UI port of the conversation skeleton root: same DOM shape as the React
 * {@link ./ConversationPanel.tsx | ConversationPanel} +
 * {@link ./ConversationRoot.tsx | ConversationRoot} +
 * {@link ./ConversationMainPanel.tsx | ConversationMainPanel} — one `div.root`
 * with `data-phase` wrapping the header and content seats — class-for-class
 * over the shared {@link ./ConversationRoot.module.css | ConversationRoot.module.css}.
 *
 * Differences from React (documented for M6): the React tree derives the
 * `settling`/`hero`/`active` phase from live Session sources; the Effect face
 * cannot subscribe to stores, so the owner resolves the phase and passes it as
 * a plain prop, and the declared slot children mount at the owner (the twin
 * renders the frame only). The width-controls factory seat stays React-side
 * for the dual-runtime period. Close-out wiring flips 'main.conversation' to
 * this twin.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ConversationRoot.module.css'

/** Props the Effect mount binds for the skeleton root. */
export interface ConversationRootEffectProps {
  /** The already-resolved skeleton phase (`settling` | `hero` | `active`). */
  readonly phase: 'settling' | 'hero' | 'active'
}

/** The twin carries no messages; the owner recomputes the phase per change. */
export const ConversationRootEffect = Html.component({
  name: 'ConversationRootEffect',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({ phase: Schema.Literals(['settling', 'hero', 'active']) }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props: ConversationRootEffectProps = h.props
    return h.div.class(css.root).attr('data-phase', props.phase)
  },
})
