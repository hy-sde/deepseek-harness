/** DSH menu policy, rendered through native Effect headless parts. */
import { Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from './props.ts'
import { MenuItemButton, MenuRow, menuIconColumns, renderMenuDecoration } from './MenuRow.tsx'
import { menuSurface } from './MenuSurface.tsx'
import { StickyMenuGroups } from './MenuGroup.tsx'
import { SubmenuPanel } from './SubmenuPanel.tsx'
import { TrackMenu, submenuEntry, submenuHidden, submenuPage } from './useMenuSubmenu.ts'
import type { MenuDom, MenuExpanded, MenuMessage, MenuLifetimeArgs } from './useMenuSubmenu.ts'
import css from './Menu.module.css'

export interface MenuItem {
  readonly id: string
  readonly label: string
  readonly disabled?: boolean | undefined
  readonly disabledReason?: string | undefined
  readonly shortcut?: { readonly keys: readonly string[]; readonly aria?: string | undefined } | undefined
  /** Metadata only: actual artwork belongs in the consumer's icon closure. */
  readonly icon?: boolean | undefined
  readonly danger?: boolean | undefined
  readonly submenu?: readonly MenuEntry[] | undefined
}
export interface MenuSeparator { readonly type: 'separator'; readonly id: string }
export interface MenuLabel { readonly type: 'label'; readonly id: string; readonly text: string }
export type MenuEntry = MenuItem | MenuSeparator | MenuLabel
export { MenuItemButton }
export type { MenuRowProps as MenuItemButtonProps } from './MenuRow.tsx'
export interface MenuSearch {
  readonly label: string
  readonly clearLabel?: string | undefined
  readonly value: string
  readonly onChange?: ((value: string) => void) | undefined
  readonly emptyMessage?: string | undefined
  readonly skipAutoFocusOnTouch?: boolean | undefined
}
export interface MenuProps {
  readonly open: boolean
  readonly items?: readonly MenuEntry[] | undefined
  readonly footer?: readonly MenuEntry[] | undefined
  readonly submenuBackLabel?: string | undefined
  readonly selectedId?: string | undefined
  readonly selectedIds?: readonly string[] | undefined
  readonly selection?: 'check' | 'fill' | undefined
  readonly onSelect?: ((id: string) => void) | undefined
  readonly onClose?: (() => void) | undefined
  readonly contextual?: boolean | undefined
  readonly exiting?: 'dismiss' | 'replace' | undefined
  readonly returnFocus?: (() => HTMLElement | null) | undefined
  readonly isExternalTrigger?: ((node: Node) => boolean) | undefined
  readonly anchor?: (() => HTMLElement | null) | undefined
  readonly anchorPoint?: { readonly x: number; readonly y: number } | undefined
  readonly autoFocus?: boolean | undefined
  readonly align?: 'start' | 'end' | undefined
  readonly side?: 'bottom' | 'top' | 'right' | undefined
  readonly portal?: boolean | undefined
  readonly closeOnPointerLeave?: boolean | undefined
  readonly dense?: boolean | undefined
  readonly compact?: boolean | undefined
  readonly minWidthFromAnchor?: boolean | undefined
  readonly search?: MenuSearch | undefined
  readonly maxVisibleRows?: number | undefined
  readonly listClassName?: string | undefined
}
interface MenuModel { readonly dom: MenuDom; readonly expanded: MenuExpanded | null }
const TriggerLifetime = Mount.make('MenuTrigger', { args: { dom: componentProps<MenuDom>() } }, (node, { dom }: { dom: MenuDom }) =>
  Effect.scoped(Effect.gen(function* () {
    const trigger = node as HTMLElement
    dom.trigger = trigger
    dom.sync?.()
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      if (dom.trigger !== trigger) return
      dom.trigger = null
      dom.sync?.()
    }))
    // The trigger anchors its popup for as long as its element lives. A body that ended
    // here would run that finalizer at mount and leave every trigger-anchored menu hidden.
    yield* Effect.never
  })).pipe(Effect.as(Component.noop)))

export const Menu = Html.component({
  name: 'Menu', props: componentProps<MenuProps>(), model: componentProps<MenuModel>(),
  message: Schema.declare<MenuMessage>((value): value is MenuMessage => typeof value === 'object' && value !== null && '_tag' in value),
  events: UiSchema.TaggedEnum({ Selected: { id: Schema.String }, RequestedClose: {}, SearchChanged: { value: Schema.String } }),
}).make({
  init: () => ({ dom: { trigger: null, popup: null, child: null, original: null, send: null, sync: null }, expanded: null }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Close': return $.emit({ _tag: 'RequestedClose' })
      case 'Select': return $.emit({ _tag: 'Selected', id: message.id })
      case 'Search': return $.emit({ _tag: 'SearchChanged', value: message.value })
      case 'Expand': return { ...$.model, expanded: message.expanded }
      case 'Layout': return $.model.expanded === null ? $.model : { ...$.model, expanded: { ...$.model.expanded, needsPage: message.needsPage } }
    }
  },
  parts: (p, model) => {
    const menuId = p.id('popup')
    const expanded = p.props.open && p.props.exiting === undefined ? model.expanded : null
    const entry = submenuEntry(p.props, expanded)
    const activeEntry = entry !== undefined && !('type' in entry) && entry.submenu !== undefined ? entry : undefined
    const value: MenuLifetimeArgs = { props: p.props, dom: model.dom, expanded, menuId }
    return {
      props: p.props, expanded, entry: activeEntry, menuId,
      parentAnchor: `--dsh-submenu-parent-${menuId}`,
      page: submenuPage(expanded), hidden: submenuHidden(expanded),
      trigger: p.part(builder => builder
        .attr('aria-haspopup', 'menu').attr('aria-expanded', p.props.open ? 'true' : 'false')
        .attr('aria-controls', p.props.open ? menuId : undefined)
        .onMount(TriggerLifetime({ dom: model.dom }))),
      popup: p.part('div', builder => builder.onMount(TrackMenu({ value }))),
      child: p.part('div', builder => builder),
      lifetime: value,
      search: p.part('input', builder => builder.on('input', ({ value }) => {
        model.dom.popup?.querySelector<HTMLElement>('[data-menu-viewport]')?.scrollTo({ top: 0 })
        p.props.search?.onChange?.(value)
        return { _tag: 'Search', value }
      })),
      clear: p.part('button', builder => builder.on('click', () => {
        p.props.search?.onChange?.('')
        model.dom.popup?.querySelector<HTMLInputElement>('[role="searchbox"]')?.focus({ preventScroll: true })
        return { _tag: 'Search', value: '' }
      })),
    }
  },
})

