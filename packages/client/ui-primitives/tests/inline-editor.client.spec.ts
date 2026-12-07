// @vitest-environment jsdom
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InlineEditor } from '../src/InlineEditor.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const Editor = Html.component({
  name: 'InlineEditorFixture',
  props: componentProps<{
    value: string
    label: string
    onChange: (value: string) => void
    onSave: () => void
    onCancel: () => void
  }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => InlineEditor(h, {
    props: { value: h.props.value, label: h.props.label },
    onEmit: {
      Changed: ({ value }) => { h.props.onChange(value); return undefined },
      Saved: () => { h.props.onSave(); return undefined },
      Cancelled: () => { h.props.onCancel(); return undefined },
    },
  }),
})

function renderEditor(container: HTMLElement, value = 'draft') {
  const handlers = { onChange: vi.fn(), onSave: vi.fn(), onCancel: vi.fn() }
  return Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Editor, { value, label: 'Edit', ...handlers }, container)
    yield* settle
    return { ...handlers, root, box: container.querySelector<HTMLTextAreaElement>('textarea')! }
  })
}

describe('InlineEditor', () => {
  it('focuses a one-row textarea that keeps line breaks', () => nativeDOM(container => Effect.gen(function*() {
    const { box, onChange } = yield* renderEditor(container, 'one\ntwo')
    expect(document.activeElement).toBe(box)
    expect(box.rows).toBe(1)
    expect(box.value).toBe('one\ntwo')
    box.value = 'one\ntwo\nthree'
    box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    yield* settle
    expect(onChange).toHaveBeenCalledWith('one\ntwo\nthree')
  })))

  it('saves on plain Enter only, and cancels on Escape', () => nativeDOM(container => Effect.gen(function*() {
    const { box, onSave, onCancel } = yield* renderEditor(container)
    const enter = (init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })
      box.dispatchEvent(event)
      return event
    }
    enter({ shiftKey: true })
    enter({ isComposing: true })
    const legacy = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    Object.defineProperty(legacy, 'keyCode', { value: 229 })
    box.dispatchEvent(legacy)
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    yield* settle
    expect(onSave).not.toHaveBeenCalled()

    const plain = enter()
    yield* settle
    expect(plain.defaultPrevented).toBe(true)
    expect(onSave).toHaveBeenCalledTimes(1)

    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    yield* settle
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onSave).toHaveBeenCalledTimes(1)
  })))

  it('sizes to its content plus border, and refits when its width changes', () => {
    class FakeResizeObserver implements ResizeObserver {
      static latest: FakeResizeObserver | undefined
      readonly observe = vi.fn()
      readonly unobserve = vi.fn()
      readonly disconnect = vi.fn()
      constructor(private readonly callback: ResizeObserverCallback) {
        FakeResizeObserver.latest = this
      }

      fire(): void {
        this.callback([], this)
      }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    let scrollHeight = 20
    const descriptors = (['scrollHeight', 'offsetHeight', 'clientHeight'] as const)
      .map(name => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const)
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => scrollHeight })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 27 })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 26 })
    return nativeDOM(container => Effect.gen(function*() {
      try {
        const checkDisconnect = yield* Effect.scoped(Effect.gen(function*() {
          const { box } = yield* renderEditor(container)
          expect(box.style.height).toBe('21px')
          const observer = FakeResizeObserver.latest
          if (observer === undefined) throw new Error('expected the editor to observe its size')
          expect(observer.observe).toHaveBeenCalledWith(box)

          scrollHeight = 60
          observer.fire()
          expect(box.style.height).toBe('61px')
          return () => { expect(observer.disconnect).toHaveBeenCalledTimes(1) }
        }))
        checkDisconnect()
      } finally {
        for (const [name, descriptor] of descriptors) {
          if (descriptor === undefined) Reflect.deleteProperty(HTMLElement.prototype, name)
          else Object.defineProperty(HTMLElement.prototype, name, descriptor)
        }
      }
    }))
  })
})
