/** Shared tasks section of the Session panel: the task rows and the progress beside the section title. */
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { UiAtom } from '@effect/ui'
import { Atom } from 'effect/reactivity'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { TeamProjection, TeamTaskView } from '@deepseek-ai/dsh-agent-team/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import {
  componentProps, HoverCard, HoverCardGroup, IconChevronDownOutlineRegular,
  StateDot, Tooltip, type StateDotState,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { NS, type TeamKey } from './locales.ts'
import type { createTeamBoardStore } from './team-board-store.ts'
import css from './TeamBoard.module.css'

/** Full props of the shared tasks section body. */
export type TeamBoardProps =
  PropsRuntime<'conversation.session.panel.section'> & PropsRenderSlots<never> & PropsRenderFactories


  & PropsStore<ReturnType<typeof createTeamBoardStore>>
  & PropsLocale<typeof NS>

/** Tasks the list shows before its fold control holds the rest back. */
const FOLD_LIMIT = 5

type VisibleTask = TeamTaskView & { status: Exclude<TeamTaskView['status'], 'deleted'> }


/** Full props of the progress beside the section title. */
export type TeamProgressProps =
  PropsRuntime<'conversation.session.panel.section.actions'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<typeof NS>

type TeamBoardMessage =
  | { readonly _tag: 'ToggleTask'; readonly id: string }

const statusKeys = {
  pending: 'status.pending', in_progress: 'status.in_progress', completed: 'status.completed',
} satisfies Record<VisibleTask['status'], TeamKey>

const dotStates = {
  pending: 'idle', in_progress: 'ongoing', completed: 'done',
} satisfies Record<VisibleTask['status'], StateDotState>

const BoardRead = UiAtom.family(propsFamily((props: TeamBoardProps) => Atom.readable(get => ({
  team: get(props.keyedSources.projection('agentTeam')),
  unfolded: get(props.store).unfolded,
}))), { name: 'agent-team/board' })

const ProgressRead = atomRead('agent-team/progress', (team: TeamProjection | undefined) => team)

function visibleTasks(team: TeamProjection): VisibleTask[] {
  return team.tasks.filter((task): task is VisibleTask => task.status !== 'deleted')
}

/**
 * Order the tasks for the list: the ones in progress, then the pending ones,
 * each in source order, then the completed ones with the latest in source
 * order first. A task carries no completion time, so source order stands in
 * for it.
 * @param tasks - the visible tasks in source order.
 * @returns the tasks in display order.
 */
function listOrder(tasks: readonly VisibleTask[]): VisibleTask[] {
  return [
    ...tasks.filter(task => task.status === 'in_progress'),
    ...tasks.filter(task => task.status === 'pending'),
    ...tasks.filter(task => task.status === 'completed').reverse(),
  ]
}

/** Compose the completed, active, and pending counts into the header line. */
function progressLabel(tasks: readonly VisibleTask[], t: TeamBoardProps['t']): string {
  const completed = tasks.filter(task => task.status === 'completed').length
  const active = tasks.filter(task => task.status === 'in_progress').length
  const pending = tasks.length - completed - active
  return [
    ...completed > 0 ? [t('progress.completed', { count: completed })] : [],
    ...active > 0 ? [t('progress.active', { count: active })] : [],
    ...pending > 0 ? [t('progress.pending', { count: pending })] : [],
  ].join('\u2002·\u2002')
}

/**
 * Build one task row with its hover summary and expanded details.
 * @param h - the board's HTML helper.
 * @param task - the task to draw.
 * @param rootId - the root Session owning the task, part of the details id.
 * @param expanded - whether the row shows its details.
 * @param t - localized copy.
 * @param renderFactorySlot - the board's factory seat.
 * @returns the task list item.
 */
