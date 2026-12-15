/**
 * Wiki panel on the Effect engine (M6): Elm-program twin of the React
 * component's main-slot pane. DOM classes, confirm texts, and store calls
 * match the React twin exactly so the close-out flip wave can swap engines
 * without visual changes; input drafts live in the component model so the
 * wiki store stays the only shared writer. The first-mount page load runs
 * through the root element's `EnsurePages` mount (parity with the React
 * mount effect that calls `wikiStore.ensurePages()` once).
 */

import { Schema, Stream } from 'effect'
import type { View } from '@effect/ui'
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { WikiState } from './store.ts'
import cssPage from './WikiPanel.module.css'
import cssBlock from './BlockTree.module.css'

/** Callback props carried as opaque values; the view casts before calling. */
const Callback = Schema.Unknown

/** Page summary row the twin reads from the store snapshot. */
interface WikiPanelEffectPage {
  readonly id: number
  readonly title: string | null
  readonly updatedAt: number | null
}

/** Search hit the twin reads from the store snapshot. */
interface WikiPanelEffectSearchItem {
  readonly id: number
  readonly title: string
  readonly pageName: string | null
}

/** Tag label row the twin reads from the store snapshot. */
interface WikiPanelEffectTag {
  readonly id: number
  readonly name: string | null
  readonly title: string | null
}

/** Block node the twin reads from the store snapshot. */
interface WikiPanelEffectBlock {
  readonly id: number
  readonly content: string
  readonly children: readonly WikiPanelEffectBlock[]
}

/** Open page the twin reads from the store snapshot. */
interface WikiPanelEffectPageValue {
  readonly root: {
    readonly title: string
    readonly tags: readonly WikiPanelEffectTag[]
    readonly children: readonly WikiPanelEffectBlock[]
  }
  readonly linked: readonly {
    readonly id: number
    readonly content: string
    readonly pageName: string | null
    readonly pageTitle: string | null
  }[]
}

/** Store snapshot the twin renders (wiki store state face). */
export type WikiPanelEffectState = {
  readonly pages: readonly WikiPanelEffectPage[]
  readonly searchQuery: string
  readonly searchResults: readonly WikiPanelEffectSearchItem[]
  readonly current: WikiPanelEffectPageValue | null
  readonly currentName: string | null
  readonly loading: boolean
  readonly error: string | null
  readonly busy: boolean
}

/** Store action face the twin calls; mirrors the React component's usage. */
export interface WikiPanelEffectActions {
  ensurePages(): Promise<void>
  openPage(name: string): Promise<void>
  backToPages(): void
  setSearchQuery(query: string): void
  runSearch(): Promise<void>
  createPage(title: string): Promise<void>
  saveBlockContent(id: number, content: string): Promise<void>
  addBlock(parentId: number | null, pageName: string, content: string): Promise<void>
  deleteBlock(id: number): Promise<void>
  deletePage(name: string): Promise<void>
  clearError(): void
}

/** Locale reader face; casts to the package's typed dictionary at closeout. */
export type WikiPanelEffectRead = (key: string, params?: Record<string, string | number>) => string

/**
 * Messages the panel's controls report. `SubmitNewTitle`/`SubmitNewBlock`
 * carry the committed text; drafts live in the component model (`newTitle`,
 * the `editing`/`adding` rows keyed by block id) so the store stays the only
 * shared writer.
 */
export type WikiPanelEffectMessage =
  | { readonly _tag: 'OpenPage'; readonly name: string }
  | { readonly _tag: 'BackToPages' }
  | { readonly _tag: 'SetSearch'; readonly query: string }
  | { readonly _tag: 'RunSearch' }
  | { readonly _tag: 'SubmitNewTitle'; readonly title: string }
  | { readonly _tag: 'SetNewTitle'; readonly title: string }
  | { readonly _tag: 'SubmitNewBlock'; readonly parentId: number | null; readonly pageName: string; readonly content: string }
  | { readonly _tag: 'SaveBlock'; readonly id: number; readonly content: string }
  | { readonly _tag: 'DeleteBlock'; readonly id: number }
  | { readonly _tag: 'DeletePage'; readonly name: string }
  | { readonly _tag: 'DismissError' }
  | { readonly _tag: 'BeginEdit'; readonly id: number; readonly content: string }
  | { readonly _tag: 'EditDraft'; readonly id: number; readonly draft: string }
  | { readonly _tag: 'CancelEdit'; readonly id: number }
  | { readonly _tag: 'ToggleAdd'; readonly id: number }
  | { readonly _tag: 'AddDraft'; readonly id: number | null; readonly draft: string }
  | { readonly _tag: 'CommitAdd'; readonly parentId: number | null; readonly pageName: string }

