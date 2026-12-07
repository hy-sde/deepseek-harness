/**
 * The created tasks of one Turn, rendered as standalone cards beneath its
 * closing prose.
 */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ScheduleCatalogEntry, ScheduleId } from '@deepseek-ai/dsh-schedule/client'
import type { CatalogSnapshot } from './catalog-source.ts'
import { ScheduleCreateCard, type ScheduleCreateCardInput } from './ScheduleCreateCard.ts'
import { scheduleCreateCardModel } from './schedule-create-card.ts'
import { SCHEDULE_CREATE_TOOL, selectScheduleTasks } from './schedule-turn.ts'
import css from './ScheduleTurnCard.module.css'

/** Task navigation the turn row receives from its list registration. */
export interface ScheduleTurnCardInjected {
  /** Shared Host task catalog with its query state. */
  readonly sources: { readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>> }
  /** Ask for a read newer than one the caller already observed. */
  readonly onRetry: (since?: number) => Promise<void>
  /**
   * Show one created task's detail in the right Sidebar.
   * @param id - Task created by this Turn.
   */
  readonly openTaskDetail: (id: ScheduleId) => void
}

/** Props of the created-task row of one Turn tail. */
export type ScheduleTurnCardProps = ComposedProps<'conversation.chat.turnTail', string, never, undefined, ScheduleTurnCardInjected, never, 'schedule.manager'>

const StoredCatalog = atomRead('ScheduleTurnCard.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)

/** Ask once for a read that is newer than the cards' own creation results. */
const EnsureRead = Mount.make(
  'ScheduleTurnCard.EnsureRead',
  {
    args: {
      request: Schema.Number,
      onRetry: componentProps<(since?: number) => Promise<void>>(),
    },
  },
  (_element, initial) => Effect.sync(() => { void initial.onRetry(initial.request) }).pipe(Effect.as(Component.noop)),
)

/**
 * Render the tasks one Turn created as standalone cards beneath its closing
 * prose.
 *
 * Every list entry renders for every Turn, so this one narrows its own Turn
 * here. The cards carry the records their creation calls wrote, so only a read
 * issued after they appeared can state that one is gone.
 */
export const ScheduleTurnCard = Html.component({
  name: 'ScheduleTurnCard',
  props: componentProps<ScheduleTurnCardProps>(),
  model: componentProps<{ capture: { requestAtMount?: number } }>(),
  message: Schema.Never,
  reads: {
    catalog: { owner: StoredCatalog, select: (_model, props) => props.sources.catalog },
  },
}).make({
  init: () => ({ capture: {} }),
  update: $ => $.model,
  view: (h, model) => {
    const props = h.props
    const matched = selectScheduleTasks(props)
    if (matched === null) return h.text('')
    const catalog = h.reads.catalog
    model.capture.requestAtMount ??= catalog.readRequest
    const requestAtMount = model.capture.requestAtMount
    const records = catalog.settled && catalog.readSettled > requestAtMount ? catalog.records : undefined
    const cards = matched.created.map((block: ToolResultNode) => {
      const task = scheduleCreateCardModel(block, SCHEDULE_CREATE_TOOL).task
      const current = task === undefined || records === undefined
        ? undefined
        : records.find(record => record.id === task.id) ?? null
      const input: ScheduleCreateCardInput = {
        callId: block.callId,
        toolName: SCHEDULE_CREATE_TOOL,
        block,
        openTaskDetail: props.openTaskDetail,
        t: props.t,
        ...(current === undefined ? {} : { currentTask: current }),
      }
      return ScheduleCreateCard(h, input)
    })
    return h.div.class(css.list ?? false).onMount(EnsureRead({ request: requestAtMount, onRetry: props.onRetry })).children(
      matched.created.map((block, index) => h.div.key(block.callId).style({ display: 'contents' }).children(cards[index])),
    )
  },
})
