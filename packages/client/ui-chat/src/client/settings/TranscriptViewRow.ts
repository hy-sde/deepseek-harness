/** Independent Host-backed work-details, collapse-timing, and folded-reply selectors. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { TRANSCRIPT_VIEW_MODES, type TranscriptViewMode } from '../../chat-settings.ts'
import type { ChatKey } from '../locale.ts'
import { COLLAPSE_TIMINGS, FOLDED_REPLIES, type CollapseTiming, type FoldedReplies } from '../presentation-policy.ts'
import { PreferenceRow } from './PreferenceRow.ts'

export interface TranscriptViewRowInjected {
  sources: {
    transcriptView: SnapshotStore<TranscriptViewMode>
    collapseTiming: SnapshotStore<CollapseTiming>
    foldedReplies: SnapshotStore<FoldedReplies>
  }
  setTranscriptView: (mode: TranscriptViewMode) => void
  setCollapseTiming: (timing: CollapseTiming) => void
  setFoldedReplies: (replies: FoldedReplies) => void
}
export type TranscriptViewRowProps = PropsRuntime<'settings.general.item'> & PropsLocale<'chat'> & InjectFace<TranscriptViewRowInjected>
const LABELS = { compact: 'settings.transcript.compact', standard: 'settings.transcript.standard', detailed: 'settings.transcript.detailed', verbose: 'settings.transcript.verbose' } as const satisfies Record<TranscriptViewMode, ChatKey>
const COLLAPSE_LABELS = { completion: 'settings.collapse.completion', 'next-input': 'settings.collapse.nextInput' } as const satisfies Record<CollapseTiming, ChatKey>
const FOLDED_REPLY_LABELS = { all: 'settings.foldedReplies.all', final: 'settings.foldedReplies.final' } as const satisfies Record<FoldedReplies, ChatKey>
const Mode = atomRead('chat/settings/transcript', (value: TranscriptViewMode) => value)
const Timing = atomRead('chat/settings/collapse', (value: CollapseTiming) => value)
const Replies = atomRead('chat/settings/folded-replies', (value: FoldedReplies) => value)

export const TranscriptViewRow = Html.component({
  name: 'TranscriptViewRow', props: componentProps<TranscriptViewRowProps>(), model: Schema.Null, message: Schema.Never,
  reads: {
    mode: { owner: Mode, select: (_model, props) => props.sources.transcriptView },
    timing: { owner: Timing, select: (_model, props) => props.sources.collapseTiming },
    replies: { owner: Replies, select: (_model, props) => props.sources.foldedReplies },
  },
}).make({
  init: () => null, update: $ => $.model,
  view: h => h.div.style({ display: 'contents' }).children(
    h.span.style({ display: 'contents' }).children(PreferenceRow(h, { key: 'transcript', props: {
      title: h.props.t('settings.transcript.title'), description: h.props.t('settings.transcript.description'),
      value: h.reads.mode, selectedLabel: h.props.t(LABELS[h.reads.mode]),
      options: TRANSCRIPT_VIEW_MODES.map(id => ({ id, label: h.props.t(LABELS[id]) })),
      onSelect: (value) =>{  h.props.setTranscriptView(value as TranscriptViewMode) },
    } })),
    h.span.style({ display: 'contents' }).children(PreferenceRow(h, { key: 'collapse', props: {
      title: h.props.t('settings.collapse.title'), description: h.props.t('settings.collapse.description'),
      value: h.reads.timing, selectedLabel: h.props.t(COLLAPSE_LABELS[h.reads.timing]),
      options: COLLAPSE_TIMINGS.map(id => ({ id, label: h.props.t(COLLAPSE_LABELS[id]) })),
      onSelect: (value) =>{  h.props.setCollapseTiming(value as CollapseTiming) },
    } })),
    h.reads.mode === 'verbose' ? undefined : h.span.style({ display: 'contents' }).children(PreferenceRow(h, { key: 'replies', props: {
      title: h.props.t('settings.foldedReplies.title'), description: h.props.t('settings.foldedReplies.description'),
      value: h.reads.replies, selectedLabel: h.props.t(FOLDED_REPLY_LABELS[h.reads.replies]),
      options: FOLDED_REPLIES.map(id => ({ id, label: h.props.t(FOLDED_REPLY_LABELS[id]) })),
      onSelect: (value) =>{  h.props.setFoldedReplies(value as FoldedReplies) },
    } })),
  ),
})
