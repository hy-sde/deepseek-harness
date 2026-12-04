/**
 * Effect UI port of the conversation body: same DOM shape as the React
 * {@link ./ConversationContent.tsx | ConversationContent} — `div.body` with
 * `data-conversation-content`/`data-content-phase` wrapping the
 * `div.scrollBody` scroll shell and the composer seat — class-for-class over
 * the shared {@link ./ConversationRoot.module.css | ConversationRoot.module.css}.
 *
 * Differences from React (documented for M6): the scroll/composer CSS-variable
 * publisher and the width-controls factory stay React-side (ResizeObserver
 * machinery cannot move to a store-free Effect face), the hero workspace rows
 * and slot children mount at the owner, and the twin renders the body frame +
 * scroll shell + composer seat only. Close-out wiring flips the
 * 'conversation.content' factory to this twin.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import css from './ConversationRoot.module.css'

/** Props the Effect mount binds for the body frame. */
export interface ConversationContentEffectProps {
  /** The owning composition variant ('main' | 'embedded'). */
  readonly variant: 'main' | 'embedded'
  /** The already-resolved skeleton phase (`settling` | `hero` | `active`). */
  readonly phase: 'settling' | 'hero' | 'active'
}

/** The twin carries no messages; the owner recomputes its facts per change. */
export const ConversationContentEffect = Html.component({
  name: 'ConversationContentEffect',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    variant: Schema.Literals(['main', 'embedded']),
    phase: Schema.Literals(['settling', 'hero', 'active']),
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props: ConversationContentEffectProps = h.props
    return h.div
      .class(props.variant === 'embedded' ? `${css.body} ${css.embeddedBody}` : css.body)
      .attr('data-conversation-content', '')
      .attr('data-content-phase', props.phase)
      .children(
        h.div.class(css.scrollBody).attr('data-conversation-scroll', '').children(
          h.div
            .class(css.composerSeat)
            .attr('data-composer-seat', '')
            .attr('data-conversation-region', 'composer'),
        ),
      )
  },
})
