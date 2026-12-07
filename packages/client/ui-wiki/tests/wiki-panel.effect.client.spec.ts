// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { Effect, Exit } from 'effect'
import { Scope } from 'effect'
import { BrowserHost } from '@effect/ui/html'

import { WikiPanelEffect } from '../src/client/WikiPanel.component.ts'
import type { WikiPanelEffectState, WikiPanelEffectActions } from '../src/client/WikiPanel.component.ts'
import { WikiPanelIconEffect } from '../src/client/WikiPanelIcon.component.ts'
import type { WikiKey } from '../src/client/locales.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import cssPage from '../src/client/WikiPanel.module.css'
import cssBlock from '../src/client/BlockTree.module.css'
import cssIcon from '../src/client/WikiPanelIcon.module.css'

const LABELS: Partial<Record<WikiKey, string>> = {
  'drawer.title': 'Wiki',
  'drawer.loading': 'Loading pages…',
  'drawer.dismiss': 'Dismiss',
  'drawer.backToPages': 'All pages',
  'drawer.deletePageTitle': 'Delete page',
  'drawer.referencedFrom': 'Referenced from',
  'drawer.placeholder': 'Add to {name}',
  'drawer.searchPlaceholder': 'Search pages',
  'drawer.search': 'Search',
  'drawer.results': 'Results',
  'drawer.pages': 'Pages',
  'drawer.newPagePlaceholder': 'New page title',
  'block.addChild': 'Add child block',
  'block.editText': 'Edit text',
  'block.deleteBlock': 'Delete block',
  'block.saveShortcut': 'Save (⌘⏎)',
  'block.save': 'Save',
  'block.cancelShortcut': 'Cancel (Esc)',
  'block.cancel': 'Cancel',
  'block.placeholder': 'Add child under #{id}',
}

const t = ((key: WikiKey, params?: Record<string, string | number>) => {
  const label = LABELS[key] ?? (key)
  return params === undefined
    ? label
    : label.replace(/\{(\w+)\}/g, (hit, name: string) =>
      String(params[name] ?? hit))
}) as unknown as TranslateNS<'wiki'>

const state: WikiPanelEffectState = {
  pages: [
    { id: 1, title: 'Roadmap', updatedAt: Date.UTC(2026, 0, 2) },
    { id: 2, title: null, updatedAt: null },
  ],
  searchQuery: '',
  searchResults: [],
  current: null,
  currentName: null,
  loading: false,
  error: null,
  busy: false,
}

const calls: string[] = []
const record = (entry: string): Promise<void> => {
  calls.push(entry)
  return Promise.resolve()
}
const actions: WikiPanelEffectActions = {
  ensurePages: () => record('ensurePages'),
  openPage: name => record(`open:${name}`),
  backToPages: () => record('back'),
  setSearchQuery: query => record(`search:${query}`),
  runSearch: () => record('runSearch'),
  createPage: title => record(`create:${title}`),
  saveBlockContent: (id, content) => record(`save:${id}:${content}`),
  addBlock: (parentId, pageName, content) => record(`add:${String(parentId)}:${pageName}:${content}`),
  deleteBlock: id => record(`deleteBlock:${id}`),
  deletePage: name => record(`deletePage:${name}`),
  clearError: () => record('clearError'),
}

let scopes: Scope.Closeable[] = []
const settledEnsureCalls: Record<string, number> = {}

async function mount(
  component: unknown,
  props: Record<string, unknown>,
  key: string,
): Promise<HTMLElement> {
  const container = document.createElement('div')
  document.body.append(container)
  const scope = Scope.makeUnsafe()
  scopes.push(scope)
  await new Promise<void>((resolve) => {
    Effect.runFork(
      Effect.provideService(
        Effect.gen(function*() {
          yield* BrowserHost.mountEffect(component as never, props as never, container, {
            head: false,
            key: `${key}-${scopes.length}`,
          })
          yield* Effect.never
        }) as Effect.Effect<void, never, Scope.Scope>,
        Scope.Scope,
        scope,
      ),
    )
    setTimeout(() => { resolve(undefined) }, 80)
  })
  // Poll briefly: the mount fiber settles asynchronously, and cold module
  // initialization can push first paint past a fixed one-shot wait.
  for (let i = 0; i < 50 && container.firstElementChild === null; i++) {
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
  }
  const root = container.firstElementChild
  if (root === null) {
    throw new Error(`mount ${key} produced no root element`)
  }
  // The root element's EnsurePages mount fires asynchronously after the first
  // paint; let it land here so each test starts with a settled call log and
  // asserts only its own interactions.
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 60))
  const settledCalls = [...calls]
  while (calls[0] === 'ensurePages') calls.shift()
  settledEnsureCalls[key] = settledCalls.filter(entry => entry === 'ensurePages').length
  return root as HTMLElement
}

