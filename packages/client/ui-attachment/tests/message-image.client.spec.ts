// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'

import type { AttachmentId } from '@deepseek-ai/dsh-attachment/types'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { brandString } from '@deepseek-ai/dsh-brand'
import { settle } from '@deepseek-ai/dsh-client-test-runtime'
import { componentProps, type FileDragActions } from '@deepseek-ai/dsh-client-ui-primitives'

import { ImageGallery, MessageImage } from '../src/MessageImage.ts'
import type { MessageImageLabels, MessageImageSpec } from '../src/MessageImage.ts'
import { mountNative, type NativeMount } from './native.ts'

const mounts: NativeMount[] = []

afterEach(() => {
  for (const mount of mounts.splice(0).reverse()) mount.dispose()
  document.body.replaceChildren()
})

const labels: MessageImageLabels = {
  image: '图片',
  open: '查看原图',
  openNamed: label => `${label}，点击查看原图`,
  loading: '图片加载中…',
  loadFailed: '图片加载失败，点击重试',
  lightbox: { dialog: '原图预览', close: '关闭原图预览' },
}

const attachment = {
  attachmentId: brandString<AttachmentId>(`sha256:${'a'.repeat(64)}`),
  mediaType: 'image/png' as const,
  bytes: 68,
  width: 640,
  height: 320,
  name: 'history.png',
}

const fileDrag: FileDragActions = {
  prepare: vi.fn(async () => ({ start: () => true, release: () => {} })),
  reportFailure: vi.fn(),
}

/** Record the context-menu targets a consumer binds; undefined calls are the "no source yet" state. */
function capturingMenu() {
  const targets: unknown[] = []
  const contextMenuPart = (target: unknown) => {
    targets.push(target)
    return (builder: unknown) => builder
  }
  return { targets, contextMenuPart: contextMenuPart as never, last: () => targets.filter(target => target !== undefined).at(-1) }
}

function mountImage(overrides: Record<string, unknown> = {}, menu = capturingMenu()) {
  const mount = mountNative(MessageImage as never, {
    image: { attachment },
    load: vi.fn(async () => 'blob:history'),
    variant: 'single',
    labels,
    fileDrag,
    contextMenuPart: menu.contextMenuPart,
    ...overrides,
  })
  mounts.push(mount)
  return { mount, menu }
}

function mountGallery(props: Record<string, unknown>, menu = capturingMenu()) {
  const mount = mountNative(Gallery as never, {
    images: [],
    load: vi.fn(async () => 'blob:gallery'),
    align: 'start',
    labels,
    fileDrag,
    contextMenuPart: menu.contextMenuPart,
    ...props,
  })
  mounts.push(mount)
  return { mount, menu }
}

/** Poll the rendered tree until `read` returns a value. */
async function until<T>(read: () => T | null | undefined, what: string): Promise<T> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const value = read()
    if (value !== null && value !== undefined) return value
    await settle()
  }
  throw new Error(`timed out waiting for ${what}`)
}

function byLabel(container: HTMLElement, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')]
    .find(button => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === name)
}

/** Dispose one mount inside a spec that needs the body to itself. */
function drop(mount: NativeMount): void {
  const index = mounts.indexOf(mount)
  if (index >= 0) mounts.splice(index, 1)
  mount.dispose()
}

function img(container: HTMLElement, alt: string): HTMLImageElement | undefined {
  return [...container.querySelectorAll<HTMLImageElement>('img')].find(image => image.getAttribute('alt') === alt)
}

function dialog(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>('[role="dialog"]') ?? undefined
}

/** Harness: the gallery is a pure builder, so its behaviors mount through this frame. */
const Gallery = Html.component({
  name: 'TestImageGallery',
  props: componentProps<{
    images: readonly MessageImageSpec[]
    load: (attachment: ImageAttachmentRef) => Promise<string>
    align: 'start' | 'end'
    compact?: boolean
    thumbnail?: boolean
    labels: MessageImageLabels
    fileDrag: FileDragActions
    contextMenuPart?: never
  }>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => ImageGallery(h, h.props),
})

