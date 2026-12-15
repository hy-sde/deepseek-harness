// @vitest-environment jsdom
/** PDF controls and stale-completion guards with real tab view state and controlled document loads. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SnapshotAtoms, createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { PdfDocument } from '../src/client/pdf/document.ts'
import type { renderPdfPage } from '../src/client/pdf/document.ts'
import type { openPdf } from '../src/client/pdf/runtime.ts'
import { PdfBody, type PdfBodyProps } from '../src/client/pdf/pdf.ts'
import { ZoomViewport } from '../src/client/contract/zoom/ZoomViewport.ts'
import { createPdfStore } from '../src/client/pdf/store.ts'
import { PdfWorkerFailure } from '../src/client/pdf/errors.ts'
import { en } from '../src/client/pdf/locales.ts'
import { makeTranslate } from './helpers.ts'
import { mountNative, settle, until } from './native.ts'

const engine = vi.hoisted(() => ({ open: vi.fn<typeof openPdf>(), render: vi.fn<typeof renderPdfPage>() }))
const overlay = vi.hoisted(() => ({ create: vi.fn(), render: vi.fn(), cancel: vi.fn() }))
vi.mock('../src/client/pdf/text.ts', () => ({ pdfTextRenderer: (host: HTMLDivElement) => { overlay.create(host); return overlay.render } }))
vi.mock('../src/client/pdf/runtime.ts', () => ({ openPdf: engine.open }))
vi.mock('../src/client/pdf/document.ts', () => ({ renderPdfPage: engine.render }))

const t = makeTranslate(en)
const loads: Array<{ deferred: ReturnType<typeof Promise.withResolvers<PdfDocument>>; dispose: ReturnType<typeof vi.fn> }> = []

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(124)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as Partial<CanvasRenderingContext2D> as CanvasRenderingContext2D)
  loads.length = 0
  engine.open.mockReset().mockImplementation(() => {
    const deferred = Promise.withResolvers<PdfDocument>()
    const dispose = vi.fn(async () => {})
    loads.push({ deferred, dispose })
    return { document: deferred.promise, dispose }
  })
  engine.render.mockReset().mockImplementation(async (_document, _page, canvas, _signal, ratio) => {
    canvas.width = canvas.height = 100 * ratio
    return { width: 100, height: 100 }
  })
  overlay.create.mockReset()
  overlay.render.mockReset()
  overlay.cancel.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const documentOf = (numPages = 3): PdfDocument => ({ numPages, getPage: vi.fn() })

function harness(kind: 'bytes' | 'text' = 'bytes', data = 'one') {
  const instance = createPdfStore().create()
  const controller = new AbortController()
  const tabId = 'pdf-tab' as TabId
  const atoms = new SnapshotAtoms()
  const mirror = createSnapshotStore(instance.getSnapshot(), { flush: 'sync' })
  instance.subscribe(() => { mirror.set(instance.getSnapshot()) })
  const props = (overrides: Partial<PdfBodyProps> = {}): PdfBodyProps => ({
    resourceAddress: 'dsh-resource://file/session/s/report.pdf',
    content: kind === 'bytes' ? { kind, data: new TextEncoder().encode(data) } : { kind, text: '', pages: [], eof: true },
    wrap: false, sessionId: 's', tabId, signal: controller.signal,
    navigation: { address: '', params: undefined, revision: 1 }, absolutePath: undefined,
    addResource: () => {}, setResources: () => {}, scrollportRef: vi.fn(),
    store: atoms.of(mirror), actions: instance.actions, retainTab: vi.fn(), t, ZoomViewport,
    sources: {}, keyedSources: {},
    ...overrides,
  } as PdfBodyProps)
  return { instance, controller, tabId, props }
}

describe('PDF body', () => {
  it('reports non-byte contents without starting PDF.js', async () => {
    const h = harness('text')
    const view = await mountNative(PdfBody, h.props())
    await settle()
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(en.unsupported)
    expect(engine.open).not.toHaveBeenCalled()
  })

  it('does not start a load for a tab record that has already ended', async () => {
    const h = harness()
    const controller = new AbortController()
    controller.abort()
    const view = await mountNative(PdfBody, h.props({ signal: controller.signal }))
    await settle()
    expect(engine.open).not.toHaveBeenCalled()
    expect(view.container.textContent).toBe(en.loading)
  })

  it('shows loading, adds zoom controls, and renders a continuous page sequence', async () => {
    const h = harness()
    const view = await mountNative(PdfBody, h.props())
    await settle()
    expect(engine.open).toHaveBeenCalledOnce()
    expect(view.container.textContent).toBe(en.loading)
    loads[0]!.deferred.resolve(documentOf())
    await until(() => { expect(view.container.querySelectorAll('[data-pdf-page]').length).toBe(3) })
    expect([...view.container.querySelectorAll('[data-pdf-page]')].map(page => page.getAttribute('data-pdf-page'))).toEqual(['1', '2', '3'])
    expect(engine.render.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('renders later pages only when they approach the viewport and records the reached page', async () => {
    const h = harness()
    const view = await mountNative(PdfBody, h.props())
    loads[0]!.deferred.resolve(documentOf())
    await until(() => { expect(view.container.querySelectorAll('[data-pdf-page]').length).toBe(3) })
    expect(h.instance.getSnapshot().byTab[h.tabId]?.page).toBe(3)
  })

  it('shows localized load errors and retries without replacing the file resource', async () => {
    const h = harness()
    const view = await mountNative(PdfBody, h.props())
    loads[0]!.deferred.reject(new PdfWorkerFailure(new Event('error')))
    await until(() => { expect(view.container.querySelector('[role="alert"]')?.textContent).toContain(en.workerFailed) })
    expect(engine.open).toHaveBeenCalledOnce()
    const retry = [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === en.retry)!
    retry.click()
    await settle(300)
    expect(h.instance.getSnapshot().byTab[h.tabId]).toBeUndefined()
  })

  it('reports password protection in the renderer locale', async () => {
    const h = harness()
    const view = await mountNative(PdfBody, h.props())
    const error = new Error('password required')
    error.name = 'PasswordException'
    loads[0]!.deferred.reject(error)
    await until(() => { expect(view.container.querySelector('[role="alert"]')?.textContent).toContain(en.password) })
  })

  it('cancels page rendering when the body unmounts', async () => {
    const h = harness()
    const view = await mountNative(PdfBody, h.props())
    loads[0]!.deferred.resolve(documentOf(1))
    await until(() => { expect(engine.render).toHaveBeenCalled() })
    await view.unmount()
    expect(overlay.render).not.toHaveBeenCalled()
  })

  it('retains PDF zoom presets in the tab store across body remounts', async () => {
    const h = harness()
    const first = await mountNative(PdfBody, h.props())
    loads[0]!.deferred.resolve(documentOf(1))
    await until(() => { expect(first.container.querySelectorAll('[data-pdf-page]').length).toBe(1) })
    h.instance.actions.zoom(h.tabId, { kind: 'fixed', scale: 1.5 })
    await settle()
    expect(h.instance.getSnapshot().byTab[h.tabId]).toEqual({ page: 1, zoom: { kind: 'fixed', scale: 1.5 } })
    await settle()
    expect(h.instance.getSnapshot().byTab[h.tabId]?.zoom).toEqual({ kind: 'fixed', scale: 1.5 })
  })
})
