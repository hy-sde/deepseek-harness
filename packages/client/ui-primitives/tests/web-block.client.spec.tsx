// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { WebBlock } from '../src/index.ts'
import type { WebSourceView } from '../src/index.ts'
import { webBlockLabels } from './labels.client.ts'
import { nativeDOM } from './native-controls.ts'

/** The hrefs and labels of the card's source links, in the order they render. */
function sourceLinks(container: HTMLElement) {
  return [...container.querySelectorAll('[data-web="search"] ol li a')].map(link => ({
    href: link.getAttribute('href'),
    label: link.textContent,
    glyphs: link.querySelectorAll('svg').length,
  }))
}

describe('WebBlock source links', () => {
  it('draws a link and its glyph for every source of a multi-source search card', () => nativeDOM(container => Effect.gen(function*() {
    const sources: WebSourceView[] = [
      { url: 'https://one.example/a', title: 'One' },
      // No title: the hostname labels this link.
      { url: 'https://two.example/b' },
      { url: 'https://three.example/c', title: 'Three' },
    ]
    yield* BrowserHost.mountEffect(WebBlock, {
      kind: 'search' as const, labels: webBlockLabels, sources, truncated: false,
    }, container)
    expect(sourceLinks(container)).toEqual([
      { href: 'https://one.example/a', label: 'One', glyphs: 1 },
      { href: 'https://two.example/b', label: 'two.example', glyphs: 1 },
      { href: 'https://three.example/c', label: 'Three', glyphs: 1 },
    ])
  })))

  it('keeps the fetch card a single link with its glyph', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(WebBlock, {
      kind: 'fetch' as const, labels: webBlockLabels, url: 'https://example.com/page', statusCode: 200, truncated: false,
    }, container)
    const links = [...container.querySelectorAll('[data-web="fetch"] a')]
    expect(links.map(link => [link.getAttribute('href'), link.textContent, link.querySelectorAll('svg').length]))
      .toEqual([['https://example.com/page', 'https://example.com/page', 1]])
  })))
})
