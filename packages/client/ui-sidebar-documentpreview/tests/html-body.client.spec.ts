// @vitest-environment jsdom
/** HTML iframe ownership follows file identity and bytes, not locale or wrapping changes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { HtmlBody } from '../src/client/html/HtmlBody.ts'
import type { HtmlBodyProps } from '../src/client/html/HtmlBody.ts'
import { en } from '../src/client/html/locales.ts'
import { TAB_ID } from './fixtures.client.ts'
import { mountNative, settle, until } from './native.ts'
import { makeTranslate } from './helpers.ts'

const t = makeTranslate(en)
const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text)
let createDescriptor: PropertyDescriptor | undefined
let revokeDescriptor: PropertyDescriptor | undefined
const create = vi.fn<(blob: Blob) => string>()
const revoke = vi.fn<(url: string) => void>()

beforeEach(() => {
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
})

function props(
  text = '<p>hello</p>', interactive = true, readRelated = vi.fn<HtmlBodyProps['readRelated']>().mockResolvedValue({
    ok: true, value: { absolutePath: '/workspace/asset.js', version: 'v1', offset: 0, eof: true, data: utf8('window.ready=true') },
  }),
): { body: HtmlBodyProps; interactive: ReturnType<typeof createSnapshotStore<boolean>> } {
  const interactiveSource = createSnapshotStore(interactive, { flush: 'sync' })
  const atoms = new SnapshotAtoms()
  const controller = new AbortController()
  return {
    interactive: interactiveSource,
    body: {
      sources: { interactivePreview: atoms.of(interactiveSource) },
      keyedSources: {},
      resourceAddress: 'dsh-resource://file/session/html/index.html',
      content: { kind: 'bytes', data: utf8(text) },
      wrap: false,
      sessionId: 'html' as SessionId,
      tabId: TAB_ID,
      signal: controller.signal,
      navigation: { address: '', params: undefined, revision: 1 },
      absolutePath: undefined,
      addResource: vi.fn(),
      setResources: vi.fn(),
      scrollportRef: vi.fn(),
      readRelated,
      t,
    } as HtmlBodyProps,
  }
}

const frame = (root: HTMLElement) => root.querySelector<HTMLIFrameElement>(`iframe[title="${en.frame}"]`)

describe('HtmlBody', () => {
  it('renders static HTML without running scripts, related reads, or advanced frames', async () => {
    const { body } = props('<h1>Preview</h1><script src="./script.js"></script><p>Static content</p>', false)
    const view = await mountNative(HtmlBody, body)
    await settle()
    const iframe = frame(view.container)!
    expect(iframe.getAttribute('name')).toBe(`dsh-sidebar-html-${TAB_ID}`)
    expect(iframe.getAttribute('sandbox')).toBe('')
    expect(iframe.getAttribute('srcdoc')).toContain("default-src 'none'")
    expect(iframe.getAttribute('srcdoc')).not.toContain('<script')
    expect(body.readRelated).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('renders a Blob iframe with only scripts allowed and keeps it for unrelated props', async () => {
    const { body } = props()
    const view = await mountNative(HtmlBody, body)
    await until(() => { expect(frame(view.container)).not.toBeNull() })
    const iframe = frame(view.container)!
    expect(iframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(iframe.getAttribute('src')).toBe('blob:https://preview.invalid/1')
    expect(create.mock.calls[0]?.[0].type).toBe('text/html')
    view.setProps({ ...body, wrap: true })
    await settle()
    expect(frame(view.container)).toBe(iframe)
    expect(create).toHaveBeenCalledOnce()
    expect(revoke).not.toHaveBeenCalled()
    await view.unmount()
    expect(revoke).toHaveBeenCalledWith('blob:https://preview.invalid/1')
  })

  it('destroys the old frame and revokes its Blob when bytes or source file change', async () => {
    const { body } = props()
    const view = await mountNative(HtmlBody, body)
    await until(() => { expect(frame(view.container)).not.toBeNull() })
    const first = frame(view.container)!
    view.setProps({ ...body, content: { kind: 'bytes', data: utf8('<p>changed</p>') } })
    await until(() => { expect(create).toHaveBeenCalledTimes(2) })
    expect(first.isConnected).toBe(false)
    expect(revoke).toHaveBeenCalledWith('blob:https://preview.invalid/1')
    view.setProps({ ...body, resourceAddress: 'dsh-resource://file/session/html/other.html' })
    await until(() => { expect(create).toHaveBeenCalledTimes(3) })
    expect(revoke).toHaveBeenCalledWith('blob:https://preview.invalid/2')
  })

  it('reports invalid bytes and Blob creation failures without leaving a previous frame running', async () => {
    const { body } = props()
    const view = await mountNative(HtmlBody, body)
    await until(() => { expect(frame(view.container)).not.toBeNull() })
    view.setProps({ ...body, content: { kind: 'bytes', data: new Uint8Array([255]) } })
    await until(() => { expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(en.failed) })
    expect(frame(view.container)).toBeNull()
    create.mockImplementationOnce(() => { throw new Error('Blob unavailable') })
    view.setProps({ ...body, content: { kind: 'bytes', data: utf8('different') } })
    await settle()
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(en.failed)
  })

  it('does not create a document for a text-pages delivery', async () => {
    const { body } = props()
    const view = await mountNative(HtmlBody, { ...body, content: { kind: 'text', text: 'plain', pages: [], eof: true } })
    await settle()
    expect(create).not.toHaveBeenCalled()
    expect(frame(view.container)).toBeNull()
  })

  it('reads related bytes through the injected callback and cancels pending reads on unmount', async () => {
    const pending = Promise.withResolvers<never>()
    const readRelated = vi.fn<HtmlBodyProps['readRelated']>().mockReturnValue(pending.promise)
    const { body } = props('<script src="./app.js"></script>', true, readRelated)
    const view = await mountNative(HtmlBody, body)
    await settle()
    expect(readRelated).toHaveBeenCalledOnce()
    const readSignal = readRelated.mock.calls[0]?.[2]
    expect(readSignal?.aborted).toBe(false)
    await view.unmount()
    expect(readSignal?.aborted).toBe(true)
    expect(create).not.toHaveBeenCalled()
  })
})
