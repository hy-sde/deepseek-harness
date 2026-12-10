// @vitest-environment jsdom
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { WebBlock } from '../src/index.ts'
import type { WebFetchBlockProps, WebSearchBlockProps, WebSourceView } from '../src/index.ts'
import { webBlockLabels } from './labels.client.ts'
import { settle } from './native-controls.ts'
import { renderNativeIcons } from './native-icons.ts'

/** Mount one card through the native renderer's fixture view and let its DOM commit. */
async function renderBlock(props: WebSearchBlockProps | WebFetchBlockProps) {
  const view = await renderNativeIcons(h => WebBlock(h, { props }))
  await Effect.runPromise(settle)
  return view
}

/** The hrefs, labels and glyph counts of a search card's source links, in render order. */
function sourceLinks(container: HTMLElement) {
  return [...container.querySelectorAll('[data-web="search"] ol li a')].map(link => ({
    href: link.getAttribute('href'),
    label: link.textContent,
    glyphs: link.querySelectorAll('svg').length,
  }))
}

describe('WebBlock source links', () => {
  it('draws a link and its glyph for every source of a multi-source search card', async () => {
    const sources: WebSourceView[] = [
      { url: 'https://one.example/a', title: 'One' },
      // No title: the hostname labels this link.
      { url: 'https://two.example/b' },
      { url: 'https://three.example/c', title: 'Three' },
    ]
    const { container } = await renderBlock({ kind: 'search', labels: webBlockLabels, sources, truncated: false })
    expect(sourceLinks(container)).toEqual([
      { href: 'https://one.example/a', label: 'One', glyphs: 1 },
      { href: 'https://two.example/b', label: 'two.example', glyphs: 1 },
      { href: 'https://three.example/c', label: 'Three', glyphs: 1 },
    ])
  })

  it('keeps the fetch card a single link with its glyph', async () => {
    const { container } = await renderBlock({
      kind: 'fetch', labels: webBlockLabels, url: 'https://example.com/page', statusCode: 200, truncated: false,
    })
    const links = [...container.querySelectorAll('[data-web="fetch"] a')]
    expect(links.map(link => [link.getAttribute('href'), link.textContent, link.querySelectorAll('svg').length]))
      .toEqual([['https://example.com/page', 'https://example.com/page', 1]])
  })
})
