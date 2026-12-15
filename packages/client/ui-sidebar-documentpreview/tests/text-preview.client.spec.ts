// @vitest-environment jsdom
/** Text preview loading, paging, failures, refresh, and toolbar state over the native body. */
import { expect, it } from 'vitest'
import { TextPreview, documentCandidates } from '../src/client/document/TextPreview.ts'
import { TextBody } from '../src/client/text/TextBody.ts'
import type { DocumentPreviewProps } from '../src/client/contract/document.ts'
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { textBodyDefinition, PLAIN_BODY_ID } from '../src/client/text/index.ts'
import type { DocumentPreviewDefinition } from '../src/client/contract/document.ts'
import { mountNative, settle, until } from './native.ts'
import { createContextMenuPart } from '../../ui-context-menu/src/client/trigger.ts'
import { ABSOLUTE_PATH, failure, harness, page, slotStub } from './fixtures.client.ts'

const textDefinition = textBodyDefinition(() => 'Plain text')
const bodySlot = (h: Html.H<never>, owner: unknown): View.Content<never> => TextBody(h, { props: owner as DocumentPreviewProps })

const elements = (root: HTMLElement, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)]

it('shows the requested path until Host metadata supplies its absolute path', async () => {
  const h = harness()
  const root = await mountNative(TextPreview, h.props())
  await until(() => { expect(root.container.querySelector('[data-textpreview-path]')).not.toBeNull() })
  expect(root.container.querySelector('[data-textpreview-path]')?.textContent).toContain('notes.md')
  expect(root.container.querySelector('[data-textpreview-path]')?.getAttribute('title')).toBe(ABSOLUTE_PATH)
})

it('reads the first page on first mount and draws its lines, offering the next', async () => {
  const h = harness({ 1: page(1, ['first', 'second'], false), 3: page(3, ['third'], true) })
  const root = await mountNative(TextPreview, h.props())
  await until(() => { expect(elements(root.container, '[data-textpreview-line]')).toHaveLength(2) })
  expect(root.container.textContent).toContain('first')
  root.container.querySelector<HTMLButtonElement>('[data-textpreview-more]')!.click()
  await until(() => { expect(elements(root.container, '[data-textpreview-line]')).toHaveLength(3) })
  expect(h.read.mock.calls.map(call => call[2])).toEqual([1, 3])
})

it('reads nothing on a remount while the store holds the pages', async () => {
  const h = harness({ 1: page(1, ['held'], true) })
  const first = await mountNative(TextPreview, h.props())
  await until(() => { expect(first.container.textContent).toContain('held') })
  await first.unmount()
  const second = await mountNative(TextPreview, h.props())
  await until(() => { expect(second.container.textContent).toContain('held') })
  expect(h.read).toHaveBeenCalledOnce()
})

it('says why a page failed and retries the same page', async () => {
  const h = harness({ 1: failure('gateway/unavailable') })
  const root = await mountNative(TextPreview, h.props())
  await until(() => { expect(root.container.querySelector('[data-textpreview-failed]')).not.toBeNull() })
  expect(root.container.querySelector('[data-textpreview-failed]')?.getAttribute('data-textpreview-failed')).toBeDefined()
  h.script(1, page(1, ['recovered'], true))
  root.container.querySelector<HTMLButtonElement>('[data-textpreview-retry]')!.click()
  await until(() => { expect(root.container.textContent).toContain('recovered') })
})

it('hands a readable binary with no renderer to the unpreviewable seat without reading', async () => {
  const h = harness()
  const definitions: DocumentPreviewDefinition[] = []
  const root = await mountNative(TextPreview, h.props({ definitions, contentId: 'dsh-resource://file/session/s-1/report.docx' }))
  await until(() => { expect(root.container.querySelector('[data-textpreview-unsupported]')).not.toBeNull() })
  expect(root.container.querySelector('[data-slot="sidebar.right.tab.document.unpreviewable"]')).not.toBeNull()
  expect(h.read).not.toHaveBeenCalled()
})

it('announces a change while automatic refresh is paused and reloads on request', async () => {
  const h = harness({ 1: page(1, ['v1'], true) })
  const root = await mountNative(TextPreview, h.props())
  await until(() => { expect(root.container.textContent).toContain('v1') })
  h.instance.actions.toggledAutoRefresh('tab-1' as never)
  await settle()
  h.setVersion('v2')
  h.script(1, page(1, ['v2'], true))
  await until(() => { expect(root.container.querySelector('[data-textpreview-changed]')).not.toBeNull() })
  root.container.querySelector<HTMLButtonElement>('[data-textpreview-reload-now]')!.click()
  await until(() => { expect(root.container.textContent).toContain('v2') })
  expect(root.container.querySelector('[data-textpreview-changed]')).toBeNull()
})

