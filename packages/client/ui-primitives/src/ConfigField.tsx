/** Controlled configuration input shared by generated and custom forms. */
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import css from './ConfigField.module.css'

/** Field state and localized controls supplied by the owning form. */
export interface ConfigFieldProps {
  label: string
  value: string
  secret: boolean
  choices: readonly string[]
  disabled: boolean
  overridden: boolean
  invalid: boolean
  labels: { reset: string; inherited: string; invalid: string }
  onChange: (value: string) => void
  onReset: () => void
}

/** Native controlled field; schema, draft and persistence belong to its owner. */
export const ConfigField = Html.component({
  name: 'ConfigField',
  props: componentProps<ConfigFieldProps>(),
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({ Reset: {}, Change: { value: Schema.String } }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (!$.props.disabled) {
      if (message._tag === 'Reset' || ($.props.choices.length > 0 && message.value === '')) $.props.onReset()
      else $.props.onChange(message.value)
    }
    return $.model
  },
  view: (h) => {
    const props = h.props
    const id = h.id('field')
    const invalid = props.invalid ? 'true' : 'false'
    let control
    if (props.choices.length > 0) {
      control = h.select.attr('id', id).value(props.value).prop('disabled', props.disabled)
        .attr('aria-invalid', invalid).on('change', ({ value }) => ({ _tag: 'Change', value })).children(
          h.option.attr('value', '').children(props.labels.inherited),
          ...props.choices.map(choice => h.option.key(choice).attr('value', choice).children(choice)),
        )
    } else if (props.secret) {
      control = h.input.attr('id', id).attr('type', 'password').attr('autocomplete', 'new-password')
        .value(props.value).prop('disabled', props.disabled).attr('aria-invalid', invalid)
        .on('input', ({ value }) => ({ _tag: 'Change', value }))
    } else {
      const rows = String(Math.min(8, Math.max(1, props.value.split('\n').length)))
      control = h.textarea.attr('id', id).value(props.value).prop('disabled', props.disabled)
        .attr('aria-invalid', invalid).attr('rows', rows)
        .on('input', ({ value }) => ({ _tag: 'Change', value }))
    }
    return h.div.class(css.field).children(
      h.div.class(css.head).children(
        h.label.attr('for', id).children(props.label),
        props.overridden ? h.button.attr('type', 'button').prop('disabled', props.disabled)
          .on('click', { _tag: 'Reset' }).children(props.labels.reset) : undefined,
      ),
      control,
      props.invalid ? h.p.attr('role', 'status').children(props.labels.invalid) : undefined,
    )
  },
})
