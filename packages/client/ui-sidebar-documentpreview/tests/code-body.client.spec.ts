// @vitest-environment jsdom
/** Accumulated document rendering through the real streaming CodeBlock. */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { absoluteFileAddress, sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { CodeBody } from '../src/client/code/CodeBody.ts'
import type { CodeBodyProps } from '../src/client/code/CodeBody.ts'
import type { DocumentContent } from '../src/client/contract/document.ts'
import { en, zh } from '../src/client/code/locales.ts'
import css from '../src/client/code/CodeBody.module.css'
import primitiveCss from '../../ui-primitives/src/markdown/CodeBlock.module.css'
import { mountNative, settle } from './native.ts'

const SESSION = 'code-preview' as SessionId
let stylesheet: HTMLStyleElement | undefined

afterEach(() => {
  stylesheet?.remove()
  stylesheet = undefined
})

function contents(pages: readonly string[], eof = false): DocumentContent {
  let offset = 1
  return {
    kind: 'text', text: pages.join('\n'), eof,
    pages: pages.map((text) => {
      const page = { offset, text, lines: text.split('\n').length }
      offset += page.lines
      return page
    }),
  }
}

function props(content: DocumentContent, overrides: Partial<CodeBodyProps> = {}): CodeBodyProps {
  return {
    resourceAddress: sessionFileAddress(SESSION, 'source.ts'), sessionId: SESSION,
    content, wrap: false, t: (key: keyof typeof en) => en[key],
    tabId: 'tab-1', signal: new AbortController().signal,
    navigation: { address: '', params: undefined, revision: 1 }, absolutePath: undefined,
    addResource: () => {}, setResources: () => {}, scrollportRef: () => {},
    ...overrides,
  } as CodeBodyProps
}

function element(root: HTMLElement, selector: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`missing ${selector}`)
  return found
}

function tokens(root: HTMLElement) {
  return [...root.querySelectorAll('.shiki .line')].map(line =>
    [...line.querySelectorAll<HTMLElement>('span[style]')].map(span => [span.textContent?.trim(), span.style.color]))
}

function installStyles(): void {
  const directory = dirname(fileURLToPath(import.meta.url))
  const own = readFileSync(resolve(directory, '../src/client/code/CodeBody.module.css'), 'utf8')
    .replaceAll('.renderer', `.${css.renderer}`).replaceAll('.code', `.${css.code}`)
  const shared = readFileSync(resolve(directory, '../../ui-primitives/src/markdown/CodeBlock.module.css'), 'utf8')
    .replaceAll('.block', `.${primitiveCss.block}`)
    .replaceAll('.content', `.${primitiveCss.content}`)
  stylesheet = document.createElement('style')
  stylesheet.textContent = `${own}\n${shared}`
  document.head.append(stylesheet)
}

const button = (root: HTMLElement, name: string) => root.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)

