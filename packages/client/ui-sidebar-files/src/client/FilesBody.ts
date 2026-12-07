/**
 * The `files` page: a file browser with no file chosen yet. Its header spans the
 * page — the workspace root's path, the tree's reload, the search toggle, and
 * the directory actions — with the pane's navigator below it.
 */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import {
  IconPauseOutlineRegular, IconPlayOutlineRegular, IconRefreshOutlineRegular, IconSearchOutlineRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore,
} from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInjected, SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { FilesInjected } from './face.ts'
import type {} from './FileNavigator.ts'
import type {} from './locales.ts'
import type { createFilesStore, FilesState } from './store.ts'
import css from './FilesBody.module.css'

/** The page's composed props. */
export type FilesBodyProps =
  & PropsRuntime<'sidebar.right.pane.tab'>
  & PropsRenderSlots<'sidebar.right.tab.files.actions'>
  & PropsRenderFactories
  & PropsStore<ReturnType<typeof createFilesStore>>
  & InjectFace<FilesInjected>
  & InjectFace<SidebarRightTabInjected>
  & PropsLocale<'sidebarFiles'>

const infoRead = atomRead('FilesBody.info', (value: SidebarRightTabInfo | undefined) => value)
const sessionsRead = atomRead('FilesBody.sessions', (value: SessionListState) => value)
const storeRead = atomRead('FilesBody.store', (value: FilesState) => value)

/** Bind the page's refresh command while it draws. */
const BindCommands = Mount.make('FilesBodyBindCommands', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    void node
    const { tab, refresh } = raw.config as { readonly tab: SidebarRightTabInfo['tab']; readonly refresh: () => void }
    const release = tab.actions.bindCommands({ refresh })
    yield* Effect.addFinalizer(() => Effect.sync(release))
    return Component.noop
  })))

/** Register the tab beside the pane's tree while the page draws. */
const PlaceBeside = Mount.make('FilesBodyPlaceBeside', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    void node
    const place = raw.config as (tabId: string) => () => void
    const release = place('')
    yield* Effect.addFinalizer(() => Effect.sync(release))
    return Component.noop
  })))

/**
 * The `files` page body.
 * @param h - the owning component's native HTML helper.
 * @param props - composed slot props.
 * @returns the header above the pane's navigator, or the workspace line.
 */
export const FilesBody = Html.component({
  name: 'FilesBody',
  props: componentProps<FilesBodyProps>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    info: { owner: infoRead, select: (_model, props) => props.sources.tabInfo },
    sessions: { owner: sessionsRead, select: (_model, props) => props.sources.sessions },
    store: { owner: storeRead, select: (_model, props) => props.store },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    if (info === undefined) return h.text('')
    const { tab, panel } = info
    const cwd = selectSessionDirectory(h.reads.sessions, h.props.sessionId)
    if (cwd === undefined) {
      return h.div.class(css.status).attr('data-files-state', 'no-workspace').children(
        h.p.class(css.statusLine).children(h.props.t('noWorkspace')),
      )
    }
    const pane = h.reads.store.byPane[panel.id]
    const autoRefresh = pane?.tree?.root === cwd ? pane.tree.autoRefresh : undefined
    const searchBarOpen = pane?.searchBarOpen === true
    const automatic = autoRefresh ?? true
    const onOpen = (address: string): void => {
      if (panel.isFloating) tab.actions.openResource(address)
      else tab.actions.openResource(address, { paneId: panel.id })
    }
    const path = h.span
      .class(css.path)
      .attr('data-files-path', '')
      .attr('title', cwd)
      .children(cwd)
    const header = h.div.class(css.header).children(
      (h.props.contextMenuPart ?? (() => builder => builder))({ kind: 'directory', value: { sessionId: h.props.sessionId, path: cwd } })(path),
      h.span.attr('hidden', '').children(h.button
        .attr('type', 'button').class(css.tool).attr('aria-label', h.props.t('autoRefresh'))
        .attr('aria-pressed', automatic ? 'true' : 'false').prop('disabled', autoRefresh === undefined)
        .attr('data-files-auto-refresh', '').attr('title', h.props.t(automatic ? 'autoRefresh.disable' : 'autoRefresh.enable'))
        .on('click', () => { h.props.setAutoRefresh(panel.id, !automatic); return undefined })
        .children(automatic ? IconPauseOutlineRegular(h, { props: {} }) : IconPlayOutlineRegular(h, { props: {} }))),
      Tooltip(h, {
        props: { label: h.props.t('reload'), side: 'bottom', delayMs: 500, ...(tab.refreshShortcut?.keys === undefined ? {} : { shortcutKeys: tab.refreshShortcut.keys }) },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button.attr('type', 'button').class(css.tool).attr('aria-label', h.props.t('reload'))
            .attr('aria-keyshortcuts', tab.refreshShortcut?.aria).attr('data-files-reload', '')
            .on('click', () => { h.props.refresh(panel.id); return undefined })
            .children(IconRefreshOutlineRegular(h, { props: {} }))),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
      Tooltip(h, {
        props: { label: h.props.t('search.placeholder'), side: 'bottom', delayMs: 500 },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button.attr('type', 'button').class(css.tool).attr('aria-label', h.props.t('search.placeholder'))
            .attr('aria-expanded', searchBarOpen ? 'true' : 'false').attr('data-files-search-toggle', '')
            .on('click', () => {
              if (searchBarOpen) h.props.actions.searchBarShown(panel.id, false)
              else h.props.focus(panel.id)
              return undefined
            })
            .children(IconSearchOutlineRegular(h, { props: {} }))),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
      h.div.class(css.externalActions).children(h.props.renderSlot(h, 'sidebar.right.tab.files.actions', { absolutePath: cwd })),
    )
    const navigator = h.props.renderFactorySlot(h, 'sidebar.files.navigator', {
      tabInfo: h.props.sources.tabInfo, page: true, onOpen,
    })
    return h.div
      .class(css.page)
      .attr('data-files-page', '')
      .onMount(BindCommands({ config: { tab, refresh: () => { h.props.refresh(panel.id) } } }))
      .onMount(PlaceBeside({ config: () => h.props.placeBeside(tab.id) }))
      .children(
        header,
        h.div.class(css.content).attr('data-files-content', '').attr('data-files-navigator-row', '').children(navigator),
      )
  },
})
