/**
 * GoalBar: the goal indicator docked above the message composer (input dock
 * strip). A present goal shows a goal glyph, a phase label, the truncated
 * objective, and icon actions — edit (inline form in the same strip), clear,
 * then pause when armed (disabled until activation is known) or resume when
 * active-disarmed, paused, or blocked.
 * Goal creation lives on the `/goal` command, not here: loading (undefined), no goal
 * (null), and complete goals render nothing. Durable state arrives as the projected whole snapshot;
 * process-local activation arrives through the injected activation source.
 */
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconCheckOutlineRegular, IconCloseOutlineRegular, IconEditOutlineRegular,
  IconGoalOutlineRegular, IconPauseOutlineRegular, IconPlayOutlineRegular, IconTrashOutlineRegular,
  InlineEditor, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { GoalActivation, GoalSnapshot } from '@deepseek-ai/dsh-goal/client'
import type { ComposedProps, PropsLocale, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import type { GoalActionResult, GoalBarActions, GoalBarInjected } from './slots.ts'
import type { GoalKey } from './locales.ts'
import css from './GoalBar.module.css'

/** Strip label keys per visible phase; complete goals render nothing. */
const PHASE_LABELS = {
  active: 'phase.active',
  paused: 'phase.paused',
  blocked: 'phase.blocked',
} as const satisfies Record<string, GoalKey>

/** Strip label for an active goal using its process-local activation. */
function activeLabel(activation: GoalActivation | undefined, t: TranslateNS<'goal'>): string {
  if (activation === 'disarmed') return t('phase.active.disarmed')
  return t(PHASE_LABELS.active)
}

/** Props rendered by the strip itself. */
export interface GoalBarProps extends GoalBarActions {
  /** Current goal snapshot; undefined = capability absent or loading, null = no goal set. */
  goal: GoalSnapshot | null | undefined
  /** Process-local continuation activation; absent while the live read is pending. */
  activation?: GoalActivation | undefined
}

const Message = UiSchema.TaggedEnum({
  Edit: {},
  CancelEdit: {},
  Draft: { value: Schema.String },
  Save: {},
  Clear: { id: Schema.String },
  Pause: { resume: Schema.Boolean },
  Settled: { kind: Schema.Literals(['edit', 'clear', 'toggle']), ok: Schema.Boolean, error: Schema.optional(Schema.String), clearedId: Schema.optional(Schema.String) },
})

const RunGoalAction = Command.make('GoalBar.action', {
  args: {
    kind: Schema.Literals(['edit', 'clear', 'toggle']),
    run: componentProps<() => Promise<GoalActionResult>>(),
    clearedId: Schema.optional(Schema.String),
  },
}, ({ kind, run, clearedId }) => Effect.match(Effect.tryPromise(run), {
  onFailure: (): typeof Message.Type => Message.Settled({ kind, ok: false, error: 'transport' }),
  onSuccess: (result): typeof Message.Type => {
    if (result.ok) {
      const clearedPart = clearedId === undefined ? {} : { clearedId }
      return Message.Settled({ kind, ok: true, ...clearedPart })
    }
    return Message.Settled({ kind, ok: false, error: `${result.error.message} (${result.error.code})` })
  },
}))

/** Tooltip-wrapped icon control used by both strip states. */
function iconButton<Msg>(
  h: Html.H<Msg>, key: string, label: string, icon: View.Content<Msg>, message: Msg, disabled: boolean, className?: string,
): View.Content<Msg> {
  return Tooltip(h, {
    key,
    props: { label, side: 'bottom', delayMs: 500, portal: true },
    view: tip => h.span.style({ display: 'contents' }).children(
      tip.trigger(h.button.attr('type', 'button').class(css.iconBtn, className ?? false)
        .prop('disabled', disabled).attr('aria-label', label)
        .on('click', message).children(icon)),
      tip.open ? tip.popup(h.span) : null,
    ),
  })
}

const ClockSchema = Schema.Struct({
  editing: Schema.Boolean,
  draft: Schema.String,
  pending: Schema.Boolean,
  actionError: Schema.NullOr(Schema.String),
  clearedGoalId: Schema.NullOr(Schema.String),
  goalId: Schema.NullOr(Schema.String),
})

/** One strip rendering for the given goal state. */
export const GoalBar = Html.component({
  name: 'GoalBar',
  props: componentProps<GoalBarProps & PropsLocale<'goal'>>(),
  model: ClockSchema,
  message: Message,
}).make({
  init: $ => ({
    editing: false,
    draft: '',
    pending: false,
    actionError: null,
    clearedGoalId: null,
    goalId: $.props.goal?.id ?? null,
  }),
  update: ($, message) => {
    const goalId = $.props.goal?.id ?? null
    const aligned = $.model.goalId === goalId
    const base = { ...$.model, goalId, ...aligned ? {} : { editing: false, actionError: null, clearedGoalId: null } }
    if (message._tag === 'Edit') return $.set({ ...base, editing: true, draft: $.props.goal?.objective ?? '' })
    if (message._tag === 'CancelEdit') return $.set({ ...base, editing: false })
    if (message._tag === 'Draft') return $.set({ ...base, draft: message.value })
    if (message._tag === 'Clear') {
      if ($.model.pending) return $.model
      return $.set({ ...base, pending: true, actionError: null })
        .run(RunGoalAction.make({ kind: 'clear', run: $.props.onClear, clearedId: message.id }))
    }
    if (message._tag === 'Pause') {
      if ($.model.pending) return $.model
      return $.set({ ...base, pending: true, actionError: null })
        .run(RunGoalAction.make({ kind: 'toggle', run: message.resume ? $.props.onResume : $.props.onPause }))
    }
    if (message._tag === 'Save') {
      const objective = $.model.draft.trim()
      if ($.model.pending || objective === '') return $.model
      return $.set({ ...base, pending: true, actionError: null })
        .run(RunGoalAction.make({ kind: 'edit', run: () => $.props.onEdit(objective) }))
    }
    const error = message.error ?? null
    return $.set({
      ...base,
      pending: false,
      actionError: error,
      ...message.kind === 'edit' && message.ok ? { editing: false } : {},
      ...message.kind === 'clear' && message.ok && message.clearedId !== undefined ? { clearedGoalId: message.clearedId } : {},
    })
  },
  view: (h, model) => {
    const { goal, activation, t } = h.props
    if (goal == null || goal.phase === 'complete') return h.span.attr('hidden', '')
    const aligned = model.goalId === goal.id
    const cleared = aligned && model.clearedGoalId === goal.id
    if (cleared) return h.span.attr('hidden', '')
    const editing = aligned && model.editing
    const pending = model.pending
    const actionError = aligned ? model.actionError : null
    if (editing) {
      return h.div.class(css.dock).attr('data-goal-bar', '').children(
        h.div.class(css.bar, css.editBar).children(
          InlineEditor(h, {
            props: { value: model.draft, label: t('objective.aria') },
            onEmit: { Changed: ({ value }) => Message.Draft({ value }), Saved: () => Message.Save(),
              Cancelled: () => Message.CancelEdit() },
          }),
          actionError !== null ? h.span.class(css.error).attr('role', 'alert').children(actionError) : null,
          h.div.class(css.actions).children(
            iconButton(h, 'save', t('action.save'), IconCheckOutlineRegular(h, { props: { size: 14 } }), Message.Save(), pending || model.draft.trim() === ''),
            iconButton(h, 'cancel', t('action.cancel'), IconCloseOutlineRegular(h, { props: { size: 14 } }), Message.CancelEdit(), pending),
          ),
        ),
      )
    }
    const title = goal.phase === 'blocked' ? goal.blockedReason?.message : undefined
    const label = goal.phase === 'active' ? activeLabel(activation, t) : t(PHASE_LABELS[goal.phase])
    const resume = goal.phase !== 'active' || activation === 'disarmed'
    const toggleLabel = t(resume ? 'action.resume' : 'action.pause')
    return h.div.class(css.dock).attr('data-goal-bar', '').children(
      h.div.class(css.bar).attr('title', title).children(
        h.span.class(css.goalGlyph).children(IconGoalOutlineRegular(h, { props: { size: 14 } })),
        h.span.class(css.label).children(label),
        h.span.class(css.objective).children(goal.objective),
        actionError !== null ? h.span.class(css.error).attr('role', 'alert').children(actionError) : null,
        h.div.class(css.actions).children(
          iconButton(h, 'edit', t('action.edit'), IconEditOutlineRegular(h, { props: { size: 14 } }), Message.Edit(), pending),
          iconButton(h, 'clear', t('action.clear'), IconTrashOutlineRegular(h, { props: { size: 14 } }), Message.Clear({ id: goal.id }), pending),
          iconButton(h, 'toggle', toggleLabel, resume ? IconPlayOutlineRegular(h, { props: { size: 14 } }) : IconPauseOutlineRegular(h, { props: { size: 14 } }),
            Message.Pause({ resume }), pending || (!resume && activation === undefined)),
        ),
      ),
    )
  },
})

/** Full props of the dock entry: InputZone owner share + injected verbs/activation source + the locale seat. */
export type GoalDockProps = ComposedProps<
  'conversation.input.dock', string, never, undefined, GoalBarInjected, never, 'goal'
>

const ProjectionRead = atomRead('GoalDock.projection', (projection: unknown) => projection)
const ActivationRead = atomRead('GoalDock.activation', (activation: { id?: string; revision?: number; activation?: GoalActivation }) => activation)

/** Dock adapter: overlays process-local activation on the durable goal projection. */
export const GoalDock = Html.component({
  name: 'GoalDock',
  props: componentProps<GoalDockProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    projection: { owner: ProjectionRead, select: (_model, props) => props.keyedSources.projection('goal') },
    activation: { owner: ActivationRead, select: (_model, props) => props.sources.goalActivation },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const projection = h.reads.projection as { goal?: GoalSnapshot } | null | undefined
    const goal = projection == null ? projection : projection.goal
    const snapshot = h.reads.activation
    const activation = snapshot.id === goal?.id && snapshot.revision === goal?.revision ? snapshot.activation : undefined
    return GoalBar(h, {
      props: {
        goal,
        activation,
        onEdit: h.props.onEdit,
        onPause: h.props.onPause,
        onResume: h.props.onResume,
        onClear: h.props.onClear,
        t: h.props.t,
      },
    })
  },
})
