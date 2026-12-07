/**
 * The navigator's show/hide control, at the end of a document preview's header
 * through its Factory; the `files` page's tree is always shown and has none.
 */
import { Component, Mount } from '@effect/ui'
import type { Atom } from 'effect/reactivity'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { selectSessionDirectory } from '@deepseek-ai/dsh-api-session-controller/client/directories'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { componentProps, IconFolderCloseRegular, IconFolderOpenRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { FilesInjected } from './face.ts'
import type { createFilesStore, FilesState } from './store.ts'
import type {} from './locales.ts'
import css from './FilesBody.module.css'

/** The tab whose pane's navigator this control toggles. */
export interface NavigatorToggleInput {
  readonly tabInfo: Atom.Atom<SidebarRightTabInfo | undefined>
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotFactoryMap {
    /** Show or hide the pane's workspace tree; absent without a working directory. */
    'sidebar.files.navigator.toggle': {
      scope: 'session'
      props: NavigatorToggleInput
      store: ReturnType<typeof createFilesStore>
      locale: 'sidebarFiles'
      inject: Pick<FilesInjected, 'toggleDrawn'>
    }
  }
}

const infoRead = atomRead('NavigatorToggle.info', (value: SidebarRightTabInfo | undefined) => value)
const sessionsRead = atomRead('NavigatorToggle.sessions', (value: SessionListState) => value)
const storeRead = atomRead('NavigatorToggle.store', (value: FilesState) => value)

/** Register the drawn control with the face, and clear it on release. */
const ToggleDrawn = Mount.make('FilesNavigatorToggleDrawn', {
  args: { paneId: Schema.String, toggleDrawn: componentProps<FilesInjected['toggleDrawn']>() },
}, (node: HTMLElement, initial: { readonly paneId: string; readonly toggleDrawn: FilesInjected['toggleDrawn'] }) => Effect.sync(() => {
  initial.toggleDrawn(initial.paneId as never, node)
  return Component.noop
}))

/**
 * Show or hide the pane's navigator.
 * @param h - the owning component's native HTML helper.
 * @param props - the tab's information, pane records, face registration, and copy.
 * @returns the toggle, or nothing without a workspace.
 */
export const NavigatorToggle = Html.component({
  name: 'FilesNavigatorToggle',
  props: componentProps<FactoryComponentPropsOf<'sidebar.files.navigator.toggle'>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    info: { owner: infoRead, select: (_model, props) => props.tabInfo },
    sessions: { owner: sessionsRead, select: (_model, props) => props.sources.sessions },
    store: { owner: storeRead, select: (_model, props) => props.store },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const info = h.reads.info
    const cwd = info === undefined ? undefined : selectSessionDirectory(h.reads.sessions, h.props.sessionId)
    const open = info === undefined ? false : h.reads.store.byPane[info.panel.id]?.open === true
    if (cwd === undefined || info === undefined) return h.text('')
    const panel = info.panel
    const label = h.props.t(open ? 'navigator.hide' : 'navigator.show')
    return Tooltip(h, {
      props: { label, side: 'bottom', delayMs: 500 },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(h.button
          .attr('type', 'button').class(css.tool).attr('aria-label', label)
          .attr('aria-expanded', open ? 'true' : 'false').attr('data-files-navigator-toggle', '')
          .onMount(ToggleDrawn({ paneId: panel.id, toggleDrawn: h.props.toggleDrawn }))
          .on('click', () => { h.props.actions.shown(panel.id, !open); return undefined })
          .children(open ? IconFolderOpenRegular(h, { props: {} }) : IconFolderCloseRegular(h, { props: {} }))),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})
