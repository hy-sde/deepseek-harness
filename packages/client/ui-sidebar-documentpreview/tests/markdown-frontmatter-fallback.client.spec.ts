// @vitest-environment jsdom
/** A field-list chunk that fails to load leaves the verbatim frontmatter and the Markdown body visible. */
import { describe, expect, it, vi } from 'vitest'
import { makeTranslate } from './helpers.ts'
import { MarkdownBody } from '../src/client/markdown/MarkdownBody.ts'
import type { MarkdownBodyProps } from '../src/client/markdown/MarkdownBody.ts'
import { en } from '../src/client/markdown/locales.ts'
import { mountNative, settle } from './native.ts'

vi.mock('../src/client/markdown/frontmatter-fields.ts', () => {
  throw new Error('chunk unavailable')
})

function props(text: string): MarkdownBodyProps {
  return {
    resourceAddress: 'dsh-resource://file/session/markdown/SKILL.md',
    wrap: false,
    t: makeTranslate(en) as MarkdownBodyProps['t'],
    content: { kind: 'text', text, pages: [{ offset: 1, text, lines: 4 }], eof: true },
    tabId: 'tab-1',
    signal: new AbortController().signal,
    navigation: { address: '', params: undefined, revision: 1 },
    absolutePath: undefined,
    addResource: () => {},
    setResources: () => {},
    scrollportRef: () => {},
  } as MarkdownBodyProps
}

describe('MarkdownBody frontmatter chunk failure', () => {
  it('keeps the verbatim frontmatter and the body', async () => {
    const view = await mountNative(MarkdownBody, props('---\nname: pdf\n---\n# Body'))
    await settle(80)
    expect(view.container.querySelector('[data-document-frontmatter] pre')?.textContent).toBe('name: pdf')
    await settle(40)
    expect(view.container.querySelector('[data-document-frontmatter] pre')?.textContent).toBe('name: pdf')
    expect(view.container.querySelector('h1')?.textContent).toBe('Body')
  })
})
