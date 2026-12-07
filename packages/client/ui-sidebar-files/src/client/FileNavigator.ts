/**
 * One pane's workspace navigator: the search bar, the tree, and the edge that
 * resizes it. The `files` page draws it below its header; beside a preview the
 * preview's own header is the only one.
 */
import { Command, Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { RemoteFailure } from '@deepseek-ai/dsh-api-remotes/client'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import {
  Button, IconCloseOutlineRegular, IconEyeOffOutlineRegular, IconEyeOutlineRegular, IconInfoOutlineRegular, IconPlusOutlineRegular,
  IconRefreshOutlineRegular, IconSearchOutlineRegular, IconTrashOutlineRegular, StateDot, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TreeEntry, TreeDirectoryState } from './FileTree.ts'
import { addRule, defaultRules, defaultSearchPreferences, isDefaultRules, removeRule, setRuleEnabled, type ExclusionRule, type WorkspaceSearchPreferences } from './search-rules.ts'
import {
  DEFAULT_NAVIGATOR_WIDTH, navigatorGeometry, type FilesPaneState, type FilesSearchResult, type FilesState,
} from './store.ts'
import { failureLine, parentOf, searchDirectories, treeRootOf, workspaceDirectories, workspaceEntries } from './workspace-tree.ts'
import { FILL_BELOW } from './navigator-layout.ts'
import { PUSH_FROM } from './store.ts'
import css from './FilesBody.module.css'

/** What a navigator occurrence is drawn for. */
export interface FileNavigatorInput {
  /** The tab the navigator is drawn beside, and its pane. */
  readonly tabInfo: Atom.Atom<SidebarRightTabInfo | undefined>
  /** Drawn for the `files` page: always shown and filling the page. */
  readonly page: boolean
  /** Ask the containing plugin to open a file. */
  readonly onOpen: (address: string) => void
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotFactoryMap {
    'sidebar.files.navigator': {
      scope: 'session'
      props: FileNavigatorInput
      store: ReturnType<typeof import('./store.ts').createFilesStore>
      locale: 'sidebarFiles'
      inject: import('./face.ts').FilesInjected
    }
  }
}

/** One keyboard resize step. */
const RESIZE_STEP = 20

type NavigatorMode = 'push' | 'overlay' | 'fill'

/** The layout a preview's navigator takes in a row. */
function navigatorMode(rowWidth: number | undefined): NavigatorMode {
  if (rowWidth === undefined) return 'overlay'
  return rowWidth >= PUSH_FROM ? 'push' : rowWidth >= FILL_BELOW ? 'overlay' : 'fill'
}

type FinderKey = string

type SearchFilters = { readonly hiddenLeftOut: boolean; readonly excluded: boolean; readonly ignored: boolean }

/** Why an empty result may still hide matches. */
function emptyHint(result: SearchFilters): FinderKey | undefined {
  const { hiddenLeftOut: hidden, excluded, ignored } = result
  if (hidden && excluded) return (ignored ? 'search.emptyHint.all' : 'search.emptyHint.both')
  if (hidden) return (ignored ? 'search.emptyHint.hiddenIgnored' : 'search.emptyHint.hidden')
  if (excluded) return (ignored ? 'search.emptyHint.excludedIgnored' : 'search.emptyHint.excluded')
  return (ignored ? 'search.emptyHint.ignored' : undefined)
}

/** What the results area shows below a search's result tree. */
function SearchNotes<Msg>(h: Html.H<Msg>, result: Extract<FilesSearchResult, { kind: 'found' }>, t: TranslateNS<'sidebarFiles'>): View.Content<Msg> {
  const hint = result.count > 0 ? undefined : emptyHint(result)
  return h.span.style({ display: 'contents' }).children(
    result.count === 0
      ? h.p.class(css.note, css.emptyNote).attr('data-files-row', 'search-empty').children(
        h.span.children(t('search.empty')),
        hint === undefined ? null : Tooltip(h, {
          props: { label: (t as (key: string) => string)(hint), side: 'bottom', delayMs: 300, maxWidth: 300, portal: true, openOnClick: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(Button(h, { variant: 'ghost', size: 'sm', className: css.infoButton })
              .attr('aria-label', t('search.emptyHint.label')).attr('data-files-search-hint', '')
              .children(IconInfoOutlineRegular(h, { props: { size: 11 } }))),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
      )
      : null,
    result.truncated ? h.p.class(css.note).attr('data-files-row', 'search-truncated').children(t('search.truncated', { count: String(result.count) })) : null,
    result.incomplete ? h.p.class(css.note).attr('data-files-row', 'search-incomplete').children(t('search.incomplete')) : null,
  )
}

/** What the results area shows for a search the Host could not run. */
function SearchFailure<Msg>(h: Html.H<Msg>, failure: RemoteFailure, retry: () => void, t: TranslateNS<'sidebarFiles'>): View.Content<Msg> {
  return h.div.class(css.searchFailure).attr('data-files-row', 'search-failed').children(
    h.p.class(css.note).attr('role', 'alert').children(t('search.failed', { message: failureLine(t, failure) })),
    Button(h, { variant: 'outline', size: 'sm', className: css.searchRetry }).attr('data-files-search-retry', '')
      .on('click', () => { retry(); return undefined }).children(t('search.retry')),
  )
}

const infoRead = atomRead('FilesNavigator.info', (value: SidebarRightTabInfo | undefined) => value)
const sessionsRead = atomRead('FilesNavigator.sessions', (value: SessionListState) => value)
const storeRead = atomRead('FilesNavigator.store', (value: FilesState) => value)
const canOpenRead = atomRead('FilesNavigator.canOpen', (value: (address: string) => boolean) => value)
const rowWidthRead = atomRead('FilesNavigator.rowWidth', (value: number | undefined) => value)
const prefsRead = atomRead('FilesNavigator.prefs', (value: ReturnType<typeof defaultSearchPreferences>) => value)

/** Call an element-listening owner callback with the mounted node, and clear it on release. */
const BindElement = Mount.make('FilesNavigatorBindElement', {
  args: { bind: componentProps<(element: HTMLElement | null) => void>() },
}, (node: HTMLElement, initial: { readonly bind: (element: HTMLElement | null) => void }) => Effect.acquireRelease(
  Effect.sync(() =>{  initial.bind(node) }),
  () => Effect.sync(() =>{  initial.bind(null) }),
).pipe(Effect.as(Component.noop)))

/** Acquire a pane-attached lifetime for as long as the navigator draws. */
const Acquire = Mount.make('FilesNavigatorAcquire', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    void node
    const release = (raw.config as () => () => void)()
    yield* Effect.addFinalizer(() => Effect.sync(release))
    return Component.noop
  })))

/** Body scroll reporting. */
const BodyScroll = Mount.make('FilesNavigatorScroll', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    const scroll = (): void => { (raw.config as (top: number) => void)(node.scrollTop) }
    node.addEventListener('scroll', scroll, { passive: true })
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('scroll', scroll) }))
    return Component.noop
  })))

