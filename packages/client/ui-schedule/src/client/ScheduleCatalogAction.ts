/**
 * Session-header Schedule catalog: the current Session's active reminders,
 * with durable deletion, rendered only while the current Peer may list them.
 * The registration itself is gated on `schedule/catalog` access.
 */
import { Command, Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  IconClockOutlineRegular, IconTrashOutlineRegular, componentProps, listenForOutsidePointer,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { ScheduleId, ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import type { CatalogSnapshot } from './catalog-source.ts'
import { taskNextRunAt } from './task-record.ts'
import { selectSessionScheduleFacts } from './session-schedule-state.ts'
import {
  formatScheduleFrequency, nextRunParts, orderScheduleRecords, taskName,
} from './schedule-format.ts'
import css from './ScheduleCatalogAction.module.css'

/** Full props for the Session-header Schedule catalog action. */
export interface ScheduleCatalogActionInjected {
  readonly sources: { readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>> }
  readonly onDelete: (id: ScheduleId) => Promise<import('./catalog-source.ts').CatalogDeleteOutcome>
  readonly onRetry: (since?: number) => Promise<void>
  /**
   * Show one task's detail in the right Sidebar for this entry's Session.
   * @param id - Task chosen by the Session entry.
   */
  readonly openTaskDetail: (id: ScheduleId) => void
}

/** Props the renderer binds for the Session-header Schedule catalog action. */
export type ScheduleCatalogActionProps = ComposedProps<
  'conversation.session.header.utilities',
  string,
  never,
  undefined,
  ScheduleCatalogActionInjected,
  never,
  'schedule.catalog'
>

interface CatalogActionModel {
  open: boolean
  now: number
  trigger: HTMLButtonElement | null
}

const Message = UiSchema.TaggedEnum({
  Toggle: {},
  Close: {},
  Tick: {},
  OpenTask: { id: Schema.String },
  Delete: { id: Schema.String },
})

const StoredCatalog = atomRead('ScheduleCatalogAction.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)

/** Record the trigger element for focus return and outside-press checks. */
const CaptureTrigger = Mount.make(
  'ScheduleCatalogAction.CaptureTrigger',
  { args: { model: componentProps<CatalogActionModel>() } },
  (element: HTMLButtonElement, initial) => Effect.acquireRelease(
    Effect.sync(() => {
      initial.model.trigger = element
      return () => { if (initial.model.trigger === element) initial.model.trigger = null }
    }),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop)),
)

/** Close the popover on any pointer press outside the entry. */
const Call = Command.make(
  'ScheduleCatalogAction.Call',
  { args: { run: componentProps<() => void>() } },
  ({ run }) => Effect.sync(() => { run(); return Component.noop }),
)

const DismissOnOutside = Mount.makeStream(
  'ScheduleCatalogAction.Dismiss',
  { args: { open: Schema.Boolean } },
  element => Stream.callback<typeof Message.Type>(queue => Effect.acquireRelease(
    Effect.sync(() => listenForOutsidePointer(element as HTMLElement, () => {
      Queue.offerUnsafe(queue, Message.Close())
    })),
    release => Effect.sync(release),
  ).pipe(Effect.as(Component.noop))),
)

/**
 * Current-Session reminder catalog with durable deletion.
 * @returns the reminder catalog action, or nothing without access.
 */
export const ScheduleCatalogAction = Html.component({
  name: 'ScheduleCatalogAction',
  props: componentProps<ScheduleCatalogActionProps>(),
  model: componentProps<CatalogActionModel>(),
  message: Message,
  reads: {
    catalog: { owner: StoredCatalog, select: (_model, props) => props.sources.catalog },
  },
}).make({
  init: () => ({ open: false, now: Date.now(), trigger: null }),
  subscriptions: $ => [
    $.model.open
      ? Subscription.make('schedule-catalog/tick', Stream.tick('1 second').pipe(Stream.map(() => Message.Tick())))
      : undefined,
  ],
  update: ($, message) => {
    switch (message._tag) {
      case 'Toggle': return $.evolve({ open: !$.model.open, now: Date.now() })
      case 'Close': return $.evolve({ open: false }).run(Call.make({ run: () => { $.model.trigger?.focus() } }))
      case 'Tick': return $.evolve({ now: Date.now() })
      case 'OpenTask':
        return $.evolve({ open: false }).run(Call.make({ run: () => {
          $.props.openTaskDetail(message.id as ScheduleId)
        } }))
      case 'Delete':
        return $.evolve({ open: false }).run(Call.make({ run: () => {
          void $.props.onDelete(message.id as ScheduleId)
        } }))
    }
  },
  view: (h, model) => {
    const { t } = h.props
    const catalogState = h.reads.catalog
    const { status, deleting } = catalogState
    const { records } = selectSessionScheduleFacts(catalogState, h.props.sessionId)
    // Show the entry only once it has something to open, or a failed read to
    // retry. An empty first read must not mount a chip that the authoritative
    // answer then removes, which reads as a flash in the header.
    if (records.length === 0 && status !== 'error') return h.text('')
    const anchorName = `--dsh-schedule-catalog-${h.id('catalog').replaceAll(':', '')}`
    // The entry is icon-only, so its accessible name is the only place the
    // reminder count reaches assistive technology.
    const known = records.length
    const countKey = known === 1 ? 'trigger.one' : 'trigger.other'
    const triggerLabel = known === 0
      ? t('trigger.label')
      : t(countKey, { count: known })
    // One task has no list to choose from, so its entry opens the detail directly
    // once the read settles.
    const soleTask = status === 'ready' && records.length === 1 ? records[0] : undefined
    const expandable = soleTask === undefined || model.open
    const expandedAttr = model.open ? 'true' : 'false'
    const rows = orderScheduleRecords(records, model.now)
    return h.div
      .class(css.root ?? false)
      .on('keydown', ({ key }) => key === 'Escape' && model.open ? Message.Close() : undefined)
      .onMount(DismissOnOutside({ open: model.open }))
      .children(
        h.button
          .attr('data-schedule-reminder-entry', '')
          .style({ anchorName })
          .attr('type', 'button')
          .class(css.trigger ?? false)
          .attr('aria-expanded', expandable ? expandedAttr : undefined)
          .attr('aria-label', triggerLabel)
          .onMount(CaptureTrigger({ model }))
          .on('click', () => {
            if (expandable) return Message.Toggle()
            if (soleTask !== undefined) return Message.OpenTask({ id: soleTask.id })
            return Message.Toggle()
          })
          .children(IconClockOutlineRegular(h, { props: { size: 16 } })),
        model.open
          ? h.ul
            .class(css.menu ?? false)
            .popover('manual', true)
            .style({ positionAnchor: anchorName })
            .attr('aria-label', t('list.aria'))
            .children(
              status === 'loading' && h.li.class(css.row ?? false).attr('role', 'status').children(t('list.loading')),
              status === 'error' && h.li.class(css.row ?? false).children(
                h.span.attr('role', 'alert').children(t('list.error')),
                h.button.attr('type', 'button').on('click', () => { void h.props.onRetry() }).children(t('list.retry')),
              ),
              rows.map((record) => {
                const nextRunAt = taskNextRunAt(record)
                const overdue = Date.parse(nextRunAt) <= model.now
                // One pair per row: both halves come from this one call.
                const nextRun = nextRunParts(nextRunAt, t('time.locale'), model.now, t)
                return h.li.key(record.id)
                  .class(css.row ?? false)
                  .class(css.rowTask ?? false)
                  .class(overdue && (css.rowOverdue ?? false))
                  .children(
                    h.span.class(css.body ?? false).children(
                      h.button
                        .attr('type', 'button')
                        .class(css.openButton ?? false)
                        .attr('aria-label', t('list.open', { title: taskName(record) }))
                        .on('click', () => Message.OpenTask({ id: record.id }))
                        .children(h.span.class(css.title ?? false).children(taskName(record))),
                      h.span.class(css.metadata ?? false).class(overdue && (css.metadataOverdue ?? false)).children(
                        h.span.children(formatScheduleFrequency(record, t)),
                      ),
                      // The next target states its own line instead of trailing the
                      // frequency: one long weekday rule wraps, and the rows then keep
                      // their names and actions on the same lines.
                      h.span.class(css.nextRun ?? false).class(overdue && (css.metadataOverdue ?? false)).children(
                        h.span.children(`${t('list.nextRun')} `),
                        h.time.attr('datetime', nextRunAt).children(nextRun.absolute),
                        h.span.class(css.nextRunRelative ?? false).children(nextRun.relative),
                      ),
                    ),
                    h.button
                      .attr('type', 'button')
                      .class(css.deleteButton ?? false)
                      .attr('aria-label', t('delete.label', { title: taskName(record) }))
                      .attr('title', t(deleting.includes(record.id) ? 'delete.pending' : 'delete.action'))
                      .prop('disabled', deleting.includes(record.id))
                      .on('click', () => Message.Delete({ id: record.id }))
                      .children(IconTrashOutlineRegular(h, { key: record.id, props: { size: 14 } })),
                  )
              }),
            )
          : null,
      )
  },
})
