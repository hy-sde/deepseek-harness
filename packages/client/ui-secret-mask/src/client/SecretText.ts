/** Masked credential presentation with a per-value reveal control in interactive text. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { NS } from './locales.ts'
import { MASK } from './credential-masks.ts'
import css from './SecretText.module.css'

const EYE_CONTOUR = 'M1.5 8C2.9 5.25 5.25 3.5 8 3.5C10.75 3.5 13.1 5.25 14.5 8C13.1 10.75 10.75 12.5 8 12.5C5.25 12.5 2.9 10.75 1.5 8Z'
const EYE_PATH = `${EYE_CONTOUR}M10 8C10 9.1 9.1 10 8 10C6.9 10 6 9.1 6 8C6 6.9 6.9 6 8 6C9.1 6 10 6.9 10 8Z`
/** The struck-through glyph drops the pupil so it stays distinct at text size. */
const EYE_OFF_PATH = `${EYE_CONTOUR}M2.5 2.5L13.5 13.5`
const MASK_RUNS = new RegExp(`(\\${MASK}+)`, 'u')

/** Props the masked credential renderer reads: its text node, original value, interactivity, and locale seat. */
export type SecretTextProps = ComposedProps<'conversation.user.text.node', 'secret', never, undefined, object, never, typeof NS>

/**
 * Draw one credential masked; interactive text adds a control that reveals or hides this value.
 * Every mount, and every different original value at the same position, starts masked.
 */
export const SecretText = Html.component({
  name: 'SecretText',
  props: componentProps<SecretTextProps>(),
  model: Schema.Struct({ revealedRaw: Schema.optional(Schema.String) }),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: () => ({}),
  update: ($) => {
    const revealed = $.model.revealedRaw === $.props.raw
    return $.set({ revealedRaw: revealed ? undefined : $.props.raw })
  },
  view: (h, model) => {
    const { node, raw, interactive, t } = h.props
    const revealed = interactive && model.revealedRaw === raw
    const runs: ReturnType<typeof h.span>[] = []
    let offset = 0
    for (const part of node.data.masked.split(MASK_RUNS)) {
      if (part === '') continue
      runs.push(part.startsWith(MASK)
        ? h.span.class(css.mask).key(`mask-${offset}`).children(part)
        : h.span.key(`text-${offset}`).children(part))
      offset += part.length
    }
    const pressedAttr = revealed ? 'true' : 'false'
    const toggleLabel = t(revealed ? 'secret.hide' : 'secret.reveal')
    const eyePath = revealed ? EYE_OFF_PATH : EYE_PATH
    return h.span.class(css.secret).attr('data-secret', '').children(
      h.span.class(css.value).children(revealed ? raw : runs),
      interactive
        ? h.button.class(css.toggle).attr('type', 'button')
          .attr('aria-pressed', pressedAttr)
          .attr('aria-label', toggleLabel)
          .on('click', { _tag: 'Toggle' })
          .children(h.svg.class(css.icon).attr('viewBox', '0 0 16 16').attr('fill', 'none')
            .attr('stroke', 'currentColor').attr('stroke-width', '1.3').attr('stroke-linecap', 'round')
            .attr('aria-hidden', 'true').children(h.path.attr('d', eyePath)))
        : null,
    )
  },
})