/** The concrete headless contract, exported without coupling consumers to implementation return types. */
export type MenuParts = Component.Headless.Parts<typeof Menu>
export interface MenuComposition<Msg, R = never> {
  readonly label?: ((h: Html.H<Msg>, item: MenuItem) => View.Content<Msg, R>) | undefined
  readonly icon?: ((h: Html.H<Msg>, item: MenuItem) => View.Content<Msg, R>) | undefined
  readonly rows?: View.Content<Msg, R> | undefined
}

/** Pure composition; rich native rows and icons remain owned by the calling view. */
export function MenuPopup<Msg, R = never>(h: Html.H<Msg>, menu: MenuParts, composition: MenuComposition<Msg, R> = {}) {
  const props = menu.props
  if (!props.open) return null
  const visible = props.exiting === undefined && !menu.page
  const renderEntries = (entries: readonly MenuEntry[]) => {
    const columns = menuIconColumns(entries, props.contextual === true)
    return entries.map(entry => 'type' in entry ? renderMenuDecoration(h, entry) : MenuRow(h, {
      ...entry, selected: entry.id === props.selectedId || props.selectedIds?.includes(entry.id) === true,
      selection: props.selection, reserveIcon: columns.has(entry),
      hasSubmenu: (entry.submenu?.length ?? 0) > 0,
      expanded: menu.entry?.id === entry.id && !menu.hidden,
    }, { label: composition.label?.(h, entry), icon: composition.icon?.(h, entry) }))
  }
  const rows = [
    h.div.attr('data-menu-viewport', '').class(css.viewport).attr('role', 'presentation')
      .onMount(StickyMenuGroups()).children(renderEntries(props.items ?? []), composition.rows),
    props.footer?.length ? h.div.class(css.footer).attr('role', 'presentation').children(renderEntries(props.footer)) : null,
  ]
  // The search box, its status line and the filtered rows replace the plain list while filtering.
  const searchBlock = (() => {
    const search = props.search
    if (search === undefined) return rows
    const clear = search.clearLabel === undefined
      ? null
      : menu.clear(h.button).attr('type', 'button').attr('aria-label', search.clearLabel).children('×')
    const emptyStatus = search.emptyMessage !== undefined && (props.items?.length ?? 0) === 0
      ? h.div.attr('role', 'status').class(css.searchStatus).children(search.emptyMessage)
      : null
    return [
      h.div.attr('data-menu-search', '').class(css.search).children(
        menu.search(h.input).attr('role', 'searchbox').attr('aria-label', search.label)
          .attr('placeholder', search.label).value(search.value),
        clear,
      ),
      emptyStatus,
      h.div.attr('data-menu-rows', '').class(css.searchRows).attr('role', visible ? 'menu' : undefined).children(rows),
    ]
  })()
  const card = menu.popup(menuSurface(h, {
    compact: props.compact === true ? true : undefined, id: menu.menuId,
    phase: props.contextual ? props.exiting ?? 'enter' : undefined,
    className: [css.list, css.scrollable, props.dense ? css.denseList : '', props.compact ? css.compactList : '',
      menu.page ? css.parentPage : '', props.portal ? css.portal : '', !props.portal && props.side === 'top' ? css.sideTop : '',
      !props.portal && props.align === 'end' ? css.alignEnd : '', props.listClassName ?? ''].join(' '),
    style: {
      'position-anchor': `--dsh-menu-trigger-${menu.menuId}`,
      '--dsh-menu-visible-rows': props.maxVisibleRows,
    },
  })).attr('data-menu-exiting', props.exiting).attr('data-anchor-side', props.portal ? props.side ?? 'bottom' : undefined)
    .attr('data-anchor-align', props.portal ? props.align ?? 'start' : undefined)
    .attr('data-match-anchor-width', props.portal && props.minWidthFromAnchor ? '' : undefined)
    .attr('data-context-menu', props.contextual ? '' : undefined)
    .attr('data-menu-popup', visible && props.search ? '' : undefined)
    .attr('role', visible && !props.search ? 'menu' : undefined).attr('aria-hidden', visible ? undefined : 'true')
    .children(
      menu.entry ? h.span.attr('aria-hidden', 'true').class(css.submenuAnchor).style({ 'anchor-name': menu.parentAnchor } as Html.Style) : null,
      searchBlock,
    )
  if (props.portal) card.popover('manual', true)
  if (props.anchorPoint) {
    const point = props.anchorPoint
    card.style({ left: `${point.x}px`, top: `${point.y}px` })
  }
  return [card, ...(menu.entry && props.exiting === undefined ? [SubmenuPanel(h, menu, composition)] : [])]
}