/** Schema for the twin's internal message union (mount sends must survive). */
export const WikiPanelEffectMessageSchema = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('OpenPage'), name: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('BackToPages') }),
  Schema.Struct({ _tag: Schema.Literal('SetSearch'), query: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('RunSearch') }),
  Schema.Struct({ _tag: Schema.Literal('SubmitNewTitle'), title: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('SetNewTitle'), title: Schema.String }),
  Schema.Struct({
    _tag: Schema.Literal('SubmitNewBlock'),
    parentId: Schema.NullOr(Schema.Number),
    pageName: Schema.String,
    content: Schema.String,
  }),
  Schema.Struct({ _tag: Schema.Literal('SaveBlock'), id: Schema.Number, content: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('DeleteBlock'), id: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('DeletePage'), name: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('DismissError') }),
  Schema.Struct({ _tag: Schema.Literal('BeginEdit'), id: Schema.Number, content: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('EditDraft'), id: Schema.Number, draft: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('CancelEdit'), id: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('ToggleAdd'), id: Schema.Number }),
  Schema.Struct({ _tag: Schema.Literal('AddDraft'), id: Schema.NullOr(Schema.Number), draft: Schema.String }),
  Schema.Struct({
    _tag: Schema.Literal('CommitAdd'),
    parentId: Schema.NullOr(Schema.Number),
    pageName: Schema.String,
  }),
])

/** Key-value line splitter, mirroring the React `KEY_VALUE_LINE`. */
const KEY_VALUE_LINE = /^([\w-]+)::\s*(.*)$/

/** Decorative glyph of the list action buttons, as in React. */
const ICONS = {
  addChild: '＋',
  edit: '✎',
  delete: '🗑',
  dismiss: '✕',
} as const

/** Chevron emoji on the back button, as in React. */
const BACK_GLYPH = '←'

/** Delete glyph on the page header, as in React. */
const DELETE_GLYPH = '🗑'

/** Messages shared between handlers. */
const BACK_TO_PAGES: WikiPanelEffectMessage = { _tag: 'BackToPages' }
const RUN_SEARCH: WikiPanelEffectMessage = { _tag: 'RunSearch' }

/** Row-local editor state, keyed by block id. */
type DraftRows = Record<string, string>

/** Model the component owns: input drafts keyed by block id (`'0'` = page appender). */
interface WikiPanelEffectModel {
  readonly newTitle: string
  readonly editing: DraftRows
  readonly adding: DraftRows
}

/** Empty model: every input starts blank, nothing editing. */
const INITIAL_MODEL: WikiPanelEffectModel = { newTitle: '', editing: {}, adding: {} }

/**
 * First-mount page load: parity with the React component's
 * `useEffect(() => { void wikiStore.ensurePages() }, [])` — the wire face is
 * bound before any panel mounts, and the store does no I/O until the first
 * call, so the list fills exactly once per panel mount.
 */
const EnsurePagesOnMount = Mount.makeStream(
  'EnsurePages',
  { args: { ensurePages: Callback } },
  (_node, { ensurePages }) =>
    Stream.concat(
      Stream.map(Stream.make(null), () => {
        void (ensurePages as WikiPanelEffectActions).ensurePages()
        return Component.noop
      }),
      Stream.never,
    ),
)

/** Injected store face: the panel's shared state source and its actions. */
export interface WikiPanelInjected {
  readonly sources: { readonly wiki: HostObservable<WikiState> }
  readonly actions: WikiPanelEffectActions
}

const WikiRead = atomRead('WikiPanel.state', (state: WikiState) => state)

