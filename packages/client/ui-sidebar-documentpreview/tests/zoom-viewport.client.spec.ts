// @vitest-environment jsdom
/** Shared zoom fitting follows pane size until the reader selects a fixed scale. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fitWidthZoom, ZoomViewport, zoomSurfaceClass } from '../src/client/contract/zoom/ZoomViewport.ts'
import type { ZoomViewportProps } from '../src/client/contract/zoom/ZoomViewport.ts'
import { FIT_WIDTH, type ZoomPreference } from '../src/client/contract/zoom/types.ts'
import { mountNative, settle } from './native.ts'

let width = 500
let resize: ResizeObserverCallback | undefined
let elementFromPointDescriptor: PropertyDescriptor | undefined
let preference: ZoomPreference = FIT_WIDTH
const onPreference = vi.fn((value: ZoomPreference) => { preference = value })

const labels = {
  controls: 'Zoom controls', menu: 'Choose zoom', out: 'Zoom out', into: 'Zoom in',
  fitWidth: 'Fit width', value: (percent: number) => `${String(percent)}%`,
}

const ViewportFixture = Html.component({
  name: 'ZoomFixture',
  props: componentProps<{ readonly props: ZoomViewportProps; readonly surface: boolean }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => ZoomViewport(h, {
    props: h.props.props,
    // The slot content escapes the child's slot typing, as the preview bodies do.
    slots: {
      content: h.div.class(zoomSurfaceClass)
        .attr('data-document-zoom-surface', h.props.surface ? '' : undefined)
        .style({ '--document-zoom-width': '1000px' }) as never,
    },
  }),
})

function viewProps(overrides: Partial<ZoomViewportProps> = {}): ZoomViewportProps {
  return {
    preference,
    intrinsicWidth: 1000,
    horizontalInset: 20,
    labels,
    signal: new AbortController().signal,
    scrollportRef: () => {},
    onPreference,
    ...overrides,
  }
}

beforeEach(() => {
  width = 500
  preference = FIT_WIDTH
  onPreference.mockClear()
  elementFromPointDescriptor = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
  if (typeof window.PointerEvent === 'undefined') {
    class FakePointerEvent extends MouseEvent {
      readonly pointerType: string
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init)
        this.pointerType = init.pointerType ?? ''
      }
    }
    vi.stubGlobal('PointerEvent', FakePointerEvent)
  }
  vi.stubGlobal('ResizeObserver', class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      if (target.hasAttribute('data-document-zoom-scrollport')) resize = this.callback
    }
    disconnect(): void {}
  })
})

afterEach(() => {
  if (elementFromPointDescriptor === undefined) Reflect.deleteProperty(document, 'elementFromPoint')
  else Object.defineProperty(document, 'elementFromPoint', elementFromPointDescriptor)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const menu = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('button[aria-label="Choose zoom"]')!

it('fits without upscaling, follows resize, and leaves fixed zoom unchanged', async () => {
  const onRenderZoom = vi.fn()
  const view = await mountNative(ViewportFixture, { props: viewProps({ onRenderZoom }), surface: true })
  await settle()
  expect(menu(view.container).textContent).toContain('48%')
  expect(onRenderZoom).toHaveBeenLastCalledWith(0.48)
  expect(view.container.querySelector('[data-document-zoom-frame]')?.getAttribute('data-document-zoom-mode')).toBe('fit-width')
  width = 320
  resize?.([], {} as ResizeObserver)
  await settle()
  expect(menu(view.container).textContent).toContain('30%')
  expect(onRenderZoom).toHaveBeenLastCalledWith(0.3)
  const fixed = await mountNative(ViewportFixture, { props: viewProps({ preference: { kind: 'fixed', scale: 1 } }), surface: true })
  await settle()
  width = 220
  resize?.([], {} as ResizeObserver)
  await settle()
  expect(menu(fixed.container).textContent).toContain('100%')
})

it('resolves missing and small content to 100 percent', () => {
  expect(fitWidthZoom(200, undefined, 24)).toBe(1)
  expect(fitWidthZoom(200, 0, 24)).toBe(1)
  expect(fitWidthZoom(200, 100, 24)).toBe(1)
})

it('stops reporting its size once the pane settles', async () => {
  const view = await mountNative(ViewportFixture, { props: viewProps(), surface: true })
  await settle()
  width = 320
  resize?.([], {} as ResizeObserver)
  await settle()
  const frame = view.container.querySelector('[data-document-zoom-frame]')!
  const writes = vi.spyOn(frame, 'setAttribute')
  await settle()
  expect(writes).not.toHaveBeenCalled()
})

it('fits the initial pane and allows fixed zoom without resize observation', async () => {
  vi.stubGlobal('ResizeObserver', undefined)
  const view = await mountNative(ViewportFixture, { props: viewProps(), surface: true })
  await settle()
  expect(menu(view.container).textContent).toContain('48%')
  expect(view.container.querySelector('[data-document-zoom-mode]')?.getAttribute('data-document-zoom-mode')).toBe('fit-width')
})
