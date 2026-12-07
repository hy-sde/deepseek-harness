/** Read-only task revisions, folded until opened. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { Tag, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ProgressPrecision } from '../policy.ts'
import type { Task } from '../records.ts'
import { formatProgress, formatWeight } from './Progress.ts'
import { statusTones } from './status.ts'
import { Markdown } from './Markdown.ts'

/** Props of one task's saved revision history. */
export interface TaskHistoryProps extends PropsLocale<'timeline'> {
  readonly task: Task
  readonly locale?: string
  readonly decimals: ProgressPrecision
}

/** Revisions stay folded and unmounted until the user opens them. */
export const TaskHistory = Html.component({
  name: 'TimelineTaskHistory',
  props: componentProps<TaskHistoryProps>(),
  model: Schema.Boolean,
  message: Schema.Struct({ open: Schema.Boolean }),
}).make({
  init: () => false,
  update: (_$, message) => message.open,
  view: (h, open) => {
    const { task, locale = 'en', decimals, t } = h.props
    return h.details.class('timeline-task-history').attr('open', open ? '' : undefined)
      .on('toggle', event => ({ open: event.open }))
      .children(
        h.summary.children(
          t('taskHistory'), ' ',
          h.span.class('timeline-tab-count').children(String(task.history.length)),
        ),
        !open ? null : task.history.length === 0
          ? h.p.class('timeline-muted').children(t('emptyTaskHistory'))
          : h.ol.class('timeline-annotation-list').children(
            task.history.toReversed().map((revision, index) => h.li
              .key(String(task.history.length - index)).class('timeline-annotation').children(
                h.div.class('timeline-annotation-heading').children(
                  h.time.attr('datetime', new Date(revision.at).toISOString())
                    .children(new Date(revision.at).toLocaleString(locale)),
                  Tag(h, { tone: statusTones[revision.status] }).children(t(revision.status)),
                ),
                revision.title === task.title ? null : h.p.children(revision.title),
                h.dl.class('timeline-task-metrics').children(
                  h.div.children(
                    h.dt.children(t('progress')),
                    h.dd.children(
                      revision.previousProgress === null
                        || formatProgress(revision.previousProgress, decimals) === formatProgress(revision.progress, decimals)
                        ? ''
                        : `${formatProgress(revision.previousProgress, decimals)}% → `,
                      `${formatProgress(revision.progress, decimals)}%`,
                    ),
                  ),
                  h.div.children(
                    h.dt.children(t('durationWeight')),
                    h.dd.children(formatWeight(revision.weight)),
                  ),
                ),
                revision.description !== undefined && Markdown(h, { text: revision.description, t }),
                revision.note !== undefined && Markdown(h, { text: revision.note, t }),
                revision.details !== undefined && Markdown(h, { text: revision.details, t }),
              )),
          ),
      )
  },
})