describe('MessageImage', () => {
  it('renders a cached URL on the first frame while refreshing it', async () => {
    const load = Object.assign(vi.fn(() => new Promise<string>(() => {})), {
      peek: vi.fn(() => 'blob:seeded'),
    })
    const { mount } = mountImage({ load })
    expect(mount.container.textContent).not.toContain('图片加载中…')
    expect(img(mount.container, 'history.png')?.src).toContain('blob:seeded')
    expect(load).toHaveBeenCalledWith(attachment)
  })

  it('loads a Gateway-authorized URL, bounds the thumbnail, and clicks into the original', async () => {
    const load = vi.fn().mockResolvedValue('blob:history')
    const { mount } = mountImage({ load })
    const frame = byLabel(mount.container, 'history.png，点击查看原图')!
    expect(frame.style.width).toBe('240px')
    expect(frame.style.height).toBe('120px')
    expect(frame.getAttribute('title')).toBe('查看原图')
    await until(() => img(mount.container, 'history.png'), 'the loaded image')
    expect(load).toHaveBeenCalledWith(attachment)
    frame.click()
    await settle()
    expect(dialog()?.getAttribute('aria-label')).toBe('原图预览')
    byLabel(dialog()!, '关闭原图预览')!.click()
    await settle()
    expect(dialog()).toBeUndefined()
  })

  it('ignores a click while the thumbnail is still loading', async () => {
    const load = vi.fn(() => new Promise<string>(() => {}))
    const { mount } = mountImage({ load })
    const frame = byLabel(mount.container, 'history.png，点击查看原图')!
    expect(mount.container.textContent).toContain('图片加载中…')
    frame.click()
    await settle()
    expect(dialog()).toBeUndefined()
  })

  it('falls back to the image label for an unnamed attachment', async () => {
    const { name: _named, ...unnamed } = attachment
    const load = vi.fn().mockResolvedValue('blob:unnamed')
    const { mount } = mountImage({ image: { attachment: unnamed }, load })
    await until(() => img(mount.container, '图片'), 'the unnamed image')
    expect(byLabel(mount.container, '图片，点击查看原图')).toBeTruthy()
  })

  it('surfaces a retry control when durable bytes cannot be read, including a failed retry', async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('still offline'))
      .mockResolvedValueOnce('blob:retry')
    const { mount } = mountImage({ load })
    const retry = await until(() => byLabel(mount.container, '图片加载失败，点击重试'), 'the retry control')
    retry.click()
    await settle()
    const retryAgain = await until(() => byLabel(mount.container, '图片加载失败，点击重试'), 'the retried failure')
    retryAgain.click()
    await until(() => img(mount.container, 'history.png'), 'the retried image')
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('clamps extreme aspect ratios and anchors the crop toward the informative edge', async () => {
    const load = vi.fn().mockResolvedValue('blob:ratio')
    const tall = mountImage({ image: { attachment: { ...attachment, width: 100, height: 2000 } }, load })
    const tallFrame = byLabel(tall.mount.container, 'history.png，点击查看原图')!
    expect(tallFrame.style.width).toBe('60px')
    expect(tallFrame.style.height).toBe('240px')
    expect((await until(() => img(tall.mount.container, 'history.png'), 'the tall image')).style.objectPosition).toBe('center top')

    drop(tall.mount)
    const wide = mountImage({ image: { attachment: { ...attachment, width: 4000, height: 100 } }, load })
    const wideFrame = byLabel(wide.mount.container, 'history.png，点击查看原图')!
    expect(wideFrame.style.width).toBe('240px')
    expect(wideFrame.style.height).toBe('60px')
    expect((await until(() => img(wide.mount.container, 'history.png'), 'the wide image')).style.objectPosition).toBe('left center')

    drop(wide.mount)
    const small = mountImage({ image: { attachment: { ...attachment, width: 100, height: 100 } }, load })
    const smallFrame = byLabel(small.mount.container, 'history.png，点击查看原图')!
    expect(smallFrame.style.width).toBe('100px')
    expect(smallFrame.style.height).toBe('100px')
  })

  it('renders a tile at the fixed square without inline sizing', async () => {
    const load = vi.fn(() => new Promise<string>(() => {}))
    const { mount } = mountImage({ load, variant: 'tile' })
    const frame = byLabel(mount.container, 'history.png，点击查看原图')!
    expect(frame.getAttribute('data-variant')).toBe('tile')
    expect(frame.getAttribute('style')).toBeNull()
  })

  it.each(['tile', 'thumbnail'] as const)('keeps the %s variant on the failed-load retry control', async (variant) => {
    const load = vi.fn().mockRejectedValue(new Error('offline'))
    const { mount } = mountImage({ load, variant })
    const retry = await until(() => byLabel(mount.container, '图片加载失败，点击重试'), 'the retry control')
    expect(retry.getAttribute('data-variant')).toBe(variant)
  })

  it.each([
    ['Chinese', labels],
    ['English', { ...labels, loading: 'Loading image…', loadFailed: 'Image failed to load; click to retry' }],
  ] as const)('labels thumbnail status icons and retries a failed read in %s', async (_locale, statusLabels) => {
    const pending = Promise.withResolvers<string>()
    const load = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue('blob:retry')
    const { mount } = mountImage({ load, variant: 'thumbnail', labels: statusLabels })
    const loading = byLabel(mount.container, statusLabels.loading)!
    expect(loading.getAttribute('title')).toBe(statusLabels.loading)
    expect(loading.getAttribute('aria-busy')).toBe('true')
    expect(loading.textContent).toBe('')
    expect(loading.querySelector('svg')).not.toBeNull()

    pending.reject(new Error('offline'))
    const retry = await until(() => byLabel(mount.container, statusLabels.loadFailed), 'the retry control')
    expect(retry.getAttribute('title')).toBe(statusLabels.loadFailed)
    expect(retry.textContent).toBe('')
    expect(retry.querySelector('svg')).not.toBeNull()
    retry.click()
    await until(() => img(mount.container, attachment.name), 'the retried image')
    const opener = byLabel(mount.container, statusLabels.openNamed(attachment.name))!
    expect(opener.getAttribute('aria-busy')).toBeNull()
    expect(opener.getAttribute('title')).toBe(statusLabels.open)
    expect(load).toHaveBeenCalledTimes(2)
    expect(load).toHaveBeenLastCalledWith(attachment)
  })

  it('uses the owner display name for an unnamed thumbnail and its original-image viewer', async () => {
    const { name: _name, ...unnamed } = attachment
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('blob:thumbnail')
    const { mount } = mountGallery({
      images: [{ attachment: unnamed, label: 'Image 2' }], load, align: 'start', thumbnail: true,
    })
    const retry = await until(() => byLabel(mount.container, labels.loadFailed), 'the thumbnail retry control')
    retry.click()
    const image = await until(() => img(mount.container, 'Image 2'), 'the thumbnail image')
    expect(image.closest('button')?.getAttribute('data-variant')).toBe('thumbnail')
    const opener = byLabel(mount.container, 'Image 2，点击查看原图')!
    opener.focus()
    opener.click()
    await settle()
    expect(dialog()).toBeTruthy()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(dialog()).toBeUndefined()
    expect(document.activeElement).toBe(opener)
    expect(load).toHaveBeenLastCalledWith(unnamed)
    expect(unnamed).not.toHaveProperty('name')
  })

  it('ignores a load settling after unmount', async () => {
    let resolve: ((url: string) => void) | undefined
    const load = vi.fn(() => new Promise<string>((r) => { resolve = r }))
    const view = mountNative(MessageImage as never, {
      image: { attachment }, load, variant: 'single', labels, fileDrag,
    })
    view.dispose()
    resolve?.('blob:late')
    await settle()
    let reject: ((error: Error) => void) | undefined
    const failing = vi.fn(() => new Promise<string>((_r, rej) => { reject = rej }))
    const second = mountNative(MessageImage as never, {
      image: { attachment }, load: failing, variant: 'single', labels, fileDrag,
    })
    second.dispose()
    reject?.(new Error('late failure'))
    await settle()
  })
})

