/** Shared native renderer for Client menu contributions. */
import { Command, Component } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Menu, MenuPopup, Toast, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { Shortcuts, ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { createMenuStore, MenuState } from './store.ts'
import type { MenuActionView } from './types.ts'
import { isContextMenuTrigger } from './external-trigger.ts'

/** Props composing an icon renderer into menu rows: the icon family is keyed by the action's icon key. */
export interface MenuOverlayInjected {
  sources: { catalog: Shortcuts['catalog'] }
  close: () => void
  returnFocus: (() => HTMLElement | null) | undefined
  select: (id: string) => void
}

type RenderSlot = PropsRenderSlots<'contextMenu.content' | 'contextMenu.icon'>['renderSlot']

/**
 * Project resolved actions into native menu rows, collecting their icon content.
 * @param h - the overlay's native HTML helper.
 * @param actions - plain presentation.
 * @param catalog - effective user shortcuts.
 * @param renderSlot - owner-authorized keyed icon renderer.
 * @param icons - receives each row's rendered icon by entry id.
 * @returns Existing Menu entries.
 */
export function menuEntries<Msg>(
  h: Html.H<Msg>, actions: readonly MenuActionView[], catalog: readonly ShortcutCatalogEntry[],
  renderSlot: RenderSlot, icons: Map<string, View.Content<Msg>>,
): MenuEntry[] {
  return actions.flatMap((action) => {
    const shortcut = catalog.find(entry => entry.id === action.commandId)
    if (action.icon !== undefined) icons.set(action.id, renderSlot(h, 'contextMenu.icon', { icon: action.icon }, { entryKey: action.icon.key }))
    const item: MenuEntry = { id: action.id, label: action.label,
      ...(shortcut === undefined ? {} : { shortcut: { keys: shortcut.keys, aria: shortcut.aria } }),
      ...(action.disabled === undefined ? {} : { disabled: action.disabled }),
      ...(action.danger === undefined ? {} : { danger: action.danger }),
      ...(action.icon === undefined ? {} : { icon: true }),
      ...(action.children === undefined ? {} : { submenu: menuEntries(h, action.children, catalog, renderSlot, icons) }),
    }
    return action.separatorBefore ? [{ type: 'separator', id: `${action.id}:separator` }, item] : [item]
  })
}

type Props = PropsRuntime<'shell.overlay'> & PropsRenderFactories & PropsStore<ReturnType<typeof createMenuStore>>
  & PropsRenderSlots<'contextMenu.content' | 'contextMenu.icon'> & InjectFace<MenuOverlayInjected> & PropsLocale<'contextMenu'>

const StateRead = atomRead('MenuOverlay.state', (state: MenuState) => state)
const CatalogRead = atomRead('MenuOverlay.catalog', (catalog: readonly ShortcutCatalogEntry[]) => catalog)

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/**
 * Context menu overlay bound to the registered popup state, catalog, and resolved actions.
 * @param props - registered state, target-specific legacy rows, and resolved actions.
 * @returns one menu and persistent feedback.
 */
export const MenuOverlay = Html.component({
  name: 'MenuOverlay',
  props: componentProps<Props>(),
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Close') }),
    Schema.Struct({ _tag: Schema.Literal('Select'), id: Schema.String }),
    Schema.Struct({ _tag: Schema.Literal('NoticeDone') }),
  ]),
  reads: {
    state: { owner: StateRead, select: (_model, props) => props.store },
    catalog: { owner: CatalogRead, select: (_model, props) => props.sources.catalog },
  },
}).make({
  init: () => ({}),
  update: ($, message) => {
    switch (message._tag) {
      case 'Close': return $.run(forwardVoid('MenuOverlay.close', () => { $.props.close() }))
      case 'Select': {
        const select = $.props.select
        const id = message.id
        return $.run(forwardVoid('MenuOverlay.select', () => { select(id) }))
      }
      case 'NoticeDone': {
        const actions = $.props.actions
        return $.run(forwardVoid('MenuOverlay.noticeDone', () => { actions.notify(null) }))
      }
    }
  },
  view: (h) => {
    const state = h.reads.state
    const icons = new Map<string, View.Content<never>>()
    const items = state.items.filter(item => !item.afterContent)
    const footer = state.items.filter(item => item.afterContent)
    const target = state.target
    const content = target === null
      ? h.text('')
      : h.props.renderSlot(h, 'contextMenu.content', { target, dismiss: h.props.close }, { entryKey: target.kind })
    let exiting: 'replace' | 'dismiss' | undefined
    if (state.closing) exiting = state.replacing ? 'replace' : 'dismiss'
    const menu = Menu(h, {
      key: `menu:${state.occurrence}`,
      props: {
        open: target !== null, portal: true, autoFocus: true, contextual: true,
        submenuBackLabel: h.props.t('back'), isExternalTrigger: isContextMenuTrigger,
        exiting,
        anchorPoint: state.point, returnFocus: h.props.returnFocus,
        items: menuEntries(h, items, h.reads.catalog, h.props.renderSlot, icons),
        footer: menuEntries(h, footer, h.reads.catalog, h.props.renderSlot, icons),
      },
      onEmit: {
        RequestedClose: () => ({ _tag: 'Close' as const }),
        Selected: ({ id }) => ({ _tag: 'Select' as const, id }),
        SearchChanged: () => undefined,
      },
      view: parts => h.span.style({ display: 'contents' }).children(MenuPopup(h, parts, {
        rows: h.span.style({ display: 'contents' }).children(content),
        icon: (_h, item) => h.span.style({ display: 'contents' }).children(icons.get(item.id) ?? null),
      })),
    })
    const notice = state.notice
    const noticeToneProp = notice?.success === true ? { tone: 'success' as const } : {}
    const noticeActionsProp = notice?.action === undefined ? {} : { actions: [notice.action] }
    return h.span.style({ display: 'contents' }).children(
      menu,
      notice === null ? null : Toast(h, {
        key: `notice:${notice.id}`,
        props: {
          text: notice.text,
          ...noticeToneProp,
          ...noticeActionsProp,
        },
        onEmit: { Done: () => ({ _tag: 'NoticeDone' as const }) },
      }),
    )
  },
})
