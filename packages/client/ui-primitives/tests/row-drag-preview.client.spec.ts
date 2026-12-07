// @vitest-environment jsdom
/** Native row previews keep cloned controls inert and release their DOM. */
import { BrowserHost } from '@effect/ui/html'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RowDragPreview } from '../src/row-drag-preview.ts'
import { componentProps } from '../src/props.ts'
import { nativeDOM, settle } from './native-controls.ts'

afterEach(() => { vi.restoreAllMocks() })

const Row = Html.component({
  name: 'RowDragPreviewFixture',
  props: componentProps<{ handle: boolean; properties?: readonly `--${string}`[] | undefined }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => RowDragPreview(h, {
    props: { className: 'surface', inheritedProperties: h.props.properties },
    view: drag => drag.row(
      h.div.attr('data-row-key', 'row').style({ paddingInlineStart: '32px' })
        .prop('draggable', !h.props.handle)
        .children(
          drag.handle(h.button.prop('draggable', h.props.handle).children('Drag')),
          h.input.attr('aria-label', 'Name').value('Draft'),
        ),
    ),
  }),
})

function startDrag(source: HTMLElement, dataTransfer: { setDragImage: ReturnType<typeof vi.fn> }): HTMLElement {
  const event = new Event('dragstart', { bubbles: true })
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    clientX: { value: 20 },
    clientY: { value: 30 },
  })
  source.dispatchEvent(event)
  return dataTransfer.setDragImage.mock.calls.at(-1)![0] as HTMLElement
}

describe('row drag preview', () => {
  it.each([false, true])('copies the whole row with handle=%s and removes replaced, ended, or unmounted previews', handle => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Row, { handle }, container)
    yield* settle
    const button = container.querySelector('button') as HTMLButtonElement
    const row = button.parentElement as HTMLElement
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
    const source = handle ? button : row
    const dataTransfer = { setDragImage: vi.fn<(element: HTMLElement, x: number, y: number) => void>() }
    const first = startDrag(source, dataTransfer)
    expect(dataTransfer.setDragImage).toHaveBeenLastCalledWith(first, 15, 20)
    expect(first.inert).toBe(true)
    expect(first.getAttribute('aria-hidden')).toBe('true')
    expect(first.className).toContain('surface')
    expect(first.style.width).toBe('200px')
    expect(first.style.height).toBe('40px')
    expect(first.style.left).toBe('-200px')
    expect(first.querySelector('[data-row-key]')).toBeNull()
    expect((first.firstElementChild as HTMLElement).style.paddingInlineStart).toBe('32px')
    expect(first.querySelector('input')?.value).toBe('Draft')
    expect([...first.querySelectorAll('button, input')].every(control => (control as HTMLElement).tabIndex === -1)).toBe(true)
    const second = startDrag(source, dataTransfer)
    expect(first.isConnected).toBe(false)
    source.dispatchEvent(new Event('dragend', { bubbles: true }))
    expect(second.isConnected).toBe(false)
    const third = startDrag(source, dataTransfer)
    expect(third.isConnected).toBe(true)
    root.setProps({ handle: false, properties: undefined })
    yield* settle
  })))

  it('copies only requested custom properties without enumerating computed styles', () => nativeDOM(container => Effect.gen(function*() {
    const root = yield* BrowserHost.mountEffect(Row, { handle: false, properties: ['--row-inset', '--row-label-gap'] }, container)
    yield* settle
    const row = container.querySelector('[data-row-key]') as HTMLElement
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
    const original = globalThis.getComputedStyle
    const computed = document.createElement('div').style
    computed.cssText = original(row).cssText
    computed.setProperty('--row-inset', '3px')
    computed.setProperty('--row-label-gap', '6px')
    computed.setProperty('--unrelated-theme-color', 'red')
    const enumerate = vi.spyOn(computed, 'item')
    vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element, pseudo) =>
      element === row ? computed : original(element, pseudo))
    const dataTransfer = { setDragImage: vi.fn() }
    const image = startDrag(row, dataTransfer)
    expect(image.style.getPropertyValue('--row-inset')).toBe('3px')
    expect(image.style.getPropertyValue('--row-label-gap')).toBe('6px')
    expect(image.style.getPropertyValue('--unrelated-theme-color')).toBe('')
    expect(enumerate).not.toHaveBeenCalled()
    expect(row.style.getPropertyValue('--row-inset')).toBe('')
    expect(row.style.getPropertyValue('--row-label-gap')).toBe('')
    root.setProps({ handle: false, properties: ['--row-inset', '--row-label-gap'] })
    yield* settle
  })))

  it('does not copy custom properties to the wrapper when no list is supplied', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Row, { handle: false }, container)
    yield* settle
    const row = container.querySelector('[data-row-key]') as HTMLElement
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
    row.style.setProperty('--unrelated-theme-color', 'red')
    expect(startDrag(row, { setDragImage: vi.fn() }).style.getPropertyValue('--unrelated-theme-color')).toBe('')
  })))

  it.each([false, true])('keeps a preview through rerenders with a stable property list (configured: %s)', configured => nativeDOM(container => Effect.gen(function*() {
    const properties = configured ? ['--row-inset'] as const : undefined
    const root = yield* BrowserHost.mountEffect(Row, { handle: false, properties }, container)
    yield* settle
    const row = container.querySelector('[data-row-key]') as HTMLElement
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
    const image = startDrag(row, { setDragImage: vi.fn() })
    root.setProps({ handle: false, properties })
    yield* settle
    expect(image.isConnected).toBe(true)
    root.setProps({ handle: false, properties: ['--row-label-gap'] })
    yield* settle
    expect(image.isConnected).toBe(false)
  })))

  it('leaves a requested but undefined custom property unset', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Row, { handle: false, properties: ['--missing'] }, container)
    yield* settle
    const row = container.querySelector('[data-row-key]') as HTMLElement
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
    expect(startDrag(row, { setDragImage: vi.fn() }).style.getPropertyValue('--missing')).toBe('')
  })))

  it('removes the active preview when the row unmounts', () => {
    let image: HTMLElement | undefined
    return nativeDOM(container => Effect.gen(function*() {
      yield* Effect.scoped(Effect.gen(function*() {
        yield* BrowserHost.mountEffect(Row, { handle: false }, container)
        yield* settle
        const row = container.querySelector('[data-row-key]') as HTMLElement
        vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
        image = startDrag(row, { setDragImage: vi.fn() })
        expect(image.isConnected).toBe(true)
      }))
      expect(image?.isConnected).toBe(false)
    }))
  })

  it('removes a rejected custom preview while allowing native drag cleanup', () => nativeDOM(container => Effect.gen(function*() {
    yield* BrowserHost.mountEffect(Row, { handle: true }, container)
    yield* settle
    const button = container.querySelector('button') as HTMLElement
    const row = button.parentElement as HTMLElement
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(5, 10, 200, 40))
    const dataTransfer = { setDragImage: vi.fn(() => { throw new DOMException('Unavailable') }) }
    const image = startDrag(button, dataTransfer)
    expect(image.isConnected).toBe(false)
    button.dispatchEvent(new Event('dragend', { bubbles: true }))
  })))
})
