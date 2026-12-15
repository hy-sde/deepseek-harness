/**
 * One pane's workspace navigator: the search bar, the tree, and the edge that
 * resizes it. The `files` page draws it below its header; beside a preview the
 * preview's own header is the only one.
 */
import { Component, Mount, Subscription } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Atom } from 'effect/reactivity'
import { Effect, Queue, Schema, Stream } from 'effect'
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
import type { PaneId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TreeEntry, TreeDirectoryState } from './FileTree.ts'
import { addRule, defaultRules, defaultSearchPreferences, isDefaultRules, removeRule, setRuleEnabled, type ExclusionRule, type WorkspaceSearchPreferences } from './search-rules.ts'
import {
  DEFAULT_NAVIGATOR_WIDTH, locateFile, navigatorGeometry, relativeFileOf,
  type FilesPaneState, type FilesSearchResult, type FilesState,
} from './store.ts'
import { failureLine, parentOf, searchDirectories, treeRootOf, workspaceDirectories, workspaceEntries } from './workspace-tree.ts'
import type { FilesInjected } from './face.ts'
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
  if (rowWidth >= PUSH_FROM) return 'push'
  if (rowWidth >= FILL_BELOW) return 'overlay'
  return 'fill'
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
  const hintButton = hint === undefined ? null : Tooltip(h, {
    props: { label: (t as (key: string) => string)(hint), side: 'bottom', delayMs: 300, maxWidth: 300, portal: true, openOnClick: true },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(Button(h, { variant: 'ghost', size: 'sm', className: css.infoButton })
        .attr('aria-label', t('search.emptyHint.label')).attr('data-files-search-hint', '')
        .children(IconInfoOutlineRegular(h, { props: { size: 11 } }))),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
  return h.span.style({ display: 'contents' }).children(
    result.count === 0
      ? h.p.class(css.note, css.emptyNote).attr('data-files-row', 'search-empty').children(
        h.span.children(t('search.empty')),
        hintButton,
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

interface BodyShellArgs {
  readonly bind: (element: HTMLElement | null) => void
  readonly scroll: (top: number) => void
  /** Which view the body draws; a change registers the element again. */
  readonly view: string
}

/**
 * Publish the body element and report its scroll position as one element mount.
 * A switch between the tree and the results registers the element again, as
 * the face restores that view's own scroll offset when a body arrives.
 */
const BodyShell = Mount.make('FilesNavigator.body', {
  args: {
    bind: componentProps<(element: HTMLElement | null) => void>(),
    scroll: componentProps<(top: number) => void>(),
    view: Schema.String,
  },
}, (node: HTMLElement, initial: BodyShellArgs, changes) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  const onScroll = (): void => { current.scroll(node.scrollTop) }
  node.addEventListener('scroll', onScroll, { passive: true })
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    node.removeEventListener('scroll', onScroll)
    current.bind(null)
  }))
  yield* Effect.sync(() => { current.bind(node) })
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const switched = next.view !== current.view
    current = next
    if (!switched) return
    initial.bind(null)
    next.bind(node)
  })).pipe(Effect.forkScoped)
  yield* Effect.never
  return Component.noop
})))

/** Bind one drawn element to its owner, reporting `null` when the element goes. */
const ElementSeat = Mount.make('FilesNavigator.seat', {
  args: { bind: componentProps<(element: HTMLElement | null) => void>() },
}, (node: HTMLElement, initial: { readonly bind: (element: HTMLElement | null) => void }) => Effect.acquireRelease(
  Effect.sync(() => {
    initial.bind(node)
    return () => { initial.bind(null) }
  }),
  release => Effect.sync(release),
).pipe(Effect.as(Component.noop)))

/**
 * Close the search settings when focus leaves them for anything but the
 * magnifier that opens them: a press on that control releases focus to the
 * control whose click closes the panel, and a press anywhere else — the eye,
 * the toolbar, the page — ends the panel here.
 *
 * The panel also keeps its own Escape. Both are native listeners on the
 * panel's element, because a key or a focus move inside the panel reaches the
 * control's own handler and no delegated handler above it, while the row's
 * Escape and the action that closes over it listen on ancestors.
 */
