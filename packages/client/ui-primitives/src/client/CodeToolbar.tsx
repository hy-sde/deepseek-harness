/** Shared language, wrapping, and clipboard controls for native code cards. */
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import {
  IconCheckOutlineRegular, IconCopyOutlineRegular, IconNowrapFillRegular, IconWrapFillRegular,
} from './icons/index.ts'
import { Tooltip } from './Tooltip.tsx'
import { supportsHighlighting } from './markdown/highlight.ts'
import css from './CodeCard.module.css'

export interface CodeToolbarLabels {
  codeLabel: string
  wrapLabel: string
  unwrapLabel: string
}

export interface CodeToolbarProps {
  lang?: string | undefined
  title?: string | undefined
  status?: string | undefined
  labels: CodeToolbarLabels
  copyLabel: string
  copiedLabel: string
  copied: boolean
  wrapped: boolean
  copyable?: boolean | undefined
  wrappable?: boolean | undefined
}

const Actions = UiSchema.TaggedEnum({ Copy: {}, Wrap: {} })
export const CodeToolbar = Html.component({
  name: 'CodeToolbar',
  props: componentProps<CodeToolbarProps>(),
  model: Schema.Null,
  message: Actions,
  events: Actions,
}).make({
  init: () => null,
  update: ($, message) => $.emit(message),
  view: (h) => {
    const { lang, title, status, labels, copyLabel, copiedLabel, copied, wrapped,
      copyable = true, wrappable = false } = h.props
    const wrapLabel = wrapped ? labels.unwrapLabel : labels.wrapLabel
    const clipboardLabel = copied ? copiedLabel : copyLabel
    return h.div.class(css.header).attr('data-code-block-banner', '').children(
      h.div.class(css.heading).children(
        h.span.class(css.language).children(supportsHighlighting(lang) ? lang : labels.codeLabel),
        title !== undefined && h.span.class(css.title).attr('title', title).children(title),
      ),
      h.div.class(css.actions).children(
        status !== undefined && h.span.class(css.status).children(status),
        wrappable && Tooltip(h, {
          key: 'wrap',
          props: { label: wrapLabel, side: 'top', portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button.attr('type', 'button').class(css.action)
              .attr('aria-label', labels.wrapLabel).attr('aria-pressed', wrapped ? 'true' : 'false')
              .on('click', { _tag: 'Wrap' })).children(wrapped
              ? IconNowrapFillRegular(h, { props: { size: 14 } })
              : IconWrapFillRegular(h, { props: { size: 14 } })),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
        copyable && Tooltip(h, {
          key: 'copy',
          props: { label: clipboardLabel, side: 'top', portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button.attr('type', 'button').class(css.action)
              .attr('aria-label', clipboardLabel).on('click', { _tag: 'Copy' })).children(copied
              ? IconCheckOutlineRegular(h, { props: { size: 14 } })
              : IconCopyOutlineRegular(h, { props: { size: 14 } })),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
      ),
    )
  },
})