/** Effect UI wiki sidebar panel with page list, search, and inline editing. */
export const WikiPanelEffect = Html.component({
  name: 'WikiPanel',
  model: Schema.Struct({
    newTitle: Schema.String,
    editing: Schema.Record(Schema.String, Schema.String),
    adding: Schema.Record(Schema.String, Schema.String),
  }),
  message: WikiPanelEffectMessageSchema,
  props: componentProps<ComposedProps<'main', string, never, undefined, WikiPanelInjected, never, 'wiki'>>(),
  reads: { wiki: { owner: WikiRead, select: (_model, props) => props.sources.wiki } },
}).make({
  init: () => INITIAL_MODEL,
  update: ($, message: WikiPanelEffectMessage) => {
    const actions = $.props.actions
    switch (message._tag) {
      case 'OpenPage':
        actions.openPage(message.name)
        return $.set(INITIAL_MODEL)
      case 'BackToPages':
        actions.backToPages()
        return $.set(INITIAL_MODEL)
      case 'SetSearch':
        actions.setSearchQuery(message.query)
        return $.model
      case 'RunSearch':
        actions.runSearch()
        return $.model
      case 'SetNewTitle':
        return $.set({ ...$.model, newTitle: message.title })
      case 'SubmitNewTitle': {
        const title = message.title.trim()
        if (title === '') return $.set({ ...$.model, newTitle: '' })
        actions.createPage(title)
        return $.set({ ...$.model, newTitle: '' })
      }
      case 'SubmitNewBlock': {
        const content = message.content.trim()
        if (content === '') return $.evolve({ adding: dropKey($.model.adding, message.parentId) })
        actions.addBlock(message.parentId, message.pageName, content)
        return $.evolve({ adding: dropKey($.model.adding, message.parentId) })
      }
      case 'SaveBlock':
        actions.saveBlockContent(message.id, message.content)
        return $.evolve({ editing: dropKey($.model.editing, message.id) })
      case 'DeleteBlock':
        actions.deleteBlock(message.id)
        return $.model
      case 'DeletePage':
        actions.deletePage(message.name)
        return $.model
      case 'DismissError':
        actions.clearError()
        return $.model
      case 'BeginEdit':
        return $.evolve({ editing: putKey($.model.editing, message.id, message.content) })
      case 'EditDraft':
        return $.evolve({ editing: putKey($.model.editing, message.id, message.draft) })
      case 'CancelEdit':
        return $.evolve({ editing: dropKey($.model.editing, message.id) })
      case 'ToggleAdd':
        return $.evolve({ adding: hasKey($.model.adding, message.id) ? dropKey($.model.adding, message.id) : putKey($.model.adding, message.id, '') })
      case 'AddDraft':
        return $.evolve({ adding: putKey($.model.adding, message.id, message.draft) })
      case 'CommitAdd':
        return $.evolve({ adding: dropKey($.model.adding, message.parentId) })
    }
  },
  view: (h, model) => {
    const state = h.reads.wiki as WikiPanelEffectState
    const t = h.props.t as WikiPanelEffectRead
    const name = state.currentName ?? state.current?.root.title ?? ''
    return h.div
      .class(cssPage.page)
      .attr('data-wiki-panel', '')
      .onMount(EnsurePagesOnMount({ ensurePages: h.props.actions }))
      .children(
        h.div
          .class(cssPage.inner)
          .children(
            h.div
              .class(cssPage.header)
              .children(h.div.class(cssPage.title).children(t('drawer.title'))),
            state.error !== null
              ? h.div
                .class(cssPage.errorBanner)
                .children(
                  String(state.error),
                  h.button
                    .class(cssPage.dismiss)
                    .attr('type', 'button')
                    .attr('aria-label', t('drawer.dismiss'))
                    .on('click', { _tag: 'DismissError' })
                    .children(ICONS.dismiss),
                )
              : undefined,
            h.div.class(cssPage.body).children(wikiBody(h, model, state, t, name) as View.Input<WikiPanelEffectMessage>),
          ),
      )
  },
})

/** Store-record helpers over the model draft maps. */
function putKey(record: DraftRows, id: number | null, draft: string): DraftRows {
  return { ...record, [String(id ?? 0)]: draft }
}

function dropKey(record: DraftRows, id: number | null | undefined): DraftRows {
  const key = String(id ?? 0)
  const next: DraftRows = {}
  for (const [existing, draft] of Object.entries(record)) {
    if (existing !== key) next[existing] = draft
  }
  return next
}

