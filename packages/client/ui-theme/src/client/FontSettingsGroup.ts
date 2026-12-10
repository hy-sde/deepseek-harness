/**
 * Font settings registered into the General section item slot: the text
 * font-size row, whose disclosure button expands a region holding the font
 * row for each role and the code and terminal size rows. The region starts
 * collapsed on every mount.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { FontRole } from '../theme-settings.ts'
import type { FontRowStore } from './settings-store.ts'
import { FontFamilyRow } from './FontFamilyRow.ts'
import { FontSizeRow } from './FontSizeRow.ts'
import css from './FontSettingsGroup.module.css'

/** Injected business face: font writes by role. */
export interface FontSettingsInjected {
  /** Change one role's font list (normalized by the theme service). */
  setFontFamily: (role: FontRole, value: string) => void
  /** Change one role's font size (integer px within its FONT_SIZE_SPECS range). */
  setFontSize: (role: FontRole, px: number) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type FontSettingsGroupProps = ComposedProps<
  'settings.general.item', string, never, FontRowStore, FontSettingsInjected, never, 'settings.theme'
>

/**
 * Render the text font-size row and its expandable font settings.
 */
export const FontSettingsGroup = Html.component({
  name: 'FontSettingsGroup',
  props: componentProps<FontSettingsGroupProps>(),
  model: Schema.Boolean,
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  ]),
}).make({
  init: () => false,
  update: $ => !$.model,
  view: (h, open) => {
    const shared = h.props
    const regionId = h.id('font-settings')
    const family = (role: FontRole) => FontFamilyRow(h, {
      key: role,
      props: { ...shared, role, setFontFamily: (value: string) => { shared.setFontFamily(role, value) } },
    })
    const size = (role: FontRole, expander?: { open: boolean; controls: string }) => FontSizeRow(h, {
      key: role,
      props: { ...shared, role, expander, setFontSize: (px: number) => { shared.setFontSize(role, px) } },
      onEmit: { ToggleExpand: () => ({ _tag: 'Toggle' as const }) },
    })
    return h.div.class(css.group).children(
      size('text', { open, controls: regionId }),
      open
        ? h.div.attr('id', regionId).children(
          family('text'),
          family('code'),
          size('code'),
          family('terminal'),
          size('terminal'),
        )
        : null,
    )
  },
})