describe('WikiPanelEffect (panel registrant twin)', () => {
  beforeEach(() => {
    calls.length = 0
    document.body.innerHTML = ''
  })


  afterEach(() => {
    for (const scope of scopes) Effect.runSync(Scope.close(scope, Exit.void))
    scopes = []
    document.body.innerHTML = ''
  })

  it('renders the page list with the React DOM shape and class names', async () => {
    const root = await mount(WikiPanelEffect, { state, actions, t }, 'wiki-list')
    expect(root.getAttribute('data-wiki-panel')).toBe('')
    expect(root.className).toBe(cssPage.page!)
    const rows = root.querySelectorAll(`.${cssPage.pageRow!.split(' ')[0]!}`)
    expect(rows.length).toBe(2)
    const dates = root.querySelectorAll(`.${cssPage.pageDate!.split(' ')[0]!}`)
    expect(dates.length).toBe(1)
  })

  it('calls ensurePages exactly once on mount through the store face', async () => {
    await mount(WikiPanelEffect, { state, actions, t }, 'wiki-ensure')
    expect(settledEnsureCalls['wiki-ensure']).toBe(1)
  })

  it('opens a page from its title and falls back to the id form', async () => {
    const root = await mount(WikiPanelEffect, { state, actions, t }, 'wiki-open')
    const [titled, untitled] = root.querySelectorAll<HTMLButtonElement>(`button[class*='${cssPage.pageRow!.split(' ')[0]!}']`)
    titled!.click()
    untitled!.click()
    expect(calls).toEqual(['open:Roadmap', 'open:2'])
  })

  it('submits a new page through the store and clears the draft', async () => {
    const root = await mount(WikiPanelEffect, { state, actions, t }, 'wiki-create')
    const input = root.querySelector<HTMLInputElement>(`.${cssPage.createRow!.split(' ')[0]!} input`)
    expect(input).not.toBeNull()
    const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    setValue.call(input, '  Notes  ')
    input!.dispatchEvent(new window.Event('input', { bubbles: true }))
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    input!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(calls).toEqual(['create:Notes'])
  })

  it('runs search on Enter and renders hits with page hints', async () => {
    const searching: WikiPanelEffectState = {
      ...state,
      searchQuery: 'road',
      searchResults: [{ id: 9, title: 'Roadmap', pageName: 'Roadmap' }],
    }
    const root = await mount(WikiPanelEffect, { state: searching, actions, t }, 'wiki-search')
    const rows = root.querySelectorAll(`.${cssPage.results!.split(' ')[0]!} .${cssPage.pageRow!.split(' ')[0]!}`)
    expect(rows.length).toBe(1)
    const input = root.querySelector<HTMLInputElement>(`.${cssPage.searchRow!.split(' ')[0]!} input`)
    input!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(calls).toEqual(['runSearch'])
  })

  it('renders the page view tree and edits a block through the store', async () => {
    const page: WikiPanelEffectState = {
      ...state,
      currentName: 'Roadmap',
      current: {
        root: {
          title: 'Roadmap',
          tags: [{ id: 3, name: 'plan', title: 'plan' }],
          children: [{
            id: 11,
            content: 'first\nstatus:: open',
            children: [{ id: 12, content: 'child', children: [] }],
          }],
        },
        linked: [{ id: 21, content: 'backlink', pageTitle: 'Roadmap', pageName: 'Roadmap' }],
      },
    }
    const root = await mount(WikiPanelEffect, { state: page, actions, t }, 'wiki-view')
    expect(root.querySelector(`.${cssPage.tagRow!.split(' ')[0]!}`)).not.toBeNull()
    expect(root.querySelectorAll(`.${cssBlock.row!.split(' ')[0]!}`).length).toBe(2)
    expect(root.querySelector(`.${cssBlock.propKey!.split(' ')[0]!}`)?.textContent).toBe('status')
    // Double-click opens the inline editor; typing then ⌘⏎ saves through the store.
    const body = root.querySelector(`.${cssBlock.row!.split(' ')[0]!} > .${cssBlock.line!.split(' ')[0]!} .${cssBlock.content!.split(' ')[0]!}`)
    body!.dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true }))
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 30))
    const editor = root.querySelector<HTMLTextAreaElement>(`.${cssBlock.editor!.split(' ')[0]!}`)
    expect(editor).not.toBeNull()
    const setEditorValue = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!
    setEditorValue.call(editor, 'first edited')
    editor!.dispatchEvent(new window.Event('input', { bubbles: true }))
    await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 20))
    editor!.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
    expect(calls).toEqual(['save:11:first edited'])
  })

  it('routes delete-block clicks through the confirm gate', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    try {
      const page: WikiPanelEffectState = {
        ...state,
        currentName: 'Roadmap',
        current: {
          root: {
            title: 'Roadmap',
            tags: [],
            children: [{ id: 11, content: 'first', children: [] }],
          },
          linked: [],
        },
      }
      const root = await mount(WikiPanelEffect, { state: page, actions, t }, 'wiki-delete')
      const del = [...root.querySelectorAll<HTMLButtonElement>(`button[class*='${cssBlock.action!.split(' ')[0]!}']`)]
        .find(button => button.getAttribute('title') === 'Delete block')
      del!.click()
      expect(calls).toEqual(['deleteBlock:11'])
      expect(confirm).toHaveBeenCalledWith('Delete block #11?')
    } finally {
      confirm.mockRestore()
    }
  })
})

describe('WikiPanelIconEffect (panel icon twin)', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(() => {
    for (const scope of scopes) Effect.runSync(Scope.close(scope, Exit.void))
    scopes = []
    document.body.innerHTML = ''
  })

  it('renders the sized decorative glyph span', async () => {
    const root = await mount(WikiPanelIconEffect, { size: 18, active: true }, 'wiki-icon')
    expect(root.className).toBe(cssIcon.glyph)
    expect(root.style.fontSize).toBe('18px')
    expect(root.getAttribute('aria-hidden')).toBe('true')
    expect(root.textContent).toBe('❖')
  })
})