const SettingsFocus = Mount.makeStream('FilesNavigator.settingsFocus', { args: {} }, (node: HTMLElement) =>
  Stream.callback<Schema.Schema.Type<typeof BodyMessage>>(queue => Effect.scoped(Effect.gen(function*() {
    const out = (event: FocusEvent): void => {
      const next = event.relatedTarget
      const magnifier = node.closest('[data-files-navigator]')?.querySelector('[data-files-search-settings-toggle]')
      if (next instanceof Node && (node.contains(next) || magnifier?.contains(next) === true)) return
      Queue.offerUnsafe(queue, { _tag: 'CloseSettings', refocus: false })
    }
    const key = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      Queue.offerUnsafe(queue, { _tag: 'CloseSettings', refocus: true })
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        node.addEventListener('focusout', out)
        node.addEventListener('keydown', key)
      }),
      () => Effect.sync(() => {
        node.removeEventListener('focusout', out)
        node.removeEventListener('keydown', key)
      }),
    )
    yield* Effect.never
    return Component.noop
  }))))

/** Take the keyboard as the settings panel opens, on the field that adds a path. */
const SettingsField = Mount.make('FilesNavigator.settingsField', { args: {} }, (node: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      node.focus()
      return Component.noop
    }),
    () => Effect.sync(() => {}),
  ))

interface ResizeArgs {
  readonly width: number
  readonly minimum: number
  readonly maximum: number
  readonly resize: (width: number) => void
}

/** Pointer and keyboard resizing of the navigator edge, reporting whether a drag holds it. */
const ResizeEdge = Mount.makeStream('FilesNavigatorResize', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }, changes: Stream.Stream<{ readonly config: unknown }>) =>
    Stream.callback<Schema.Schema.Type<typeof BodyMessage>>(queue => Effect.scoped(Effect.gen(function*() {
      let current = raw.config as ResizeArgs
      let drag: { readonly x: number; readonly width: number } | undefined
      const clamp = (width: number): number => Math.min(Math.max(width, current.minimum), current.maximum)
      const down = (event: PointerEvent): void => {
        if (event.button !== 0) return
        event.preventDefault()
        node.setPointerCapture(event.pointerId)
        drag = { x: event.clientX, width: current.width }
        Queue.offerUnsafe(queue, { _tag: 'Dragging', dragging: true })
      }
      const move = (event: PointerEvent): void => {
        if (drag === undefined) return
        current.resize(clamp(drag.width + drag.x - event.clientX))
      }
      const up = (event: PointerEvent): void => {
        if (drag === undefined) return
        node.releasePointerCapture(event.pointerId)
        drag = undefined
        Queue.offerUnsafe(queue, { _tag: 'Dragging', dragging: false })
      }
      const key = (event: KeyboardEvent): void => {
        let next: number | undefined
        if (event.key === 'ArrowLeft') next = current.width + RESIZE_STEP
        else if (event.key === 'ArrowRight') next = current.width - RESIZE_STEP
        else if (event.key === 'Home') next = current.minimum
        else if (event.key === 'End') next = current.maximum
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
      yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args.config as typeof current })).pipe(Effect.forkScoped)
      yield* Effect.never
    }))))

/**
 * What one drawing tells the navigator's element mount: the face's own
 * functions and the pane's plain facts, so a drawing that writes the store
 * keeps one mount rather than one per render. A hidden navigator still holds
 * the pane's lifetimes, as a preview's toggle keeps them.
 */
interface ShellArgs {
  readonly attach: FilesInjected['attach']
  readonly hold: FilesInjected['hold']
  readonly placeBeside: FilesInjected['placeBeside']
  readonly navigatorDrawn: FilesInjected['navigatorDrawn']
  readonly setQuery: FilesInjected['setQuery']
  readonly paneId: string
  readonly tabId: string
  readonly signal: unknown
  readonly cwd: string | undefined
  readonly cwdQuery: string
  readonly open: boolean
  readonly page: boolean
  readonly query: string
  readonly searchBarOpen: boolean
}

