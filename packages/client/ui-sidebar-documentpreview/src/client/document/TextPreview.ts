import { propsFamily } from '@deepseek-ai/dsh-client-store'
/**
 * The text preview's body: a file's content, or the reason it is not showing.
 *
 * The body reads one composed snapshot of the tab, its store bucket, its file
 * metadata, and the renderer registry, and keeps loading, navigation
 * restoration, and automatic refresh in one element mount so they observe the
 * committed DOM.
 */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { Atom } from 'effect/reactivity'
import { UiAtom } from '@effect/ui'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type {
  InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots'
import {
  FileTypeIcon, IconNowrapFillRegular, IconPauseOutlineRegular, IconPlayOutlineRegular,
  IconRefreshOutlineRegular, IconWrapFillRegular, Menu, MenuPopup, Tooltip, classifyFileType, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { pathPartsOf } from '@deepseek-ai/dsh-util-workspace-path'
import type { ResourceSnapshot } from '@deepseek-ai/dsh-client-resources/client'
import type { WorkspaceFileStat } from '@deepseek-ai/dsh-api-workspace-files/types'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { TextInjected } from './face.ts'
import { emptyFailureRecourse, failureLine } from '../failure-line.ts'
import { LoadingIndicator } from '@deepseek-ai/dsh-client-ui-primitives'
import { PreviewFrame } from '../PreviewFrame.ts'
import { hostFileOf } from '../rpc.ts'
import type { SessionFile } from '../rpc.ts'
import type { TextStore, TextTabState } from '../store.ts'
import type { DocumentContent } from '../contract/document.ts'
import { binaryDocumentPath, matchingDocumentPreviews } from './registry.ts'
import type { DocumentPreviewDefinition } from '../contract/document.ts'
import { unviewableBinaryPath } from './unviewable.ts'
import { PLAIN_BODY_ID } from '../contract/document.ts'
import { clearLineMark, loadedPages, lastLineLoaded, markLine, scrollToLine } from '../contract/lines.ts'
import css from '../TextPreview.module.css'

export { linesOf, loadedPages, lastLineLoaded, scrollToLine } from '../contract/lines.ts'
export type { LoadedPage } from '../contract/lines.ts'

/** Private registration inputs: the renderer registry as a live source. */
export interface TextPreviewInjected extends TextInjected {
  readonly sources: { readonly documentPreviews: ObservableSnapshot<readonly DocumentPreviewDefinition[]> }
}

/** The body's composed props: the tab, its navigation, the shared store and face, and copy. */
export type TextPreviewProps =
  & PropsRuntime<'sidebar.right.pane.tab'>
  & PropsRenderSlots<
    | 'sidebar.right.tab.document' | 'sidebar.right.tab.document.action' | 'sidebar.right.tab.document.actions'
    | 'sidebar.right.tab.document.unpreviewable'
  >
  & PropsRenderFactories
  & PropsStore<TextStore>
  & InjectFace<TextPreviewInjected>
  & PropsLocale<'sidebarDocumentPreview'>

interface PreviewSnapshot {
  readonly info: SidebarRightTabInfo | undefined
  readonly state: TextTabState | undefined
  readonly meta: ResourceSnapshot<WorkspaceFileStat> | undefined
  readonly definitions: readonly DocumentPreviewDefinition[]
}

const PreviewRead = UiAtom.family(propsFamily((props: TextPreviewProps) => Atom.readable((get) => {
  const info = get(props.sources.tabInfo)
  const definitions = get(props.sources.documentPreviews)
  if (info === undefined) return { info, state: undefined, meta: undefined, definitions } satisfies PreviewSnapshot
  return {
    info,
    state: get(props.store).byTab[info.tab.id],
    meta: get(props.keyedSources.resource<'file'>(info.tab.contentId)),
    definitions,
  } satisfies PreviewSnapshot
})), { name: 'sidebarDocumentPreview/preview' })

/**
 * Resolve the viewer alternatives offered for one path.
 * @param definitions - registered document implementations.
 * @param path - decoded workspace path.
 * @param unviewable - whether the suffix is a known binary the preview cannot render.
 * @returns matching implementations plus the plain-text fallback where it applies.
 */
export function documentCandidates(
  definitions: readonly DocumentPreviewDefinition[], path: string, unviewable: boolean,
): readonly DocumentPreviewDefinition[] {
  const matched = matchingDocumentPreviews(definitions, path)
  if (matched.length > 0 && binaryDocumentPath(definitions, path)) return matched
  if (matched.length === 0 && unviewable) return matched
  const fallback = definitions.find(definition => definition.id === PLAIN_BODY_ID)
  return fallback === undefined ? matched : [...matched, fallback]
}

const Message = UiSchema.TaggedEnum({ MenuOpen: { open: Schema.Boolean } })
const identityContextMenu = (_target: unknown) => <B>(builder: B): B => builder

interface ScrollState {
  body: HTMLElement | undefined
  reported: HTMLElement | undefined
  storedTop: number
}

interface EngineArgs {
  readonly tab: SidebarRightTabInfo['tab']
  readonly state: TextTabState | undefined
  readonly meta: ResourceSnapshot<WorkspaceFileStat> | undefined
  readonly file: SessionFile
  readonly selectedId: string | undefined
  readonly mode: string | undefined
  readonly sourceLines: boolean
  readonly current:
    | {
      readonly revision: number | undefined
      readonly eof: boolean
      readonly loading: boolean
      readonly failure: TextTabState['failure']
      readonly version: string | undefined
      readonly observedVersion: string | undefined
      readonly loadRevision: number
      readonly completeVersion: string | undefined
    }
    | undefined
  readonly line: number | undefined
  readonly loadedThrough: number
  readonly hasContent: boolean
  readonly canRead: boolean
  readonly changed: boolean
  readonly scroll: ScrollState
  readonly loadPage: TextPreviewProps['loadPage']
  readonly loadAll: TextPreviewProps['loadAll']
  readonly reloadPages: TextPreviewProps['reloadPages']
  readonly reloadAll: TextPreviewProps['reloadAll']
  readonly prepareRenderer: TextPreviewProps['prepareRenderer']
  readonly reload: () => void
  readonly scrolled: (tabId: TabId, offset: number) => void
  readonly navigated: (tabId: TabId, revision: number) => void
  readonly bindCommands: (commands: { refresh: () => void }) => () => void
  readonly resetResources: () => void
  readonly tabId: TabId
  readonly signal: AbortSignal
}

const PreviewEngine = Mount.make('TextPreview.Engine', { args: { value: componentProps<EngineArgs>() } },
  (body: HTMLElement, rect: { readonly value: EngineArgs }, changes) => Effect.scoped(Effect.gen(function*() {
    const initial = rect.value
    let latest = initial
    let signature = ''
    let releaseCommands = (): void => {}
    let lastSelected: string | undefined
    const args = initial

    const nextPage = (current: EngineArgs): void => {
      const state = current.state
      if (state === undefined) return
      if (!current.canRead || current.current?.loading === true || current.current?.eof === true) return
      current.loadPage(current.tabId, current.file, current.loadedThrough + 1, current.signal, current.meta?.value?.version)
    }

    const pass = (current: EngineArgs): void => {
      const { state, current: content, meta, tab, scroll } = current
      if (current.selectedId !== lastSelected) {
        lastSelected = current.selectedId
        current.resetResources()
      }
      const target = scroll.reported ?? scroll.body
      if (target === undefined) return
      // First mount reads; a body returning to a tab with content reads nothing.
      if (content === undefined && current.canRead && current.mode !== undefined && current.selectedId !== undefined) {
        if (current.mode === 'text-pages') current.loadPage(current.tabId, current.file, 1, current.signal, meta?.value?.version)
        else if (current.mode === 'bytes-complete') current.loadAll(current.tabId, current.file, current.signal, meta?.value?.version)
        else current.prepareRenderer(current.tabId, current.signal, current.selectedId, meta?.value?.version)
      }
      if (!current.hasContent || state === undefined || content === undefined) return
      if (current.mode === 'text-pages' && current.line !== undefined && content.revision !== tab.navigation.revision) return
      target.scrollTop = Math.max(target.scrollTop, state.scrollTop)
      if (current.mode === 'text-pages' && target.scrollTop + 1 < state.scrollTop
        && !content.eof && !content.loading && content.failure === undefined && current.canRead) {
        nextPage(current)
      }
      // Answer one navigation; a line the pages do not reach loads the next page.
      if (content.revision !== tab.navigation.revision) {
        if (current.line === undefined || current.mode !== 'text-pages' || !current.sourceLines) {
          current.navigated(current.tabId, tab.navigation.revision)
          return
        }
        if (current.line > current.loadedThrough && !content.eof) {
          if (!content.loading && content.failure === undefined && current.canRead) nextPage(current)
          return
        }
        const row = scrollToLine(target, current.line)
        if (row === undefined && current.line <= current.loadedThrough) return
        if (row !== undefined) markLine(target, row, current.line)
        current.navigated(current.tabId, tab.navigation.revision)
        current.scrolled(current.tabId, target.scrollTop)
        return
      }
      if (state.autoRefresh && current.changed && !content.loading && meta?.status === 'live') current.reload()
    }

    const advise = (current: EngineArgs): void => {
      const key = [
        current.tab.id, current.tab.contentId, current.tab.navigation.revision, current.line,
        current.mode, current.selectedId, current.sourceLines, current.canRead, current.hasContent,
        current.loadedThrough, current.state?.loading, current.state?.eof, current.state?.failure?.code,
        current.state?.scrollTop, current.state?.autoRefresh, current.state?.loadRevision,
        current.state?.version, current.state?.observedVersion, current.current?.revision,
        current.current?.eof, current.current?.loading, current.current?.failure?.code,
        current.current?.version, current.current?.observedVersion, current.current?.loadRevision,
        current.current?.completeVersion, current.meta?.status, current.meta?.value?.version,
        current.meta?.failure?.code, current.changed,
      ].join('|')
      if (key === signature) return
      signature = key
      pass(current)
    }

    const scroll = (): void => {
      const target = latest.scroll.reported ?? latest.scroll.body
      if (target === undefined || latest.state === undefined) return
      const atEnd = target.scrollTop >= target.scrollHeight - target.clientHeight - 1
        && target.scrollTop < latest.state.scrollTop
      if (!atEnd) latest.scrolled(latest.tabId, target.scrollTop)
      if (latest.mode === 'text-pages' && latest.current?.failure === undefined && target.clientHeight > 0
        && target.scrollTop + target.clientHeight >= target.scrollHeight - 1) nextPage(latest)
    }

    args.scroll.body = body
    if (args.scroll.reported === undefined) args.scroll.reported = body
    releaseCommands = args.bindCommands({ refresh: () =>{  latest.reload() } })
    body.addEventListener('scroll', scroll)
    advise(args)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      body.removeEventListener('scroll', scroll)
      releaseCommands()
      args.scroll.body = undefined
      if (args.scroll.reported === body) args.scroll.reported = undefined
    }))
    yield* Stream.runForEach(changes, event => Effect.sync(() => {
      latest = event.value
      if (event.value.scroll.body === undefined) event.value.scroll.body = body
      advise(event.value)
    }))
    return Component.noop
  })))

