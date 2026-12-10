/** Plan-mode status chip over the host-computed plan projection. */
import { Effect, Schema } from 'effect'
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconCloseCircleFillRegular, IconPlanOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the ui-conversation SlotMap merge (the input.plan seat and
// its {locked} owner share).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the `plan` SessionProjectionMap merge for the projection read.
import type {} from '@deepseek-ai/dsh-plan-mode/client'
import type { PlanChipInjected } from './index.ts'
import css from './PlanModeControl.module.css'

/** Full plan-seat component props: runtime share (standard kit + locked owner prop) & injected share & the locale seat. */
export type PlanChipProps =
  PropsRuntime<'conversation.input.plan'> & PropsRenderSlots<never> & PropsRenderFactories & InjectFace<PlanChipInjected> & PropsLocale<'plan'>

interface PlanModeModel {
  readonly leaving: boolean
  readonly error: string | null
}

type PlanModeMessage =
  | { readonly _tag: 'Off' }
  | { readonly _tag: 'Settled'; readonly failure: string | null }

const PlanRead = atomRead('ui-plan/mode', (
  plan: { readonly active: boolean; readonly pending: boolean } | undefined,
) => plan)

/**
 * Plan-mode status over the host-computed `plan` projection. The chip renders
 * only while the effective target is plan mode (`pending ? !active : active`
 * — a folded host value, not client optimism) and executes /plan off.
 */
export const PlanChip = Html.component({
  name: 'PlanChip',
  props: componentProps<PlanChipProps>(),
  model: Schema.Struct({ leaving: Schema.Boolean, error: Schema.NullOr(Schema.String) }),
  message: UiSchema.TaggedEnum({
    Off: {},
    Settled: { failure: Schema.NullOr(Schema.String) },
  }),
  reads: {
    plan: { owner: PlanRead, select: (_model, props) => props.keyedSources.projection('plan') },
  },
}).make({
  init: (): PlanModeModel => ({ leaving: false, error: null }),
  update: ($, message: PlanModeMessage) => {
    if (message._tag === 'Settled') return $.set({ leaving: false, error: message.failure })
    if ($.model.leaving || $.props.locked) return $.model
    const exitPlanMode = $.props.exitPlanMode
    const ExitPlan = Command.make('PlanChip.exit', { args: {} }, () => Effect.match(
      Effect.tryPromise({ try: () => exitPlanMode(), catch: cause => cause }),
      {
        onFailure: (cause): PlanModeMessage => ({ _tag: 'Settled', failure: cause instanceof Error ? cause.message : String(cause) }),
        onSuccess: (failure): PlanModeMessage => ({ _tag: 'Settled', failure }),
      },
    ))
    return $.set({ leaving: true, error: null }).run(ExitPlan.make({}))
  },
  view: (h, model) => {
    const plan = h.reads.plan
    if (plan === undefined) return h.el('span').attr('style', 'display: contents')
    const target = plan.pending ? !plan.active : plan.active
    if (!target) return h.el('span').attr('style', 'display: contents')
    const { locked, t } = h.props
    const leaving = model.leaving
    const error = model.error
    return h.span.class(css.wrap).children(
      h.button
        .class(css.chip)
        .attr('type', 'button')
        .attr('aria-label', t('chip.on.aria'))
        .attr('title', t('chip.on.title'))
        .attr('disabled', locked || leaving ? 'true' : undefined)
        .on('click', () => ({ _tag: 'Off' }))
        .children(
          h.span.class(css.glyph).attr('aria-hidden', 'true').children(
            IconPlanOutlineRegular(h, { props: { size: 14, className: css.restGlyph } }),
            IconCloseCircleFillRegular(h, { props: { size: 14, className: css.hoverGlyph } }),
          ),
          t('chip.label'),
        ),
      error === null
        ? undefined
        : h.span.class(css.error).attr('role', 'status').attr('title', error).children(t('chip.exitFailed')),
    )
  },
})
