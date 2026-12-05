/** Child composition stays mounted while CSS switches between side and single-panel layouts. */
import { Html } from '@effect/ui/html'
import type { MenuComposition, MenuParts } from './Menu.tsx'
import { MenuRow, menuIconColumns, renderMenuDecoration } from './MenuRow.tsx'
import { IconChevronLeftOutlineRegular } from './icons/index.tsx'
import { menuSurface } from './MenuSurface.tsx'
import css from './Menu.module.css'

export function SubmenuPanel<Msg, R = never>(h: Html.H<Msg>, menu: MenuParts, composition: MenuComposition<Msg, R>) {
  const entry = menu.entry
  if (entry?.submenu === undefined) return null
  const props = menu.props
  const columns = menuIconColumns(entry.submenu, props.contextual === true)
  return menu.child(menuSurface(h, {
    compact: props.compact === true ? true : undefined,
    className: [css.submenu, css.scrollable, props.dense ? css.denseList : '', props.compact ? css.compactList : ''].join(' '),
    style: { '--dsh-submenu-parent': menu.parentAnchor, visibility: menu.hidden ? 'hidden' : undefined },
  })).key(entry.id).popover('manual', true).attr('role', 'menu')
    .attr('data-submenu-layout', menu.expanded?.needsPage === null ? undefined : menu.page ? 'page' : 'side')
    .attr('data-contextual', props.contextual ? '' : undefined)
    .children(
      menu.page ? [
        MenuRow(h, { label: props.submenuBackLabel ?? entry.label, back: true }, {
          icon: IconChevronLeftOutlineRegular(h, { props: { className: css.check } }),
        }),
        h.div.class(css.separator).attr('role', 'separator'),
      ] : null,
      h.div.class(css.viewport).attr('role', 'presentation').children(entry.submenu.map(sub => 'type' in sub
        ? renderMenuDecoration(h, sub) : MenuRow(h, { ...sub, reserveIcon: columns.has(sub) }, {
          label: composition.label?.(h, sub), icon: composition.icon?.(h, sub),
        }))),
    )
}
