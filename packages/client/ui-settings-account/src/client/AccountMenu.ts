/** Sidebar settings launcher and menu. */
import { Schema } from 'effect'
import { Html, HtmlCommand } from '@effect/ui/html'
import { componentProps, IconEllipsisOutlineMedium, IconSettingsOutlineMedium, Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import { UiSchema } from '@effect/ui'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import css from './AccountMenu.module.css'

/** Settings launcher composed by the settings shell. */
export type AccountMenuProps = ComposedProps<'settings.launcher', string, never, undefined, object, never, 'settings.account'>

const TriggerRef = Html.ref('AccountMenu.trigger', 'button')
const Message = UiSchema.TaggedEnum({ Toggle: {}, Close: {}, Select: { id: Schema.String }, Focused: {} })

/**
 * Render the sidebar's account launcher and its settings menu.
 * @param h - the native view helper.
 * @param open - whether the menu is open.
 * @returns the launcher and, while open, the menu.
 */
export const AccountMenu = Html.component({
  name: 'AccountMenu',
  props: componentProps<AccountMenuProps>(),
  model: Schema.Boolean,
  message: Message,
}).make({
  init: () => false,
  update: ($, message) => {
    if (message._tag === 'Toggle') return !$.model
    if (message._tag === 'Close') return false
    // The panel records the launcher as the focus it restores when it closes, so the
    // launcher must own focus before the panel mounts rather than after it.
    if (message._tag === 'Focused') { $.props.openSettings(); return $.model }
    return $.set(false).run(HtmlCommand.focus(TriggerRef, () => Message.Focused()))
  },
  view: (h, open) => {
    const { t } = h.props
    return h.div.class(css.root).children(
      Menu(h, {
        props: {
          open,
          side: 'top',
          portal: true,
          autoFocus: true,
          anchor: () => document.querySelector<HTMLElement>('[data-account-menu-trigger]'),
          items: [{
            id: 'settings',
            label: t('settings'),
            icon: true,
            ...(h.props.settingsShortcut === undefined ? {} : { shortcut: h.props.settingsShortcut }),
          }],
        },
        onEmit: (events) => {
          if (events._tag === 'Selected') return Message.Select({ id: events.id })
          if (events._tag === 'RequestedClose') return Message.Close()
          return undefined
        },
        view: menu => h.span.style({ display: 'contents' }).children(
          menu.trigger(
            h.button.attr('type', 'button').class(css.trigger).ref(TriggerRef)
              .attr('data-collapsed', String(!h.props.wide))
              .attr('data-account-menu-trigger', '')
              .attr('aria-label', t('menu')).attr('aria-haspopup', 'menu')
              .attr('aria-expanded', open ? 'true' as const : 'false' as const).on('click', Message.Toggle())
              .children(IconEllipsisOutlineMedium(h, { props: { size: 14 } })),
          ),
          MenuPopup(h, menu, {
            icon: iconH => IconSettingsOutlineMedium(iconH, { props: { size: 16 } }),
          }),
        ),
      }),
    )
  },
})
