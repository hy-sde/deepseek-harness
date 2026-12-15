import { propsFamily } from '@deepseek-ai/dsh-client-store'
/** Transient Markdown read from a compaction event by its Chat row. */
import { Schema } from 'effect'
import { UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { componentProps, FileTypeIcon, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { DocumentSlotCapabilities } from './contract/document.ts'
import css from './TextPreview.module.css'
import markdown from './markdown/MarkdownBody.module.css'

/** The summary body's live inputs and localized copy. */
export type SummaryPreviewProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<'documentMarkdown'> & DocumentSlotCapabilities

/** The summary title's localized copy. */
export type SummaryTitleProps = PropsRuntime<'sidebar.right.pane.tab.title'> & PropsLocale<'documentMarkdown'> & DocumentSlotCapabilities

const SummaryText = UiAtom.family(propsFamily((props: SummaryPreviewProps) => Atom.map(props.sources.tabInfo, (info) => {
  const params = info?.tab.navigation.params
  return params !== undefined && 'summaryMarkdown' in params ? params.summaryMarkdown : undefined
})), { name: 'sidebarDocumentPreview/summaryText' })

/**
 * Render the compaction summary Markdown from the tab's navigation params.
 * @param props - current tab navigation and Markdown labels.
 */
export const SummaryPreview = Html.component({
  name: 'SummaryPreview',
  props: componentProps<SummaryPreviewProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { text: { owner: SummaryText, select: (_model, props) => props } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    const text = h.reads.text
    return h.section.class(css.body).attr('aria-label', t('summary.title')).attr('data-compaction-preview', '').children(
      text === undefined
        ? h.p.class(css.statusLine).attr('role', 'status').children(t('summary.expired'))
        : h.div.class(markdown.document).attr('data-document-markdown', '').children(
          MarkdownText(h, {
            props: {
              text,
              labels: {
                code: {
                  copyLabel: t('code.copy'),
                  copiedLabel: t('code.copied'),
                  toolbarLabels: {
                    codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap'),
                  },
                },
                footnotes: t('footnotes'),
              },
            },
          }),
        ),
    )
  },
})

/**
 * Render the compaction summary tab title with its Markdown icon.
 * @param props - current locale.
 */
export const SummaryTitle = Html.component({
  name: 'SummaryTitle',
  props: componentProps<SummaryTitleProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(
    FileTypeIcon(h, { props: { kind: 'markdown', size: 16, className: css.titleIcon } }),
    h.props.t('summary.title'),
  ),
})
