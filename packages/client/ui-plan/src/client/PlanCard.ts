/** Persistent transcript cards and pending-review sidebar navigation. */
import { Effect, Schema, Stream } from 'effect'
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { atomRead, shallowEqual } from '@deepseek-ai/dsh-client-store'
import { componentProps, FileTypeIcon, IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { SubmittedPlan } from './plan.ts'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import type { createPlanReviewStore, PlanReviewState } from './review-store.ts'
import type {} from './plan-definition.ts'
import type {} from '@deepseek-ai/dsh-client-ui-user-questions/client'
import css from './PlanPreview.module.css'

/** Session-bound navigation for logged plans. */
export interface PlanOpenInjected {
  /** Open or focus the exact submitted plan. */
  openPlan: (callId: ToolCallId) => void
}

/** Turn-keyed submitted plans and Session-bound navigation. */
export interface PlanCardsInjected extends PlanOpenInjected {
  keyedSources: {
    /** Resolve only this Turn's submitted plans, in invocation order. */
    plans: (turn: string) => HostObservable<readonly SubmittedPlan[]>
  }
}

/** Session-bound preview navigation for one pending review. */
export interface PlanReviewOpenInjected {
  /** Open the logged plan, or the request's temporary document when no invocation exists. */
  openReview: (review: PropsRuntime<'conversation.plan-review.actions'>['review'], requestKey: string) => void
  sources: {
    /** The Session on screen, whose right Sidebar the opens land in; `undefined` while none is. */
    sidebarMounted: HostObservable<string | undefined>
  }
}

/** Full props of the completed-Turn plan cards. */
export type PlanCardsProps =
  PropsRuntime<'conversation.chat.turnTail'> & PropsRenderSlots<never> & PropsRenderFactories & InjectFace<PlanCardsInjected> & PropsLocale<'plan'>

/** Full props of the pending-review opener. */
export type PlanReviewOpenProps =
  PropsRuntime<'conversation.plan-review.actions'>
  & PropsRenderSlots<never>
  & PropsRenderFactories
  & InjectFace<PlanReviewOpenInjected>
  & PropsLocale<'plan'>
  & PropsStore<ReturnType<typeof createPlanReviewStore>>

const PlansRead = atomRead('ui-plan/cards.plans', (plans: readonly SubmittedPlan[] | undefined) => plans, shallowEqual)
const ReviewStateRead = atomRead('ui-plan/review.state', (state: PlanReviewState) => state)
const SidebarMountedRead = atomRead('ui-plan/review.sidebarMounted', (sessionId: string | undefined) => sessionId !== undefined)

/** One-shot opener for a false→true condition, re-armed when the condition clears. */
const AutoOpen = Mount.make('PlanReviewOpen.auto', {
  args: { enabled: Schema.Boolean, run: Schema.Unknown },
}, (_node, initial: { readonly enabled: boolean; readonly run: unknown },
  changes: Stream.Stream<{ readonly enabled: boolean; readonly run: unknown }>) =>
  Effect.gen(function*() {
    let enabled = false
    const apply = (next: { readonly enabled: boolean; readonly run: unknown }): void => {
      if (next.enabled && !enabled) (next.run as () => void)()
      enabled = next.enabled
    }
    apply(initial)
    yield* Stream.runForEach(changes, args => Effect.sync(() => { apply(args) }))
    return Component.noop
  }))

/**
 * Render the completed Turn's submitted plans in invocation order.
 * @returns keyboard-accessible plan cards, or null for a Turn without plans.
 */
export const PlanCards = Html.component({
  name: 'PlanCards',
  props: componentProps<PlanCardsProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: {
    plans: { owner: PlansRead, select: (_model, props) => props.keyedSources.plans(String(props.turn.turn)) },
  },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const plans = h.reads.plans
    if (plans === undefined || plans.length === 0) return h.el('span').attr('style', 'display: contents')
    const { openPlan, t } = h.props
    return h.div.class(css.cards).attr('data-plan-artifacts', '').children(
      ...plans.map(plan => h.button
        .key(plan.callId)
        .class(css.card)
        .attr('type', 'button')
        .attr('data-plan-card', plan.callId)
        .attr('aria-label', t('preview.openNamed', { title: plan.title }))
        .on('click', () => { openPlan(plan.callId); return undefined })
        .children(
          h.span.class(css.cardIcon).children(FileTypeIcon(h, { key: plan.callId, props: { kind: 'markdown', size: 20 } })),
          h.span.class(css.cardDetails).children(
            h.span.class(css.cardTitle).children(plan.title),
            h.span.class(css.cardDescription).children(t('preview.document')),
          ),
          h.span.class(css.cardOpen).children(t('preview.action')),
        )),
    )
  },
})

/**
 * Open each pending plan automatically and retain a manual opener without answering it.
 *
 * The automatic open waits for a Session on screen. The sidebar names the
 * Session before the commit that brings its Conversation back renders, so a
 * review that arrived while the Conversation was off screen opens from the
 * subscription of the commit that mounts it. The store remembers the identity,
 * so a manual closure survives remounts.
 */
export const PlanReviewOpen = Html.component({
  name: 'PlanReviewOpen',
  props: componentProps<PlanReviewOpenProps>(),
  model: Schema.Null,
  message: Schema.Struct({ _tag: Schema.Literal('Noop') }),
  reads: {
    state: { owner: ReviewStateRead, select: (_model, props) => props.store },
    mounted: { owner: SidebarMountedRead, select: (_model, props) => props.sources.sidebarMounted },
  },

}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { review, requestKey, openReview, actions, t } = h.props
    const identity = review.callId === undefined ? `review:${requestKey}` : `call:${review.callId}`
    const opened = h.reads.state.opened[identity] === true
    const mounted = h.reads.mounted
    return h.button
      .class(css.reviewLink)
      .attr('type', 'button')
      .attr('title', t('preview.open'))
      .attr('aria-label', t('preview.open'))
      .onMount(AutoOpen({
        enabled: !opened && mounted,
        run: () => { openReview(review, requestKey); actions.markOpened(identity) },
      }))
      .on('click', () => { openReview(review, requestKey); return undefined })
      .children(
        t('preview.full'),
        IconChevronRightOutlineRegular(h, { props: { size: 14 } }),
      )
  },
})
