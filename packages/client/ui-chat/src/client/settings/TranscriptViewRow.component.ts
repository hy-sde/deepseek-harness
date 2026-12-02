/**
 * Effect UI port of the General Settings work-details row group: same DOM
 * shape as the React {@link ./TranscriptViewRow.tsx | TranscriptViewRow} —
 * three stacked {@link ./PreferenceRow.component.ts | PreferenceRowEffect}
 * rows mounted as children (work-details mode, collapse timing, folded
 * replies), the last omitted when the mode is `verbose`. The persisted
 * preferences arrive as plain props read by the owner from the hooks at
 * mount; the write faces stay callback props (`onSelect*`), so every consumer
 * dispatch point keeps firing.
 *
 * @module
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { TRANSCRIPT_VIEW_MODES, type TranscriptViewMode } from '../../chat-settings.ts'
import { COLLAPSE_TIMINGS, FOLDED_REPLIES, type CollapseTiming, type FoldedReplies } from '../presentation-policy.ts'
import { PreferenceRowEffect } from './PreferenceRow.component.ts'

/** Props the Effect mount binds for the work-details row group. */
export interface TranscriptViewRowEffectProps {
  /** Persisted work-details mode (owner reads the hook at mount). */
  readonly transcriptView: TranscriptViewMode
  /** Persisted collapse timing (owner reads the hook at mount). */
  readonly collapseTiming: CollapseTiming
  /** Persisted folded-reply choice (owner reads the hook at mount). */
  readonly foldedReplies: FoldedReplies
  /** Publish the changed work-details mode. */
  readonly onSelectTranscriptView: (mode: TranscriptViewMode) => void
  /** Publish the changed collapse timing. */
  readonly onSelectCollapseTiming: (timing: CollapseTiming) => void
  /** Publish the changed folded-reply choice. */
  readonly onSelectFoldedReplies: (replies: FoldedReplies) => void
  /** Localized copy for this entry. */
  readonly t: (key: string) => string
}

const TRANSCRIPT_LABEL_KEY = {
  compact: 'settings.transcript.compact',
  standard: 'settings.transcript.standard',
  detailed: 'settings.transcript.detailed',
  verbose: 'settings.transcript.verbose',
} as const

const COLLAPSE_LABEL_KEY = {
  completion: 'settings.collapse.completion',
  'next-input': 'settings.collapse.nextInput',
} as const

const FOLDED_REPLY_LABEL_KEY = {
  all: 'settings.foldedReplies.all',
  final: 'settings.foldedReplies.final',
} as const

export const TranscriptViewRowEffect = Html.component({
  name: 'TranscriptViewRow',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    transcriptView: Schema.String,
    collapseTiming: Schema.String,
    foldedReplies: Schema.String,
    onSelectTranscriptView: Schema.Unknown,
    onSelectCollapseTiming: Schema.Unknown,
    onSelectFoldedReplies: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const transcriptView = h.props.transcriptView as TranscriptViewMode
    const collapseTiming = h.props.collapseTiming as CollapseTiming
    const foldedReplies = h.props.foldedReplies as FoldedReplies
    const onSelectTranscriptView = h.props.onSelectTranscriptView as (mode: TranscriptViewMode) => void
    const onSelectCollapseTiming = h.props.onSelectCollapseTiming as (timing: CollapseTiming) => void
    const onSelectFoldedReplies = h.props.onSelectFoldedReplies as (replies: FoldedReplies) => void
    const t = h.props.t as (key: string) => string
    return h.el('div', '').children(
      PreferenceRowEffect(h, {
        key: 'transcript-view',
        props: {
          title: t('settings.transcript.title'),
          description: t('settings.transcript.description'),
          value: transcriptView,
          selectedLabel: t(TRANSCRIPT_LABEL_KEY[transcriptView]),
          options: TRANSCRIPT_VIEW_MODES.map(id => ({ id, label: t(TRANSCRIPT_LABEL_KEY[id]) })),
          onSelect: onSelectTranscriptView,
        },
      }),
      PreferenceRowEffect(h, {
        key: 'collapse-timing',
        props: {
          title: t('settings.collapse.title'),
          description: t('settings.collapse.description'),
          value: collapseTiming,
          selectedLabel: t(COLLAPSE_LABEL_KEY[collapseTiming]),
          options: COLLAPSE_TIMINGS.map(id => ({ id, label: t(COLLAPSE_LABEL_KEY[id]) })),
          onSelect: onSelectCollapseTiming,
        },
      }),
      transcriptView !== 'verbose'
        ? PreferenceRowEffect(h, {
          key: 'folded-replies',
          props: {
            title: t('settings.foldedReplies.title'),
            description: t('settings.foldedReplies.description'),
            value: foldedReplies,
            selectedLabel: t(FOLDED_REPLY_LABEL_KEY[foldedReplies]),
            options: FOLDED_REPLIES.map(id => ({ id, label: t(FOLDED_REPLY_LABEL_KEY[id]) })),
            onSelect: onSelectFoldedReplies,
          },
        })
        : undefined,
    )
  },
})
