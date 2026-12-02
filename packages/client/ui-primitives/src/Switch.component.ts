/**
 * Effect UI port of Switch (a controlled on/off control): same DOM shape as the
 * React {@link ./Switch.tsx | Switch} — one `button[role=switch]` carrying the
 * CSS-module `switch` class around a `span.thumb`, with `aria-checked` as the
 * only visual state — so both engines render identically.
 *
 * The control stays controlled: `checked` comes in through props and the
 * `Toggle` message reports the press; the owner flips `checked` and re-renders.
 * Locale-owned copy arrives through props (`label`), matching the primitives
 * rule that Cordis-free components own no fallback copy.
 *
 * Interop contract: consumers keep using the React `Switch` for slot
 * components; Effect-mounted trees (M5+ waves) mount this component and
 * translate the `Toggle` message into their own action.
 *
 * @module
 */
import { Schema } from 'effect'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import css from './Switch.module.css'

/** Props: the checked state, its accessible name, and optional chrome. */
export interface SwitchEffectProps {
  readonly checked: boolean
  /** Accessible name; also the visible text when the owner renders one. */
  readonly label: string
  readonly disabled?: boolean
  readonly title?: string
  readonly className?: string
  readonly describedBy?: string
  readonly autoFocus?: boolean
}

/** Message emitted by the switch button. */
export type SwitchEffectMessage = {
  readonly _tag: 'Toggle'
}

export const SwitchEffect = Html.component({
  name: 'Switch',
  model: Schema.Struct({}),
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  events: UiSchema.TaggedEnum({ Toggled: { checked: Schema.Boolean } }),
  props: Schema.Struct({
    checked: Schema.Boolean,
    label: Schema.String,
    disabled: Schema.optional(Schema.Boolean),
    title: Schema.optional(Schema.String),
    className: Schema.optional(Schema.String),
    describedBy: Schema.optional(Schema.String),
    autoFocus: Schema.optional(Schema.Boolean),
  }),
}).make({
  init: () => ({}),
  update: $ => $.emit({ _tag: 'Toggled', checked: !$.props.checked }),
  view: h =>
    h.button
      .class(css.switch, h.props.className ?? false)
      .attr('type', 'button')
      .attr('role', 'switch')
      .attr('aria-checked', h.props.checked ? 'true' : 'false')
      .attr('aria-label', h.props.label)
      .attr('aria-describedby', h.props.describedBy)
      .attr('title', h.props.title)
      .prop('disabled', h.props.disabled === true)
      .prop('autoFocus', h.props.autoFocus === true)
      .on('click', { _tag: 'Toggle' })
      .children(h.span.class(css.thumb)),
})
