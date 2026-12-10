// @vitest-environment jsdom
/** Document implementation selection, loading modes, and empty states over the native body. */
import { describe, expect, it, vi } from 'vitest'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { TextPreview } from '../src/client/document/TextPreview.ts'
import { TextBody } from '../src/client/text/TextBody.ts'
import type { DocumentPreviewProps, DocumentContent } from '../src/client/contract/document.ts'
import type { TextPreviewProps } from '../src/client/document/TextPreview.ts'
import type { DocumentPreviewDefinition } from '../src/client/contract/document.ts'
import { PLAIN_BODY_ID, textBodyDefinition } from '../src/client/text/index.ts'
import { pdfBodyDefinition } from '../src/client/pdf/index.ts'
import { imageBodyDefinition } from '../src/client/image/index.ts'
import { htmlBodyDefinition } from '../src/client/html/index.ts'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import { harness, page, settle, slotStub } from './fixtures.client.ts'
import { mountNative, until } from './native.ts'

const plain = textBodyDefinition(() => 'Plain text')
const binary: DocumentPreviewDefinition = {
  id: 'complete-document', extensions: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'],
  binaryExtensions: ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'],
  title: () => 'Complete document', loading: 'bytes-complete',
}
const documentSlot = (h: Html.H<never>, owner: unknown): View.Content<never> => TextBody(h, { props: owner as DocumentPreviewProps })

function preview(h: ReturnType<typeof harness>, overrides: Parameters<typeof h.props>[0] & { renderSlot?: TextPreviewProps['renderSlot'] } = {}) {
  const props = h.props(overrides)
  return mountNative(TextPreview, { ...props, renderSlot: overrides.renderSlot ?? slotStub((hh, key, owner) => key === 'sidebar.right.tab.document' ? documentSlot(hh, owner) : null) })
}

describe('document toolbar', () => {
  it.each([
    ['report.doc', false], ['sheet.xls', false], ['slides.ppt', false],
    ['report.docx', false], ['sheet.xlsx', false], ['slides.pptx', false],
    ['report.pdf', false], ['image.png', false],
  ])('offers plain text for %s only when supported', async (path, supportsText) => {
    const h = harness()
    h.bytes.mockResolvedValue({ ok: true, value: { absolutePath: path, version: 'v1', offset: 0, data: new TextEncoder().encode('all'), bytes: 3, eof: true } })
    if (!supportsText) h.instance.actions.selected('tab-1' as never, PLAIN_BODY_ID)
    const root = await preview(h, {
      definitions: [plain, pdfBodyDefinition(() => 'PDF'), imageBodyDefinition(() => 'Image'), htmlBodyDefinition(() => 'HTML'), binary],
      contentId: `dsh-resource://file/session/s-1/${path}`,
    })
    await settle(60)
    expect(root.container.querySelector('[data-document-viewer-menu]') !== null).toBe(supportsText)
    expect(h.read).not.toHaveBeenCalled()
    expect(h.bytes).toHaveBeenCalledTimes(1)
    expect(root.container.querySelector('[data-textpreview-tool="wrap"]')).toBeNull()
  })

  it('shows no implementation picker when plain text is the only viewer', async () => {
    const h = harness({ 1: page(1, ['held'], true) })
    const root = await preview(h)
    await until(() => { expect(root.container.textContent).toContain('held') })
    expect(root.container.querySelector('[data-document-viewer-menu]')).toBeNull()
  })

  it('shows document preparation before the first page and retains a selected renderer through pagination', async () => {
    const h = harness()
    const first = Promise.withResolvers<ReturnType<typeof page>>()
    h.read.mockReturnValueOnce(first.promise)
    const code: DocumentPreviewDefinition = { id: 'code', extensions: ['md'], title: () => 'Code', loading: 'text-pages', wrap: true }
    const root = await preview(h, { definitions: [plain, code] })
    await settle()
    expect(root.container.querySelector('[data-document-loading]')).not.toBeNull()
    first.resolve(page(1, ['first'], true))
    await until(() => { expect(root.container.textContent).toContain('first') })

  })

  it('shows the shared loading indicator until a complete read settles', async () => {
    const h = harness()
    const pending = Promise.withResolvers<ReturnType<typeof import('./fixtures.client.ts').byteResult>>()
    h.bytes.mockReturnValueOnce(pending.promise)
    const root = await preview(h, { definitions: [plain, { ...binary, extensions: ['md'] }] })
    await settle()
    expect(root.container.querySelector('[data-document-loading]')).not.toBeNull()
    pending.resolve({ ok: true, value: { absolutePath: '/host/x.md', version: 'v1', offset: 0, data: new Uint8Array(), bytes: 0, eof: true } })
    await until(() => { expect(root.container.querySelector('[data-document-loading]')).toBeNull() })
  })

  it('mounts a renderer-owned body before content is available', async () => {
    const h = harness()
    const custom: DocumentPreviewDefinition = { id: 'custom', extensions: ['md'], title: () => 'Custom', loading: 'renderer' }
    const renderer = vi.fn((_h, _owner) => null)
    const root = await preview(h, {
      definitions: [custom],
      renderSlot: slotStub((hh, key, owner) => {
        if (key !== 'sidebar.right.tab.document') return null
        renderer(hh, owner)
        return hh.p.children(`${(owner as { content: DocumentContent }).content.kind} body`)
      }),
    })
    await until(() => { expect(root.container.textContent).toContain('renderer body') })
    expect(renderer).toHaveBeenCalled()
    expect(h.read).not.toHaveBeenCalled()
    expect(h.bytes).not.toHaveBeenCalled()
  })

  it('withholds reads while no file provider is available', async () => {
    const h = harness({ 1: page(1, ['never'], true) })
    const props = h.props()
    const root = await mountNative(TextPreview, {
      ...props,
      keyedSources: { ...props.keyedSources, resource: () => new SnapshotAtoms().of({ getSnapshot: () => ({ status: 'none', value: undefined, failure: undefined }), subscribe: () => () => {} }) } as never,
    })
    await settle()
    expect(root.container.textContent).toContain('resourceUnavailable')
    expect(h.read).not.toHaveBeenCalled()
  })

  it('shows the unsupported empty state for a known binary suffix with no renderer', async () => {
    const h = harness()
    const root = await preview(h, { definitions: [], contentId: 'dsh-resource://file/session/s-1/report.docx' })
    await until(() => { expect(root.container.querySelector('[data-textpreview-unsupported]')).not.toBeNull() })
    expect(root.container.querySelector('[data-document-viewer-menu]')).toBeNull()
    expect(h.read).not.toHaveBeenCalled()
  })
})
