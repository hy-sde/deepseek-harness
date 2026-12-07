/** One retained Markdown renderer over the document owner's accumulated text. */
import { Component } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { MarkdownText, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MarkdownLabels, MarkdownPathImages } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { DocumentPreviewProps } from '../contract/document.ts'
import { splitFrontmatter } from './frontmatter.ts'
import { markdownImageUrl } from './path-images.ts'
import type {} from './locales.ts'
import css from './MarkdownBody.module.css'

/** Standard document inputs and this implementation's locale. */
export type MarkdownBodyProps = DocumentPreviewProps & PropsLocale<'documentMarkdown'>

const FrontmatterFields = Component.lazy(
  'FrontmatterFields',
  () => import('./frontmatter-fields.ts').then(module => module.FrontmatterFields),
)

/**
 * Render one accumulated document; EOF completes the primitive's full parse.
 * A leading YAML frontmatter block renders as a field list instead of Markdown; its
 * verbatim source stands in while the field-list chunk loads or when it fails.
 */
export const MarkdownBody = Html.component({
  name: 'MarkdownBody',
  props: componentProps<MarkdownBodyProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { content, absolutePath, t } = h.props
    if (content.kind !== 'text') return h.span.attr('hidden', '')
    const labels: MarkdownLabels = {
      code: {
        copyLabel: t('code.copy'),
        copiedLabel: t('code.copied'),
        toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') },
      },
      footnotes: t('footnotes'),
    }
    const pathImages: MarkdownPathImages = {
      resolve: value => markdownImageUrl(document.baseURI, absolutePath, value),
    }
    const split = splitFrontmatter(content.text)
    const verbatim = split === undefined ? null : h.pre.class(css.frontmatterSource).children(split.source)
    return h.div.class(css.document).attr('data-document-markdown', '').children(
      split === undefined ? null : h.div.class(css.frontmatter).attr('data-document-frontmatter', '').children(
        FrontmatterFields(h, {
          props: { source: split.source, verbatimClass: css.frontmatterSource ?? '' },
          fallback: () => verbatim as NonNullable<typeof verbatim>,
        }),
      ),
      MarkdownText(h, {
        props: { text: split?.body ?? content.text, streaming: !content.eof, labels, pathImages },
      }),
    )
  },
})
