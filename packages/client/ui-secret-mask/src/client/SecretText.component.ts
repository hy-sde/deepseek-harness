/**
 * Effect UI port of the secret-text renderer: same DOM shape as the React
 * {@link ./SecretText.tsx | SecretText} — `span.secret[data-secret]` wrapping
 * `span.value` (the raw value while revealed, otherwise the masked runs as
 * `span.mask` chips) plus the `button.toggle` eye control when interactive.
 *
 * Locale-owned copy arrives through props (`revealLabel`/`hideLabel`), matching the
 * primitives rule that Cordis-free components own no fallback copy. Reveal state is
 * held as the revealed value itself (not a flag), so a different credential reusing
 * the mounted element re-masks until its own reveal arrives — the React behavior.
 *
 * Interop contract: the React SecretText stays registered as the `conversation.user.text.node`
 * renderer for the dual-runtime period; Effect trees (M5+ waves) mount this component
 * directly. Toggling is message-driven: the `Toggle` message flips the reveal state.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { MASK } from './credential-masks.ts'
import css from './SecretText.module.css'

const MASK_RUNS = new RegExp(`(\\${MASK}+)`, 'u')

const EYE_CONTOUR = 'M1.5 8C2.9 5.25 5.25 3.5 8 3.5C10.75 3.5 13.1 5.25 14.5 8C13.1 10.75 10.75 12.5 8 12.5C5.25 12.5 2.9 10.75 1.5 8Z'
const EYE_PATH = EYE_CONTOUR + 'M10 8C10 9.1 9.1 10 8 10C6.9 10 6 9.1 6 8C6 6.9 6.9 6 8 6C9.1 6 10 6.9 10 8Z'
const EYE_OFF_PATH = EYE_CONTOUR + 'M2.5 2.5L13.5 13.5'

/** Props: masked display text, raw value, interactivity, and locale-owned labels. */
export interface SecretTextEffectProps {
  readonly masked: string
  readonly raw: string
  readonly interactive: boolean
  readonly revealLabel: string
  readonly hideLabel: string
}

/** Message emitted by the toggle button. */
export type SecretTextEffectMessage = {
  readonly _tag: 'Toggle'
}

export const SecretTextEffect = Html.component({
  name: 'SecretText',
  model: Schema.Struct({ revealedRaw: Schema.optional(Schema.String) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  props: Schema.Struct({
    masked: Schema.String,
    raw: Schema.String,
    interactive: Schema.optional(Schema.Boolean),
    revealLabel: Schema.String,
    hideLabel: Schema.String,
  }),
}).make({
  init: () => ({}),
  update: {
    Toggle: ($) => {
      const revealed = $.model.revealedRaw === $.props.raw
      return $.evolve({ revealedRaw: revealed ? undefined : $.props.raw })
    },
  },
  view: (h, model) => {
    const interactive = h.props.interactive === true
    const revealed = interactive && model.revealedRaw === h.props.raw
    const masked = h.props.masked
    const runs: Array<ReturnType<typeof h.span>> = []
    let offset = 0
    for (const part of masked.split(MASK_RUNS)) {
      if (part === '') continue
      runs.push(
        part.startsWith(MASK)
          ? h.span.class(css.mask).key(`mask-${offset}`).children(part)
          : h.span.key(`text-${offset}`).children(part),
      )
      offset += part.length
    }
    return h.span
      .class(css.secret)
      .attr('data-secret', '')
      .children(
        h.span.class(css.value).children(revealed ? h.props.raw : runs),
        interactive &&
        h.button
          .class(css.toggle)
          .attr('type', 'button')
          .attr('aria-pressed', revealed ? 'true' : 'false')
          .attr('aria-label', revealed ? h.props.hideLabel : h.props.revealLabel)
          .attr('data-label', revealed ? 'hide' : 'reveal')
          .on('click', { _tag: 'Toggle' })
          .children(
            h.svg
              .class(css.icon)
              .attr('viewBox', '0 0 16 16')
              .attr('fill', 'none')
              .attr('stroke', 'currentColor')
              .attr('stroke-width', '1.3')
              .attr('stroke-linecap', 'round')
              .attr('aria-hidden', 'true')
              .children(h.path.attr('d', revealed ? EYE_OFF_PATH : EYE_PATH)),
          ),
      )
  },
})
