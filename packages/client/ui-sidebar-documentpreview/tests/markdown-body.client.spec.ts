// @vitest-environment jsdom
/** Markdown preview uses one accumulated document across page arrivals and EOF. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from './helpers.ts'
import { MarkdownBody } from '../src/client/markdown/MarkdownBody.ts'
import type { MarkdownBodyProps } from '../src/client/markdown/MarkdownBody.ts'
import { en, zh } from '../src/client/markdown/locales.ts'
import type { DocumentContent } from '../src/client/contract/document.ts'
import { mountNative, settle } from './native.ts'

afterEach(() => { vi.restoreAllMocks() })

function content(pageTexts: readonly string[], eof: boolean): DocumentContent {
  let offset = 1
  const pages = pageTexts.map((text) => {
    const lines = text.split('\n').length
    const page = { offset, text, lines }
    offset += lines
    return page
  })
  return { kind: 'text', text: pageTexts.join('\n'), pages, eof }
}

function props(value: DocumentContent, t: MarkdownBodyProps['t'] = makeTranslate(en), absolutePath?: string): MarkdownBodyProps {
  return {
    resourceAddress: 'dsh-resource://file/session/markdown/notes.md',
    content: value,
    wrap: false,
    t,
    tabId: 'tab-1',
    signal: new AbortController().signal,
    navigation: { address: '', params: undefined, revision: 1 },
    absolutePath,
    addResource: () => {},
    setResources: () => {},
    scrollportRef: () => {},
  } as MarkdownBodyProps
}

describe('MarkdownBody', () => {
  it.each(['http://localhost/', 'dsh-app://app/'])('loads document images and failure text under %s', async (base) => {
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue(base)
    const text = '![relative](images/a.png) ![absolute](/tmp/a.png) ![external](https://example.test/a.png)'
    const view = await mountNative(MarkdownBody, props(content([text], true), undefined, '/work/guide/notes.md'))
    await settle()
    const relative = view.container.querySelector<HTMLImageElement>('img[alt="relative"]')!
    expect(new URL(relative.getAttribute('src')!).searchParams.get('path')).toBe('/work/guide/images/a.png')
    const absolute = view.container.querySelector<HTMLImageElement>('img[alt="absolute"]')!
    expect(new URL(absolute.getAttribute('src')!).searchParams.get('path')).toBe('/tmp/a.png')
    expect(relative.src.startsWith(new URL(base).protocol)).toBe(true)
    const external = view.container.querySelector<HTMLImageElement>('img[alt="external"]')!
    expect(external.getAttribute('src')).toBe('https://example.test/a.png')
    relative.dispatchEvent(new Event('error'))
    await settle(5)
    expect(view.container.textContent).toContain('relative')
  })

  it('resolves reference images at EOF and updates their directory when metadata changes', async () => {
    const first = '![figure][image]'
    const second = '\n[image]: images/a.png'
    const view = await mountNative(MarkdownBody, props(content([first], false)))
    view.setProps(props(content([first, second], false), undefined, '/work/guide/notes.md'))
    await settle()
    expect(view.container.querySelector('img')).toBeNull()
    view.setProps(props(content([first, second], true)))
    await settle()
    expect(view.container.querySelector('img')).toBeNull()
    for (const directory of ['/work/guide', '/other']) {
      view.setProps(props(content([first, second], true), undefined, `${directory}/notes.md`))
      await settle()
      const figure = view.container.querySelector<HTMLImageElement>('img[alt="figure"]')!
      expect(new URL(figure.getAttribute('src')!).searchParams.get('path')).toBe(`${directory}/images/a.png`)
    }
  })

  it('renders GFM headings, tables, task lists, strikeout, and localized code and footnote chrome', async () => {
    const text = [
      '# Notes', '', '| Item | Value |', '| --- | --- |', '| a | 1 |', '',
      '- [x] Done', '- [ ] Pending', '', '~~Old~~ and **new**.', '',
      '```ts', 'const answer = 42', '```', '', 'Note[^one].', '', '[^one]: Detail.',
    ].join('\n')
    const view = await mountNative(MarkdownBody, props(content([text], true)))
    await settle()
    expect(view.container.querySelector('h1')?.textContent).toBe('Notes')
    expect([...view.container.querySelectorAll('th')].map(node => node.textContent)).toEqual(['Item', 'Value'])
    expect([...view.container.querySelectorAll('td')].map(node => node.textContent)).toEqual(['a', '1'])
    const tasks = [...view.container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    expect(tasks.map(task => task.checked)).toEqual([true, false])
    expect(tasks.every(task => task.disabled)).toBe(true)
    expect(view.container.querySelector('del')?.textContent).toBe('Old')
    expect(view.container.querySelector('strong')?.textContent).toBe('new')
    expect(view.container.querySelector('button[aria-label="Copy"]')).not.toBeNull()
    expect(view.container.querySelector('pre')?.textContent).toBe('const answer = 42')
    expect(view.container.textContent).toContain('Footnotes')
  })

  it('retains the Markdown and highlighted fence elements as pages extend and close a fence', async () => {
    const first = '# Notes\n\nIntroduction.\n\n```ts\nconst first = 1'
    const second = 'const second = 2\n```\n\nFollowing paragraph.'
    const view = await mountNative(MarkdownBody, props(content([first], false)))
    await settle()
    const document = view.container.querySelector('[data-document-markdown]')
    const heading = view.container.querySelector('h1')
    const code = view.container.querySelector('pre')
    view.setProps(props(content([first, second], true)))
    await settle(60)
    expect(view.container.querySelector('[data-document-markdown]')).toBe(document)
    expect(view.container.querySelector('h1')).toBe(heading)
    expect(view.container.querySelector('pre')).toBe(code)
    expect(view.container.querySelector('pre')?.textContent).toContain('const second = 2')
  })

  it('renders localized chrome from the active dictionary', async () => {
    const text = '```ts\nconst value = 1\n```'
    const view = await mountNative(MarkdownBody, props(content([text], true), makeTranslate(zh)))
    await settle()
    expect(view.container.querySelector('button[aria-label="复制"]')).not.toBeNull()
    expect(view.container.querySelector('pre')?.textContent).toBe('const value = 1')
  })
})