function hasKey(record: DraftRows, id: number | null | undefined): boolean {
  return String(id ?? 0) in record
}

function readKey(record: DraftRows, id: number | null | undefined): string {
  return record[String(id ?? 0)] ?? ''
}

/**
 * View helper type for module-level builders; loosened because the helpers
 * chain through the component's own view type (TrajectoryTable idiom).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- shared view-builder helper type (TrajectoryTable.component.ts idiom)
type WikiPanelViewHelper = any

/** Body switch: loading note, page view, or page list. */
function wikiBody(
  h: WikiPanelViewHelper,
  model: WikiPanelEffectModel,
  state: WikiPanelEffectState,
  t: WikiPanelEffectRead,
  name: string,
): unknown {
  if (state.loading && state.current === null && state.pages.length === 0) {
    return h.div.class(cssPage.muted).children(t('drawer.loading'))
  }
  if (state.current !== null) {
    return pageView(h, model, state, t, name)
  }
  return pageList(h, model, state, t)
}

/** The open page: header, tags, block tree, appender, linked list. */
function pageView(
  h: WikiPanelViewHelper,
  model: WikiPanelEffectModel,
  state: WikiPanelEffectState,
  t: WikiPanelEffectRead,
  name: string,
): unknown {
  const current = state.current as WikiPanelEffectPageValue
  const pageName = name === '' ? current.root.title : name
  return h.div
    .class(cssPage.pageView)
    .children(
      h.div
        .class(cssPage.pageHeader)
        .children(
          h.button
            .class(cssPage.back)
            .attr('type', 'button')
            .on('click', BACK_TO_PAGES)
            .children(`${BACK_GLYPH} ${t('drawer.backToPages')}`),
          h.div.class(cssPage.pageTitle).children(current.root.title),
          h.button
            .class(cssPage.danger)
            .attr('type', 'button')
            .attr('title', t('drawer.deletePageTitle'))
            .on('click', () => {
              const ok = globalThis.confirm(`Delete page "${pageName}" and all its blocks?`)
              return ok ? ({ _tag: 'DeletePage', name: pageName } satisfies WikiPanelEffectMessage) : undefined
            })
            .children(DELETE_GLYPH),
        ),
      current.root.tags.length > 0
        ? h.div
          .class(cssPage.tagRow)
          .children(current.root.tags.map(tag =>
            h.span
              .key(String(tag.id))
              .class(cssPage.tag)
              .children(tag.title ?? tag.name),
          ))
        : undefined,
      h.div.class(cssPage.treeWrap).children(blockTree(h, model, current.root.children, pageName, t)),
      pageAppender(h, model, pageName, t),
      current.linked.length > 0
        ? h.div
          .class(cssPage.linked)
          .children(
            h.div.class(cssPage.linkedTitle).children(t('drawer.referencedFrom')),
            current.linked.map(block =>
              h.button
                .key(String(block.id))
                .class(cssPage.linkedRow)
                .attr('type', 'button')
                .on('click', block.pageName === null ? undefined : () => ({ _tag: 'OpenPage', name: block.pageName as string }))
                .children(
                  block.content.length > 120 ? `${block.content.slice(0, 120)}…` : block.content,
                  h.span.class(cssPage.linkedPage).children(block.pageTitle ?? block.pageName ?? ''),
                ),
            ),
          )
        : undefined,
    )
}

/** New block input under the page tree (`id 0` = the page appender row). */
function pageAppender(
  h: WikiPanelViewHelper,
  model: WikiPanelEffectModel,
  pageName: string,
  t: WikiPanelEffectRead,
): unknown {
  const draft = readKey(model.adding, undefined)
  return h.div
    .class(cssPage.addRow)
    .children(
      h.input
        .class(cssPage.addInput)
        .value(draft)
        .attr('placeholder', t('drawer.placeholder', { name: pageName }))
        .on('input', (event: { value: string }) => ({ _tag: 'AddDraft', id: null, draft: event.value }))
        .on('keydown', (event: { key: string }) => {
          if (event.key === 'Enter' && draft.trim() !== '') {
            return { _tag: 'SubmitNewBlock', parentId: null, pageName, content: draft }
          }
          return undefined
        }),
    )
}

