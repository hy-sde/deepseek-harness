/**
 * Language preference row registered into the General section item slot
 * (figma 501:30011 'Setting-Cell'): title + selector pill opening the locale
 * menu. Registered by this package — the locale feature owns its own
 * settings surface.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconChevronDownOutlineRegular, Menu, MenuPopup } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { LanguageRowState, LanguageRowStore } from './settings-store.ts'
import css from './LanguageRow.module.css'

/** Injected business face: the preference write (t rides the standard locale seat). */
export interface LanguageRowInjected {
  /** Switch the active locale (a registered locale id). */
  setLocale: (id: string) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type LanguageRowComponentProps = ComposedProps<
  'settings.general.item', string, never, LanguageRowStore, LanguageRowInjected, never, 'settings.locale'
>

const StateRead = atomRead('LanguageRow.state', (state: LanguageRowState) => state)

/** Open-menu state and the two user gestures that leave it. */
const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  Schema.Struct({ _tag: Schema.Literal('Close') }),
  Schema.Struct({ _tag: Schema.Literal('Select'), id: Schema.String }),
])

/**
 * Render the Language row.
 */
export const LanguageRow = Html.component({
  name: 'LanguageRow',
  props: componentProps<LanguageRowComponentProps>(),
  model: Schema.Boolean,
  message: Message,
  reads: { state: { owner: StateRead, select: (_model, props) => props.store } },
}).make({
  init: () => false,
  update: ($, message) => {
    if (message._tag === 'Toggle') return !$.model
    if (message._tag === 'Select') {
      $.props.setLocale(message.id)
      return false
    }
    return false
  },
  view: (h, open) => {
    const { t } = h.props
    const { active, options } = h.reads.state
    const activeLabel = options.find(option => option.id === active)?.label ?? active
    return h.div.class(css.row).children(
      h.div.class(css.rowText).children(h.div.class(css.title).children(t('language.title'))),
      Menu(h, {
        props: {
          open,
          items: options.map(option => ({ id: option.id, label: option.label })),
          selectedId: active,
          align: 'end',
          portal: true,
        },
        onEmit: {
          RequestedClose: () => ({ _tag: 'Close' }),
          Selected: ({ id }) => ({ _tag: 'Select', id }),
          SearchChanged: () => undefined,
        },
        view: menu => h.span.style({ display: 'contents' }).children(
          menu.trigger(h.button.attr('type', 'button').class(css.selector)
            .attr('aria-haspopup', 'menu').attr('aria-expanded', open ? 'true' : 'false')
            .on('click', { _tag: 'Toggle' }).children(
              activeLabel,
              IconChevronDownOutlineRegular(h, { props: { className: css.chevron } }),
            )),
          MenuPopup(h, menu),
        ),
      }),
    )
  },
})
