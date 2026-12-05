/** Localized two-column selector shared by Chat preference rows. */
import { Html } from '@effect/ui/html'
import { Schema, Effect } from 'effect'
import { componentProps, IconChevronDownOutlineRegular, Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './PreferenceRow.module.css'

export interface PreferenceRowProps {
  title: string
  description: string
  value: string
  selectedLabel: string
  options: readonly { id: string; label: string }[]
  onSelect: (value: string) => void
}

export const PreferenceRow = Html.component({
  name: 'PreferenceRow',
  props: componentProps<PreferenceRowProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Toggle') }),
    Schema.Struct({ _tag: Schema.Literal('Close') }),
    Schema.Struct({ _tag: Schema.Literal('Select'), id: Schema.String }),
  ]),
}).make({
  init: () => ({ open: false }),
  update: ($, message) => {
    if (message._tag === 'Toggle') return { open: !$.model.open }
    if (message._tag === 'Select') return $.set({ open: false }).andThen(Effect.sync(() => $.props.onSelect(message.id)))
    return { open: false }
  },
  view: (h, model) => h.div.class(css.row).children(
    h.div.class(css.rowText).children(h.div.class(css.title).children(h.props.title), h.div.class(css.desc).children(h.props.description)),
    Menu(h, {
      props: { open: model.open, items: h.props.options, selectedId: h.props.value, align: 'end', portal: true },
      onEmit: { RequestedClose: () => ({ _tag: 'Close' }), Selected: ({ id }) => ({ _tag: 'Select', id }) },
      view: menu => [
        menu.trigger(h.button.class(css.selector).attr('type', 'button').attr('aria-haspopup', 'menu').attr('aria-expanded', String(model.open))
          .on('click', { _tag: 'Toggle' }).children(h.props.selectedLabel, IconChevronDownOutlineRegular(h, { props: { className: css.chevron } }))),
        MenuPopup(h, menu),
      ],
    }),
  ),
})
