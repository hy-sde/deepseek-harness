// @vitest-environment jsdom
/** Assistant markdown blocks, reasoning disclosures, galleries, and fallbacks. */
import { afterEach, describe, expect, it } from 'vitest'
import { Atom } from 'effect/reactivity'
import { AssistantMarkdown } from '../src/client/chat/AssistantMarkdown.ts'
import { markdownLabels } from '../src/client/markdown-labels.ts'

import { click, mountNative, settle, text } from './native.ts'
import type { NativeMount } from './native.ts'
import css from '../src/client/chat/AssistantMarkdown.module.css'
import reasoningCss from '../src/client/chat/ReasoningRow.module.css'

const t = (key: string, values?: Record<string, unknown>) => {
  if (key === 'message.think') return 'Thinking'
  if (key === 'message.stopped') return 'Stopped'
  if (key === 'message.unknownBlock') return 'Unknown block'
  return values === undefined ? key : `${key}:${JSON.stringify(values)}`
}

const labels = markdownLabels(t)
let mounted: NativeMount | undefined
afterEach(async () => {
  await mounted?.dispose()
  mounted = undefined
  document.body.replaceChildren()
})

async function render(blocks: readonly unknown[], extra: Record<string, unknown> = {}) {
  mounted = await mountNative(AssistantMarkdown, {
    blocks,
    streaming: false,
    loadImage: () => undefined,
    reset: Atom.make(0),
    preview: true,
    delegate: {},
    labels,
    renderSlot: (h: never, key: string) => key === 'conversation.chat.reasoning.body'
      ? (h as { span: { children(value: string): unknown } }).span.children('REASONING BODY')
      : (h as { span: { children(value: string): unknown } }).span.children('IMAGES'),
    t,
    ...extra,
  })
  return mounted
}

describe('AssistantMarkdown', () => {
  it('renders text and expands reasoning', async () => {
    await render([
      { kind: 'text', text: 'Hello **world**' },
      { kind: 'reasoning', text: 'first thought' },
    ])
    await settle()
    expect(text(mounted!.container)).toContain('Hello')
    expect(text(mounted!.container)).toContain('Thinking')
    expect(mounted!.container.querySelector(`.${reasoningCss.thinkBody}`)).toBeNull()
    click(mounted!.container.querySelector('[data-disclosure-row]'))
    await settle()
    expect(mounted!.container.querySelector(`.${reasoningCss.thinkBody}`)?.textContent).toContain('REASONING BODY')
  })

  it('groups consecutive images into one gallery slot', async () => {
    await render([
      { kind: 'image', attachment: { name: 'a.png' } },
      { kind: 'image', attachment: { name: 'b.png' } },
    ])
    await settle()
    expect(text(mounted!.container)).toContain('IMAGES')
  })

  it('marks interrupted output and unknown blocks', async () => {
    await render([
      { kind: 'text', text: 'partial' },
      { kind: 'future-block', block: { value: 1 } },
    ], { interrupted: true })
    await settle()
    expect(text(mounted!.container)).toContain('Stopped')
    expect(text(mounted!.container)).toContain('Unknown block')
    expect(mounted!.container.querySelector(`.${css.stopped}`)).not.toBeNull()
  })

  it('renders nothing for tool-call-only nodes', async () => {
    const view = await render([{ kind: 'tool-call' }])
    await settle()
    expect(view.container.querySelector(`.${css.root}`)).toBeNull()
  })

  it('hides reasoning that the Turn disclosure owns', async () => {
    await render([{ kind: 'reasoning', text: 'hidden thought' }], { reasoningHidden: true })
    await settle()
    expect(mounted!.container.querySelector(`.${css.reasoning}`)?.hasAttribute('hidden')).toBe(true)
  })
})