function TaskRow(
  h: Html.H<TeamBoardMessage>,
  {
    task, rootId, expanded, t, renderFactorySlot,
  }: {
    task: VisibleTask
    rootId: SessionId
    expanded: boolean
    t: TeamBoardProps['t']
    renderFactorySlot: TeamBoardProps['renderFactorySlot']
  },
) {
  const owner = task.ownerName ?? task.ownerId ?? t('unowned')
  const blocked = task.status === 'pending' && !task.ready
  const detailsId = `team-task-${rootId}-${task.id}`
  const state = blocked ? 'warning' : dotStates[task.status]
  const status = blocked ? t('blocked') : t(statusKeys[task.status])
  const details = renderFactorySlot(h, 'conversation.session.panel.details', {
    title: task.subject,
    lines: [t('hover.owner', { name: owner }), ...task.description ? [task.description] : []],
    status: { state, label: status },
  }, { key: `team-details-${task.id}` })
  const descriptionNode = task.description !== undefined && task.description !== ''
    ? h.p.class(css.description).children(task.description)
    : undefined
  // An expanded row already shows its details, so its hover card stays closed.
  return h.li
    .key(task.id)
    .class(css.task)
    .attr('data-team-task', task.id)
    .attr('data-status', task.status)
    .attr('data-expanded', expanded ? '' : undefined)
    .children(
      (() => {
        const rowButton = h.button
          .class(css.taskRow)
          .attr('type', 'button')
          .attr('aria-expanded', expanded ? 'true' : 'false')
          .attr('aria-controls', detailsId)
          .on('click', () => ({ _tag: 'ToggleTask', id: task.id }))
          .children(
            h.span.class(css.glyph).attr('role', 'img').attr('aria-label', status).children(
              StateDot(h, { props: { state } }),
            ),
            h.span.class(css.subject).children(task.subject),
            h.span.class(css.chevron).attr('aria-hidden', 'true').children(
              IconChevronDownOutlineRegular(h, { props: { size: 14 } }),
            ),
          )
        return HoverCard(h, {
          key: task.id,
          props: { grouped: true, disabled: expanded },
          view: card => h.span.style({ display: 'contents' }).children(
            card.trigger(rowButton as never),
            card.open ? card.popup(h.div).children(details) : null,
          ),
        })
      })(),
      expanded
        ? h.div.class(css.details).id(detailsId).attr('data-team-task-details', '').children(
          descriptionNode,
          h.p.class(css.owner).attr('data-team-task-owner', '').children(
            h.span.class(css.ownerLabel).children(`${t('owner')}: `),
            Tooltip(h, {
              props: { label: owner, onlyWhenClipped: true, delayMs: 500, portal: true, side: 'top' },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.span.class(css.ownerValue).children(owner)),
                tip.open ? tip.popup(h.span) : null,
              ),
            }),
          ),
        )
        : undefined,
    )
}

/**
 * Render read-only tasks: the ones in progress first, then the pending ones,
 * then the completed ones. The list shows five tasks and then a fold control
 * that shows the rest, once that holds back two tasks or more; the choice is
 * kept per Session. The Session panel owns the title and scrolling, and hides
 * the section while this renders nothing.
 * @returns the task list with any board failure, or null with neither.
 */
export const TeamBoard = Html.component({
  name: 'TeamBoard',
  props: componentProps<TeamBoardProps>(),
  model: Schema.Struct({ expandedTaskId: Schema.optional(Schema.String) }),
  message: Schema.Struct({ _tag: Schema.Literal('ToggleTask'), id: Schema.String }),
  reads: { board: { owner: BoardRead, select: (_model, props) => props } },
}).make({
  init: () => ({}),
  update: ($, message: TeamBoardMessage) => $.evolve({
    expandedTaskId: current => current === message.id ? undefined : message.id,
  }),
  view: (h, model) => {
    const { sessionId, actions, renderFactorySlot, t } = h.props
    const { team, unfolded } = h.reads.board
    if (team === undefined || !team.enabled) return h.el('span').attr('style', 'display: contents')
    const ordered = listOrder(visibleTasks(team))
    if (ordered.length === 0 && team.failure === undefined) return h.el('span').attr('style', 'display: contents')
    // Folding holds back two tasks or more, since the fold control takes a row itself.
    const foldable = ordered.length > FOLD_LIMIT + 1
    const tasks = foldable && !unfolded ? ordered.slice(0, FOLD_LIMIT) : ordered
    const label = unfolded ? t('list.less') : t('list.more', { count: ordered.length - FOLD_LIMIT })
    const expandedTaskId = model.expandedTaskId
    return h.div.class(css.board).attr('data-team-panel', '').children(
      team.failure !== undefined
        ? h.div.class(css.error).attr('role', 'alert').children(
          StateDot(h, { props: { state: 'error' } }),
          t('failure', { message: team.failure }),
        )
        : undefined,
      tasks.length > 0
        ? HoverCardGroup(h, {
          props: {},
          view: group => group.root(
            h.ul.class(css.tasks).children(
              ...tasks.map(task => TaskRow(h, {
                task,
                rootId: sessionId,
                expanded: expandedTaskId === task.id,
                t,
                renderFactorySlot,
              })),
            ),
          ),
        })
        : undefined,
      foldable
        ? renderFactorySlot(h, 'conversation.session.panel.fold', {
          expanded: unfolded,
          label,
          name: t('list.foldName', { label }),
          onToggle: () => { actions.unfoldedSet(!unfolded) },
        })
        : undefined,
    )
  },
})

/**
 * Render the tasks' progress beside the section title, one line that clips.
 * @returns the progress phrase, or null without visible tasks.
 */
export const TeamProgress = Html.component({
  name: 'TeamProgress',
  props: componentProps<TeamProgressProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { team: { owner: ProgressRead, select: (_model, props) => props.keyedSources.projection('agentTeam') } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const team = h.reads.team
    if (team === undefined || !team.enabled) return h.el('span').attr('style', 'display: contents')
    const progress = progressLabel(visibleTasks(team), h.props.t)
    if (progress === '') return h.el('span').attr('style', 'display: contents')
    return h.span.class(css.progress).children(progress)
  },
})