/** The page list: search row, hits, page rows, create row. */
function pageList(
  h: WikiPanelViewHelper,
  model: WikiPanelEffectModel,
  state: WikiPanelEffectState,
  t: WikiPanelEffectRead,
): unknown {
  const searching = state.searchQuery.trim() !== ''
  const newTitle = model.newTitle
  return h.div
    .class(cssPage.pageList)
    .children(
      h.div
        .class(cssPage.searchRow)
        .children(
          h.input
            .class(cssPage.searchInput)
            .value(state.searchQuery)
            .attr('placeholder', t('drawer.searchPlaceholder'))
            .on('input', (event: { value: string }) => ({ _tag: 'SetSearch', query: event.value }))
            .on('keydown', (event: { key: string }) =>
              event.key === 'Enter' ? RUN_SEARCH : undefined),
          h.button
            .class(cssPage.action)
            .attr('type', 'button')
            .on('click', RUN_SEARCH)
            .children(t('drawer.search')),
        ),
      searching && state.searchResults.length > 0
        ? h.div
          .class(cssPage.results)
          .children(
            h.div.class(cssPage.sectionTitle).children(t('drawer.results')),
            state.searchResults.map(item =>
              h.button
                .key(String(item.id))
                .class(cssPage.pageRow)
                .attr('type', 'button')
                .on('click', () => ({ _tag: 'OpenPage', name: item.title }))
                .children(
                  h.span.class(cssPage.pageName).children(item.title),
                  item.pageName === null ? undefined : h.span.class(cssPage.pageHint).children(item.pageName),
                ),
            ),
          )
        : undefined,
      !searching
        ? [
          h.div.class(cssPage.sectionTitle).children(t('drawer.pages')),
          h.div
            .class(cssPage.pageRows)
            .children(state.pages.map(page =>
              h.button
                .key(String(page.id))
                .class(cssPage.pageRow)
                .attr('type', 'button')
                .on('click', () => ({ _tag: 'OpenPage', name: page.title ?? String(page.id) }))
                .children(
                  h.span.class(cssPage.pageName).children(page.title ?? `#${page.id}`),
                  page.updatedAt === null
                    ? undefined
                    : h.span.class(cssPage.pageDate).children(new Date(page.updatedAt).toLocaleDateString()),
                ),
            )),
          h.div
            .class(cssPage.createRow)
            .children(
              h.input
                .class(cssPage.addInput)
                .value(newTitle)
                .attr('placeholder', t('drawer.newPagePlaceholder'))
                .on('input', (event: { value: string }) => ({ _tag: 'SetNewTitle', title: event.value }))
                .on('keydown', (event: { key: string }) =>
                  event.key === 'Enter' && newTitle.trim() !== ''
                    ? { _tag: 'SubmitNewTitle', title: newTitle }
                    : undefined),
            ),
        ]
        : undefined,
    )
}

/** The block tree: rows with editor/add affordances, recursive children. */
function blockTree(
  h: WikiPanelViewHelper,
  model: WikiPanelEffectModel,
  blocks: readonly WikiPanelEffectBlock[],
  pageName: string,
  t: WikiPanelEffectRead,
): unknown {
  return h.div
    .class(cssBlock.tree)
    .children(blocks.map(block => blockRow(h, model, block, pageName, 0, t)))
}

