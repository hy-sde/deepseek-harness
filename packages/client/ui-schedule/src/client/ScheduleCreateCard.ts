/** The `schedule_create` transcript card: one created task's title, rule, and open action. */
import type { View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Button, IconClockOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ScheduleId, ScheduleRecord } from '@deepseek-ai/dsh-schedule/client'
import { formatScheduleFrequency, taskName } from './schedule-format.ts'
import { scheduleCreateCardModel } from './schedule-create-card.ts'
import css from './ScheduleCreateCard.module.css'

/** Fields one card reads. */
export interface ScheduleCreateCardInput {
  readonly callId: string
  readonly toolName: string
  readonly block: ToolResultNode
  /**
   * Show one created task's detail in the right Sidebar.
   * @param id - Task created by this call.
   */
  readonly openTaskDetail: (id: ScheduleId) => void
  /** The active locale's copy. */
  readonly t: TranslateNS<'schedule.manager'>
  /** Authoritative catalog row for the created task; null once a newer read no longer lists it. */
  readonly currentTask?: ScheduleRecord | null
}

/**
 * Render one `schedule_create` call as the created task's card.
 *
 * A settled result yields the task's title, its localized frequency, and the
 * button that opens that task's right-Sidebar detail. A running call, a failed
 * creation, or a replayed result with no complete task renders its title and
 * raw result text with no open action, so the card never presents an identity
 * it does not have.
 * @param h - The owning component's native HTML helper.
 * @param props - The settled card payload, injected task navigation, and copy.
 * @returns The created task's transcript card.
 */
export function ScheduleCreateCard<Msg>(h: Html.H<Msg>, props: ScheduleCreateCardInput): View.Content<Msg> {
  const { block, toolName, openTaskDetail, t, currentTask } = props
  const model = scheduleCreateCardModel(block, toolName)
  const task = currentTask ?? model.task
  const deleted = currentTask === null
  const title = currentTask === undefined || currentTask === null ? model.title : taskName(currentTask)
  const openable = task !== undefined && !deleted
  const frequencyText = (row: ScheduleRecord): string =>
    deleted ? t('card.deleted') : formatScheduleFrequency(row, t)
  return h.div.class(css.card ?? false).attr('data-tool', 'schedule_create').children(
    openable
      ? h.button
        .attr('type', 'button')
        .class(css.cardOpen ?? false)
        .attr('aria-label', t('card.openLabel', { title }))
        .on('click', () => { openTaskDetail(task.id) })
      : null,
    h.div.class(css.row ?? false).children(
      h.span.class(css.leading ?? false).children(IconClockOutlineRegular(h, { props: { size: 18 } })),
      h.span.class(css.body ?? false).children(
        h.span.class(css.title ?? false).children(title),
        task !== undefined
          ? h.span.class(css.frequency ?? false)
            .children(frequencyText(task))
          : null,
      ),
      openable
        ? Button(h, { variant: 'outline', size: 'sm', className: css.openButton })
          .on('click', () => { openTaskDetail(task.id) })
          .children(t('card.open'))
        : null,
    ),
    task === undefined && model.output !== null
      ? h.pre.class(css.fallback ?? false).children(model.output)
      : null,
  )
}
