// @vitest-environment jsdom
/** Image Blob ownership, media types, pane-contained rendering, and failure states. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { ContextMenuPartFactory } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { ImageBody, imageMediaType, type ImageBodyProps } from '../src/client/image/ImageBody.ts'
import { en } from '../src/client/image/locales.ts'
import { createZoomStore, type ZoomStore } from '../src/client/contract/zoom/store.ts'
import { mountNative, settle, until } from './native.ts'
import { makeTranslate } from './helpers.ts'

let createDescriptor: PropertyDescriptor | undefined
let revokeDescriptor: PropertyDescriptor | undefined
const create = vi.fn<(blob: Blob) => string>()
const revoke = vi.fn<(url: string) => void>()

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
  createDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL')
  revokeDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL')
  create.mockReset().mockImplementation(() => `blob:https://preview.invalid/${create.mock.calls.length}`)
  revoke.mockReset()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke })
})

afterEach(() => {
  if (createDescriptor === undefined) Reflect.deleteProperty(URL, 'createObjectURL')
  else Object.defineProperty(URL, 'createObjectURL', createDescriptor)
  if (revokeDescriptor === undefined) Reflect.deleteProperty(URL, 'revokeObjectURL')
  else Object.defineProperty(URL, 'revokeObjectURL', revokeDescriptor)
  vi.restoreAllMocks()
})

const t = makeTranslate(en)
const fileDrag = { prepare: vi.fn(async () => ({ start: () => true, release: () => {} })), reportFailure: vi.fn() }
const contextMenu: ContextMenuPartFactory = () => builder => builder

function props(
  path = 'asset.png',
  data: Uint8Array<ArrayBuffer> = new Uint8Array([1, 2, 3]),
  instance: ReturnType<ZoomStore['create']> = createZoomStore().create(),
  controller = new AbortController(),
): ImageBodyProps {
  const atoms = new SnapshotAtoms()
  const mirror = createSnapshotStore(instance.getSnapshot(), { flush: 'sync' })
  instance.subscribe(() => { mirror.set(instance.getSnapshot()) })
  return {
    fileDrag: fileDrag as never,
    contextMenuPart: contextMenu,
    resourceAddress: `dsh-resource://file/session/image/${path}`,
    content: { kind: 'bytes', data },
    wrap: false,
    sessionId: 'image' as SessionId,
    tabId: 'image-tab' as TabId,
    signal: controller.signal,
    navigation: { address: '', params: undefined, revision: 1 },
    absolutePath: undefined,
    addResource: () => {},
    setResources: () => {},
    scrollportRef: vi.fn(),
    store: atoms.of(mirror),
    actions: instance.actions,
    retainTab: vi.fn(),
    sources: {},
    keyedSources: {},
    t,
  } as ImageBodyProps
}

const imageOf = (root: HTMLElement) => root.querySelector<HTMLImageElement>('img[data-document-image]')

describe('ImageBody', () => {
  it.each([
    ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['gif', 'image/gif'],
    ['webp', 'image/webp'], ['bmp', 'image/bmp'], ['ico', 'image/x-icon'], ['svg', 'image/svg+xml'],
  ] as const)('assigns .%s bytes the %s Blob media type', async (extension, mediaType) => {
    const view = await mountNative(ImageBody, props(`asset.${extension}`))
    await until(() => { expect(imageOf(view.container)).not.toBeNull() })
    expect(create.mock.calls[0]?.[0].type).toBe(mediaType)
    expect(imageOf(view.container)?.getAttribute('src')).toBe('blob:https://preview.invalid/1')
    const image = imageOf(view.container)!
    Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 10 })
    image.dispatchEvent(new Event('load'))
    await settle()
    expect(view.container.querySelector('[role="toolbar"][aria-label="Zoom controls"]')).not.toBeNull()
    await view.unmount()
    expect(revoke).toHaveBeenCalledWith('blob:https://preview.invalid/1')
  })

  it('allows a contained image to drag, then shows it after decoding succeeds', async () => {
    const view = await mountNative(ImageBody, props('photo.svg'))
    await until(() => { expect(imageOf(view.container)).not.toBeNull() })
    const image = imageOf(view.container)!
    Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 50 })
    expect(image.getAttribute('alt')).toBe('Image preview: photo.svg')
    expect(image.getAttribute('decoding')).toBe('async')
    expect(image.draggable).toBe(true)
    expect(image.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(image.closest('[data-document-zoom-surface]')?.hasAttribute('hidden')).toBe(true)
    image.dispatchEvent(new Event('load'))
    await settle()
    expect(image.closest('[data-document-zoom-surface]')?.hasAttribute('hidden')).toBe(false)
    expect(view.container.querySelector('[role="status"]')).toBeNull()
  })

  it('reports image decode and Blob creation failures', async () => {
    const view = await mountNative(ImageBody, props())
    await until(() => { expect(imageOf(view.container)).not.toBeNull() })
    imageOf(view.container)!.dispatchEvent(new Event('error'))
    await settle()
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(en.failed)
    create.mockImplementationOnce(() => { throw new Error('Blob unavailable') })
    const failing = await mountNative(ImageBody, props('changed.png', new Uint8Array([7])))
    await settle()
    expect(failing.container.querySelector('[role="alert"]')?.textContent).toBe(en.failed)
  })

  it('rejects text delivery and an unregistered suffix without creating a Blob', async () => {
    const view = await mountNative(ImageBody, { ...props(), content: { kind: 'text', text: 'plain', pages: [], eof: true } })
    await settle()
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(en.unsupported)
    const unknown = await mountNative(ImageBody, props('asset.unknown'))
    await settle()
    expect(unknown.container.querySelector('[role="alert"]')?.textContent).toBe(en.unsupported)
    expect(create).not.toHaveBeenCalled()
  })

  it('matches media types case-insensitively on decoded path suffixes', () => {
    expect(imageMediaType('folder/PHOTO.JPEG')).toBe('image/jpeg')
    expect(imageMediaType('folder/no-extension')).toBeUndefined()
    expect(imageMediaType('folder/photo.avif')).toBeUndefined()
  })

  it('retains image zoom without recreating the image or Blob URL', async () => {
    const instance = createZoomStore().create()
    const initial = props('diagram.svg', new Uint8Array([4, 5, 6]), instance)
    const view = await mountNative(ImageBody, initial)
    await until(() => { expect(imageOf(view.container)).not.toBeNull() })
    const image = imageOf(view.container)!
    Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 200 })
    image.dispatchEvent(new Event('load'))
    await settle()
    instance.actions.zoom('image-tab' as TabId, { kind: 'fixed', scale: 1.5 })
    await settle()
    expect(imageOf(view.container)).toBe(image)
    expect(create).toHaveBeenCalledOnce()
    expect(instance.getSnapshot().byTab['image-tab' as TabId]).toEqual({ kind: 'fixed', scale: 1.5 })
    instance.actions.zoom('image-tab' as TabId, { kind: 'fit-width' })
    await settle()
    expect(instance.getSnapshot().byTab['image-tab' as TabId]).toEqual({ kind: 'fit-width' })
  })
})