it('draws a page holding one empty line as one line', async () => {
  const h = harness({ 1: page(1, [''], true) })
  const root = await mountNative(TextPreview, h.props())
  await until(() => { expect(elements(root.container, '[data-textpreview-line]')).toHaveLength(1) })
})

it('toggles wrap off from the header and reloads only this tab', async () => {
  const h = harness({ 1: page(1, ['wrapped'], true) })
  const root = await mountNative(TextPreview, h.props())
  await until(() => { expect(root.container.querySelector('[data-textpreview-tool="wrap"]')).not.toBeNull() })
  const wrap = root.container.querySelector<HTMLButtonElement>('[data-textpreview-tool="wrap"]')!
  expect(wrap.getAttribute('aria-pressed')).toBe('true')
  wrap.click()
  await until(() => { expect(wrap.getAttribute('aria-pressed')).toBe('false') })
  const reads = h.read.mock.calls.length
  h.script(1, page(1, ['reloaded'], true))
  root.container.querySelector<HTMLButtonElement>('[data-textpreview-tool="reload"]')!.click()
  await until(() => { expect(h.read.mock.calls.length).toBe(reads + 1) })
})

it('opens a path menu with the preview pane and requested line', async () => {
  const h = harness({ 1: page(1, ['one'], true) })
  const opened: unknown[] = []
  const props = h.props({ navigation: { revision: 1, params: { line: 1 } } })
  const root = await mountNative(TextPreview, { ...props,
    contextMenuPart: (target: unknown) => (builder: unknown) => { opened.push(target); return builder } })
  await until(() => { expect(root.container.querySelector('[data-textpreview-path]')).not.toBeNull() })
  expect(opened.at(-1)).toEqual({ kind: 'file', value: { sessionId: 's-1', path: ABSOLUTE_PATH, paneId: 'pane-1', line: 1 } })
})

it('renders the preview with the shipped context-menu gesture on its path', async () => {
  const h = harness({ 1: page(1, ['gesture'], true) })
  const opened: { target: unknown; point: { x: number; y: number } }[] = []
  const root = await mountNative(TextPreview, { ...h.props(),
    contextMenuPart: createContextMenuPart((target, point) => { opened.push({ target, point }) }, () => true) })
  await until(() => { expect(root.container.querySelector('[data-textpreview-state="text"]')).not.toBeNull() })
  root.container.querySelector('[data-textpreview-path]')!
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 20 }))
  expect(opened).toEqual([{
    target: { kind: 'file', value: { sessionId: 's-1', path: ABSOLUTE_PATH, paneId: 'pane-1' } },
    point: { x: 10, y: 20 },
  }])
})

it('keeps the navigator Factory positions and handoff stable from loading to text', async () => {
  const h = harness({ 1: page(1, ['body'], true) })
  const root = await mountNative(TextPreview, { ...h.props(), renderSlot: slotStub((hh, key, owner, _options) => {
    if (key === 'sidebar.right.tab.document.actions') {
      return hh.div.attr('data-handoff', (owner as { absolutePath: string }).absolutePath)
    }
    if (key === 'sidebar.right.tab.document') return bodySlot(hh, owner)
    return null
  }) })
  await until(() => { expect(root.container.textContent).toContain('body') })
  const factories = root.container.querySelectorAll('[data-navigator-factory]')
  expect(factories).toHaveLength(2)
  expect(root.container.querySelector('[data-handoff]')?.getAttribute('data-handoff')).toBe(ABSOLUTE_PATH)
})

it('offers the plain-text fallback only when a second implementation applies', () => {
  const code: DocumentPreviewDefinition = { id: 'code', extensions: ['md'], title: () => 'Code', loading: 'text-pages', wrap: true }
  expect(documentCandidates([textDefinition, code], 'work/notes.md', false).map(definition => definition.id)).toEqual([code.id, PLAIN_BODY_ID])
  expect(documentCandidates([textDefinition], 'work/notes.md', false).map(definition => definition.id)).toEqual([PLAIN_BODY_ID])
  expect(documentCandidates([textDefinition], 'work/notes.md', true)).toEqual([])
})