/** Hold the pane's lifetimes and, while the navigator draws, bind its element and keys. */
const NavigatorShell = Mount.make('FilesNavigator.shell', {
  args: {
    attach: componentProps<FilesInjected['attach']>(),
    hold: componentProps<FilesInjected['hold']>(),
    placeBeside: componentProps<FilesInjected['placeBeside']>(),
    navigatorDrawn: componentProps<FilesInjected['navigatorDrawn']>(),
    setQuery: componentProps<FilesInjected['setQuery']>(),
    paneId: Schema.String,
    tabId: Schema.String,
    signal: Schema.Unknown,
    cwd: Schema.UndefinedOr(Schema.String),
    cwdQuery: Schema.String,
    open: Schema.Boolean,
    page: Schema.Boolean,
    query: Schema.String,
    searchBarOpen: Schema.Boolean,
  },
}, (node: HTMLElement, initial: ShellArgs, changes: Stream.Stream<ShellArgs>) => Effect.scoped(Effect.gen(function*() {
  let current = initial
  let release: () => void = () => {}
  const draw = (args: ShellArgs): void => {
    release()
    const releases: (() => void)[] = []
    if (args.cwd !== undefined && !args.page) releases.push(args.placeBeside(args.tabId as never))
    // Attach first: a hold only opens the tree of a pane whose lifetime the attach stated.
    releases.push(args.attach(args.paneId as never, args.tabId as never, args.signal as AbortSignal))
    if (args.cwd !== undefined && args.open) releases.push(args.hold(args.paneId as never, args.cwd))
    // Each drawing owns its observation, so a drawing that ends releases only its own.
    releases.push(args.navigatorDrawn(args.paneId as never, node, !args.page))
    if (args.open) node.addEventListener('keydown', key)
    release = () => {
      node.removeEventListener('keydown', key)
      for (const undo of releases.reverse()) undo()
    }
  }
  const clear = (): void => {
    current.setQuery(current.paneId as never, current.cwdQuery, '')
    document.querySelector<HTMLInputElement>('[data-files-search]')?.focus()
  }
  const key = (event: KeyboardEvent): void => {
    if (!current.open || event.defaultPrevented || event.isComposing) return
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const stops = [...node.querySelectorAll<HTMLElement>('[data-files-search], [data-files-body] [data-files-path] > div > button')]
      const at = stops.findIndex(stop => stop === event.target)
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = at === -1 ? undefined : stops[at + step]
      if (next !== undefined) { event.preventDefault(); next.focus() }
      return
    }
    if (event.key !== 'Escape' || current.query === '') return
    event.preventDefault()
    event.stopPropagation()
    if (!current.searchBarOpen) node.querySelector<HTMLElement>('[data-files-body]')?.focus()
    clear()
  }
  draw(initial)
  yield* Effect.addFinalizer(() => Effect.sync(() => { release() }))
  // Typing and opening the search bar change only what the keys act on, not the pane's lifetimes.
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const held = current
    current = next
    if (next.open === held.open && next.cwd === held.cwd && next.page === held.page
      && next.paneId === held.paneId && next.tabId === held.tabId) return
    draw(next)
  }))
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
  readonly searchDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['searchDrawn']
  readonly toggle: FactoryComponentPropsOf<'sidebar.files.navigator'>['toggle']
  readonly toggleSearch: FactoryComponentPropsOf<'sidebar.files.navigator'>['toggleSearch']
  readonly retrySearch: FactoryComponentPropsOf<'sidebar.files.navigator'>['retrySearch']
  readonly setQuery: FactoryComponentPropsOf<'sidebar.files.navigator'>['setQuery']
  readonly setSearchPreferences: FactoryComponentPropsOf<'sidebar.files.navigator'>['setSearchPreferences']
  readonly scrolled: FactoryComponentPropsOf<'sidebar.files.navigator'>['scrolled']
  readonly bodyDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['bodyDrawn']
  readonly currentDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['currentDrawn']
  readonly navigatorDrawn: FactoryComponentPropsOf<'sidebar.files.navigator'>['navigatorDrawn']
  readonly attach: FactoryComponentPropsOf<'sidebar.files.navigator'>['attach']
  readonly hold: FactoryComponentPropsOf<'sidebar.files.navigator'>['hold']
  readonly placeBeside: FactoryComponentPropsOf<'sidebar.files.navigator'>['placeBeside']
  readonly renderTree: (h: Html.H<never>, input: import('./FileTree.ts').FileTreeInput) => View.Content<never>
  readonly contextMenuPart: FactoryComponentPropsOf<'sidebar.files.navigator'>['contextMenuPart']
}

