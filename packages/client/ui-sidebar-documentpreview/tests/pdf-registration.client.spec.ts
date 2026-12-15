// @vitest-environment jsdom
/** PDF metadata, keyed slot, dictionary, and tab-view lifetime registration. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import { DocumentPreviewRegistry } from '../src/client/document/registry.ts'
import { createPdfStore } from '../src/client/pdf/store.ts'
import type { PdfBodyInjected } from '../src/client/pdf/pdf.ts'
import { apply, PDF_BODY_ID } from '../src/client/pdf/index.ts'
import { LazyPdfBody } from '../src/client/pdf/LazyPdfBody.ts'
import { en, ja, zh, es, fr, de, ru, pt } from '../src/client/pdf/locales.ts'
import { makeTranslate } from './helpers.ts'

function boot() {
  const ctx = new Context()
  const previews = new DocumentPreviewRegistry()
  const dictionaries = new Map<string, unknown>()
  const entries: Array<{
    options: {
      name: string
      key: string
      locale: string
      store: ReturnType<typeof createPdfStore>
      inject: (sessionId: SessionId, actions: ReturnType<ReturnType<typeof createPdfStore>['create']>['actions']) => PdfBodyInjected
    }
    component: unknown
    inject: (sessionId: SessionId, actions: ReturnType<ReturnType<typeof createPdfStore>['create']>['actions']) => PdfBodyInjected
  }> = []
  ctx.provide('documentPreviews' as never, previews as never)
  ctx.provide('locale' as never, {
    register: (name: string, value: unknown) => { dictionaries.set(name, value); return () => { dictionaries.delete(name) } },
    bind: () => makeTranslate(en),
  } as never)
  ctx.provide('slots' as never, {
    inject: (_name: string, callback: () => () => void) => callback(),
    register: (options: typeof entries[number]['options'], component: unknown) => {
      const entry = { options, component, inject: options.inject }
      entries.push(entry)
      return () => { entries.splice(entries.findIndex(candidate => candidate.options === options), 1) }
    },
  } as never)
  // Capture the inject factory separately: the registration passes it in options.
  return { ctx, previews, dictionaries, entries }
}

describe('PDF registration', () => {
  it('registers a builtin complete-bytes body and removes all contributions and retained view state on dispose', async () => {
    const h = boot()
    const fiber = h.ctx.plugin({ apply })
    await fiber.await()
    expect(h.previews.candidates('REPORT.PDF')).toMatchObject([
      { id: PDF_BODY_ID, extensions: ['pdf'], priority: 'builtin', loading: 'bytes-complete', wrap: false },
    ])
    expect(h.previews.candidates('report.pdf')[0]!.title()).toBe('PDF')
    expect(h.dictionaries.get('sidebarPdf')).toEqual({ zh, en, ja, es, fr, de, ru, pt })
    expect(h.entries[0]).toMatchObject({ options: { name: 'sidebar.right.tab.document', key: PDF_BODY_ID, locale: 'sidebarPdf' }, component: LazyPdfBody })
    const instance = h.entries[0]!.options.store.create()
    const face = h.entries[0]!.inject('s1' as SessionId, instance.actions)
    const controller = new AbortController()
    face.retainTab('one' as TabId, controller.signal)
    face.retainTab('one' as TabId, controller.signal)
    instance.actions.page('one' as TabId, 2)
    instance.actions.zoom('one' as TabId, { kind: 'fixed', scale: 1.5 })
    expect(instance.getSnapshot().byTab['one' as TabId]).toEqual({ page: 2, zoom: { kind: 'fixed', scale: 1.5 } })
    const kept = new AbortController()
    face.retainTab('kept' as TabId, kept.signal)
    instance.actions.page('kept' as TabId, 3)
    controller.abort()
    expect(instance.getSnapshot().byTab).toEqual({ kept: { page: 3 } })
    await fiber.dispose()
    expect(instance.getSnapshot().byTab).toEqual({})
    expect(h.previews.getSnapshot()).toEqual([])
    expect(h.entries).toEqual([])
    expect(h.dictionaries.size).toBe(0)
  })
})
