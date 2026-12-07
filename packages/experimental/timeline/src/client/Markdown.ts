/** Compact Markdown for saved task and annotation text. */
import { Html } from '@effect/ui/html'
import { MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'

/**
 * Render saved detail text with Harness's shared, compact Markdown component.
 * @param h - the owning view helper.
 * @param props - the text and the Timeline locale seat.
 * @returns the Markdown block.
 */
export function Markdown<Msg>(h: Html.H<Msg>, { text, t }: { text: string } & PropsLocale<'timeline'>) {
  return h.div.class('timeline-markdown').children(
    MarkdownText(h, {
      props: {
        text,
        variant: 'compact',
        labels: {
          code: {
            copyLabel: t('markdownCopy'),
            copiedLabel: t('markdownCopied'),
            toolbarLabels: {
              codeLabel: t('markdownCode'),
              wrapLabel: t('markdownWrap'),
              unwrapLabel: t('markdownUnwrap'),
            },
          },
          footnotes: t('markdownFootnotes'),
        },
      },
    }),
  )
}
