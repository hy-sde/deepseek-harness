/** Fixed saved receipt inside a task-tool call row. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, DisclosureRow, IconCheckOutlineRegular, IconChevronRightOutlineRegular, IconClockOutlineRegular,
  IconRightUpOutlineRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { HostObservable, InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { z } from 'zod'
import type { Config } from '../config.ts'
import { taskReceiptSchema } from '../records.ts'
import type { Task, Tree } from '../records.ts'
import { MINUTE_MS } from '../policy.ts'
import { formatProgress } from './Progress.ts'
import { TimelineIcon } from './TimelineIcon.ts'

/** Source bindings and the panel opener the tool card calls. */
export interface TaskCardInjected {
  sources: {
    locale: HostObservable<{ active: string }>
    settings: HostObservable<ConfigFormSnapshot<Config>>
  }
  openTask: (tree: Tree['id'], task?: Task['id']) => void
}

/** Full props of the saved task receipt row. */
export type TaskCardProps = ToolCallViewProps & PropsLocale<'timeline'> & InjectFace<TaskCardInjected>

const metadataSchema = z.object({ timeline: taskReceiptSchema.nullable() })
const LocaleRead = atomRead('TimelineTaskCard.locale', (value: { active: string }) => value)
const SettingsRead = atomRead('TimelineTaskCard.settings', (value: ConfigFormSnapshot<Config>) => value)

