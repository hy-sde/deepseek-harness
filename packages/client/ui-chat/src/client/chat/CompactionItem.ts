/**
 * Model-history compaction marker: one checkpoint row that opens the
 * associated summary through the injected `openCompaction` face. A reentry or
 * unmount interrupts the earlier run, and its cleanup aborts the pending
 * request; rejections settle into the failure paragraph.
 *
 * @module
 */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Command } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { IconApiOutlineRegular, IconChevronRightOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { CompactionSummaryNode } from '../contract/snapshot.ts'
import css from './MessageItem.module.css'
import a11yCss from './accessibility.module.css'

/** Session-bound checkpoint navigation injected into compaction rows. */
export interface CompactionRowInjected {
  sources: { compactionPreview: ObservableSnapshot<boolean> }
  openCompaction: (seq: number, signal: AbortSignal) => Promise<string | null>
}

/** Props the Effect mount binds for the compaction marker. */
export interface CompactionItemProps {
  /** The marker node off the snapshot cache. */
  readonly node: CompactionSummaryNode
  /** Sidebar opener; undefined while no Sidebar tab type opens checkpoints. */
  readonly openCompaction: ((seq: number, signal: AbortSignal) => Promise<string | null>) | undefined
  /** Optional command title for a manual compaction folded into this marker. */
  readonly title?: string
  /** Command settlement text used when structured compaction counts are unavailable. */
  readonly fallbackSummary?: string | null
  /** Locale reader. */
  readonly t: ChatViewSlotProps['t']
}

/** Messages the marker handles: `Open` issues the open request, `Settled` applies its outcome. */
export type CompactionItemMessage
  = { readonly _tag: 'Open'; readonly seq: number | undefined }
  | { readonly _tag: 'Settled'; readonly seq: number; readonly failure: string | undefined }

/** Click intent the marker's update handles: `Open` invokes the owner's `openCompaction` face. */
/**
 * Extracts the human-readable message from a failed open request. Effect wraps
 * unknown thrown values: the original error rides in `Error.cause` (or is the
 * value itself), so unwrap one level before falling back to `String`.
 */
const failureText = (cause: unknown): string => {
  if (cause instanceof Error && cause.cause instanceof Error) return cause.cause.message
  if (cause instanceof Error) return cause.message
  return String(cause)
}

export const CompactionItem = Html.component({
  name: 'CompactionItem',
  model: Schema.Struct({
    opening: Schema.optional(Schema.Boolean),
    failure: Schema.optional(Schema.String),
  }),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(['Open']), seq: Schema.optional(Schema.Number) }),
    Schema.Struct({ _tag: Schema.Literals(['Settled']), seq: Schema.Number, failure: Schema.optional(Schema.String) }),
  ]),
  props: Schema.Struct({
    node: Schema.Unknown,
    openCompaction: Schema.Unknown,
    title: Schema.optional(Schema.String),
    fallbackSummary: Schema.optional(Schema.String),
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'Open') {
      const openCompaction = $.props.openCompaction as CompactionItemProps['openCompaction']
      if (message.seq === undefined || openCompaction === undefined || $.model.opening === true) return $.model
      // A dynamically bound Factory closes over the injected face; `switch`
      // interrupts the earlier run — the interrupted request's abort signal
      // fires and the instance going away interrupts the run the same way.
      // tryPromise aborts `signal` on interruption and maps rejections to
      // Cause.UnknownError, so a failed open settles into the failure
      // paragraph instead of surfacing as an unhandled rejection.
      const OpenCompaction = Command.make('OpenCompaction', { args: { seq: Schema.Number }, mode: 'switch' }, ({ seq }) =>
        Effect.match(Effect.tryPromise(signal => openCompaction(seq, signal)), {
          onFailure: (cause): CompactionItemMessage => ({ _tag: 'Settled', seq, failure: failureText(cause) }),
          onSuccess: (result): CompactionItemMessage => ({ _tag: 'Settled', seq, failure: result ?? undefined }),
        }))
      return $.set({ opening: true, failure: undefined }).run(OpenCompaction.make({ seq: message.seq }))
    }
    if (message._tag === 'Settled') {
      return $.set({ opening: false, failure: message.failure })
    }
    return $.model
  },
  view: (h, model) => {
    const node = h.props.node as CompactionSummaryNode
    const t = h.props.t as CompactionItemProps['t']
    const summarySeq = node.summaryEventSeq
    const available = (h.props.openCompaction as CompactionItemProps['openCompaction']) !== undefined
      && summarySeq !== null
    const opening = model.opening === true
    const failure = model.failure
    const summary = node.shadowedItemCount !== null && node.shadowedTokenCount !== null
      ? t('message.compaction.completed', { items: node.shadowedItemCount, tokens: node.shadowedTokenCount })
      : h.props.fallbackSummary ?? t('message.compaction.landed')
    const action = t('message.compaction.open')
    return h.div.class(css.compactionRow).children(
      Tooltip(h, {
        props: { label: action, side: 'top', portal: true, delayMs: 200, disabled: !available },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .class(css.compactionButton)
            .attr('type', 'button')
            .attr('disabled', !available || opening ? 'true' : undefined)
            .attr('aria-busy', opening ? 'true' : undefined)
            .attr('data-compaction-seq', String(node.seq))
            .on('click', () => ({ _tag: 'Open', seq: available && summarySeq !== null ? summarySeq : undefined })))
            .children(
              h.span.class(css.compactionLeading).attr('aria-hidden', 'true').children(
                h.span.class(css.compactionContextIcon).attr('data-compaction-icon', 'context').children(
                  IconApiOutlineRegular(h, { props: {} }),
                ),
                h.span.class(css.compactionOpenIcon).attr('data-compaction-icon', 'open').children(
                  IconChevronRightOutlineRegular(h, { props: { size: 14 } }),
                ),
              ),
              h.span.class(css.compactionTitle).children(h.props.title ?? t('message.compaction')),
              h.span.class(css.compactionSep).attr('aria-hidden', 'true'),
              h.span.class(css.compactionSummary).children(summary),
              available ? h.span.class(a11yCss.visuallyHidden).children(action) : undefined,
            ),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
      failure === undefined ? undefined : h.p.attr('role', 'alert').children(failure),
    )
  },
})
