/** Lazy saved delivery pages owned by the selected task's mounted records view. */
import { Component, Mount, UiSchema } from '@effect/ui'
import type { SlotComponent } from '@deepseek-ai/dsh-client-ui-slots'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import {
  Button, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconClockOutlineRegular,
  IconInfoOutlineRegular, IconWarningOutlineRegular, StateDot, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ScheduleDeliveryHistoryRequest, ScheduleDeliveryHistoryResult } from '@deepseek-ai/dsh-schedule/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { formatScheduleNextRun } from './schedule-format.ts'
import css from './TaskManagerPage.module.css'

/** Read saved records without opening or activating the original Session. */
export interface DeliveryHistoryInjected {
  /**
   * Read a newest-first page of one task's saved deliveries.
   * @param request - Task, required page size, and optional older-page cursor.
   * @returns Remote success or failure; transport exceptions may reject the promise.
   */
  readonly loadHistory: (request: ScheduleDeliveryHistoryRequest) => Promise<RemoteResult<ScheduleDeliveryHistoryResult>>
}

type Page = Extract<ScheduleDeliveryHistoryResult, { records: unknown }>
/** One older-page cursor; the Host message id the caller last saw. */
export type DeliveryHistoryCursor = ScheduleDeliveryHistoryRequest['before']
type FailureKey = 'delivery.error' | 'delivery.notFound' | 'delivery.cursorError'
interface Failure {
  readonly key: FailureKey
  readonly before: DeliveryHistoryCursor
}

/** Inputs of one task's saved-delivery history. */
export interface DeliveryHistoryProps extends DeliveryHistoryInjected, PropsLocale<'schedule.manager'> {
  readonly id: ScheduleDeliveryHistoryRequest['id']
  /** Open the Session that accepted one delivery. */
  readonly onOpenSession: (id: SessionId) => void
  /** Display titles of known Sessions, by id. */
  readonly sessionTitles: Readonly<Record<string, string>>
  /** Sessions that a delivery's open button may open. */
  readonly availableSessionIds: readonly string[]
  readonly latestMessageId: DeliveryHistoryCursor
  /** IANA zone of the task's own wall-clock rule; undefined for a one-shot or interval task. */
  readonly timeZone?: string | undefined
}

interface DeliveryHistoryModel {
  readonly page: Page | undefined
  readonly loading: boolean
  readonly failure: Failure | undefined
  readonly retentionOpen: boolean
  readonly before: DeliveryHistoryCursor | undefined
  readonly reloadKey: number
  readonly runtime: {
    loadHistory: DeliveryHistoryProps['loadHistory']
    id: DeliveryHistoryProps['id']
    latestMessageId: DeliveryHistoryCursor
  }
}

const Message = UiSchema.TaggedEnum({
  Loading: {},
  Failed: { key: Schema.Literals(['delivery.error', 'delivery.notFound', 'delivery.cursorError']), before: Schema.optional(componentProps<NonNullable<DeliveryHistoryCursor>>()) },
  Loaded: {
    result: componentProps<RemoteResult<ScheduleDeliveryHistoryResult>>(),
    before: Schema.optional(componentProps<NonNullable<DeliveryHistoryCursor>>()),
  },
  LoadMore: { before: Schema.optional(componentProps<NonNullable<DeliveryHistoryCursor>>()) },
  Retry: { before: Schema.optional(componentProps<NonNullable<DeliveryHistoryCursor>>()) },
  ToggleRetention: {},
})

const LoadHistory = Mount.makeStream(
  'DeliveryHistory.Load',
  {
    args: {
      model: componentProps<DeliveryHistoryModel['runtime']>(),
      before: Schema.optional(componentProps<NonNullable<DeliveryHistoryCursor>>()),
      latestMessageId: Schema.optional(componentProps<NonNullable<DeliveryHistoryCursor>>()),
      reloadKey: Schema.Number,
    },
  },
  (_element, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
    let previousLatest = initial.latestMessageId
    const run = (args: typeof initial): Effect.Effect<void> => Effect.gen(function*() {
      Queue.offerUnsafe(queue, Message.Loading())
      let result: RemoteResult<ScheduleDeliveryHistoryResult>
      try {
        result = yield* Effect.promise(() => args.model.loadHistory({
          id: args.model.id, limit: 20,
          ...(args.before === undefined ? {} : { before: args.before }),
        }))
      } catch {
        // Transport exceptions use the same localized retry as Remote failures.
        Queue.offerUnsafe(queue, Message.Failed({ key: 'delivery.error', ...(args.before === undefined ? {} : { before: args.before }) }))
        return
      }
      Queue.offerUnsafe(queue, Message.Loaded({ result, ...(args.before === undefined ? {} : { before: args.before }) }))
    })
    yield* run(initial)
    yield* Stream.runForEach(changes, (next) => {
      const before = next.latestMessageId === previousLatest ? next.before : undefined
      previousLatest = next.latestMessageId
      return run({ ...next, before })
    })
  })),
)

