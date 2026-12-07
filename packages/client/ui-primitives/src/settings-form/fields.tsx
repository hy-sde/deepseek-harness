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
import { settingsSecretField, settingsValueField } from './view.ts'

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
  view: (h, model) => settingsValueField(h, {
    ...h.props,
    helpOpen: model.helpOpen,
    onToggleHelp: () => ValueFieldMessage.ToggleHelp(),
  }),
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
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => settingsSecretField(h, h.props),
})
