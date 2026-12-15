/** `cordis_run` card and the host seat for Package-owned interactive UI. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconCodeOutlineRegular, IconInspectOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { CordisRunActivity, DynamicCordisLivePackage } from '@deepseek-ai/dsh-cordis-client-runner/client'
import type { CordisDynamicPluginId } from './events.ts'
import { cordisRunCard } from './card-model.ts'
import { cordisToolViewKey, type CordisRunCardPointer, type CordisToolViewKey } from './run-card-index.ts'
import type { CordisInventorySnapshot } from './inventory.ts'
import type { CordisRunCardFace } from './slots.ts'
import { cordisVisibleStatus, type CordisVisibleStatus } from './status.ts'
import type { CordisKey } from './locales.ts'
import css from './CordisRunRow.module.css'
import { CordisPreparingRow } from './CordisPreparingRow.ts'

/** Full Run-card props including its declared Package business-view child slot. */
export type CordisRunRowProps =
  ComposedProps<'tool.call.toolview', 'cordis_run', 'tool.view.cordis', undefined, CordisRunCardFace, never, 'cordis'>

type RunReading = CordisVisibleStatus | 'awaiting-approval' | 'failed' | 'removed' | 'superseded'

const READING_LABELS = {
  idle: 'status.idle',
  'awaiting-approval': 'status.awaitingApproval',
  failed: 'status.failed',
  'client-pending': 'status.clientPending',
  running: 'status.running',
  removed: 'status.removed',
  superseded: 'status.superseded',
} as const satisfies Record<RunReading, CordisKey>

const InventoryRead = atomRead('ui-cordis/run-inventory', (inventory: CordisInventorySnapshot) => inventory)
const LoadedRead = atomRead('ui-cordis/run-loaded', (loaded: readonly DynamicCordisLivePackage[]) => loaded)
const RunCardsRead = atomRead('ui-cordis/run-cards', (cards: ReadonlyMap<CordisToolViewKey, CordisRunCardPointer>) => cards)
const ActiveRunsRead = atomRead('ui-cordis/run-active', (runs: ReadonlyMap<CordisDynamicPluginId, CordisRunActivity>) => runs)

/** One card identity offered to the Session-local latest-card index. */
interface ObserveRunCardArgs {
  readonly callId: string
  readonly key: string | null
  readonly seq: number | null
  readonly pluginRunId: string | null
  readonly observe: CordisRunCardFace['onObserveRunCard']
}

function observeRunCard(args: ObserveRunCardArgs): void {
  if (args.key === null || args.seq === null || args.pluginRunId === null) return
  args.observe({
    key: args.key as Parameters<typeof args.observe>[0]['key'],
    callId: args.callId,
    seq: args.seq,
    pluginRunId: args.pluginRunId as Parameters<typeof args.observe>[0]['pluginRunId'],
  })
}

const ObserveCard = Mount.make('CordisRunRow.ObserveCard', {
  args: {
    callId: Schema.String,
    key: Schema.NullOr(Schema.String),
    seq: Schema.NullOr(Schema.Number),
    pluginRunId: Schema.NullOr(Schema.String),
    observe: componentProps<CordisRunCardFace['onObserveRunCard']>(),
  },
}, (_node, initial, changes) => Effect.gen(function*() {
  yield* Effect.sync(() => { observeRunCard(initial) })
  yield* Stream.runForEach(changes, next => Effect.sync(() => { observeRunCard(next) }))
  return Component.noop
}))

/**
 * Render one activation result and, when eligible, its Package-owned view.
 * A successful receipt is published to the Session-local card index once per
 * call identity so the latest eligible card hosts the business view.
 */
