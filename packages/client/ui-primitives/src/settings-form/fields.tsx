/**
 * The controls of a settings form. Each renders one field's label, its staged
 * text, whether saving would leave an override, and — when one stands — the
 * reset that stages a clear back to the composition layer. Nothing here
 * writes: a control reports what the user typed, and the form's save is the
 * single point where a draft becomes a document mutation.
 */

import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '../props.ts'
import { Tag } from '../Tag.tsx'
import css from './fields.module.css'
import { IconInfoOutlineRegular } from '../icons/index.ts'

/** What every settings field control needs regardless of its value type. */
export interface SettingsFieldProps {
  /** Stable id associating the label with its control. */
  id: string
  /** Visible label. */
  label: string
  /** One-line explanation rendered under the control. */
  hint: string
  /** Draft text this control renders. */
  text: string
  /** True when saving would leave a user-layer entry for this field. */
  overridden: boolean
  /** True when the draft is not a value this field accepts. */
  invalid: boolean
  /** Copy for the overridden badge. */
  overriddenLabel: string
  /** Copy for the reset control. */
  resetLabel: string
  /** Copy shown in place of the hint while the draft is invalid. */
  invalidLabel: string
  /** Disables every control (read-only document, or an unavailable namespace). */
  disabled: boolean
  /** Stage draft text. */
  onEdit: (text: string) => void
  /** Stage a clear so the field re-inherits the composition layer. */
  onReset: () => void
}

/** Value-field props: copy, staged text, and the rules disclosure. */
interface SettingsValueFieldProps extends Omit<SettingsFieldProps, 'hint'> {
  /** Optional explanation shown below the input. */
  hint?: string
  /** Rules disclosed by the information button beside the label. */
  help?: { label: string; content: string | ((h: Html.H<never>) => unknown) }
  /** Hints a numeric keypad without narrowing what the control accepts. */
  numeric?: boolean
  /** Placeholder shown while the draft is empty. */
  placeholder?: string
}

/** Secret-field props: copy, staged text, and the configured badge. */
interface SettingsSecretFieldProps extends Pick<SettingsFieldProps, 'id' | 'label' | 'hint' | 'text' | 'disabled' | 'onEdit'> {
  /** Whether the Host reports a configured credential for this reference. */
  configured: boolean
  /** Copy describing the configured state. */
  stateLabel: string
}

/** Value-field state: whether the rules region stands open. */
const ValueFieldMessage = UiSchema.TaggedEnum({ ToggleHelp: {} })

/**
 * A staged value field. `numeric` only hints the keypad: which drafts a field
 * accepts is decided by its spec, so the control never silently rewrites what
 * the user typed.
 */
export const SettingsValueField = Html.component({
  name: 'SettingsValueField',
  props: componentProps<SettingsValueFieldProps>(),
  model: Schema.Struct({ helpOpen: Schema.Boolean }),
  message: ValueFieldMessage,
}).make({
  init: () => ({ helpOpen: false }),
  update: ($, message) => message._tag === 'ToggleHelp'
    ? $.evolve({ helpOpen: !$.model.helpOpen })
    : $.model,
  view: (h, model) => {
    const props = h.props
    const helpId = `${props.id}-help`
    const messageId = `${props.id}-message`
    const hasMessage = props.invalid || props.hint !== undefined
    const helpOpen = model.helpOpen
    const description = [
      hasMessage ? messageId : '',
      props.help !== undefined && helpOpen ? helpId : '',
    ].filter(Boolean).join(' ')
    return h.div.class(css.field).key(props.id).children(
      h.div.class(css.head).children(
        h.div.class(css.labelGroup).children(
          h.label.class(css.label).attr('for', props.id).children(props.label),
          props.help !== undefined && h.button
            .class(css.helpButton)
            .attr('type', 'button')
            .attr('aria-label', props.help.label)
            .attr('aria-expanded', helpOpen ? 'true' : 'false')
            .attr('aria-controls', helpId)
            .on('click', { _tag: 'ToggleHelp' })
            .children(IconInfoOutlineRegular(h, { props: { size: 12 } })),
        ),
        props.overridden && h.span.class(css.badges).children(
          Tag(h, { tone: 'neutral', className: css.badge }).children(props.overriddenLabel),
          h.button
            .class(css.reset)
            .attr('type', 'button')
            .prop('disabled', props.disabled)
            .on('click', () => { props.onReset() })
            .children(props.resetLabel),
        ),
      ),
      h.input
        .class(css.input)
        .attr('id', props.id)
        .attr('type', 'text')
        .attr('inputmode', props.numeric === true ? 'numeric' : undefined)
        .attr('aria-invalid', props.invalid ? 'true' : undefined)
        .attr('aria-describedby', description || undefined)
        .value(props.text)
        .attr('placeholder', props.placeholder ?? '')
        .prop('disabled', props.disabled)
        .on('input', ({ value }: { readonly value: string }) => { props.onEdit(value) }),
      hasMessage
        ? h.p.class(props.invalid ? css.invalid : css.hint).key(messageId).attr('id', messageId)
          .children(props.invalid ? props.invalidLabel : props.hint)
        : false,
      props.help !== undefined && helpOpen
        ? h.div.class(css.help).key(helpId).attr('id', helpId)
          .attr('role', 'region')
          .attr('aria-label', props.help.label)
          .children(
            typeof props.help.content === 'function'
              ? (props.help.content as (h: never) => unknown)(h as never) as never
              : props.help.content,
          )
        : false,
    )
  },
})

/**
 * A write-only credential control. The value never rides a response, so the
 * control reports only whether one is configured and starts blank; a blank
 * draft writes nothing, which keeps the stored key rather than clearing it.
 * The control asks browsers not to autofill saved login passwords.
 */
export const SettingsSecretField = Html.component({
  name: 'SettingsSecretField',
  props: componentProps<SettingsSecretFieldProps>(),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({ Change: { value: Schema.String } }),
}).make({
  init: () => ({}),
  update: ($, _message) => $.model,
  view: h => {
    const props = h.props
    return h.div.class(css.field).key(props.id).children(
      h.div.class(css.head).children(
        h.label.class(css.label).attr('for', props.id).children(props.label),
        h.span.class(css.badges).children(
          Tag(h, { tone: props.configured ? 'neutral' : 'quiet' }).children(props.stateLabel),
        ),
      ),
      h.input
        .class(css.input)
        .attr('id', props.id)
        .attr('type', 'password')
        .attr('autocomplete', 'new-password')
        .value(props.text)
        .prop('disabled', props.disabled)
        .on('input', ({ value }: { readonly value: string }) => { props.onEdit(value) }),
      h.p.class(css.hint).children(props.hint),
    )
  },
})
