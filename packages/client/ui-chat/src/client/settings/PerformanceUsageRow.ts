/** General Settings row for performance and usage detail. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { PerformanceUsageMode } from '../../chat-settings.ts'
import type { PerformanceUsageInjected } from '../contract/slots.ts'
import { PreferenceRow } from './PreferenceRow.ts'

export interface PerformanceUsageRowInjected extends PerformanceUsageInjected {
  setPerformanceUsage: (mode: PerformanceUsageMode) => void
}
export type PerformanceUsageRowProps = PropsRuntime<'settings.general.item'> & PropsLocale<'chat'> & InjectFace<PerformanceUsageRowInjected>
const Mode = atomRead('chat/settings/performance-usage', (value: PerformanceUsageMode) => value)

export const PerformanceUsageRow = Html.component({
  name: 'PerformanceUsageRow', props: componentProps<PerformanceUsageRowProps>(), model: Schema.Null, message: Schema.Never,
  reads: { mode: { owner: Mode, select: (_model, props) => props.sources.performanceUsage } },
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.span.style({ display: 'contents' }).children(PreferenceRow(h, { props: {
    title: h.props.t('settings.performance.title'), description: h.props.t('settings.performance.description'),
    value: h.reads.mode, selectedLabel: h.props.t(h.reads.mode === 'detailed' ? 'settings.performance.detailed' : 'settings.performance.compact'),
    options: [{ id: 'compact', label: h.props.t('settings.performance.compact') }, { id: 'detailed', label: h.props.t('settings.performance.detailed') }],
    onSelect: (value) =>{  h.props.setPerformanceUsage(value as PerformanceUsageMode) },
  } })),
})
