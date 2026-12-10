// @vitest-environment jsdom
/** Quote display consumes decoded text without evaluating its contents. */
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { Context } from '@deepseek-ai/cordis'
import { formatQuoteText } from '@deepseek-ai/dsh-client-ui-primitives'
import { UserTextRegistry } from '@deepseek-ai/dsh-client-ui-conversation/src/client/conversation/user-text-registry.ts'
import type { UserTextFacts, UserTextNode } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { quoteRule } from '../src/client/quote-rule.ts'
import { QuotedUserText } from '../src/client/QuotedUserText.ts'

const runtimes: SlotTestRuntime[] = []

beforeEach(() => {
  // jsdom ships no CSS.escape; the hover card's anchor resolver needs one.
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
})

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function renderQuote(text: string, interactive = false) {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const { ctx } = runtime
  await runtime.declare({
    'conversation.user.text.node': { kind: 'keyed', scope: 'session', inline: true },
  })
  ctx.slots.register({ name: 'conversation.user.text.node', key: 'quote', priority: 100 }, QuotedUserText)
  const sessionId = await runtime.sessions.add({ id: 'quote-user-text' })
  const reference = runtime.sessions.retainFor(ctx, sessionId)
  await reference.ready
  // The keyed dispatch site supplies the key-dependent `node` share alongside the owner share.
  const owner: { readonly node: UserTextNode; readonly raw: string; readonly interactive: boolean } = {
    node: { id: 'quote', start: 0, end: text.length, data: { text } },
    raw: `> ${text}`,
    interactive,
  }
  const view = runtime.renderSlot('conversation.user.text.node', owner, { entryKey: 'quote', session: reference })
  // Mounts register their DOM listeners on the render flush, after the tree is written.
  await runtime.flush()
  return { runtime, view }
}

describe('quote UserText', () => {
  it('renders the decoded excerpt literally without reference or credential decoration', async () => {
    const secret = 'sk-1234567890abcdefghijklmnopqrstuvwxyz'
    const excerpt = `${secret} @inside.md /review **literal**`
    const { view } = await renderQuote(excerpt)
    const quoted = view.container.querySelector('[data-quote-preview-text]')
    expect(quoted?.textContent).toBe(excerpt)
    expect(view.container.querySelector('[data-quote-preview] [data-secret]')).toBeNull()
    expect(view.container.querySelector('[data-quote-preview] [data-ref-chip]')).toBeNull()
  })

  it('leaves reference syntax and nested markers literal in the excerpt', async () => {
    const { view } = await renderQuote('> nested @file.ts /review')
    expect(view.container.querySelectorAll('[data-quote-preview]')).toHaveLength(1)
    expect(view.container.querySelector('[data-quote-preview-text]')?.textContent)
      .toBe('> nested @file.ts /review')
    expect(view.container.querySelector('[data-ref-chip]')).toBeNull()
  })

  it('shows the clipped full text in the popover with the same literal spelling', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
    const secret = 'sk-1234567890abcdefghijklmnopqrstuvwxyz'
    const text = `${secret} @notes.md /review`
    const { view } = await renderQuote(text, true)
    expect(view.container.querySelector('[data-quote-preview-text]')?.textContent).toBe(text)
    expect(view.container.querySelector('button')).toBeNull()
    view.container.querySelector('[data-quote-preview]')
      ?.dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))
    await vi.waitFor(() => {
      expect(document.querySelector('[data-quote-popover]')?.textContent).toBe(text)
      expect(document.querySelector('[data-quote-popover] [data-secret]')).toBeNull()
    })
  })

  it('nests an already-quoted line without adding metadata', () => {
    expect(formatQuoteText('> excerpt')).toBe('> > excerpt')
  })

  it('retains parsed quote nodes across unchanged evaluations', async () => {
    const ctx = new Context()
    try {
      const registry = new UserTextRegistry(ctx)
      registry.register(quoteRule)
      const evaluate = registry.createEvaluator()
      const text = 'before\n\n> quote\n\nafter'
      const initial = evaluate({ text, facts: {} })
      expect(initial.find(node => node.id === 'quote')).toMatchObject({ start: 8, end: 15, data: { text: 'quote' } })
      expect(evaluate({ text, facts: {} })).toBe(initial)
    } finally { await ctx.fiber.dispose() }
  })

  it('preserves source offsets while displaying consecutive quote blocks and their separators', async () => {
    const ctx = new Context()
    try {
      const registry = new UserTextRegistry(ctx)
      registry.register(quoteRule)
      const content = [
        { type: 'text', text: 'before\n\n' },
        { type: 'text', text: '> first\n> line' },
        { type: 'text', text: '\n\n' },
        { type: 'text', text: '> second' },
        { type: 'text', text: '\n\nafter' },
      ]
      const text = content.map(block => block.text).join('')
      const nodes = registry.createEvaluator()({ text, facts: {} })
      expect(nodes.filter(node => node.id === 'quote')).toEqual([
        { id: 'quote', start: 8, end: 22, data: { text: 'first\nline' } },
        { id: 'quote', start: 24, end: 32, data: { text: 'second' } },
      ])
      expect(nodes.filter(node => node.id === 'text' && node.data.display === ' ')).toEqual([
        { id: 'text', start: 6, end: 8, data: { text: '\n\n', display: ' ' } },
        { id: 'text', start: 22, end: 24, data: { text: '\n\n', display: ' ' } },
        { id: 'text', start: 32, end: 34, data: { text: '\n\n', display: ' ' } },
      ])
      expect(nodes.map(node => text.slice(node.start, node.end)).join('')).toBe(text)
      const facts: Readonly<Partial<UserTextFacts>> = {}
      const context = { read: <Key extends keyof UserTextFacts>(key: Key) => facts[key] }
      expect(quoteRule.match(text, 10, context)).toMatchObject({ id: 'text', start: 22, end: 24 })
      expect(quoteRule.match(text, 23, context)).toMatchObject({ id: 'quote', start: 24, end: 32 })
      expect(quoteRule.match(text, 34, context)).toBeUndefined()
    } finally { await ctx.fiber.dispose() }
  })
})