/** Render a fixed saved receipt; pending, rejected and older calls keep their ordinary tool details. */
export const TaskCard = Html.component({
  name: 'TimelineTaskCard',
  props: componentProps<TaskCardProps>(),
  model: Schema.Boolean,
  message: Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  reads: {
    locale: { owner: LocaleRead, select: (_model, props) => props.sources.locale },
    settings: { owner: SettingsRead, select: (_model, props) => props.sources.settings },
  },
}).make({
  init: () => false,
  update: (_$, message) => message._tag === 'Toggle',
  view: (h, expanded) => {
    const { phase, block, openTask, inspect, t } = h.props
    const locale = h.reads.locale.active
    const decimals = h.reads.settings.value?.progressDecimals ?? 2
    const receipt = phase !== 'result' || block.isError
      ? null
      : metadataSchema.safeParse(block.meta).data?.timeline ?? null
    const failed = phase === 'result' && block.isError
    const pending = phase !== 'result'
    const text = phase === 'result'
      ? block.content.filter(item => item.type === 'text').map(item => item.text).join('\n')
      : ''
    const gap = receipt?.previousAt == null ? null : receipt.at - receipt.previousAt
    const minutes = gap === null ? 0 : Math.floor(gap / MINUTE_MS)
    const hours = Math.floor(minutes / 60)
    const duration = minutes < 1
      ? `< 1 ${t('minutes')}`
      : [hours > 0 ? `${hours} ${t('hours')}` : '', minutes % 60 > 0 ? `${minutes % 60} ${t('minutes')}` : '']
        .filter(Boolean).join(' ')
    const gapLabel = t('taskUpdateGap', { duration })
    const percent = (value: number) => `${formatProgress(value, decimals)}%`
    const change = (before: number, after: number) =>
      percent(before) === percent(after) ? percent(after) : `${percent(before)} → ${percent(after)}`
    const descriptionId = h.id('receipt')
    return DisclosureRow(h, {
      className: 'timeline-tool-update',
      icon: helper => TimelineIcon(helper, { size: 14 }),
      title: t(failed ? 'taskUpdateFailed' : phase === 'start' ? 'taskUpdatePending' : 'taskUpdate'),
      open: expanded,
      expandable: !pending,
      onToggle: () => ({ _tag: 'Toggle' } as const),
      running: pending,
      expandOnRowClick: true,
      collapsedContent: receipt === null ? null : h.span.class('timeline-tool-summary').children(
        h.span.children(receipt.title),
        h.span.children(change(receipt.before, receipt.after)),
      ),
      headerAccessory: receipt === null ? null : Button(h, { size: 'sm', className: 'timeline-card-open' })
        .attr('aria-label', t('openTaskTree')).attr('title', t('openTaskTree'))
        .on('click', () => { openTask(receipt.tree) })
        .children(IconRightUpOutlineRegular(h, { key: 'accessory', props: { size: 14 } })),
    }, receipt === null
      ? h.pre.class(failed ? 'timeline-card-failure' : 'timeline-card-raw').children(text)
      : h.section.class('timeline-task-card').attr('aria-label', receipt.title)
        .attr('data-increased', receipt.after > receipt.before ? 'true' : 'false')
        .children(
          h.header.class('timeline-card-heading').children(
            h.strong.attr('title', receipt.title).children(
              TimelineIcon(h, { size: 14 }),
              h.span.children(receipt.title),
            ),
            h.div.class('timeline-card-progress')
              .attr('aria-label', `${t('progress')}: ${change(receipt.before, receipt.after)}`)
              .children(
                percent(receipt.before) === percent(receipt.after) ? null : h.strong.children(
                  formatProgress(receipt.before, decimals),
                  h.span.children('%'),
                  IconChevronRightOutlineRegular(h, { key: 'change', props: { size: 12 } }),
                ),
                h.strong.children(formatProgress(receipt.after, decimals), h.span.children('%')),
              ),
          ),
          h.div.class('timeline-card-meta').children(
            h.span.children(receipt.branch),
            h.span.attr('title', new Date(receipt.at).toLocaleString(locale)).children(
              h.time.attr('datetime', new Date(receipt.at).toISOString()).children(
                new Date(receipt.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false }),
              ),
              gap !== null && gap >= 0 ? ` · ${gapLabel}` : null,
            ),
          ),
          h.ul.class('timeline-card-tasks').children(receipt.tasks.map((task, index) => h.li.key(task.id).children(
            Tooltip(h, {
              key: task.id,
              props: { label: `${task.title}\n${t(task.status)}${task.note ? ` · ${task.note}` : ''}`, side: 'top', portal: true, delayMs: 500 },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.button.attr('type', 'button').class('timeline-card-task')
                  .attr('data-status', task.status)
                  .attr('aria-label', `${task.title} · ${t(task.status)} · ${change(task.before, task.after)}`)
                  .attr('aria-describedby', task.note ? `${descriptionId}-${index}` : undefined)
                  .on('click', () => { openTask(receipt.tree, task.id) })
                  .children(
                    h.span.class('timeline-card-status').attr('aria-hidden', 'true').children(
                      task.status === 'done'
                        ? IconCheckOutlineRegular(h, { key: 'done', props: { size: 14 } })
                        : task.status === 'active'
                          ? IconClockOutlineRegular(h, { key: 'active', props: { size: 14 } })
                          : h.span.class('timeline-status-dot'),
                    ),
                    h.span.class('timeline-card-task-copy').children(
                      h.span.children(task.title),
                      h.span.attr('id', `${descriptionId}-${index}`).children(task.note),
                    ),
                    ['blocked', 'paused', 'retired'].includes(task.status)
                      ? h.span.class('timeline-card-state').children(t(task.status))
                      : null,
                    h.span.class('timeline-card-task-progress').children(
                      percent(task.before) === percent(task.after) ? null : h.span.children(
                        h.span.children(percent(task.before)),
                        IconChevronRightOutlineRegular(h, { key: 'row-change', props: { size: 10 } }),
                      ),
                      h.span.children(percent(task.after)),
                    ),
                  )),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
          ))),
          receipt.total > receipt.tasks.length && h.button.attr('type', 'button').class('timeline-card-more')
            .on('click', () => { openTask(receipt.tree) })
            .children(
              t('taskUpdateMore', { count: receipt.total - receipt.tasks.length }),
              IconRightUpOutlineRegular(h, { key: 'more', props: { size: 14 } }),
            ),
        ),
    receipt === null && inspect !== undefined && Button(h, { size: 'sm', className: 'timeline-card-inspect' })
      .on('click', () => { inspect() }).children(t('details')),
    )
  },
})