describe('MessageImage preview arm', () => {
  it('displays a local preview immediately, without the loader, sized by its probed dimensions', async () => {
    const load = vi.fn()
    const { mount } = mountImage({
      image: { preview: { url: 'blob:echo', name: 'echo.png', width: 640, height: 320 } }, load,
    })
    expect(load).not.toHaveBeenCalled()
    const image = img(mount.container, 'echo.png')!
    expect(image.src).toContain('blob:echo')
    const frame = image.closest('button') as HTMLButtonElement
    expect(frame.style.width).toBe('240px')
    expect(frame.style.height).toBe('120px')
  })

  it('sizes an unprobed lone preview as a square crop and falls back to the image label', async () => {
    const load = vi.fn()
    const { mount } = mountImage({ image: { preview: { url: 'blob:unprobed' } }, load })
    const image = img(mount.container, '图片')!
    const frame = image.closest('button') as HTMLButtonElement
    expect(frame.style.width).toBe('240px')
    expect(frame.style.height).toBe('240px')
  })

  it('opens the lightbox from a preview thumbnail', async () => {
    const { mount } = mountImage({
      image: { preview: { url: 'blob:box' } }, load: vi.fn(async () => ''), variant: 'tile',
    })
    byLabel(mount.container, '图片，点击查看原图')!.click()
    await settle()
    expect(dialog()?.getAttribute('aria-label')).toBe('原图预览')
  })
})