interface BodyModel {
  readonly dragging: boolean
  readonly settingsOpen: boolean
  readonly draft: readonly ExclusionRule[]
  readonly text: string
  readonly invalid: string | undefined
}

const BodyMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('OpenSettings'), rules: Schema.Unknown }),
  Schema.Struct({ _tag: Schema.Literal('CloseSettings'), refocus: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('Text'), value: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('AddRule') }),
  Schema.Struct({ _tag: Schema.Literal('Restore') }),
  Schema.Struct({ _tag: Schema.Literal('ToggleRule'), path: Schema.String, enabled: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('RemoveRule'), path: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Clear') }),
  Schema.Struct({ _tag: Schema.Literal('Dragging'), dragging: Schema.Boolean }),
])

/** Whether two rule lists name the same paths, in the same order and state. */
function sameRules(left: readonly ExclusionRule[], right: readonly ExclusionRule[]): boolean {
  return left.length === right.length
    && left.every((rule, at) => rule.path === right[at]?.path && rule.enabled === right[at]?.enabled)
}

/** The navigator one pane draws, so a control keeps the keyboard inside its own pane. */
const navigatorOf = (paneId: PaneId): Element | null =>
  document.querySelector(`[data-files-navigator="${String(paneId)}"]`)

/** Move the keyboard to the magnifier that opened, or closes, the search settings. */
function focusRuleTrigger(paneId: PaneId): void {
  navigatorOf(paneId)?.querySelector<HTMLElement>('[data-files-search-settings-toggle]')?.focus()
}

/** Move the keyboard to the settings field that adds a path, which the panel keeps open. */
function focusRuleInput(paneId: PaneId): void {
  navigatorOf(paneId)?.querySelector<HTMLElement>('[data-files-rule-input]')?.focus()
}

