/** Live Browser tab title from the Browser store. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import { Atom } from 'effect/reactivity'
import { IconGlobeOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInfo, SidebarRightTabInjected } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { currentBrowserTarget } from '../BrowserPersistence.ts'
import type { BrowserTabState } from '../BrowserPersistence.ts'
import type { TabId } from '@deepseek-ai/dsh-client-ui-dockkit'
import type { BrowserStore, BrowserState } from '../store.ts'
import css from './Browser.module.css'

/** Browser title props assembled by the Sidebar title seat. */
export type BrowserTitleProps = PropsRuntime<'sidebar.right.pane.tab.title'> & PropsStore<BrowserStore> & PropsLocale<'sidebarBrowser'> & InjectFace<SidebarRightTabInjected>

const infoRead = atomRead('BrowserTitle.info', (value: SidebarRightTabInfo | undefined) => value)
const SavedAtoms = propsFamily((store: Atom.Atom<BrowserState>) => Atom.family((id: string) => Atom.map(store,
  (state: BrowserState) => state.byTab[id as TabId])))
const SavedRead = atomRead('BrowserTitle.saved', (state: BrowserTabState | undefined) => state)

/** The icon and current page title. */
const BrowserTitleInner = Html.component({
  name: 'BrowserTitleInner',
  props: componentProps<{ readonly store: Atom.Atom<BrowserState>; readonly tabId: string; readonly title: string }>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { saved: { owner: SavedRead, select: (_model, props) => SavedAtoms(props.store)(props.tabId) } },
}).make({
  init: () => null,
  update: $ => $.model,
  // The chip spaces `gap` between the glyph and the label, so this wrapper must
  // add no box of its own.
  view: h => h.span.style({ display: 'contents' }).children(
    IconGlobeOutlineRegular(h, { props: { className: css.titleIcon } }),
    h.reads.saved === undefined ? h.text(h.props.title) : h.text(currentBrowserTarget(h.reads.saved)?.title ?? h.props.title),
  ),
})

/** Read the tab occurrence and render the live title. */
export const BrowserTitle = Html.component({
  name: 'BrowserTitle',
  props: componentProps<BrowserTitleProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { info: { owner: infoRead, select: (_model, props) => props.sources.tabInfo } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    if (info === undefined) return h.text('')
    return BrowserTitleInner(h, { key: String(info.tab.id), props: { store: h.props.store, tabId: String(info.tab.id),
      title: info.tab.title } })
  },
})
