/** jsdom gaps the rendered composer needs: font-loading events and layout observation. */
import './control-row-dom.ts'
import { afterEach, beforeEach, vi } from 'vitest'

/** jsdom implements no ResizeObserver; the composer's control row measures through one. */
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
})

afterEach(() => {
  vi.unstubAllGlobals()
})
