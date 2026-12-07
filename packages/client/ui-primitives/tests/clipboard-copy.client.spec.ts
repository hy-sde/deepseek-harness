// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClipboardCopy } from '../src/clipboard-copy.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
const writeText = vi.fn<(text: string) => Promise<void>>()
beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})
afterEach(() => {
  if (originalClipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', originalClipboard)
})

const CopyControl = Html.component({
  name: 'ClipboardCopyFixture',
  props: componentProps<{ text: string; holdMs: number; show: boolean }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.props.show
    ? ClipboardCopy(h, {
      props: { text: h.props.text, holdMs: h.props.holdMs },
      view: copy => copy.trigger(
        h.button.attr('type', 'button').attr('data-copy', '').children(copy.copied ? 'Copied' : 'Copy'),
      ),
    })
    : h.span.attr('hidden', ''),
})

function wait(ms: number) {
  return Effect.promise(() => new Promise<void>((resolve) => { window.setTimeout(() => { resolve(undefined) }, ms) }))
}

const button = (container: HTMLElement): HTMLButtonElement => container.querySelector('[data-copy]') as HTMLButtonElement

describe('ClipboardCopy', () => {
  it('copies current text, blocks success-window repeats, and resets after the window', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(CopyControl, { text: 'first', holdMs: 100, show: true }, container)
    yield* settle
    button(container).click()
    yield* wait(5)
    expect(writeText).toHaveBeenCalledWith('first')
    expect(button(container).textContent).toBe('Copied')
    button(container).click()
    yield* wait(5)
    expect(writeText).toHaveBeenCalledTimes(1)
    yield* wait(120)
    expect(button(container).textContent).toBe('Copy')
    root.setProps({ text: 'second', holdMs: 100, show: true })
    yield* settle
    button(container).click()
    yield* wait(5)
    expect(writeText).toHaveBeenLastCalledWith('second')
  })))

  it('blocks overlapping writes and releases its reset timer on unmount', () => nativeDOM(container => Effect.gen(function*() {
    let finish: (() => void) | undefined
    writeText.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve }))
    const clearTimeout = vi.spyOn(window, 'clearTimeout')
    const root = yield* BrowserHost.mountEffect(CopyControl, { text: 'pending', holdMs: 1000, show: true }, container)
    yield* settle
    button(container).click()
    button(container).click()
    yield* settle
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(button(container).textContent).toBe('Copy')
    finish?.()
    yield* settle
    root.setProps({ text: 'pending', holdMs: 1000, show: false })
    yield* settle
    expect(clearTimeout).toHaveBeenCalled()
  })))

  it('keeps failure unconfirmed and allows another attempt', () => nativeDOM(container => Effect.gen(function*() {
    writeText.mockRejectedValueOnce(new Error('denied'))
    yield* BrowserHost.mountEffect(CopyControl, { text: 'retry', holdMs: 100, show: true }, container)
    yield* settle
    button(container).click()
    yield* wait(5)
    expect(button(container).textContent).toBe('Copy')
    button(container).click()
    yield* wait(5)
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(button(container).textContent).toBe('Copied')
  })))
})
