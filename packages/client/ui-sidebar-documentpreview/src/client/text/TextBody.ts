/** Plain source display for files without a more specific document renderer. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DocumentPreviewProps } from '../contract/document.ts'
import { linesOf } from '../contract/lines.ts'
import css from '../TextPreview.module.css'

/**
 * Render plain text documents with stable line numbers and navigation targets.
 * @param props - document contents and the tab's navigation.
 */
export const TextBody = Html.component({
  name: 'TextBody',
  props: componentProps<DocumentPreviewProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { content, navigation } = h.props
    if (content.kind !== 'text') return h.span.attr('hidden', '')
    const params = navigation.params
    const target = params !== undefined && 'line' in params ? params.line : undefined
    return h.div.class(css.textDocument).attr('data-textpreview-plain', '').children(
      content.pages.map(page => h.pre.key(String(page.offset)).class(css.page).attr('data-textpreview-page', String(page.offset)).children(
        linesOf(page).map((text, index) => {
          const number = page.offset + index
          return h.div
            .key(String(number))
            .class(css.line)
            .attr('data-textpreview-line', String(number))
            .attr('data-textpreview-target', number === target ? String(number) : undefined)
            .children(text, '\n')
        }),
      )),
    )
  },
})
