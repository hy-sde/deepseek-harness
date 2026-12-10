// @vitest-environment jsdom
/** Document implementation dispatch through the native document slot. */
import { describe, expect, it } from 'vitest'
import { SnapshotAtoms } from '@deepseek-ai/dsh-client-store'
import type { DocumentPreviewDefinition } from '../src/client/contract/document.ts'
import { TextPreview } from '../src/client/document/TextPreview.ts'

import { PLAIN_BODY_ID, textBodyDefinition } from '../src/client/text/index.ts'
import { codeBodyDefinition } from './helpers.ts'
import { harness, page, settle, slotStub } from './fixtures.client.ts'
import { mountNative, until } from './native.ts'

function preview(h: ReturnType<typeof harness>, definitions: readonly DocumentPreviewDefinition[], path = 'notes.md', options: Partial<Parameters<typeof h.props>[0]> = {}) {
  const props = h.props({ ...options, definitions, contentId: `dsh-resource://file/session/s-1/${path}` })
  return mountNative(TextPreview, {
    ...props,
    renderSlot: slotStub((hh, key, owner, opts) => key === 'sidebar.right.tab.document'
      ? hh.div.attr('data-renderer', opts?.entryKey ?? '').children((owner as { content: { kind: string } }).content.kind)
      : null),
  })
}

describe('document seat', () => {
  it('dispatches the matched keyed renderer and remembers a manual selection per tab', async () => {
    const h = harness({ 1: page(1, ['first'], true) })
    const code = codeBodyDefinition()
    const view = await preview(h, [textBodyDefinition(() => 'Plain text'), code])
    await until(() => { expect(view.container.querySelector('[data-renderer]')?.getAttribute('data-renderer')).toBe(code.id) })
    h.instance.actions.selected('tab-1' as never, PLAIN_BODY_ID)
    await until(() => { expect(view.container.querySelector('[data-renderer]')?.getAttribute('data-renderer')).toBe(PLAIN_BODY_ID) })
    expect(h.instance.getSnapshot().byTab['tab-1' as never]?.rendererId).toBe(PLAIN_BODY_ID)
  })

  it('falls back to plain text for an unknown suffix and withholds it for a binary suffix', async () => {
    const h = harness({ 1: page(1, ['x'], true) })
    const plain = textBodyDefinition(() => 'Plain text')
    const unknown = await preview(h, [plain], 'file.unknown')
    await until(() => { expect(unknown.container.querySelector('[data-renderer]')).not.toBeNull() })
    const binary = await preview(h, [plain], 'report.docx')
    await until(() => { expect(binary.container.querySelector('[data-textpreview-unsupported]')).not.toBeNull() })
    expect(binary.container.querySelector('[data-renderer]')).toBeNull()
  })

  it('reads complete bytes for a bytes-complete implementation', async () => {
    const h = harness()
    h.bytes.mockResolvedValue({ ok: true, value: { absolutePath: '/host/notes', version: 'v1', offset: 0, eof: true, bytes: 2, data: new TextEncoder().encode('ok') } })
    const complete: DocumentPreviewDefinition = { id: 'complete', extensions: ['md'], title: () => 'Complete', loading: 'bytes-complete' }
    const view = await preview(h, [complete])
    await until(() => { expect(view.container.querySelector('[data-renderer]')?.textContent).toBe('bytes') })
    expect(h.read).not.toHaveBeenCalled()
    expect(h.bytes).toHaveBeenCalledOnce()
  })

  it('withholds reads while the file provider reports no resource', async () => {
    const h = harness({ 1: page(1, ['never'], true) })
    const props = h.props()
    const view = await mountNative(TextPreview, {
      ...props,
      sources: { ...props.sources },
      keyedSources: {
        resource: () => {
          const source = { getSnapshot: () => ({ status: 'none', value: undefined, failure: undefined }), subscribe: () => () => {} }
          return new SnapshotAtoms().of(source)
        },
      } as never,
    })
    await settle()
    expect(h.read).not.toHaveBeenCalled()
    expect(view.container.textContent).toContain('resourceUnavailable')
  })

  it('keeps every registration removable from the document registry', () => {
    const definitions = [textBodyDefinition(() => 'Plain text'), codeBodyDefinition()]
    for (const definition of definitions) expect(definition.id).toContain('sidebar-documentpreview')
  })
})