describe('CodeBody', () => {
  it('rejects a malformed file address without starting the highlighter', async () => {
    const view = await mountNative(CodeBody, props(contents(['plain'], true), { resourceAddress: 'not-a-file-address' }))
    await settle()
    expect(view.container.textContent).toBe('')
  })

  it.each([
    [sessionFileAddress(SESSION, 'src/space # question?.TS'), 'typescript'],
    [absoluteFileAddress('C:/project/module.MJS'), 'javascript'],
  ])('selects language from the decoded file address %s', async (resourceAddress, language) => {
    const view = await mountNative(CodeBody, props(contents(['const answer = 42'], true), { resourceAddress }))
    await settle(60)
    expect(view.container.textContent).toContain(language)
    expect(element(view.container, '.shiki').textContent).toBe('const answer = 42')
    expect(view.container.querySelector('[data-line-numbers]')).not.toBeNull()
    const copy = button(view.container, 'Copy')
    expect(copy?.textContent).toBe('')
    expect(view.container.querySelectorAll('button')).toHaveLength(1)
  })

  it('carries multiline grammar state across pages and preserves completed lines through settlement', async () => {
    const first = 'const before = 1;\n/* open comment'
    const next = 'still a comment\n*/\nconst after = 2;'
    const view = await mountNative(CodeBody, props(contents([first])))
    await settle(60)
    const pre = element(view.container, '.shiki')
    const firstLine = element(pre, '.line')
    const copy = button(view.container, 'Copy')
    view.setProps(props(contents([first, next])))
    await settle(60)
    expect(view.container.querySelectorAll('.md-code-block')).toHaveLength(1)
    expect(element(view.container, '.shiki')).toBe(pre)
    expect(element(pre, '.line')).toBe(firstLine)
    expect(pre.querySelectorAll('.line')).toHaveLength(5)
    expect(pre.textContent).toBe(`${first}\n${next}`)
    view.setProps(props(contents([first, next], true)))
    await settle(60)
    expect(element(view.container, '.shiki')).toBe(pre)
    expect(element(pre, '.line')).toBe(firstLine)
    expect(button(view.container, 'Copy')).toBe(copy)
    expect(tokens(view.container).length).toBeGreaterThan(0)
    expect(element(pre, '.line').textContent).toBe('const before = 1;')
  })

  it('highlights the complete source when the last page also reports eof', async () => {
    const first = 'const text = `first'
    const last = 'second`;\nconst count = 2;'
    const view = await mountNative(CodeBody, props(contents([first])))
    const copy = button(view.container, 'Copy')
    view.setProps(props(contents([first, last], true)))
    await settle(60)
    expect(view.container.querySelectorAll('.md-code-block')).toHaveLength(1)
    expect(button(view.container, 'Copy')).toBe(copy)
    expect(element(view.container, '.shiki').textContent).toBe(`${first}\n${last}`)
  })

  it('keeps the source text while a lazily loaded grammar is pending', async () => {
    const code = 'def answer():\n    return 42'
    const view = await mountNative(CodeBody, props(contents([code], true), { resourceAddress: sessionFileAddress(SESSION, 'answer.py') }))
    await settle(60)
    expect(element(view.container, 'pre').textContent).toBe(code)
    expect(view.container.querySelector('[data-line-numbers]')).not.toBeNull()
  })

  it.each([['html', '<h1>Source only</h1>'], ['md', '# Source only']])('renders %s as selectable source, not document markup', async (extension, code) => {
    const view = await mountNative(CodeBody, props(contents([code], true), { resourceAddress: sessionFileAddress(SESSION, `page.${extension}`) }))
    await settle(60)
    const source = view.container.querySelector<HTMLElement>('.shiki') ?? element(view.container, 'pre')
    expect(source.textContent).toBe(code)
    expect(view.container.querySelector('h1')).toBeNull()
  })

  it('passes localized controls and ignores byte contents outside its loading mode', async () => {
    const view = await mountNative(CodeBody, props(contents(['const a = 1'], true), { t: key => zh[key as keyof typeof zh] }))
    await settle(60)
    expect(button(view.container, '复制')).not.toBeNull()
    view.setProps(props({ kind: 'bytes', data: new TextEncoder().encode('a') }))
    await settle()
    expect(view.container.querySelector('.md-code-block')).toBeNull()
  })

  it('keeps a stable inner scrollport while switching wrapping without remounting the highlighter', async () => {
    installStyles()
    const code = `const identifier = "${'x'.repeat(300)}";`
    const content = contents([code])
    const view = await mountNative(CodeBody, props(content))
    await settle(60)
    const pre = element(view.container, '.shiki')
    const block = element(view.container, '.md-code-block')
    expect(block.getAttribute('data-code-wrap')).toBe('false')
    const scrollport = element(view.container, '[data-code-block-content]')
    expect(getComputedStyle(block).marginTop).toBe('0px')
    expect(getComputedStyle(element(view.container, '[data-code-preview]')).height).toBe('100%')
    expect(getComputedStyle(scrollport).display).toBe('block')
    expect(getComputedStyle(scrollport).overflow).toBe('auto')
    expect(getComputedStyle(pre).whiteSpace).toBe('pre')
    view.setProps(props(content, { wrap: true }))
    await settle(60)
    expect(block.getAttribute('data-code-wrap')).toBe('true')
    expect(view.container.querySelectorAll('button')).toHaveLength(1)
    expect(element(view.container, '.shiki')).toBe(pre)
    expect(element(view.container, '[data-code-block-content]')).toBe(scrollport)
    expect(getComputedStyle(pre).whiteSpace).toBe('pre-wrap')
    expect(getComputedStyle(pre).overflowWrap).toBe('anywhere')
    expect(pre.textContent).toBe(code)
    view.setProps(props(content))
    await settle(60)
    expect(getComputedStyle(pre).whiteSpace).toBe('pre')
    expect(getComputedStyle(pre).overflowWrap).toBe('normal')
  })
})
