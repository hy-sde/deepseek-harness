/** The preview stores running under the Effect engine (M2 store port). */
import { describe, expect, it } from 'vitest'
import type { OfficeKitGeneration } from '@deepseek-ai/dsh-office-kit/types'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { createOfficeStore } from '../src/client/office/store.ts'
import type { OfficeFileBytes } from '../src/client/office/cache.ts'
import type { WorkspaceFileText } from '@deepseek-ai/dsh-api-workspace-files/types'
import { createPdfStore } from '../src/client/pdf/store.ts'
import { createTextStore, fresh } from '../src/client/store.ts'
import { createZoomStore } from '../src/client/contract/zoom/store.ts'
import { FIT_WIDTH } from '../src/client/contract/zoom/types.ts'

const TAB = 'tab-1' as TabId
const ABSOLUTE_PATH = '/host/notes.md'
const page = (text: string, lines: number, eof: boolean, offset = 1, version = 'v1'): WorkspaceFileText =>
  ({ absolutePath: ABSOLUTE_PATH, version, offset, text, lines, eof })
const BYTES = { absolutePath: ABSOLUTE_PATH, version: 'v1', offset: 0, eof: true, bytes: 6, data: new Uint8Array([37, 213, 80, 216, 49, 30]), missingFonts: [], generation: 'renderer' as OfficeKitGeneration } as OfficeFileBytes

describe('documentpreview stores on the Effect engine', () => {
  it('exposes headless component faces on every store', () => {
    expect(createTextStore().create().effect).toBeDefined()
    expect(createOfficeStore().create().effect).toBeDefined()
    expect(createPdfStore().create().effect).toBeDefined()
    expect(createZoomStore().create().effect).toBeDefined()
  })

  it('keeps tab buckets isolated and forgets exactly the closed tab', () => {
    const text = createTextStore().create()
    text.actions.page(TAB, page('one', 1, false))
    const other = 'tab-2' as TabId
    text.actions.page(other, page('two', 1, true))
    text.actions.forget(TAB)
    expect(text.getSnapshot().byTab[TAB]).toBeUndefined()
    expect(text.getSnapshot().byTab[other]!.pages[1]).toEqual({ text: 'two', lines: 1 })
  })

  it('invalidates pages when the file version changes', () => {
    const text = createTextStore().create()
    text.actions.page(TAB, page('old', 1, false))
    text.actions.page(TAB, page('new', 2, false, 1, 'v2'))
    expect(text.getSnapshot().byTab[TAB]!.version).toBe('v2')
    expect(Object.keys(text.getSnapshot().byTab[TAB]!.pages)).toEqual(['1'])
  })

  it('records failures without dropping held pages', () => {
    const text = createTextStore().create()
    text.actions.page(TAB, page('kept', 1, false))
    const failure = { code: 'gateway/internal', message: 'read failed' } as never
    text.actions.failed(TAB, failure)
    const state = text.getSnapshot().byTab[TAB]!
    expect(state.pages[1]).toEqual({ text: 'kept', lines: 1 })
    expect(state.loading).toBe(false)
    expect(state.failure).toBe(failure)
  })

  it('retains office bytes across forget of other tabs and drops them on forget', () => {
    const office = createOfficeStore().create()
    office.actions.complete(TAB, 1, BYTES)
    const gone = 'tab-gone' as TabId
    office.actions.loading(gone, 2)
    office.actions.forget(gone)
    expect(office.getSnapshot().byTab[TAB]).toEqual({ revision: 1, file: BYTES })
    expect(office.getSnapshot().byTab[gone]).toBeUndefined()
    office.actions.forget(TAB)
    expect(office.getSnapshot().byTab[TAB]).toBeUndefined()
  })

  it('keeps the last page when pdf zoom changes and vice versa', () => {
    const pdf = createPdfStore().create()
    pdf.actions.page(TAB, 3)
    pdf.actions.zoom(TAB, FIT_WIDTH)
    expect(pdf.getSnapshot().byTab[TAB]).toEqual({ page: 3, zoom: FIT_WIDTH })
    pdf.actions.page(TAB, 5)
    expect(pdf.getSnapshot().byTab[TAB]!.page).toBe(5)
    expect(pdf.getSnapshot().byTab[TAB]!.zoom).toBe(FIT_WIDTH)
  })

  it('keeps zoom per tab and defaults fresh tabs to fit-width', () => {
    const zoom = createZoomStore().create()
    expect(createZoomStore().create().getSnapshot().byTab[TAB]).toBeUndefined()
    zoom.actions.zoom(TAB, { kind: 'fixed', scale: 1.5 })
    expect(zoom.getSnapshot().byTab[TAB]).toEqual({ kind: 'fixed', scale: 1.5 })
  })

  it('publishes nothing when an action changes nothing', () => {
    const text = createTextStore().create()
    let count = 0
    text.subscribe(() => { count += 1 })
    text.actions.rendererFailed(TAB, 0)
    expect(count).toBe(0)
    expect(text.getSnapshot().byTab[TAB]).toBeUndefined()
  })

  it('keeps view state across a reset while dropping every page', () => {
    const text = createTextStore().create()
    text.actions.page(TAB, page('x', 1, false))
    text.actions.scrolled(TAB, 120)
    text.actions.reset(TAB)
    expect(text.getSnapshot().byTab[TAB]).toEqual({ ...fresh(), loadRevision: 1, scrollTop: 120 })
  })
})
