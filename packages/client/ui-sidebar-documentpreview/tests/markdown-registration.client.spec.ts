// @vitest-environment jsdom
/** Markdown metadata, keyed registration, localization, and unload. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { DocumentPreviewRegistry } from '../src/client/document/registry.ts'
import { apply, MARKDOWN_BODY_ID, markdownDefinition } from '../src/client/markdown/index.ts'
import { MarkdownBody } from '../src/client/markdown/MarkdownBody.ts'
import { en, zh } from '../src/client/markdown/locales.ts'
import { makeTranslate } from './helpers.ts'

describe('Markdown implementation registration', () => {
  it('declares builtin paged Markdown for both suffixes without consuming source wrap', () => {
    let title = 'Markdown'
    const definition = markdownDefinition(() => title)
    expect(definition).toMatchObject({
      id: MARKDOWN_BODY_ID, extensions: ['md', 'markdown'], priority: 'builtin', loading: 'text-pages', wrap: false,
    })
    expect(definition.title()).toBe('Markdown')
    title = 'Localized Markdown'
    expect(definition.title()).toBe(title)
    const registry = new DocumentPreviewRegistry()
    const unregister = registry.register(definition)
    for (const path of ['notes.md', 'NOTES.MD', 'notes.markdown']) expect(registry.candidates(path)).toEqual([definition])
    expect(registry.candidates('notes.txt')).toEqual([])
    unregister()
    expect(registry.getSnapshot()).toEqual([])
  })

  it('registers its body and dictionary, then releases every contribution on unload', async () => {
    const ctx = new Context()
    const previews = new DocumentPreviewRegistry()
    const dictionaries = new Map<string, unknown>()
    const entries: { options: { name: string; key?: string; locale?: string }; component: unknown }[] = []
    ctx.provide('documentPreviews' as never, previews as never)
    ctx.provide('locale' as never, {
      register: (name: string, value: unknown) => { dictionaries.set(name, value); return () => { dictionaries.delete(name) } },
      bind: () => makeTranslate(en),
    } as never)
    ctx.provide('slots' as never, {
      inject: (_name: string, callback: () => () => void) => callback(),
      register: (options: { name: string; key?: string; locale?: string }, component: unknown) => {
        entries.push({ options, component })
        return () => { entries.splice(entries.findIndex(entry => entry.options === options), 1) }
      },
    } as never)
    const fiber = ctx.plugin({ inject: ['slots', 'locale', 'documentPreviews'], apply })
    await fiber.await()
    expect(previews.getSnapshot().map(definition => definition.id)).toEqual([MARKDOWN_BODY_ID])
    expect(previews.getSnapshot()[0]?.title()).toBe(en['viewer.label'])
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ options: { name: 'sidebar.right.tab.document', key: MARKDOWN_BODY_ID, locale: 'documentMarkdown' }, component: MarkdownBody })
    expect(dictionaries.get('documentMarkdown')).toMatchObject({ en, zh })
    await fiber.dispose()
    expect(previews.getSnapshot()).toEqual([])
    expect(entries).toEqual([])
    expect(dictionaries.size).toBe(0)
  })
})
