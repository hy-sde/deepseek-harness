// @vitest-environment jsdom
/** Prepared user contents: attachments, text factory, extra blocks, references. */
import { afterEach, describe, expect, it } from 'vitest'
import { UserContent } from '../src/client/chat/UserContent.ts'
import { mountNative, settle, text } from './native.ts'
import type { NativeMount } from './native.ts'
import { fileSizeText } from '@deepseek-ai/dsh-client-ui-primitives'

const t = (key: string, values?: Record<string, unknown>) => {
  if (key === 'message.referenceSummary') return `References: ${String(values?.labels)}`
  if (key === 'message.referenceSeparator') return ', '
  if (key === 'message.extraBlock') return 'Extra block'
  if (key === 'json.truncated') return `Truncated ${String(values?.total)}`
  return key
}

let mounted: NativeMount | undefined
afterEach(async () => {
  await mounted?.dispose()
  mounted = undefined
  document.body.replaceChildren()
})

async function render(content: Record<string, unknown>, interactive = true) {
  mounted = await mountNative(UserContent, {
    content,
    loadImage: () => undefined,
    facts: {},
    interactive,
    renderSlot: (h: { span: { children(value: string): unknown } }) => h.span.children('IMAGE'),
    renderFactorySlot: (...args: unknown[]) => {
      const h = args[0] as { span: { children(value: string): unknown } }
      const input = args[2] as { text: string }
      return h.span.children(input.text === '' ? 'EMPTY' : input.text)
    },
    t,
  })
  return mounted
}

describe('UserContent', () => {
  it('renders text, files, and the reference summary', async () => {
    const view = await render({
      text: 'hello there',
      attachments: [{ type: 'file', file: { name: 'report.pdf', bytes: 2048 } }],
      extraBlocks: [],
      referenceLabels: ['alpha', 'beta'],
    })
    await settle()
    expect(text(view.container)).toContain('hello there')
    expect(text(view.container)).toContain('report.pdf')
    expect(text(view.container)).toContain(fileSizeText(2048))
    expect(text(view.container)).toContain('References: alpha, beta')
    expect(view.container.querySelector('[data-message-bubble]')).not.toBeNull()
  })

  it('renders each image through the dedicated slot and marks multiple images compact', async () => {
    const view = await render({
      text: '',
      attachments: [
        { type: 'image', image: { preview: { url: 'blob:a' } } },
        { type: 'image', image: { preview: { url: 'blob:b' } } },
      ],
      extraBlocks: [],
    })
    await settle()
    expect(text(view.container)).toContain('IMAGEIMAGE')
    expect(view.container.querySelector('[data-message-bubble]')).toBeNull()
  })

  it('renders unknown blocks through the JSON disclosure', async () => {
    const view = await render({ text: 'body', attachments: [], extraBlocks: [{ weird: true }] })
    await settle()
    expect(text(view.container)).toContain('Extra block')
    expect(text(view.container)).toContain('body')
  })
})
