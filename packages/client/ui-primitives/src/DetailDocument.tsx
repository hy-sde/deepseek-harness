import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import { Button } from './Button.tsx'
import { MarkdownText, type MarkdownLabels, type MarkdownPathImages } from './markdown/MarkdownText.tsx'
import { StateDot } from './StateDot.tsx'
import css from './DetailDocument.module.css'

/** One read of a long Markdown description, such as a plugin's detail document. */
export type DetailDocumentState =
  | { readonly status: 'loading' }
  | { readonly status: 'found'; readonly markdown: string }
  | { readonly status: 'none' }
  | { readonly status: 'error'; readonly message: string }

/** A read as owners track it: in flight, settled with a document or none, or failed with a localized message. */
export type DetailDocumentRead =
  | undefined
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly markdown: string | undefined }
  | { readonly status: 'error'; readonly message: string }

/**
 * The state {@link DetailDocument} shows for an owner's read: loading until it settles, then the document, none, or the
 * failure.
 * @param read - the owner's read; undefined before it starts.
 * @returns the state to show.
 */
export function detailDocumentState(read: DetailDocumentRead): DetailDocumentState {
  if (read?.status === 'ready') return read.markdown === undefined ? { status: 'none' } : { status: 'found', markdown: read.markdown }
  return read?.status === 'error' ? read : { status: 'loading' }
}

/** Translated strings of a detail document's chrome, as an owner's dictionary supplies them. */
export interface DetailDocumentCopy {
  readonly title: string
  readonly loading: string
  readonly retry: string
  readonly copy: string
  readonly copied: string
  readonly codeBlock: string
  readonly wrap: string
  readonly unwrap: string
  readonly footnotes: string
}

/**
 * Assemble native detail-document labels from owner-translated strings.
 * @param copy - The translated strings.
 * @returns Complete labels for document and Markdown chrome.
 */
export function detailDocumentLabels(copy: DetailDocumentCopy): DetailDocumentLabels {
  const { title, loading, retry, footnotes } = copy
  const { copy: copyLabel, copied: copiedLabel, codeBlock: codeLabel, wrap: wrapLabel, unwrap: unwrapLabel } = copy
  return {
    title, loading, retry,
    markdown: {
      code: { copyLabel, copiedLabel, toolbarLabels: { codeLabel, wrapLabel, unwrapLabel } },
      footnotes,
    },
  }
}

/** Localized chrome of a detail document. */
export interface DetailDocumentLabels {
  /** Accessible name of the scrollable document region; the section shows no heading of its own. */
  readonly title: string
  /** Accessible name of the loading placeholder. */
  readonly loading: string
  /** Retry button text. */
  readonly retry: string
  readonly markdown: MarkdownLabels
}

/** Native detail document, with owner-held reads and localized retry behavior. */
export const DetailDocument = Html.component({
  name: 'DetailDocument',
  props: componentProps<{
    readonly state: DetailDocumentState
    readonly labels: DetailDocumentLabels
    readonly images?: MarkdownPathImages | undefined
    readonly onRetry: () => void
  }>(),
  model: Schema.Struct({}),
  message: Schema.Struct({ _tag: Schema.Literal('Retry') }),
}).make({
  init: () => ({}),
  update: ($) => {
    $.props.onRetry()
    return $.model
  },
  view: (h) => {
    const { state, labels, images } = h.props
    if (state.status === 'none') return h.text('')
    if (state.status === 'found') {
      return h.section.class(css.section).attr('data-detail-document', '').children(
        h.div.class(css.document).attr('role', 'region').attr('aria-label', labels.title).prop('tabIndex', 0).children(
          MarkdownText(h, { props: { text: state.markdown, labels: labels.markdown, pathImages: images, omitHtml: true } }),
        ),
      )
    }
    if (state.status === 'error') {
      return h.section.class(css.section).attr('data-detail-document', '').children(
        h.div.class(css.failure).children(
          h.p.class(css.error).attr('role', 'alert').children(StateDot(h, { props: { state: 'error' } }), state.message),
          Button(h, { variant: 'outline', size: 'sm' }).on('click', { _tag: 'Retry' }).children(labels.retry),
        ),
      )
    }
    return h.section.class(css.section).attr('data-detail-document', '').children(
      h.div.class(css.skeleton).attr('role', 'status').attr('aria-label', labels.loading).attr('aria-busy', 'true').children(
        h.span.class(css.bar, css.long), h.span.class(css.bar, css.long), h.span.class(css.bar, css.short),
      ),
    )
  },
})
