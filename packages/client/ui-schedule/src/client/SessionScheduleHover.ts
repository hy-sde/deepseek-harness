/**
 * Scheduled-task section of the Sidebar Session-row hover card.
 *
 * The row's own card already carries the Session title, its relative time, and
 * the trailing status line; this seat contributes the Session's active tasks
 * between them. It is mounted only while the card is open, and it projects the
 * one shared Host task catalog onto the hovered Session.
 */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { IconClockOutlineRegular, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule/client'
import type { CatalogSnapshot } from './catalog-source.ts'
import { formatScheduleFrequency, nextRunParts, orderScheduleRecords, taskName } from './schedule-format.ts'
import { taskNextRunAt } from './task-record.ts'
import { selectSessionScheduleFacts } from './session-schedule-state.ts'
import css from './SessionScheduleMark.module.css'

/** Most task rows one hover card shows before it reports the omitted remainder. */
export const SESSION_HOVER_TASK_LIMIT = 2

/** Injected share of the Session-row hover-card task section: the shared Host task catalog. */
export interface SessionScheduleHoverInjected {
  /** One catalog shared by every row, bound to the renderer's source atoms. */
  readonly sources: { readonly catalog: HostObservable<CatalogSnapshot<ScheduleCatalogEntry>> }
}

/** Full props of the Session-row hover-card task section. */
export type SessionScheduleHoverProps = ComposedProps<'sidebar.session.row.hover', string, never, undefined, SessionScheduleHoverInjected, never, 'schedule.catalog'>

const StoredCatalog = atomRead('SessionScheduleHover.catalog', (value: CatalogSnapshot<ScheduleCatalogEntry>) => value)

/**
 * Render up to {@link SESSION_HOVER_TASK_LIMIT} overdue-first task rows.
 *
 * The reference clock is sampled once per mount: the card is a long-hover
 * preview, so its "next run" text must not drift while the pointer rests.
 */
export const SessionScheduleHover = Html.component({
  name: 'SessionScheduleHover',
  props: componentProps<SessionScheduleHoverProps>(),
  model: Schema.Struct({ now: Schema.Number }),
  message: Schema.Never,
  reads: {
    catalog: { owner: StoredCatalog, select: (_model, props) => props.sources.catalog },
  },
}).make({
  init: () => ({ now: Date.now() }),
  update: $ => $.model,
  view: (h, model) => {
    const facts = selectSessionScheduleFacts(h.reads.catalog, h.props.sessionId)
    if (!facts.hasActive) return h.text('')
    const { t } = h.props
    const ordered = orderScheduleRecords(facts.records, model.now)
    const shown = ordered.slice(0, SESSION_HOVER_TASK_LIMIT)
    const omitted = ordered.length - shown.length
    return h.div.class(css.tasks ?? false).attr('data-session-schedule-tasks', '').children(
      shown.map((record) => {
        const nextRunAt = taskNextRunAt(record)
        const nextRun = nextRunParts(nextRunAt, t('time.locale'), model.now, t)
        return h.div.key(record.id).class(css.task ?? false).attr('data-session-schedule-task', '').children(
          h.span.class(css.taskIcon ?? false).attr('aria-hidden', 'true')
            .children(IconClockOutlineRegular(h, { key: record.id, props: { size: 12 } })),
          h.span.class(css.taskBody ?? false).children(
            h.span.class(css.taskName ?? false).children(taskName(record)),
            h.span.class(css.taskTiming ?? false).children(
              `${formatScheduleFrequency(record, t)} · `,
              h.time.attr('datetime', nextRunAt).children(nextRun.absolute),
              ' ',
              h.span.class(css.taskRelative ?? false).children(nextRun.relative),
            ),
          ),
        )
      }),
      omitted > 0
        ? h.div.class(css.omitted ?? false).children(t('hover.more', { count: omitted }))
        : null,
    )
  },
})