/** Move the keyboard to the search field, as clearing the query leaves the reader there. */
function focusSearchField(paneId: PaneId): void {
  navigatorOf(paneId)?.querySelector<HTMLElement>('[data-files-search]')?.focus()
}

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
  init: (): BodyModel => ({ dragging: false, settingsOpen: false, draft: [], text: '', invalid: undefined }),
  subscriptions: ({ props }) => {
    // A collapsed search bar takes the panel with it, whether the toolbar or the pane hid it.
    const barOpen = !props.page || props.state?.searchBarOpen === true
    return [Subscription.make('search-bar-open', barOpen ? 'open' : 'closed', state => state === 'open'
      ? Stream.empty
      : Stream.fromEffect(Effect.sync(() => ({ _tag: 'CloseSettings' as const, refocus: false }))))]
  },
  update: ($, message) => {
    switch (message._tag) {
      case 'OpenSettings': return { ...$.model, settingsOpen: true, draft: message.rules as readonly ExclusionRule[], text: '', invalid: undefined }
      case 'CloseSettings': {
        const props = $.props
        const draft = $.model.draft
        // A close that no open panel asked for, such as the search bar collapsing, changes nothing.
        if (!$.model.settingsOpen) return $.model
        if (message.refocus) focusRuleTrigger(props.info.panel.id)
        const stored = $.reads.prefs.rules
        if (!sameRules(stored, draft)) props.setSearchPreferences(props.cwd, { rules: draft })
        return { ...$.model, settingsOpen: false, draft: [], text: '', invalid: undefined }
      }
      case 'Text': return { ...$.model, text: message.value, invalid: undefined }
      case 'AddRule': {
        const added = addRule($.model.draft, $.model.text)
        return added.kind === 'invalid' ? { ...$.model, invalid: added.reason } : { ...$.model, draft: added.rules, text: '', invalid: undefined }
      }
      case 'Restore': {
        focusRuleInput($.props.info.panel.id)
        return { ...$.model, draft: defaultRules(), text: '', invalid: undefined }
      }
      case 'ToggleRule': return { ...$.model, draft: setRuleEnabled($.model.draft, message.path, message.enabled) }
      case 'RemoveRule': {
        focusRuleInput($.props.info.panel.id)
        return { ...$.model, draft: removeRule($.model.draft, message.path) }
      }
      case 'Clear': {
        const props = $.props
        props.setQuery(props.info.panel.id, props.cwd, '')
        focusSearchField(props.info.panel.id)
        return $.model
      }
      case 'Dragging': return { ...$.model, dragging: message.dragging }
    }
  },
  view: (h, model) => {
    const props = h.props
    const prefs = h.reads.prefs
    const rowWidth = h.reads.rowWidth
    const { info, cwd, state, t } = props
    const paneId = info.panel.id
    const mode = navigatorMode(rowWidth)
    const tree = state?.tree?.root === cwd ? state.tree : undefined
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
    // The tab's file marks its row, and the results mark it too when they hold it.
    const relativePath = tree === undefined ? undefined : relativeFileOf(info.tab.contentId, props.sessionId, tree.root)
    const location = tree === undefined || relativePath === undefined ? undefined : locateFile(tree, relativePath)
    const resultCurrent = resultTree === undefined || relativePath === undefined
      ? undefined
      : locateFile(resultTree, relativePath).current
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
    const treeBody = (() => {
      if (tree === undefined) return h.p.class(css.note).attr('data-files-row', 'loading').children(t('loading'))
      if (search !== undefined) {
        if (result?.kind === 'failed') return SearchFailure(h, result.failure, () => { props.retrySearch(paneId) }, t)
        if (found === undefined) return null
        const resultTreeView = resultTree === undefined
          ? null
          : props.renderTree(h as never, treeInput(
            resultTree.expanded, workspaceEntries(resultTree.levels, prefs.showHidden), searchDirectories(resultTree), resultCurrent,
            (entry) => { props.toggleSearch(paneId, entry.path) },
            (entry) => { props.onOpen(fileAddressFor(props.sessionId, resultTree.root, entry.path)) },
            found.query,
          ))
        return h.span.style({ display: 'contents' }).children(resultTreeView, SearchNotes(h, found, t))
      }
      return props.renderTree(h as never, treeInput(
        tree.expanded, workspaceEntries(tree.levels, prefs.showHidden),
        workspaceDirectories({ root: tree.root, levels: tree.levels, expanded: tree.expanded }, t, prefs.showHidden),
        location?.current,
        (entry, _expanded) => { props.toggle(paneId, parentOf(tree, entry.path), entry.path, tree.expanded) },
        (entry) => { props.onOpen(fileAddressFor(props.sessionId, tree.root, entry.path)) },
      ))
    })()
    const settings = (() => {
      if (!model.settingsOpen) return null
      const restoreButton = !isDefaultRules(model.draft)
        ? h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('settings.restore'))
          .attr('data-files-settings-restore', '').on('click', () => ({ _tag: 'Restore' as const }))
          .children(IconRefreshOutlineRegular(h, { props: {} }))
        : null
      const invalidAttr = model.invalid === undefined ? undefined : 'true'
      const invalidError = model.invalid === undefined
        ? null
        : h.p.class(css.settingsError).attr('role', 'alert').children((t as (key: string) => string)(`settings.invalid.${model.invalid}`))
      return h.section.class(css.settings).attr('role', 'dialog').attr('tabindex', '-1').attr('data-files-search-settings', '')
        .onMount(SettingsFocus({}))
        .children(
          h.div.class(css.settingsHeader).children(
            h.span.class(css.settingsTitle).children(t('settings.title')),
            restoreButton,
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
              .attr('aria-invalid', invalidAttr)
              .value(model.text)
              .onMount(SettingsField({}))
              .on('input', ({ value }) => ({ _tag: 'Text' as const, value }))
              .on('keydown', ({ key }) => key === 'Enter' ? ({ _tag: 'AddRule' as const }) : undefined),
          ),
          invalidError,
          h.ul.class(css.rules).children(...model.draft.map(rule => h.li.key(rule.path).class(css.rule, !rule.enabled && css.ruleOff).attr('data-files-rule', rule.path).children(
            h.label.class(css.ruleLabel).children(
              h.input.attr('type', 'checkbox').class(css.ruleCheck).checked(rule.enabled)
                .attr('aria-label', t('settings.toggle', { path: rule.path }))
                .on('change', ({ checked }) => ({ _tag: 'ToggleRule' as const, path: rule.path, enabled: checked })),
              h.span.class(css.ruleName).children(rule.path),
            ),
            h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('settings.remove', { path: rule.path }))
              .on('click', () => ({ _tag: 'RemoveRule' as const, path: rule.path }))
              .children(IconTrashOutlineRegular(h, { key: `trash-${rule.path}`, props: {} })),
          ))),
        )
    })()
    return h.aside
      .class(css.navigator, shown === undefined ? css.wholePage : css[shown], model.dragging && css.dragging)
      .style((props.page ? {} : { '--files-navigator-width': `${geometry.width}px` }) as Html.Style)
      .attr('aria-label', t('guide.title'))
      .attr('data-files-navigator', paneId)
      .attr('data-files-navigator-mode', shown)
      .attr('data-files-state', 'tree')
      .attr('data-files-root', cwd)
      .onMount(NavigatorShell({
        attach: props.attach, hold: props.hold, placeBeside: props.placeBeside,
        navigatorDrawn: props.navigatorDrawn, setQuery: props.setQuery,
        paneId: String(paneId), tabId: info.tab.id, signal: info.tab.signal,
        cwd, cwdQuery: cwd, open: true, page: props.page, query, searchBarOpen,
      }))
      .children(
        shown !== undefined && shown !== 'fill'
          ? h.div.class(css.separator).attr('role', 'separator').attr('aria-orientation', 'vertical')
            .attr('aria-label', t('navigator.resize')).attr('aria-valuemin', String(geometry.minimum))
            .attr('aria-valuemax', String(geometry.maximum)).attr('aria-valuenow', String(geometry.width))
            .attr('tabindex', '0').attr('data-files-navigator-resize', '')
            .onMount(ResizeEdge({ config: { width: geometry.width, minimum: geometry.minimum, maximum: geometry.maximum,
              resize: (width: number) => { props.actions.resized(paneId, clamp(width)) } } }))
          : null,
        (() => {
          if (!searchBarOpen) return null
          const clearButton = query !== ''
            ? Tooltip(h, {
              key: 'search-clear',
              props: { label: t('search.clear'), side: 'bottom', portal: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.button.attr('type', 'button').class(css.tool, css.searchTool).attr('aria-label', t('search.clear'))
                  .attr('data-files-search-clear', '')
                  .on('click', () => ({ _tag: 'Clear' as const }))
                  .children(IconCloseOutlineRegular(h, { props: {} }))),
                tip.open ? tip.popup(h.span) : null,
              ),
            })
            : null
          return h.div.class(css.searchBar).children(h.div.class(css.searchField).children(
            Tooltip(h, {
              key: 'search-settings',
              props: { label: t('search.settings'), side: 'bottom', portal: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.button.attr('type', 'button').class(css.tool, css.searchTool).attr('aria-label', t('search.settings'))
                  .attr('aria-haspopup', 'dialog').attr('aria-expanded', settings ? 'true' : 'false')
                  .attr('data-files-search-settings-toggle', '')
                  .on('click', () => model.settingsOpen
                    ? ({ _tag: 'CloseSettings' as const, refocus: false })
                    : ({ _tag: 'OpenSettings' as const, rules: prefs.rules }))
                  .children(IconSearchOutlineRegular(h, { props: {} }))),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
            h.input.class(css.searchInput).attr('type', 'search').attr('placeholder', t('search.placeholder'))
              .attr('aria-label', t('search.placeholder')).attr('autocomplete', 'off').attr('data-files-search', '')
              .value(query).on('input', ({ value }) => { props.setQuery(paneId, cwd, value); return undefined })
              .onMount(ElementSeat({ bind: (element) => { props.searchDrawn(paneId, element) } })),
            Tooltip(h, {
              key: 'search-show-hidden',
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
            clearButton,
          ))
        })(),
        h.p.class(css.searchStatus, search === undefined && css.searchStatusIdle).attr('aria-live', 'polite').attr('data-files-search-status', '')
          .children(
            found !== undefined ? h.span.class(css.searchStatusLine).children(t('search.results', { count: String(found.count) })) : null,
            pending ? StateDot(h, { props: { state: 'ongoing', size: 12, className: css.searchSpinner } }) : null,
          ),
        h.div.class(css.body).attr('tabindex', '-1').attr('data-files-body', '')
          .attr('data-files-view', search !== undefined ? 'search' : 'tree').attr('aria-busy', pending ? 'true' : 'false')
          .onMount(BodyShell({
            bind: (element) => { props.bodyDrawn(paneId, info.tab.contentId, element) },
            scroll: (top: number) => { props.scrolled(paneId, top) },
            view: search !== undefined ? 'search' : 'tree',
          }))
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
    const paneId = info.panel.id
    if (cwd === undefined || !open) {
      // A preview's pane keeps its lifetimes while the toggle hides the tree.
      return h.span.style({ display: 'contents' }).onMount(NavigatorShell({
        attach: h.props.attach, hold: h.props.hold, placeBeside: h.props.placeBeside,
        navigatorDrawn: h.props.navigatorDrawn, setQuery: h.props.setQuery,
        paneId: String(paneId), tabId: info.tab.id, signal: info.tab.signal,
        cwd, cwdQuery: cwd ?? '', open: false, page: h.props.page, query: '', searchBarOpen: true,
      }))
    }
    const data: FileNavigatorData = {
      info, sessionId: h.props.sessionId, cwd, page: h.props.page, tabInfo: h.props.tabInfo,
      prefs: h.props.keyedSources.searchPreferences(cwd) as Atom.Atom<WorkspaceSearchPreferences>,
      rowWidthAtom: h.props.keyedSources.rowWidth(String(info.panel.id)),
      state, canOpen: h.reads.canOpen, t: h.props.t,
      actions: h.props.actions, onOpen: h.props.onOpen,
      searchDrawn: h.props.searchDrawn, toggle: h.props.toggle,
      attach: h.props.attach, hold: h.props.hold, placeBeside: h.props.placeBeside,
      toggleSearch: h.props.toggleSearch, retrySearch: h.props.retrySearch, setQuery: h.props.setQuery,
      setSearchPreferences: h.props.setSearchPreferences, scrolled: h.props.scrolled,
      bodyDrawn: h.props.bodyDrawn, currentDrawn: h.props.currentDrawn, navigatorDrawn: h.props.navigatorDrawn,
      renderTree: (ih, input) => h.props.renderFactorySlot(ih, 'sidebar.files.tree', input),
      contextMenuPart: h.props.contextMenuPart,
    }
    return FileNavigatorBody(h, { key: String(paneId), props: data })
  },
})