interface ResizeArgs {
  readonly width: number
  readonly minimum: number
  readonly maximum: number
  readonly resize: (width: number) => void
}

/** Pointer and keyboard resizing of the navigator edge. */
const ResizeEdge = Mount.make('FilesNavigatorResize', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown },
    changes: Stream.Stream<{ readonly config: unknown }>) => Effect.scoped(Effect.gen(function*() {
    let current = raw.config as ResizeArgs
    let drag: { readonly x: number; readonly width: number } | undefined
    const clamp = (width: number): number => Math.min(Math.max(width, current.minimum), current.maximum)
    const down = (event: PointerEvent): void => {
      if (event.button !== 0) return
      event.preventDefault()
      node.setPointerCapture(event.pointerId)
      drag = { x: event.clientX, width: current.width }
    }
    const move = (event: PointerEvent): void => {
      if (drag === undefined) return
      current.resize(clamp(drag.width + drag.x - event.clientX))
    }
    const up = (event: PointerEvent): void => {
      if (drag === undefined) return
      node.releasePointerCapture(event.pointerId)
      drag = undefined
    }
    const key = (event: KeyboardEvent): void => {
      const next = event.key === 'ArrowLeft' ? current.width + RESIZE_STEP
        : event.key === 'ArrowRight' ? current.width - RESIZE_STEP
          : event.key === 'Home' ? current.minimum
            : event.key === 'End' ? current.maximum
              : undefined
      if (next === undefined) return
      event.preventDefault()
      current.resize(clamp(next))
    }
    node.addEventListener('pointerdown', down)
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('lostpointercapture', up)
    node.addEventListener('keydown', key)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('lostpointercapture', up)
      node.removeEventListener('keydown', key)
    }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current }))
    return Component.noop
  })))

