/** Native row presentation shared by structured and consumer-composed menus. */
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Schema } from 'effect'
import { componentProps } from './props.ts'
import type { MenuEntry, MenuItem, MenuLabel, MenuSeparator } from './Menu.tsx'
import { IconCheckOutlineRegular, IconChevronRightOutlineRegular } from './icons/index.ts'
import { ShortcutKeys } from './ShortcutKeys.tsx'
import { Tooltip } from './Tooltip.tsx'
import { ariaExpandedAttr } from './aria.ts'
import css from './Menu.module.css'

export interface MenuRowProps {
  readonly label: string
  readonly shortcut?: MenuItem['shortcut'] | undefined
  readonly current?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly disabledReason?: string | undefined
  readonly danger?: boolean | undefined
  readonly separatorBefore?: boolean | undefined
  readonly selected?: boolean | undefined
  readonly selection?: 'check' | 'fill' | undefined
  readonly reserveIcon?: boolean | undefined
  readonly decorativeIcon?: boolean | undefined
  readonly hasSubmenu?: boolean | undefined
  readonly expanded?: boolean | undefined
  readonly id?: string | undefined
  readonly back?: boolean | undefined
}

/** Pure builder: event handlers and rich content retain the consumer's message owner. */
export function MenuRow<Msg, R = never>(h: Html.H<Msg>, props: MenuRowProps, options: {
  readonly label?: View.Content<Msg, R> | undefined
  readonly icon?: View.Content<Msg, R> | undefined
  readonly decorate?: ((button: Html.Element<Msg, R, Html.EventsOf<'button'>, HTMLButtonElement, 'button'>) => Html.Element<Msg, R, Html.EventsOf<'button'>, HTMLButtonElement, 'button'>) | undefined
} = {}) {
  const explained = props.disabled === true && props.disabledReason !== undefined
  // An icon drawn for decoration is hidden from assistive technology; a content icon is not.
  const decorativeHidden = props.decorativeIcon === false ? undefined : 'true'
  const iconSlot = options.icon === undefined && !props.reserveIcon
    ? null
    : h.span.class(css.itemIcon).attr('aria-hidden', decorativeHidden).children(options.icon)
  const button = h.button.attr('type', 'button').attr('role', 'menuitem')
    .attr('data-menu-item-id', props.id).attr('data-menu-back', props.back ? '' : undefined)
    .class(css.item, props.selected === true && (props.selection === 'fill' ? css.selectedFill : css.selected), props.danger === true && css.danger)
    .prop('disabled', props.disabled === true && !explained)
    .attr('aria-disabled', explained ? 'true' : undefined)
    .attr('aria-description', explained ? props.disabledReason : undefined)
    .attr('aria-keyshortcuts', props.shortcut?.aria).attr('aria-current', props.current ? 'page' : undefined)
    .attr('aria-haspopup', props.hasSubmenu ? 'menu' : undefined)
    .attr('aria-expanded', ariaExpandedAttr(props.hasSubmenu === true, props.expanded === true))
    .children(
      iconSlot,
      h.span.class(css.itemLabel).children(options.label ?? props.label),
      props.shortcut === undefined ? null : h.span.attr('aria-hidden', 'true').class(css.shortcut).children(
        ShortcutKeys(h, { keys: props.shortcut.keys, className: css.shortcutKeys }),
      ),
      props.selected && props.selection !== 'fill' ? IconCheckOutlineRegular(h, { props: { className: css.check } }) : null,
      props.hasSubmenu ? h.span.attr('aria-hidden', 'true').children(IconChevronRightOutlineRegular(h, { props: { className: css.check } })) : null,
    )
  const decorated = options.decorate?.(button) ?? button
  return h.div.class(css.itemWrap).children(
    props.separatorBefore ? h.div.class(css.separator).attr('role', 'separator') : null,
    Tooltip(h, {
      key: props.id ?? props.label,
      props: { label: props.disabledReason ?? '', disabled: !explained, side: 'bottom', delayMs: 500, maxWidth: 300 },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(decorated),
        tip.open ? tip.popup(h.span) : null,
      ),
    }),
  )
}

export const MenuItemButton = Html.component({
  name: 'MenuItemButton', props: componentProps<MenuRowProps>(), model: Schema.Struct({}),
  message: Schema.Literal('Select'), events: Schema.Struct({ _tag: Schema.Literal('Selected') }),
  slots: ['label', 'icon'],
}).make({
  init: () => ({}),
  update: $ => $.props.disabled ? $.model : $.emit({ _tag: 'Selected' }),
  view: h => MenuRow(h, h.props, {
    label: h.slots.label, icon: h.slots.icon,
    decorate: button => button.on('click', 'Select'),
  }),
})

export function menuIconColumns(entries: readonly MenuEntry[], contextual: boolean): ReadonlySet<MenuEntry> {
  const aligned = new Set<MenuEntry>()
  if (!contextual) return aligned
  let group: MenuEntry[] = []
  const finish = (): void => {
    if (group.some(entry => !('type' in entry) && entry.icon === true)) for (const entry of group) aligned.add(entry)
    group = []
  }
  for (const entry of entries) {
    if ('type' in entry && entry.type === 'separator') finish()
    else group.push(entry)
  }
  finish()
  return aligned
}

export function renderMenuDecoration<Msg>(h: Html.H<Msg>, entry: MenuSeparator | MenuLabel) {
  return entry.type === 'separator' ? h.div.key(entry.id).class(css.separator).attr('role', 'separator')
    : h.div.key(entry.id).class(css.label).attr('role', 'presentation').children(entry.text)
}