function blockRow(
  h: WikiPanelViewHelper,
  model: WikiPanelEffectModel,
  block: WikiPanelEffectBlock,
  pageName: string,
  depth: number,
  t: WikiPanelEffectRead,
): unknown {
  const editing = readKey(model.editing, block.id)
  const isEditing = hasKey(model.editing, block.id)
  const isAdding = hasKey(model.adding, block.id)
  const addDraft = readKey(model.adding, block.id)
  return h.div
    .key(String(block.id))
    .class(cssBlock.row)
    .style({ '--wiki-depth': String(depth) })
    .children(
      h.div
        .class(cssBlock.line)
        .children(
          h.span.class(cssBlock.bullet),
          h.div
            .class(cssBlock.body)
            .on('dblclick', () => ({ _tag: 'BeginEdit', id: block.id, content: block.content }))
            .children(
              isEditing
                ? h.textarea
                  .class(cssBlock.editor)
                  .value(editing)
                  .attr('rows', String(Math.max(2, editing.split('\n').length)))
                  .on('input', (event: { value: string }) => ({
                    _tag: 'EditDraft',
                    id: block.id,
                    draft: event.value,
                  }))
                  .on('keydown', (event: { key: string; meta: boolean; ctrl: boolean }) => {
                    if (event.key === 'Enter' && (event.meta || event.ctrl)) {
                      return { _tag: 'SaveBlock', id: block.id, content: editing }
                    }
                    if (event.key === 'Escape') return { _tag: 'CancelEdit', id: block.id }
                    return undefined
                  })
                : blockContent(h, block.content),
            ),
          h.div
            .class(cssBlock.actions)
            .children(
              !isEditing
                ? [
                  h.button
                    .class(cssBlock.action)
                    .key('add')
                    .attr('type', 'button')
                    .attr('title', t('block.addChild'))
                    .on('click', () => ({ _tag: 'ToggleAdd', id: block.id }))
                    .children(ICONS.addChild),
                  h.button
                    .class(cssBlock.action)
                    .key('edit')
                    .attr('type', 'button')
                    .attr('title', t('block.editText'))
                    .on('click', () => ({ _tag: 'BeginEdit', id: block.id, content: block.content }))
                    .children(ICONS.edit),
                  h.button
                    .class(cssBlock.action)
                    .key('delete')
                    .attr('type', 'button')
                    .attr('title', t('block.deleteBlock'))
                    .on('click', () => {
                      const ok = globalThis.confirm(`Delete block #${block.id}?`)
                      return ok ? ({ _tag: 'DeleteBlock', id: block.id } satisfies WikiPanelEffectMessage) : undefined
                    })
                    .children(ICONS.delete),
                ]
                : [
                  h.button
                    .class(cssBlock.action)
                    .key('save')
                    .attr('type', 'button')
                    .attr('title', t('block.saveShortcut'))
                    .on('click', () => ({ _tag: 'SaveBlock', id: block.id, content: editing }))
                    .children(t('block.save')),
                  h.button
                    .class(cssBlock.action)
                    .key('cancel')
                    .attr('type', 'button')
                    .attr('title', t('block.cancelShortcut'))
                    .on('click', () => ({ _tag: 'CancelEdit', id: block.id }))
                    .children(t('block.cancel')),
                ],
            ),
        ),
      block.children.length > 0
        ? h.div
          .class(cssBlock.children)
          .children(block.children.map(child => blockRow(h, model, child, pageName, depth + 1, t)))
        : undefined,
      isAdding
        ? h.div
          .class(cssPage.addRow)
          .children(
            h.input
              .class(cssPage.addInput)
              .value(addDraft)
              .attr('placeholder', t('block.placeholder', { id: block.id }))
              .on('input', (event: { value: string }) => ({
                _tag: 'AddDraft',
                id: block.id,
                draft: event.value,
              }))
              .on('keydown', (event: { key: string }) => {
                if (event.key === 'Enter') return { _tag: 'SubmitNewBlock', parentId: block.id, pageName, content: addDraft }
                if (event.key === 'Escape') return { _tag: 'ToggleAdd', id: block.id }
                return undefined
              }),
            h.button
              .class(cssBlock.action)
              .attr('type', 'button')
              .on('click', () => ({ _tag: 'SubmitNewBlock', parentId: block.id, pageName, content: addDraft }))
              .children(t('block.save')),
            h.button
              .class(cssBlock.action)
              .attr('type', 'button')
              .on('click', () => ({ _tag: 'ToggleAdd', id: block.id }))
              .children(t('block.cancel')),
          )
        : undefined,
    )
}

/** One block body: key-value props or text lines, as in React. */
function blockContent(
  h: WikiPanelViewHelper,
  content: string,
): unknown {
  return h.div.class(cssBlock.content).children(
    content.split('\n').map((line, index) => {
      const match = KEY_VALUE_LINE.exec(line)
      if (match !== null) {
        return h.div
          .key(String(index))
          .class(cssBlock.propLine)
          .children(
            h.span.class(cssBlock.propKey).children(match[1] ?? ''),
            h.span.class(cssBlock.propValue).children(match[2] ?? ''),
          )
      }
      return h.div
        .key(String(index))
        .class(cssBlock.textLine)
        .children(line === '' ? '\u00A0' : line)
    }),
  )
}
