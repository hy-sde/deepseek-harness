// @vitest-environment jsdom
/** Plugin lifecycle and feedback outlive the source component. */
import { File as NodeFile } from 'node:buffer'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import { SlotTestRuntime, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { componentProps, DraggableImage, type FileDragActions } from '@deepseek-ai/dsh-client-ui-primitives'
import { FILE_DRAG_TOKEN_TYPE, type DesktopFileDrag, type FileDragHandle } from '@deepseek-ai/dsh-util-file-drag'
import * as plugin from '../src/client/index.ts'
import { apply as applyHost } from '../src/index.ts'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers() })
const revokeUrl = vi.fn<(url: string) => void>()

function transfer(token = ''): DataTransfer {
  const data = new Map([[FILE_DRAG_TOKEN_TYPE, token]])
  return Object.assign({} as DataTransfer, {
    items: { clear: vi.fn() }, effectAllowed: 'none',
    getData: (type: string) => data.get(type) ?? '',
    setData: (type: string, value: string) => { data.set(type, value) },
  })
}

/** jsdom lacks DragEvent; attach the transfer a browser would supply. */
function drag(target: EventTarget, type: string, dataTransfer: DataTransfer): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
  target.dispatchEvent(event)
  return event
}

function alert(): Element | null {
  return document.querySelector('[role="alert"]')
}

/** Test-owned draggable original; the real gesture binding lives in the primitive. */
const DragSource = Html.component({
  name: 'FileDragTestSource',
  props: componentProps<{ fileDrag: FileDragActions; src: string; name: string; original: File }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => DraggableImage(h, { ...h.props, alt: 'original' }),
})

async function bench(language: 'zh' | 'en' | 'ja' = 'zh') {
  revokeUrl.mockReset()
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:transfer'), revokeObjectURL: revokeUrl }))
  const runtime = await SlotTestRuntime.create()
  const locale = new LocaleRuntime(runtime.ctx)
  onTestFinished(locale.addLanguage({ id: 'ja', label: '日本語', fallback: 'en' }))
  locale.setLocale(language)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  const owner = await runtime.mount(plugin)
  await runtime.declare({ 'shell.overlay': { kind: 'list', scope: 'root' } })
  const view = runtime.renderSlot('shell.overlay', {})
  return { runtime, owner, view, service: runtime.ctx.fileDrag }
}

it('keeps the Host entry empty', () => { applyHost() })

it('retains bytes after source unmount and releases on the detached node dragend', async () => {
  const { service, owner, runtime } = await bench()
  const file = new File(['pdf-original'], '报告.pdf', { type: 'application/pdf' })
  const source = await mountComponent(DragSource as never, {
    fileDrag: service.actions, src: 'blob:original', name: file.name, original: file,
  })
  const node = source.container.querySelector('img')
  if (node === null) throw new Error('test source rendered no image')
  const data = transfer()
  expect(service.read(data)).toBeUndefined()
  node.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
  await settle()
  drag(node, 'dragstart', data)
  await source.dispose()
  const received = service.read(data)!
  expect(received.name).toBe(file.name)
  expect(await received.text()).toBe('pdf-original')
  expect(data.getData('DownloadURL')).toBe('application/pdf:报告.pdf:blob:transfer')
  expect(service.read(transfer('foreign'))).toBeUndefined()
  node.dispatchEvent(new Event('dragend'))
  expect(service.read(data)).toBeUndefined()
  expect(revokeUrl).toHaveBeenCalledWith('blob:transfer')
  await owner.dispose()
  expect(runtime.ctx.get('fileDrag')).toBeUndefined()
  expect(runtime.slots.entries('shell.overlay')).toHaveLength(0)
})

it.each([
  ['zh', '拖放失败，请重试'],
  ['en', 'Drag failed. Try again.'],
  ['ja', 'ドラッグ＆ドロップに失敗しました。もう一度お試しください。'],
] as const)('reports a late native failure after source unmount in %s', async (language, message) => {
  const pending = Promise.withResolvers<boolean>()
  const handle = 'handle' as FileDragHandle
  const desktop: DesktopFileDrag = {
    prepare: vi.fn(async () => handle), cancel: vi.fn(), start: vi.fn(() => pending.promise), release: vi.fn(),
  }
  vi.stubGlobal('dshDesktop', { protocolVersion: 1, fileDrag: desktop })
  const { service } = await bench(language)
  vi.stubGlobal('dshDesktop', { protocolVersion: 2 })
  const file = new File(['image'], 'image.png', { type: 'image/png' })
  const source = await mountComponent(DragSource as never, {
    fileDrag: service.actions, src: 'blob:original', name: file.name, original: file,
  })
  const node = source.container.querySelector('img')
  if (node === null) throw new Error('test source rendered no image')
  node.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }))
  await vi.waitFor(() => { expect(desktop.prepare).toHaveBeenCalledOnce() })
  await settle()
  drag(node, 'dragstart', transfer())
  await source.dispose()
  expect(desktop.release).not.toHaveBeenCalled()
  vi.useFakeTimers()
  pending.resolve(false)
  await pending.promise
  await settle()
  expect(desktop.release).toHaveBeenCalledWith(handle)
  expect(alert()?.textContent).toBe(message)
  await vi.advanceTimersByTimeAsync(4000)
  await settle()
  expect(alert()).toBeNull()
})

it('ignores an unsupported desktop protocol and removes feedback with the plugin', async () => {
  vi.stubGlobal('dshDesktop', { protocolVersion: 2, fileDrag: {} })
  const { service, owner } = await bench()
  service.actions.reportFailure()
  await settle()
  expect(alert()).toBeTruthy()
  await owner.dispose()
  await settle()
  expect(alert()).toBeNull()
})
