// @vitest-environment jsdom
/** Code renderer registration lifetimes through the production document and Slot registries. */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CODE_HIGHLIGHT_EXTENSIONS } from '@deepseek-ai/dsh-client-ui-primitives'
import { apply } from '../src/client/code/index.ts'
import { CodeBody } from '../src/client/code/CodeBody.ts'
import { DocumentPreviewRegistry } from '../src/client/document/registry.ts'
import { makeTranslate } from './helpers.ts'
import { en } from '../src/client/code/locales.ts'

const ID = '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/code'
const SLOT = 'sidebar.right.tab.document'

function boot() {
  const ctx = new Context()
  const previews = new DocumentPreviewRegistry()
  const entries: { options: { name: string; key?: string; locale?: string }; component: unknown }[] = []
  const dictionaries = new Map<string, unknown>()
  const locale = {
    register: (name: string, value: unknown) => { dictionaries.set(name, value); return () => { dictionaries.delete(name) } },
    bind: () => makeTranslate(en),
  }
  const slots = {
    inject: (_name: string, callback: () => () => void) => callback(),
    register: (options: { name: string; key?: string; locale?: string }, component: unknown) => {
      entries.push({ options, component })
      return () => { entries.splice(entries.findIndex(entry => entry.options === options), 1) }
    },
  }
  ctx.provide('documentPreviews' as never, previews as never)
  ctx.provide('locale' as never, locale as never)
  ctx.provide('slots' as never, slots as never)
  return { ctx, previews, entries, dictionaries }
}

describe('code renderer registration', () => {
  it('publishes builtin metadata and registers the keyed body through the document slot', async () => {
    const h = boot()
    const fiber = h.ctx.plugin({ inject: ['slots', 'locale', 'documentPreviews'], apply })
    await fiber.await()
    expect(h.previews.getSnapshot()).toHaveLength(1)
    expect(h.previews.getSnapshot()[0]).toMatchObject({ id: ID, extensions: CODE_HIGHLIGHT_EXTENSIONS, priority: 'builtin', loading: 'text-pages', wrap: true })
    expect(h.entries).toHaveLength(1)
    expect(h.entries[0]).toMatchObject({ options: { name: SLOT, key: ID, locale: 'sidebarCodePreview' }, component: CodeBody })
    expect(h.previews.candidates('notes.unknown')).toEqual([])
    await fiber.dispose()
    expect(h.previews.getSnapshot()).toEqual([])
    expect(h.entries).toEqual([])
    expect(h.dictionaries.size).toBe(0)
  })

  it('admits ini and other text configuration suffixes to the code renderer', async () => {
    const h = boot()
    const fiber = h.ctx.plugin({ inject: ['slots', 'locale', 'documentPreviews'], apply })
    await fiber.await()
    for (const path of ['config.ini', 'C:\\work\\settings.INI', 'pyproject.toml']) {
      expect(h.previews.candidates(path).map(item => item.id), path).toEqual([ID])
    }
    expect(h.previews.candidates('notes.unknown')).toEqual([])
    await fiber.dispose()
  })

  it('resolves localized names at read time', async () => {
    const h = boot()
    const fiber = h.ctx.plugin({ inject: ['slots', 'locale', 'documentPreviews'], apply })
    await fiber.await()
    expect(h.previews.getSnapshot()[0]?.title()).toBe('Code')
    expect(h.dictionaries.get('sidebarCodePreview')).toMatchObject({ en: { title: 'Code' }, zh: { title: '代码' } })
    await fiber.dispose()
  })

  it('keeps prior HTML and Markdown builtins ahead of their optional source renderer', async () => {
    const h = boot()
    for (const extension of ['html', 'md']) {
      h.ctx.effect(() => h.previews.register({
        id: `dedicated-${extension}`, extensions: [extension], priority: 'builtin',
        title: () => extension, loading: extension === 'html' ? 'bytes-complete' : 'text-pages',
      }))
    }
    const fiber = h.ctx.plugin({ inject: ['slots', 'locale', 'documentPreviews'], apply })
    await fiber.await()
    expect(h.previews.candidates('page.html').map(item => item.id)).toEqual(['dedicated-html', ID])
    expect(h.previews.candidates('README.md').map(item => item.id)).toEqual(['dedicated-md', ID])
    await fiber.dispose()
  })
})