describe('ImageGallery', () => {
  it('renders nothing without images and an aligned wrapping group with them', async () => {
    const load = vi.fn().mockResolvedValue('blob:gallery')
    const empty = mountGallery({ images: [], load })
    expect(empty.mount.container.querySelector('[data-align]')).toBeNull()
    drop(empty.mount)
    const view = mountGallery({
      images: [{ attachment }, { preview: { url: 'blob:echo', name: 'echo.png' } }, { attachment }],
      load,
      align: 'end',
    })
    expect(view.mount.container.querySelector('[data-align="end"]')).not.toBeNull()
    await until(() => [...view.mount.container.querySelectorAll('[alt="history.png"]')].length === 2 ? true : null, 'both durable images')
    expect(img(view.mount.container, 'echo.png')).toBeTruthy()
  })

  it('renders a lone image large and compact or grouped images as square tiles', async () => {
    const load = vi.fn(() => new Promise<string>(() => {}))
    const lone = mountGallery({ images: [{ attachment }], load })
    expect(lone.mount.container.querySelectorAll('[data-variant="single"]')).toHaveLength(1)
    drop(lone.mount)
    const compact = mountGallery({ images: [{ attachment }], load, align: 'end', compact: true })
    expect(compact.mount.container.querySelectorAll('[data-variant="tile"]')).toHaveLength(1)
    drop(compact.mount)
    const several = mountGallery({ images: [{ attachment }, { attachment }, { attachment }], load, align: 'end' })
    expect(several.mount.container.querySelectorAll('[data-variant="tile"]')).toHaveLength(3)
  })

  it('opens image menus from the thumbnail and lightbox using the original source', async () => {
    const { mount, menu } = mountImage({ load: vi.fn(async () => 'blob:original') })
    const image = await until(() => img(mount.container, 'history.png'), 'the loaded image')
    expect(menu.last()).toEqual({ kind: 'image', value: { url: 'blob:original', name: 'history.png', mediaType: attachment.mediaType } })
    image.click()
    await settle()
    expect(dialog()).toBeTruthy()
    expect(menu.last()).toEqual({ kind: 'image', value: { url: 'blob:original', name: 'history.png', mediaType: attachment.mediaType } })
  })
})