/** The prompt clamp and its toggle's local state. */
const SavedPrompt = Html.component({
  name: 'DeliveryHistory.SavedPrompt',
  props: componentProps<{ prompt: string } & PropsLocale<'schedule.manager'>>(),
  model: Schema.Struct({ expanded: Schema.Boolean, clamped: Schema.Boolean }),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('Toggle') }),
    Schema.Struct({ _tag: Schema.Literal('Clamped'), clamped: Schema.Boolean }),
  ]),
}).make({
  init: () => ({ expanded: false, clamped: false }),
  update: ($, message) => message._tag === 'Toggle'
    ? $.evolve({ expanded: !$.model.expanded })
    : $.evolve({ clamped: message.clamped }),
  view: (h, model) => {
    const id = h.id('saved-prompt')
    const { t, prompt } = h.props
    const expandedAttr = model.expanded ? 'true' : 'false'
    const toggleLabel = t(model.expanded ? 'delivery.collapse' : 'delivery.expand')
    const toggleIcon = model.expanded
      ? IconChevronUpOutlineRegular(h, { props: { size: 14 } })
      : IconChevronDownOutlineRegular(h, { props: { size: 14 } })
    return h.span.style({ display: 'contents' }).children(
      h.p.id(id).class(css.savedPrompt ?? false).attr('data-expanded', model.expanded ? '' : undefined)
        .onMount(MeasurePrompt({ prompt, expanded: model.expanded }))
        .children(prompt),
      model.clamped
        ? h.button
          .attr('type', 'button')
          .class(css.savedPromptToggle ?? false)
          .attr('aria-expanded', expandedAttr)
          .attr('aria-controls', id)
          .on('click', () => ({ _tag: 'Toggle' }))
          .children(toggleLabel, toggleIcon)
        : null,
    )
  },
})