interface NavKeysArgs {
  readonly query: string
  readonly searchBarOpen: boolean
  readonly clear: () => void
}

/** Escape clears a query; Arrow keys walk the search field and the drawn rows. */
const NavigatorKeys = Mount.make('FilesNavigatorKeys', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown },
    changes: Stream.Stream<{ readonly config: unknown }>) => Effect.scoped(Effect.gen(function*() {
    let current = raw.config as NavKeysArgs
    const key = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        const stops = [...node.querySelectorAll<HTMLElement>('[data-files-search], [data-files-body] [data-files-path] > div > button')]
        const at = stops.findIndex(stop => stop === event.target)
        const next = at === -1 ? undefined : stops[at + (event.key === 'ArrowDown' ? 1 : -1)]
        if (next !== undefined) { event.preventDefault(); next.focus() }
        return
      }
      if (event.key !== 'Escape' || current.query === '') return
      event.preventDefault()
      event.stopPropagation()
      if (!current.searchBarOpen) node.querySelector<HTMLElement>('[data-files-body]')?.focus()
      current.clear()
    }
    node.addEventListener('keydown', key)
    yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('keydown', key) }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current }))
    return Component.noop
  })))

/** The navigator's settled plain data; callbacks act on the owning pane. */
export interface FileNavigatorData {
  readonly info: SidebarRightTabInfo
  readonly sessionId: SessionId
  readonly cwd: string
  readonly page: boolean
  readonly tabInfo: Atom.Atom<SidebarRightTabInfo | undefined>
  readonly prefs: Atom.Atom<import('./search-rules.ts').WorkspaceSearchPreferences>
  readonly rowWidthAtom: Atom.Atom<number | undefined>
  readonly state: FilesPaneState | undefined
  readonly canOpen: (address: string) => boolean
  readonly t: TranslateNS<'sidebarFiles'>
  readonly actions: FactoryComponentPropsOf<'sidebar.files.navigator'>['actions']
  readonly onOpen: (address: string) => void
  readonly attach: FactoryComponentPropsOf<'sidebar.files.navigator'>['attach']
  readonly hold: FactoryComponentPropsOf<'sidebar.files.navigator'>['hold']
  readonly toggle: FactoryComponentPropsOf<'sidebar.files.navigator'>['toggle']
  readonly toggleSearch: FactoryComponentPropsOf<'sidebar.files.navigator'>['toggleSearch']
  readonly retrySearch: FactoryComponentPropsOf<'sidebar.files.navigator'>['retrySearch']
  readonly setQuery: FactoryComponentPropsOf<'sidebar.files.navigator'>['setQuery']
  readonly setSearchPreferences: FactoryComponentPropsOf<'sidebar.files.navigator'>['setSearchPreferences']
  readonly scrolled: FactoryComponentPropsOf<'sidebar.files.navigator'>['scrolled']
  readonly bodyDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['bodyDrawn']
  readonly currentDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['currentDrawn']
  readonly navigatorDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['navigatorDrawn']
  readonly renderTree: (h: Html.H<never>, input: import('./FileTree.ts').FileTreeInput) => View.Content<never>
  readonly contextMenuPart: FactoryComponentPropsOf<'sidebar.files.navigator'>['contextMenuPart']
}

