/** Incrementally highlighted source; the document owner supplies the accumulated text and wrap preference. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { CodeBlock, componentProps, languageForPath } from '@deepseek-ai/dsh-client-ui-primitives'
import { parseFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import type { DocumentPreviewProps } from '../contract/document.ts'
import type {} from './locales.ts'
import css from './CodeBody.module.css'

/** Document owner props and this renderer's localized controls. */
export type CodeBodyProps = DocumentPreviewProps & PropsLocale<'sidebarCodePreview'>

/** Accumulated text as one stable highlighted block. */
export const CodeBody = Html.component({
  name: 'CodeBody',
  props: componentProps<CodeBodyProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { resourceAddress, content, wrap, scrollportRef, t } = h.props
    if (content.kind !== 'text') return h.span.attr('hidden', '')
    const file = parseFileAddress(resourceAddress)
    if (file === undefined) throw new Error(`ui-sidebar-documentpreview: not a file address "${resourceAddress}"`)
    return h.div.class(css.renderer).attr('data-code-preview', '').attr('data-wrap', String(wrap)).children(
      CodeBlock(h, {
        props: {
          className: css.code,
          contentRef: scrollportRef,
          code: content.text,
          lang: languageForPath(file.path),
          streaming: !content.eof,
          wrap,
          lineNumbers: true,
          copyLabel: t('copy'),
          copiedLabel: t('copied'),
          toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') },
        },
      }),
    )
  },
})
