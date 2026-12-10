// @vitest-environment jsdom
/** The lightbox decorates its real image with the owner's context-menu part. */
import { BrowserHost } from '@effect/ui/html'
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'
import { ImageLightbox, type ImageContextMenuTarget } from '../src/ImageLightbox.tsx'
import { nativeDOM, settle } from './native-controls.ts'

describe('ImageLightbox', () => {
  it('delivers Escape as a close request through the body portal', () => nativeDOM(() => Effect.scoped(Effect.gen(function*() {
    const emitted = vi.fn()
    yield* BrowserHost.mountEffect(ImageLightbox, {
      src: 'https://example.com/a.png',
      alt: 'A diagram',
      labels: { dialog: 'Image preview', close: 'Close image' },
    }, document.body, { onEmit: emitted })
    yield* settle
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    yield* settle
    expect(emitted).toHaveBeenCalledWith({ _tag: 'RequestedClose' })
  }))))
})

describe('ImageLightbox context menu', () => {
  it('binds the owner menu target to the real image element', () => nativeDOM(container => Effect.gen(function*() {
    const targets: (ImageContextMenuTarget | (() => ImageContextMenuTarget) | undefined)[] = []
    const target: ImageContextMenuTarget = { kind: 'image', value: { url: 'https://example.com/a.png', name: 'a.png' } }
    yield* BrowserHost.mountEffect(ImageLightbox, {
      src: 'https://example.com/a.png',
      alt: 'A diagram',
      labels: { dialog: 'Image preview', close: 'Close image' },
      contextMenuTarget: target,
      contextMenuPart: selected => (builder) => {
        targets.push(selected)
        return builder.attr('data-image-menu', '')
      },
    }, container)
    yield* settle
    const image = document.querySelector<HTMLImageElement>('img[data-image-menu]')
    expect(image?.alt).toBe('A diagram')
    expect(image?.getAttribute('data-image-menu')).toBe('')
    expect(targets).toEqual([target])
  })))
})