interface BodyModel {
  readonly settingsOpen: boolean
  readonly draft: readonly ExclusionRule[]
  readonly text: string
  readonly invalid: string | undefined
}

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

const BodyMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('OpenSettings'), rules: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('CloseSettings'), refocus: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('Text'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('AddRule') }),
  Schema.Struct({ _tag: Schema.Literal('Restore') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleRule'), path: Schema.String, enabled: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('RemoveRule'), path: Schema.String }),
])

/** The navigator body with its resolved preferences. */
const FileNavigatorBody = Html.component({
  name: 'FilesNavigatorBody',
  props: componentProps<FileNavigatorData>(),
  model: componentProps<BodyModel>(),
  message: BodyMessage,
  reads: {
    prefs: { owner: prefsRead, select: (_model, props) => props.prefs },
    rowWidth: { owner: rowWidthRead, select: (_model, props) => props.rowWidthAtom },
  },
}).make({
  init: (): BodyModel => ({ settingsOpen: false, draft: [], text: '', invalid: undefined }),
  update: ($, message) => {
    switch (message._tag) {
      case 'OpenSettings': return { ...$.model, settingsOpen: true, draft: message.rules as readonly ExclusionRule[], text: '', invalid: undefined }
      case 'CloseSettings': {
        const props = $.props
        const draft = $.model.draft
        if (message.refocus) document.querySelector<HTMLElement>('[data-files-search-settings-toggle]')?.focus()
        return $.run(forwardVoid('FilesNavigator.saveSettings', () => { props.setSearchPreferences(props.cwd, { rules: draft }) }))
        void draft
      }
      case 'Text': return { ...$.model, text: message.value, invalid: undefined }
      case 'AddRule': {
        const added = addRule($.model.draft, $.model.text)
        return added.kind === 'invalid' ? { ...$.model, invalid: added.reason } : { ...$.model, draft: added.rules, text: '', invalid: undefined }
      }
      case 'Restore': return { ...$.model, draft: defaultRules(), text: '', invalid: undefined }
      case 'ToggleRule': return { ...$.model, draft: setRuleEnabled($.model.draft, message.path, message.enabled) }
      case 'RemoveRule': return { ...$.model, draft: removeRule($.model.draft, message.path) }
    }
  },
  view: (h, model) => {
    const props = h.props
    const prefs = h.reads.prefs
    const rowWidth = h.reads.rowWidth
    const { info, cwd, state, t } = props
    const paneId = info.panel.id
    const mode = navigatorMode(rowWidth)
    const tree = state?.tree?.root === cwd ? state?.tree : undefined
    const query = state?.query ?? ''
    const searchBarOpen = !props.page || state?.searchBarOpen === true
    const search = state?.search
    const pending = search?.pending === true
    const result = search?.result
    const found = result?.kind === 'found' ? result : undefined
    const geometry = navigatorGeometry(rowWidth, state?.width ?? DEFAULT_NAVIGATOR_WIDTH)
    const shown = props.page ? undefined : mode
    const clamp = (next: number): number => Math.min(Math.max(next, geometry.minimum), geometry.maximum)
    const resultTree = found !== undefined && found.count > 0 ? found.tree : undefined
    const treeInput = (_expanded: readonly string[], entries: readonly TreeEntry[], directories: Readonly<Record<string, TreeDirectoryState>> | undefined, current: string | undefined, onToggle: (entry: TreeEntry, expanded: boolean) => void, onOpen: (entry: TreeEntry) => void, highlight?: string): import('./FileTree.ts').FileTreeInput => ({
      root: treeRootOf(cwd), expanded: _expanded, entries, directories, current, highlight,
      currentRef: (row) => { props.currentDrawn(paneId, row) },
      onToggle,
      onOpen,
      canOpen: entry => props.canOpen(fileAddressFor(props.sessionId, cwd, entry.path)),
      rowTrigger: (entry, kind) => (props.contextMenuPart?.(kind === 'directory'
        ? { kind: 'directory', value: { sessionId: props.sessionId, path: entry.path } }
        : { kind: 'file', value: { sessionId: props.sessionId, path: entry.path, paneId } }) ?? (builder => builder)),
    })
    const treeBody = tree === undefined
      ? h.p.class(css.note).attr('data-files-row', 'loading').children(t('loading'))
      : search !== undefined
        ? result?.kind === 'failed'
          ? SearchFailure(h, result.failure, () => { props.retrySearch(paneId) }, t)
          : found !== undefined
            ? h.span.style({ display: 'contents' }).children(
              props.renderTree(h as never, resultTree === undefined ? treeInput(tree.expanded, [], undefined, undefined, () => {},
                () => {}) : treeInput(
                resultTree.expanded, workspaceEntries(resultTree.levels, prefs.showHidden), searchDirectories(resultTree), undefined,
                (entry) => { props.toggleSearch(paneId, entry.path) },
                (entry) => { props.onOpen(fileAddressFor(props.sessionId, resultTree.root, entry.path)) },
                found.query,
              )),
              SearchNotes(h, found, t),
            )
            : null
        : props.renderTree(h as never, treeInput(
          tree.expanded, workspaceEntries(tree.levels, prefs.showHidden),
          workspaceDirectories({ root: tree.root, levels: tree.levels, expanded: tree.expanded }, t, prefs.showHidden),
          undefined,
          (entry, _expanded) => { props.toggle(paneId, parentOf(tree, entry.path), entry.path, tree.expanded) },
          (entry) => { props.onOpen(fileAddressFor(props.sessionId, tree.root, entry.path)) },
        ))
    const settings = model.settingsOpen
      ? h.section.class(css.settings).attr('role', 'dialog').attr('tabindex', '-1').attr('data-files-search-settings', '')
        .children(
          h.div.class(css.settingsHeader).children(
            h.span.class(css.settingsTitle).children(t('settings.title')),
            !isDefaultRules(model.draft)
              ? h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('settings.restore'))
                .attr('data-files-settings-restore', '').on('click', () => ({ _tag: 'Restore' as const }))
                .children(IconRefreshOutlineRegular(h, { props: {} }))
              : null,
            h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('settings.close'))
              .on('click', () => ({ _tag: 'CloseSettings' as const, refocus: true }))
              .children(IconCloseOutlineRegular(h, { props: {} })),
          ),
          h.p.class(css.settingsDescription).children(t('settings.description')),
          h.div.class(css.rule, css.settingsOption).children(
            h.label.class(css.ruleLabel).children(
              h.input.attr('type', 'checkbox').class(css.ruleCheck).attr('data-files-respect-gitignore', '')
                .checked(prefs.respectGitignore)
                .on('change', ({ checked }) => { props.setSearchPreferences(cwd, { respectGitignore: checked }); return undefined }),
              h.span.class(css.ruleName).children(t('settings.respectGitignore')),
            ),
          ),
          h.div.class(css.rule, css.addRule).children(
            IconPlusOutlineRegular(h, { props: { className: css.icon } }),
            h.input.class(css.ruleInput).attr('type', 'text').attr('data-files-rule-input', '')
              .attr('placeholder', t('settings.add')).attr('aria-label', t('settings.add'))
              .value(model.text)
              .on('input', ({ value }) => ({ _tag: 'Text' as const, value }))
              .on('keydown', ({ key }) => key === 'Enter' ? { _tag: 'AddRule' as const } : undefined),
          ),
          model.invalid === undefined ? null : h.p.class(css.settingsError).attr('role', 'alert').children((t as (key: string) => string)(`settings.invalid.${model.invalid}`)),
          h.ul.class(css.rules).children(...model.draft.map(rule => h.li.key(rule.path).class(css.rule, !rule.enabled && css.ruleOff).attr('data-files-rule', rule.path).children(
            h.label.class(css.ruleLabel).children(
              h.input.attr('type', 'checkbox').class(css.ruleCheck).checked(rule.enabled)
                .attr('aria-label', t('settings.toggle', { path: rule.path }))
                .on('change', ({ checked }) => ({ _tag: 'ToggleRule' as const, path: rule.path, enabled: checked })),
              h.span.class(css.ruleName).children(rule.path),
            ),
            h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('settings.remove', { path: rule.path }))
              .on('click', () => ({ _tag: 'RemoveRule' as const, path: rule.path }))
              .children(IconTrashOutlineRegular(h, { props: {} })),
          ))),
        )
      : null
    return h.aside
      .class(css.navigator, shown === undefined ? css.wholePage : css[shown])
      .style((props.page ? {} : { '--files-navigator-width': `${geometry.width}px` }) as Html.Style)
      .attr('aria-label', t('guide.title'))
      .attr('data-files-navigator', paneId)
      .attr('data-files-navigator-mode', shown)
      .attr('data-files-state', 'tree')
      .attr('data-files-root', cwd)
      .onMount(BindElement({ bind: (element) => { if (element !== null) props.navigatorDrawn(paneId, element, !props.page) } }))
      .onMount(Acquire({ config: () => props.attach(paneId, info.tab.id, info.tab.signal) }))
      .onMount(Acquire({ config: () => props.hold(paneId, cwd) }))
      .onMount(NavigatorKeys({ config: {
        query, searchBarOpen,
        clear: () => { props.setQuery(paneId, cwd, ''); document.querySelector<HTMLInputElement>('[data-files-search]')?.focus() },
      } }))
      .children(
        shown !== undefined && shown !== 'fill'
          ? h.div.class(css.separator).attr('role', 'separator').attr('aria-orientation', 'vertical')
            .attr('aria-label', t('navigator.resize')).attr('aria-valuemin', String(geometry.minimum))
            .attr('aria-valuemax', String(geometry.maximum)).attr('aria-valuenow', String(geometry.width))
            .attr('tabindex', '0').attr('data-files-navigator-resize', '')
            .onMount(ResizeEdge({ config: { width: geometry.width, minimum: geometry.minimum, maximum: geometry.maximum,
              resize: (width: number) => { props.actions.resized(paneId, clamp(width)) } } }))
          : null,
        searchBarOpen
          ? h.div.class(css.searchBar).children(h.div.class(css.searchField).children(
            Tooltip(h, {
              props: { label: t('search.settings'), side: 'bottom', portal: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.button.attr('type', 'button').class(css.tool, css.searchTool).attr('aria-label', t('search.settings'))
                  .attr('aria-haspopup', 'dialog').attr('aria-expanded', settings ? 'true' : 'false')
                  .attr('data-files-search-settings-toggle', '')
                  .on('click', () => ({ _tag: 'OpenSettings' as const, rules: prefs.rules }))
                  .children(IconSearchOutlineRegular(h, { props: {} }))),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
            h.input.class(css.searchInput).attr('type', 'search').attr('placeholder', t('search.placeholder'))
              .attr('aria-label', t('search.placeholder')).attr('autocomplete', 'off').attr('data-files-search', '')
              .value(query).on('input', ({ value }) => { props.setQuery(paneId, cwd, value); return undefined }),
            Tooltip(h, {
              props: { label: t('search.showHidden'), side: 'bottom', portal: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.button.attr('type', 'button').class(css.tool, css.searchTool)
                  .attr('aria-pressed', prefs.showHidden ? 'true' : 'false').attr('aria-label', t('search.showHidden'))
                  .attr('data-files-show-hidden', '')
                  .on('click', () => { props.setSearchPreferences(cwd, { showHidden: !prefs.showHidden }); return undefined })
                  .children(prefs.showHidden ? IconEyeOutlineRegular(h, { props: {} }) : IconEyeOffOutlineRegular(h, { props: {} }))),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
            query !== ''
              ? Tooltip(h, {
                props: { label: t('search.clear'), side: 'bottom', portal: true },
                view: tip => h.span.style({ display: 'contents' }).children(
                  tip.trigger(h.button.attr('type', 'button').class(css.tool, css.searchTool).attr('aria-label', t('search.clear'))
                    .attr('data-files-search-clear', '')
                    .on('click', () => { props.setQuery(paneId, cwd, ''); return undefined })
                    .children(IconCloseOutlineRegular(h, { props: {} }))),
                  tip.open ? tip.popup(h.span) : null,
                ),
              })
              : null,
          ))
          : null,
        h.p.class(css.searchStatus, search === undefined && css.searchStatusIdle).attr('aria-live', 'polite').attr('data-files-search-status', '')
          .children(
            found !== undefined ? h.span.class(css.searchStatusLine).children(t('search.results', { count: String(found.count) })) : null,
            pending ? StateDot(h, { props: { state: 'ongoing', size: 12, className: css.searchSpinner } }) : null,
          ),
        h.div.class(css.body).attr('tabindex', '-1').attr('data-files-body', '')
          .attr('data-files-view', search !== undefined ? 'search' : 'tree').attr('aria-busy', pending ? 'true' : undefined)
          .onMount(BindElement({ bind: (element) => { if (element !== null) props.bodyDrawn(paneId, info.tab.contentId, element) } }))
          .onMount(BodyScroll({ config: (top: number) => { props.scrolled(paneId, top) } }))
          .children(treeBody),
        settings,
      )
  },
})

/** The navigator's outer resolution over the pane's reactive facts. */
export const FileNavigator = Html.component({
  name: 'FilesNavigator',
  props: componentProps<FactoryComponentPropsOf<'sidebar.files.navigator'>>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    info: { owner: infoRead, select: (_model, props) => props.tabInfo },
    sessions: { owner: sessionsRead, select: (_model, props) => props.sources.sessions },
    store: { owner: storeRead, select: (_model, props) => props.store },
    canOpen: { owner: canOpenRead, select: (_model, props) => props.sources.canOpen },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    if (info === undefined) return h.text('')
    const cwd = selectSessionDirectory(h.reads.sessions, h.props.sessionId)
    const state = h.reads.store.byPane[info.panel.id]
    const open = h.props.page || state?.open === true
    if (cwd === undefined || !open) return h.text('')
    const data: FileNavigatorData = {
      info, sessionId: h.props.sessionId, cwd, page: h.props.page, tabInfo: h.props.tabInfo,
      prefs: h.props.keyedSources.searchPreferences(cwd) as Atom.Atom<WorkspaceSearchPreferences>,
      rowWidthAtom: h.props.keyedSources.rowWidth(String(info.panel.id)),
      state, canOpen: h.reads.canOpen, t: h.props.t,
      actions: h.props.actions, onOpen: h.props.onOpen,
      attach: h.props.attach, hold: h.props.hold, toggle: h.props.toggle,
      toggleSearch: h.props.toggleSearch, retrySearch: h.props.retrySearch, setQuery: h.props.setQuery,
      setSearchPreferences: h.props.setSearchPreferences, scrolled: h.props.scrolled,
      bodyDrawn: h.props.bodyDrawn, currentDrawn: h.props.currentDrawn, navigatorDrawn: h.props.navigatorDrawn,
      renderTree: (ih, input) => h.props.renderFactorySlot(ih, 'sidebar.files.tree', input),
      contextMenuPart: h.props.contextMenuPart,
    }
    return FileNavigatorBody(h, { key: String(info.panel.id), props: data })
  },
})
