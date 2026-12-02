/**
 * Effect UI port of the General Settings work-details row: same DOM shape as
 * the React {@link ./PerformanceUsageRow.tsx | PerformanceUsageRow} through
 * the shared {@link ./PreferenceRow.component.ts | PreferenceRowEffect}
 * selector mounted as a child. The mode arrives as a plain prop read by the
 * owner from the `usePerformanceUsage` hook at mount; the write face stays a
 * callback prop (`onSelect`), so every consumer dispatch point keeps firing.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { PerformanceUsageMode } from '../../chat-settings.ts'
import { PreferenceRowEffect } from './PreferenceRow.component.ts'

/** Props the Effect mount binds for the work-details row. */
export interface PerformanceUsageRowEffectProps {
  /** Current persisted mode (owner reads the hook at mount). */
  readonly mode: PerformanceUsageMode
  /** Publish the changed mode through the owner's face. */
  readonly onSelect: (mode: PerformanceUsageMode) => void
  /** Localized copy for this entry. */
  readonly t: (key: string) => string
}

const OPTION_LABEL_KEY = {
  compact: 'settings.performance.compact',
  detailed: 'settings.performance.detailed',
} as const

const OPTIONS: readonly PerformanceUsageMode[] = ['compact', 'detailed']

export const PerformanceUsageRowEffect = Html.component({
  name: 'PerformanceUsageRow',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    mode: Schema.String,
    onSelect: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const mode = h.props.mode as PerformanceUsageMode
    const onSelect = h.props.onSelect as (mode: PerformanceUsageMode) => void
    const t = h.props.t as (key: string) => string
    return PreferenceRowEffect(h, {
      key: 'performance-usage',
      props: {
        title: t('settings.performance.title'),
        description: t('settings.performance.description'),
        value: mode,
        selectedLabel: t(OPTION_LABEL_KEY[mode]),
        options: OPTIONS.map(id => ({ id, label: t(OPTION_LABEL_KEY[id]) })),
        onSelect,
      },
    })
  },
})