/**
 * The text type's body, registered under `sidebar.right.pane.tab` as `text`.
 */
export const TextPreview = Html.component({
  name: 'TextPreview',
  props: componentProps<TextPreviewProps>(),
  model: componentProps<{ menuOpen: boolean; scroll: ScrollState }>(),
  message: Message,
  reads: { preview: { owner: PreviewRead, select: (_model, props) => props } },
}).make({
  init: () => ({ menuOpen: false, scroll: { body: undefined, reported: undefined, storedTop: 0 } }),
  update: ($, message) => message._tag === 'MenuOpen' ? { ...$.model, menuOpen: message.open } : $.model,
  view: (h, model) => {
    const props = h.props
    const t = props.t
    const preview = h.reads.preview
    const info = preview.info
    if (info === undefined) {
      return h.div.class(css.status).children(
        h.p.class(css.statusLine).children(t('resourceUnavailable')),
      )
    }
    const { tab, panel } = info
    const state = preview.state
    const meta = preview.meta
    const file = hostFileOf(tab.contentId)
    const unviewable = unviewableBinaryPath(file.path)
    const candidates = documentCandidates(preview.definitions, file.path, unviewable)
    const selected = candidates.find(candidate => candidate.id === state?.rendererId) ?? candidates[0]
    const mode = selected?.loading
    const contentRendererId = mode === 'renderer' ? selected?.id : undefined
    const current = (state?.mode ?? 'text-pages') === mode && state?.contentRendererId === contentRendererId ? state : undefined
    const absolutePath = meta?.value?.absolutePath ?? current?.complete?.absolutePath
    const displayPath = absolutePath ?? file.path
    const fileOwner = absolutePath === undefined ? undefined : { absolutePath }
    const line = tab.navigation.params !== undefined && 'line' in tab.navigation.params ? tab.navigation.params.line : undefined
    const pages = current?.pages
    const loaded = loadedPages(pages ?? {})
    const loadedThrough = lastLineLoaded(loaded)
    const hasContent = mode === 'renderer' ? current?.version !== undefined : loaded.length > 0 || current?.complete !== undefined
    const canRead = meta?.status !== 'none'
    const observedVersion = meta?.value?.version
    const changed = (current?.version !== undefined && observedVersion !== undefined
      && observedVersion !== current.version && observedVersion !== current.observedVersion)
      || state?.resourcesDirty === true
    model.scroll.storedTop = state?.scrollTop ?? 0
    const bindScrollport = (node: HTMLElement | null): void => {
      model.scroll.reported = node ?? model.scroll.body
      if (node !== null) node.scrollTop = model.scroll.storedTop
    }
    const add = (address: string): void => { props.addResource(tab.id, address, tab.signal) }
    const set = (addresses: readonly string[]): void => {
      props.setResources(tab.id, [tab.contentId, ...addresses], tab.signal)
    }
    const rendererReload = (): void => {
      if (canRead && selected !== undefined) props.prepareRenderer(tab.id, tab.signal, selected.id, observedVersion, true)
    }
    const reload = (): void => {
      if (!canRead) return
      if (mode === 'text-pages') props.reloadPages(tab.id, file, tab.signal, observedVersion)
      else if (mode === 'bytes-complete') props.reloadAll(tab.id, file, tab.signal, observedVersion)
      else rendererReload()
    }
    const content: DocumentContent | undefined = (() => {
      if (mode === 'renderer') {
        if (current === undefined) return undefined
        const revision = current.loadRevision
        return {
          kind: 'renderer', revision,
          reload: rendererReload,
          failed: () => { props.actions.rendererFailed(tab.id, revision) },
          loaded: (version) => { props.actions.rendered(tab.id, revision, version) },
        }
      }
      if (mode === 'bytes-complete') return current?.complete === undefined ? undefined : { kind: 'bytes', data: current.complete.data }
      if (current === undefined || loaded.length === 0) return undefined
      return {
        kind: 'text',
        pages: loaded,
        text: loaded.filter(page => page.lines > 0).map(page => page.text).join('\n'),
        eof: current.eof,
      }
    })()
    const engineArgs: EngineArgs = {
      tab, state, meta, file, selectedId: selected?.id, mode, sourceLines: selected?.sourceLines === true,
      current: current === undefined ? undefined : {
        revision: current.revision,
        eof: current.eof,
        loading: current.loading,
        failure: current.failure,
        version: current.version,
        observedVersion: current.observedVersion,
        loadRevision: current.loadRevision,
        completeVersion: current.complete?.version,
      },
      line, loadedThrough, hasContent, canRead, changed, scroll: model.scroll,
      loadPage: props.loadPage, loadAll: props.loadAll, reloadPages: props.reloadPages, reloadAll: props.reloadAll,
      prepareRenderer: props.prepareRenderer, reload,
      scrolled: (tabId, offset) => { props.actions.scrolled(tabId, offset) },
      navigated: (tabId, revision) => { props.actions.navigated(tabId, revision) },
      bindCommands: commands => tab.actions.bindCommands(commands),
      resetResources: () => { set([]) },
      tabId: tab.id,
      signal: tab.signal,
    }
    const handoff = fileOwner !== undefined ? props.renderSlot(h, 'sidebar.right.tab.document.actions', fileOwner) : undefined
    const frame = {
      path: displayPath,
      pathTrigger: (props.contextMenuPart ?? identityContextMenu)({ kind: 'file', value: { sessionId: props.sessionId, path: displayPath, paneId: panel.id, ...(line === undefined ? {} : { line }) } }),
      renderFactorySlot: props.renderFactorySlot,
      openResource: (address: string) => { tab.actions.openResource(address, { replaceTab: true }) },
      url: tab.contentId,
    }
    const bodyMount = PreviewEngine({ value: engineArgs })

    if (selected === undefined && unviewable) {
      const { name: unsupportedName } = pathPartsOf(displayPath)
      return PreviewFrame(h, {
        ...frame, state: 'unsupported', renderer: undefined, handoff,
        children: h.div.class(css.body).attr('data-textpreview-body', '').children(
          h.div.class(css.empty).attr('data-textpreview-unsupported', '').children(
            FileTypeIcon(h, { props: { kind: classifyFileType(unsupportedName), size: 36, className: css.emptyIcon } }),
            h.p.class(css.emptyLine).children(t('unsupportedFile')),
            fileOwner !== undefined ? props.renderSlot(h, 'sidebar.right.tab.document.unpreviewable', fileOwner) : undefined,
          ),
        ),
      })
    }
    if (state === undefined || selected === undefined) {
      return PreviewFrame(h, {
        ...frame, state: 'loading', renderer: undefined, handoff,
        children: h.div.class(css.status).onMount(bodyMount).children(
          meta?.status === 'none'
            ? h.p.class(css.statusLine).children(t('resourceUnavailable'))
            : LoadingIndicator(h, { label: t('loading') }),
        ),
      })
    }
    const next = loadedThrough + 1
    const { name } = pathPartsOf(displayPath)
    const loadNext = (): void => {
      if (!canRead || current?.loading || current?.eof) return
      props.loadPage(tab.id, file, next, tab.signal, observedVersion)
    }
    const title = selected.title()
    const banner = (() => {
      if (meta?.failure !== undefined && hasContent) {
        return h.p.class(css.changed).attr('data-textpreview-meta-failed', meta.failure.code).children(
          h.span.children(failureLine(t, meta.failure)),
          h.button.attr('type', 'button').class(css.action).attr('data-textpreview-reload-now', '').on('click', () => { reload() }).children(t('reloadNow')),
        )
      }
      if (changed) {
        return h.p.class(css.changed).attr('data-textpreview-changed', '').children(
          h.span.children(t('changed')),
          h.button.attr('type', 'button').class(css.action).attr('data-textpreview-reload-now', '').on('click', () => { reload() }).children(t('reloadNow')),
        )
      }
      return undefined
    })()
    const viewerMenu = candidates.length > 1
      ? Menu(h, {
        props: {
          open: model.menuOpen,
          items: candidates.map(candidate => ({ id: candidate.id, label: candidate.title() })),
          selectedId: selected.id,
          align: 'end',
          portal: true,
          dense: true,
        },
        onEmit: {
          Selected: ({ id }) => { props.actions.selected(tab.id, id); return Message.MenuOpen({ open: false }) },
          RequestedClose: () => Message.MenuOpen({ open: false }),
          SearchChanged: () => undefined,
        },
        view: menu => ([
          menu.trigger(
            h.button.attr('type', 'button').class(css.tool, css.viewerTool).attr('aria-label', t('openWith'))
              .attr('title', title).attr('data-document-viewer-menu', '')
              .on('click', Message.MenuOpen({ open: !model.menuOpen })).children(title),
          ),
          ...(MenuPopup(h, menu) ?? []).map(item => item ?? undefined),
        ] as never),
      })
      : undefined
    const wrapToggle = (() => {
      if (selected.wrap !== true) return undefined
      const wrapLabelKey = state.wrap ? 'wrap.disable' : 'wrap.enable'
      const wrapPressed = state.wrap ? ('true' as const) : ('false' as const)
      const wrapIcon = state.wrap ? IconNowrapFillRegular(h, { props: {} }) : IconWrapFillRegular(h, { props: {} })
      return Tooltip(h, {
        key: 'wrap',
        props: { label: t(wrapLabelKey), side: 'bottom', delayMs: 500 },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(
            h.button.attr('type', 'button').class(css.tool).attr('aria-pressed', wrapPressed)
              .attr('aria-label', t('wrap.aria')).attr('data-textpreview-tool', 'wrap')
              .on('click', () => {
                props.actions.toggledWrap(tab.id)
                const body = model.scroll.reported ?? model.scroll.body
                if (body !== undefined) clearLineMark(body)
              })
              .children(wrapIcon),
          ),
          tip.open ? tip.popup(h.span) : undefined,
        ),
      })
    })()
    const autoLabel = t(state.autoRefresh ? 'autoRefresh.disable' : 'autoRefresh.enable')
    const autoRefresh = h.span.attr('hidden', '').children(
      Tooltip(h, {
        key: 'auto-refresh',
        props: { label: autoLabel, side: 'bottom', delayMs: 500 },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(
            h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('autoRefresh'))
              .attr('aria-pressed', state.autoRefresh ? ('true' as const) : ('false' as const)).attr('data-textpreview-tool', 'auto-refresh')
              .on('click', () => { props.actions.toggledAutoRefresh(tab.id) })
              .children(state.autoRefresh ? IconPauseOutlineRegular(h, { props: {} }) : IconPlayOutlineRegular(h, { props: {} })),
          ),
          tip.open ? tip.popup(h.span) : undefined,
        ),
      }),
    )
    const reloadControl = Tooltip(h, {
      key: 'reload',
      props: { label: t('reload'), ...(tab.refreshShortcut === undefined ? {} : { shortcutKeys: tab.refreshShortcut.keys }), side: 'bottom', delayMs: 500 },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(
          h.button.attr('type', 'button').class(css.tool).attr('aria-label', t('reload'))
            .attr('data-textpreview-tool', 'reload').attr('aria-keyshortcuts', tab.refreshShortcut?.aria)
            .on('click', () => { reload() }).children(IconRefreshOutlineRegular(h, { props: {} })),
        ),
        tip.open ? tip.popup(h.span) : undefined,
      ),
    })
    return PreviewFrame(h, {
      ...frame, state: 'text', renderer: selected.id, banner, handoff,
      tools: h.span
        .style({ display: 'contents' })
        .children(
          viewerMenu,
          wrapToggle,
          content !== undefined
            ? props.renderSlot(h, 'sidebar.right.tab.document.action', { content, tabId: tab.id, signal: tab.signal }, { entryKey: selected.id })
            : undefined,
          autoRefresh,
          reloadControl,
        ),
      children: h.div
        .class(css.body, state.wrap && css.wrap)
        .attr('data-textpreview-body', '')
        .attr('data-textpreview-wrap', state.wrap ? '' : undefined)
        .onMount(bodyMount)
        .children(
          mode !== 'renderer' && !hasContent && current?.failure === undefined
            ? LoadingIndicator(h, { label: t('loading') })
            : undefined,
          content !== undefined
            ? props.renderSlot(h, 'sidebar.right.tab.document', {
              tabId: tab.id,
              signal: tab.signal,
              navigation: tab.navigation,
              absolutePath,
              resourceAddress: tab.contentId,
              content,
              wrap: state.wrap,
              scrollportRef: bindScrollport,
              addResource: add,
              setResources: set,
            }, {
              entryKey: selected.id,
              fallback: h.p.class(css.statusLine).children(t('rendererUnavailable', { name: title })) as never,
            })
            : undefined,
          (() => {
            if (current?.failure === undefined) return undefined
            if (hasContent) {
              return h.p.class(css.statusLine).attr('data-textpreview-failed', current.failure.code).children(
                h.span.children(failureLine(t, current.failure)),
                h.button.attr('type', 'button').class(css.action).attr('data-textpreview-retry', '').on('click', () => { loadNext() }).children(t('retry')),
              )
            }
            const openRecourse = emptyFailureRecourse(current.failure) === 'open' && fileOwner !== undefined
              ? props.renderSlot(h, 'sidebar.right.tab.document.unpreviewable', fileOwner)
              : undefined
            const retryRecourse = emptyFailureRecourse(current.failure) === 'retry'
              ? h.button.attr('type', 'button').class(css.retry).attr('data-textpreview-retry', '').on('click', () => { reload() }).children(
                IconRefreshOutlineRegular(h, { props: { size: 14 } }),
                t('retry'),
              )
              : undefined
            return h.div.class(css.empty).attr('data-textpreview-failed', current.failure.code).children(
              FileTypeIcon(h, { props: { kind: classifyFileType(name), size: 36, className: css.emptyIcon } }),
              h.p.class(css.emptyLine).children(failureLine(t, current.failure)),
              openRecourse,
              retryRecourse,
            )
          })(),
          (() => {
            if (!(mode === 'text-pages' && current !== undefined && loaded.length > 0 && !current.eof && current.failure === undefined)) return undefined
            const moreContent = current.loading ? LoadingIndicator(h, { inline: true, label: t('loading') }) : t('loadMore')
            return h.button.attr('type', 'button').class(css.more).prop('disabled', current.loading)
              .attr('data-textpreview-more', '').on('click', () => { loadNext() })
              .children(moreContent)
          })(),
        ),
    })
  },
})