export const CordisRunRow = Html.component({
  name: 'CordisRunRow',
  props: componentProps<CordisRunRowProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    inventory: { owner: InventoryRead, select: (_model, props) => props.sources.inventory },
    loaded: { owner: LoadedRead, select: (_model, props) => props.sources.loaded },
    runCards: { owner: RunCardsRead, select: (_model, props) => props.sources.runCards },
    activeRuns: { owner: ActiveRunsRead, select: (_model, props) => props.sources.activeRuns },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { phase, block, callId, inspect, toolName, t } = h.props
    if (phase === 'preparing') {
      return CordisPreparingRow(h, {
        toolName,
        t,
        icon: target => IconCodeOutlineRegular(target, { props: { size: 14 } }),
        title: t('row.runTitle'),
        className: css.card,
        rowClassName: css.row,
        titleClassName: css.title,
      })
    }
    const card = cordisRunCard(block)
    const inventory = h.reads.inventory
    const loaded = h.reads.loaded
    const latest = h.reads.runCards
    const activeRuns = h.reads.activeRuns
    const key = card.state === 'ok'
      && card.pluginId !== null
      && card.packageId !== null
      && card.pluginRunId !== null
      && card.seq !== null
      ? cordisToolViewKey(card.pluginId, card.packageId)
      : null
    const row = card.pluginId === null
      ? undefined
      : inventory.rows.find(candidate => candidate.pluginId === card.pluginId)
    const pointer = key === null ? undefined : latest.get(key)
    const superseded = pointer !== undefined && pointer.callId !== callId && pointer.seq >= (card.seq ?? -1)
    const activity = card.pluginId === null ? undefined : activeRuns.get(card.pluginId)
    const attempt = card.pluginRunId !== null && row?.latestRun?.pluginRunId === card.pluginRunId
      ? row.latestRun
      : undefined
    const awaitingApproval = attempt?.status === 'awaiting-approval' || (card.packageId !== null
      && activity?.phase === 'awaiting-approval'
      && activity.packageId === card.packageId
      && (card.mode === null || activity.mode === card.mode))
    let reading: RunReading
    if (card.pluginId !== null && inventory.removed.has(card.pluginId)) reading = 'removed'
    else if (superseded) reading = 'superseded'
    else if (awaitingApproval) reading = 'awaiting-approval'
    else if (attempt?.status === 'failed') reading = 'failed'
    else if (row !== undefined && card.packageId !== null) reading = cordisVisibleStatus(row, card.packageId, loaded)
    else reading = 'idle'
    let fallbackSummary: string
    if (card.pluginId === null) fallbackSummary = callId
    else if (card.packageId === null) fallbackSummary = card.pluginId
    else fallbackSummary = `${card.pluginId} · ${card.packageId}`
    const summary = card.errorSummary ?? fallbackSummary
    const showBusiness = reading === 'running' && key !== null
    const businessFallback = card.output === null ? {} : { fallback: h.pre.class(css.output).children(card.output) }
    const business = showBusiness && card.pluginId !== null && card.packageId !== null && card.pluginRunId !== null
      ? h.div.class(css.business).attr('data-cordis-business-view', key).children(
        h.props.renderSlot(h, 'tool.view.cordis', {
          pluginId: card.pluginId,
          packageId: card.packageId,
          pluginRunId: card.pluginRunId,
        }, {
          entryKey: key,
          ...businessFallback,
        }),
      )
      : null
    return h.div.class(css.card)
      .attr('data-tool', 'cordis_run')
      .attr('data-state', card.state)
      .attr('data-cordis-plugin-id', card.pluginId ?? undefined)
      .attr('data-cordis-package-id', card.packageId ?? undefined)
      .attr('data-cordis-run-id', card.pluginRunId ?? undefined)
      .attr('data-cordis-status', reading)
      .onMount(ObserveCard({
        callId,
        key,
        seq: card.seq,
        pluginRunId: card.pluginRunId,
        observe: h.props.onObserveRunCard,
      }))
      .children(
        h.div.class(css.row).children(
          h.span.class(css.icon).children(IconCodeOutlineRegular(h, { props: { size: 14 } })),
          h.span.class(css.title).children(t(card.mode === 'update' ? 'row.updateTitle' : 'row.runTitle')),
          h.span.class(css.separator).attr('aria-hidden', 'true'),
          h.span.class(card.errorSummary === null ? css.summary : css.error).children(summary),
          h.span.class(css.status).children(t(READING_LABELS[reading])),
          inspect === undefined
            ? null
            : h.button.attr('type', 'button').class(css.inspect).attr('aria-label', t('action.inspect'))
              .on('click', () => { inspect() })
              .children(IconInspectOutlineRegular(h, {})),
        ),
        reading === 'removed' ? h.div.class(css.message).children(t('run.removed')) : null,
        reading === 'superseded' ? h.div.class(css.message).children(t('run.superseded')) : null,
        reading === 'failed' && attempt?.error !== undefined
          ? h.div.class(css.message).children(attempt.error.message)
          : null,
        business,
        !showBusiness && reading !== 'removed' && reading !== 'superseded' && card.output !== null
          ? h.pre.class(css.output).children(card.output)
          : null,
      )
  },
})
