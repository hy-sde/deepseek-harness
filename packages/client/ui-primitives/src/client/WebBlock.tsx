import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import { MarkdownText, type MarkdownLabels } from './markdown/MarkdownText.tsx'
import { LinkIconMedium } from './LinkIcon.ts'
import css from './WebBlock.module.css'

/**
 * One citeable source drawn in a search card: the projection of the contract's
 * `WebSource`, with the optional fields kept optional so a provider that
 * returned only a URL still renders (its hostname becomes the label).
 */
export interface WebSourceView {
  /** The source URL; becomes a safe external link when it is http(s). */
  url: string
  /** The source title; when absent the URL's hostname labels the link. */
  title?: string | undefined
  /** A short excerpt or summary shown under the link. */
  snippet?: string | undefined
  /** Publication/crawl timestamp, a provider-supplied string shown under the link. */
  publishedAt?: string | undefined
}

/** A `web_search` card: an optional answer over a capped citation list. */
export interface WebSearchBlockProps {
  kind: 'search'
  /** Localized chrome supplied by the owning render site. */
  labels: WebBlockLabels
  /** The provider-generated answer, rendered as markdown above the sources. */
  answer?: string | undefined
  /** The cited sources, in provider order. */
  sources: WebSourceView[]
  /** True when the tool cut the source list to its result cap. */
  truncated: boolean
  /** Extra class merged onto the wrapper (callers position; this component draws). */
  className?: string | undefined
}

/** A `web_fetch` card: the retrieval summary for one fetched URL. */
export interface WebFetchBlockProps {
  kind: 'fetch'
  /** Localized chrome supplied by the owning render site. */
  labels: WebBlockLabels
  /** The final URL after allowed redirects; becomes a safe external link when http(s). */
  url: string
  /** HTTP status code of the fetched response. */
  statusCode: number
  /** True when the provider or the output cap cut the fetched content. */
  truncated: boolean
  /** Extra class merged onto the wrapper (callers position; this component draws). */
  className?: string | undefined
}

/** A completed web retrieval card, discriminated by `kind`. */
export type WebBlockProps = WebSearchBlockProps | WebFetchBlockProps

/** Localized chrome for {@link WebBlock}. */
export interface WebBlockLabels {
  noResults: string
  sourcesTruncated: string
  http: string
  contentTruncated: string
  markdown: MarkdownLabels
}

/**
 * The URL to link to, or undefined when the URL must render as plain text. Only
 * http(s) becomes a navigable external anchor, so a `javascript:`/`data:`/`file:`
 * URL or an unparseable string never reaches the DOM as an href. This is the
 * http(s) subset of the allowlist MarkdownText applies to untrusted links —
 * MarkdownText also permits `mailto:`, deliberately excluded here since a
 * retrieval URL is never a mail address.
 * @param url - the source or fetch URL, from tool result content.
 * @returns the href to use, or undefined for plain text.
 */
function safeHref(url: string): string | undefined {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:' ? url : undefined
  } catch {
    return undefined
  }
}

/**
 * The link's visible label: the title when the provider gave one, otherwise the
 * URL's hostname, falling back to the raw URL when it does not parse OR parses
 * to an empty hostname (a `file:`/`data:`/`javascript:` URL), so a label is
 * never blank.
 * @param url - the source URL.
 * @param title - the provider title, if any.
 * @returns the label text.
 */
function linkLabel(url: string, title: string | undefined): string {
  if (title !== undefined && title !== '') return title
  try {
    const { hostname } = new URL(url)
    return hostname === '' ? url : hostname
  } catch {
    return url
  }
}

/** Native retrieval card with safe external links and owner-localized chrome. */
export const WebBlock = Html.component({
  name: 'WebBlock',
  props: componentProps<WebBlockProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    const { labels, className } = props
    // Children share one set of paths below the view's elements, so `iconKey`
    // must differ per link: a second source otherwise fails the render.
    const link = (iconKey: string, url: string, label: string, linkClass: string | undefined) => {
      const href = safeHref(url)
      return href === undefined ? h.span.class(linkClass ?? false).children(label)
        : h.a.class(linkClass ?? false).attr('href', href).attr('target', '_blank').attr('rel', 'noopener noreferrer').children(
          LinkIconMedium(h, { key: iconKey, props: { kind: 'url', href, className: css.linkIcon } }), label,
        )
    }
    if (props.kind === 'fetch') return h.div.class(css.block, css.fetch, className ?? false).attr('data-web', 'fetch').children(
      link('fetch-link-icon', props.url, props.url, css.fetchUrl),
      h.div.class(css.fetchMeta).children(
        h.span.class(css.status).children(`${labels.http} ${props.statusCode}`),
        props.truncated ? h.span.class(css.truncated).children(labels.contentTruncated) : undefined,
      ),
    )
    const empty = (props.answer === undefined || props.answer === '') && props.sources.length === 0
    return h.div.class(css.block, className ?? false).attr('data-web', 'search').children(
      props.answer !== undefined && props.answer !== '' ? h.div.class(css.answer).children(
        MarkdownText(h, { props: { text: props.answer, labels: labels.markdown } }),
      ) : undefined,
      empty ? h.div.class(css.empty).children(labels.noResults) : h.ol.class(css.sources).children(
        ...props.sources.map((source, index) => h.li.key(String(index)).class(css.source).attr('value', String(index + 1)).children(
          link(`source-link-icon-${index}`, source.url, linkLabel(source.url, source.title), css.sourceLink),
          source.snippet !== undefined && source.snippet !== '' ? h.div.class(css.snippet).children(source.snippet) : undefined,
          source.publishedAt !== undefined && source.publishedAt !== '' ? h.div.class(css.published).children(source.publishedAt) : undefined,
        )),
      ),
      props.truncated ? h.div.class(css.truncated).children(labels.sourcesTruncated) : undefined,
    )
  },
})
