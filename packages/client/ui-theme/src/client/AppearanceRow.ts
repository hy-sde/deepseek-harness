/**
 * Appearance preference row registered into the General section item slot
 * (figma 501:30012 'Frame 2117131228'): title + three preference cubes.
 * Registered by this package — the theme feature owns its own settings
 * surface. Selection follows the persisted preference, never the resolved
 * active theme.
 */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconDarkOutlineMedium, IconFollowsystemOutlineMedium, IconLightOutlineMedium,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ThemePreference } from '../theme-settings.ts'
import type { ThemeKey } from './locales.ts'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { AppearanceRowState, AppearanceRowStore } from './settings-store.ts'
import css from './AppearanceRow.module.css'

/** Injected business face: the preference write (t rides the standard locale seat). */
export interface AppearanceRowInjected {
  /** Switch the theme preference. */
  setTheme: (id: ThemePreference) => void
}

/** Full component props: runtime share + store share + locale seat + injected face. */
export type AppearanceRowComponentProps = ComposedProps<
  'settings.general.item', string, never, AppearanceRowStore, AppearanceRowInjected, never, 'settings.theme'
>

const PreferenceRead = atomRead('AppearanceRow.preference', (state: AppearanceRowState) => state.preference)

/** Cube order and icons (figma 501:30015-30017: Light, Dark, System). */
const CUBES: readonly { id: ThemePreference; labelKey: ThemeKey; Icon: typeof IconLightOutlineMedium }[] = [
  { id: 'light', labelKey: 'appearance.light', Icon: IconLightOutlineMedium },
  { id: 'dark', labelKey: 'appearance.dark', Icon: IconDarkOutlineMedium },
  { id: 'system', labelKey: 'appearance.system', Icon: IconFollowsystemOutlineMedium },
]

/**
 * Render the Appearance row.
 */
export const AppearanceRow = Html.component({
  name: 'AppearanceRow',
  props: componentProps<AppearanceRowComponentProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { preference: { owner: PreferenceRead, select: (_model, props) => props.store } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => h.div.class(css.group).children(
    h.div.class(css.title).children(h.props.t('appearance.title')),
    h.div.class(css.cubeRow).children(CUBES.map(({ id, labelKey, Icon }) =>
      h.button.attr('type', 'button')
        .class(css.themeCube, h.reads.preference === id && css.selected)
        .attr('aria-pressed', h.reads.preference === id ? 'true' : 'false')
        .on('click', () => { h.props.setTheme(id) })
        .children(Icon(h, { props: {} }), h.props.t(labelKey)))),
  ),
})
