import type { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { IconCloseFillRegular, IconSearchOutlineRegular } from './icons/index.ts'
import css from './SearchField.module.css'

/** Props of {@link SearchField}. */
export interface SearchFieldProps {
  readonly className: string | undefined
  readonly placeholder: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly clearLabel: string | undefined
  readonly onClear: () => void
  readonly 'aria-label': string | undefined
  readonly role: 'combobox' | 'searchbox' | undefined
}

/**
 * Render a search input with a leading icon and a clear button.
 * @param h - the Effect view vocabulary.
 * @param props - the field's copy, current text, and edit/clear actions.
 * @returns the field element.
 */
export function SearchField<Msg>(h: Html.H<Msg>, props: SearchFieldProps): View.Content<Msg> {
  return h.div.attr('data-search-field', '').class(css.field, props.className ?? false).children(
    h.span.class(css.leading).children(IconSearchOutlineRegular(h, { props: { size: 14 } })),
    h.input
      .class(css.input)
      .attr('type', 'text')
      .attr('placeholder', props.placeholder)
      .attr('aria-label', props['aria-label'])
      .attr('role', props.role)
      .value(props.value)
      .on('input', ({ value }: { readonly value: string }) => { props.onChange(value) }),
    h.button
      .class(css.clear)
      .attr('type', 'button')
      .attr('aria-label', props.clearLabel)
      .on('click', () => { props.onClear() })
      .children(IconCloseFillRegular(h, { props: { size: 14 } })),
  )
}