const MeasurePrompt = Mount.makeStream(
  'DeliveryHistory.MeasurePrompt',
  { args: { prompt: Schema.String, expanded: Schema.Boolean } },
  (element: HTMLElement) => Stream.callback<{ _tag: 'Clamped'; clamped: boolean }>(queue => Effect.acquireRelease(
    Effect.sync(() => {
      const measure = (): void => {
        Queue.offerUnsafe(queue, { _tag: 'Clamped', clamped: element.scrollHeight > element.clientHeight })
      }
      measure()
      const observer = new ResizeObserver(measure)
      observer.observe(element)
      return () => { observer.disconnect() }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop))),
)

/**
 * Render immutable saved deliveries; the parent keys this view by task.
 * Refreshes supersede pending older pages, and unmount ignores both late outcomes.
 */
export const DeliveryHistory: Component.Any & SlotComponent<DeliveryHistoryProps> = Html.component({
  name: 'DeliveryHistory',
  props: componentProps<DeliveryHistoryProps>(),
  model: componentProps<DeliveryHistoryModel>(),
  message: Message,
}).make({
  init: $ => ({
    page: undefined,
    loading: true,
    failure: undefined,
    retentionOpen: false,
    before: undefined,
    reloadKey: 0,
    runtime: { loadHistory: $.props.loadHistory, id: $.props.id, latestMessageId: $.props.latestMessageId },
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Loading': return $.evolve({ loading: true })
      case 'Failed': return $.evolve({ loading: false, failure: { key: message.key, before: message.before } })
      case 'Loaded': {
        const result = message.result
        if (!result.ok) {
          return $.evolve({ loading: false, failure: { key: 'delivery.error', before: message.before } })
        }
        if ('code' in result.value) {
          return $.evolve({
            loading: false,
            failure: {
              key: result.value.code === 'schedule_not_found' ? 'delivery.notFound' : 'delivery.cursorError',
              before: undefined,
            },
          })
        }
        const next = result.value
        const previous = $.model.page
        if (message.before === undefined || previous === undefined) {
          return $.evolve({ page: next, loading: false, failure: undefined })
        }
        const seen = new Set(previous.records.map(record => record.messageId))
        const records = [...previous.records]
        for (const record of next.records) {
          if (seen.has(record.messageId)) continue
          seen.add(record.messageId)
          records.push(record)
        }
        return $.evolve({ page: { ...next, records }, loading: false, failure: undefined })
      }
      case 'LoadMore': return $.evolve({ before: message.before })
      case 'Retry': return $.evolve({ before: message.before, reloadKey: $.model.reloadKey + 1 })
      case 'ToggleRetention': return $.evolve({ retentionOpen: !$.model.retentionOpen })
    }
  },
  view: (h, model) => {
    const { id, latestMessageId, timeZone, onOpenSession, sessionTitles, availableSessionIds, t } = h.props
    // Keep the mount's runtime face current without making a parent render look like a new request.
    model.runtime.loadHistory = h.props.loadHistory
    model.runtime.id = id
    model.runtime.latestMessageId = latestMessageId
    const page = model.page
    const loading = model.loading
    const failure = model.failure
    const formatOccurrence = (value: string): string => formatScheduleNextRun(value, t('time.locale'), timeZone)
    const hasRecords = page !== undefined && page.records.length > 0
    const retentionId = `${h.id('retention')}-rule`
    const failureContent = (() => {
      if (failure === undefined) return null
      const retryLabel = t(failure.key === 'delivery.cursorError' ? 'delivery.refresh' : 'delivery.retry')
      if (hasRecords) {
        return h.div.class(css.notice ?? false).children(
          h.p.attr('role', 'alert').children(t(failure.key)),
          Button(h, { variant: 'outline', size: 'sm' })
            .on('click', () => ({ _tag: 'Retry', before: failure.before }))
            .children(retryLabel),
        )
      }
      return h.div.class(css.empty ?? false).children(
        IconWarningOutlineRegular(h, { props: { size: 24, className: css.emptyGlyph } }),
        h.p.attr('role', 'alert').class(css.emptyTitle ?? false).children(t(failure.key)),
        Button(h, { variant: 'outline', className: css.emptyAction })
          .on('click', () => ({ _tag: 'Retry', before: failure.before }))
          .children(retryLabel),
      )
    })()
    const retentionFooter = (() => {
      if (!(hasRecords && page.earlierRecordsPruned && page.nextBefore === undefined
        && !loading && failure === undefined)) return null
      const expandedAttr = model.retentionOpen ? 'true' : 'false'
      const rule = model.retentionOpen
        ? h.div.id(retentionId).class(css.retentionRule ?? false).children(
          h.p.children(t('delivery.retentionBounds', { days: page.retention.days, records: page.retention.records })),
          h.p.children(t('delivery.retentionExplanation')),
        )
        : null
      return h.footer.class(css.retentionEnd ?? false).children(
        h.div.class(css.retentionLine ?? false).children(
          h.span.children(t('delivery.pruned')),
          Tooltip(h, {
            props: { label: t('delivery.retention'), side: 'top', portal: true },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(h.button
                .attr('type', 'button')
                .class(css.retentionInfo ?? false)
                .attr('aria-label', t('delivery.retention'))
                .attr('aria-expanded', expandedAttr)
                .attr('aria-controls', retentionId)
                .on('click', () => ({ _tag: 'ToggleRetention' }))
                .children(IconInfoOutlineRegular(h, { props: { size: 14 } }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
        rule,
      )
    })()
    return h.div
      .class(css.deliveryHistory ?? false)
      .attr('aria-busy', loading ? 'true' : 'false')
      .onMount(LoadHistory({
        model: model.runtime, before: model.before, latestMessageId, reloadKey: model.reloadKey,
      }))
      .children(
        h.div.class(css.detailScroll ?? false).children(
          loading && !hasRecords
            ? h.div.class(css.empty ?? false).attr('role', 'status').attr('aria-label', t('delivery.loading'))
              .children(StateDot(h, { props: { state: 'ongoing' } }))
            : null,
          // The compact form concerns records already on screen; a failure with
          // nothing loaded centers itself in the panel.
          failureContent,
          !loading && failure === undefined && (page?.records.length ?? 0) === 0
            ? h.div.class(css.empty ?? false).attr('role', 'status').children(
              IconClockOutlineRegular(h, { props: { size: 24, className: css.emptyGlyph } }),
              h.h3.children(t('delivery.empty')),
            )
            : null,
          page?.records.map(record => h.section
            .key(record.messageId)
            .class(css.delivery ?? false)
            .attr('aria-label', t('delivery.label'))
            .children(
              IconClockOutlineRegular(h, { key: record.messageId, props: { className: css.deliveryGlyph } }),
              h.div.class(css.deliveryBody ?? false).children(
                h.div.class(css.deliveryHead ?? false).children(
                  h.time.class(css.deliveryTime ?? false).attr('datetime', record.scheduledAt)
                    .children(formatOccurrence(record.scheduledAt)),
                  Button(h, { size: 'sm' })
                    .prop('disabled', !availableSessionIds.includes(record.targetSessionId))
                    .on('click', () => { onOpenSession(record.targetSessionId) })
                    .children(sessionTitles[record.targetSessionId] ?? t('host.openDeliverySession')),
                ),
                record.prompt !== undefined
                  ? SavedPrompt(h, { key: `prompt-${record.messageId}`, props: { prompt: record.prompt, t } })
                  : null,
              ),
            )),
          page?.nextBefore !== undefined && failure === undefined
            ? Button(h, { variant: 'outline' })
              .prop('disabled', loading)
              .on('click', () => ({ _tag: 'LoadMore', before: page.nextBefore }))
              .children(t('delivery.loadMore'))
            : null,
        ),
        retentionFooter,
      )
  },
})
