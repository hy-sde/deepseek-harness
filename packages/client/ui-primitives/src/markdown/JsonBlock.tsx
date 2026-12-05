import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '../props.ts'
import css from './JsonBlock.module.css'

const MAX_CHARS = 20_000

/** Localized heading, payload and truncation copy for a collapsible JSON block. */
export interface JsonBlockProps {
  label: string
  payload: unknown
  defaultOpen?: boolean
  truncatedLabel: (total: number) => string
}

/** Native disclosure; serialization is deferred until its body is visible. */
export const JsonBlock = Html.component({
  name: 'JsonBlock',
  props: componentProps<JsonBlockProps>(),
  model: Schema.Boolean,
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
}).make({
  init: $ => $.props.defaultOpen ?? false,
  update: $ => !$.model,
  view: (h, open) => {
    let body = ''
    if (open) {
      try {
        // JSON-adjacent payloads can stringify to undefined or throw on cycles.
        body = JSON.stringify(h.props.payload, null, 2) ?? String(h.props.payload)
      } catch {
        body = String(h.props.payload)
      }
      if (body.length > MAX_CHARS) body = `${body.slice(0, MAX_CHARS)}\n${h.props.truncatedLabel(body.length)}`
    }
    return h.div.class(css.root).children(
      h.button.attr('type', 'button').class(css.toggle).on('click', { _tag: 'Toggle' })
        .children(open ? '▾' : '▸', ' ', h.props.label),
      open && h.pre.class(css.body).children(body),
    )
  },
})
