import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { IconCheckOutlineRegular } from './icons/index.ts'
import css from './StateDot.module.css'

/** Lifecycle states: completed, needs attention, loading, failed or inactive. */
export type StateDotState = 'done' | 'warning' | 'ongoing' | 'error' | 'idle'

/** Status marker appearance; accessible context belongs to adjacent text. */
export interface StateDotProps {
  state: StateDotState
  size?: number | undefined
  className?: string | undefined
  appearance?: 'dot' | 'step'
}

function pinSpinner(element: SVGSVGElement): void {
  // jsdom has no Web Animations implementation.
  const spinner = element as { getAnimations?: SVGSVGElement['getAnimations'] }
  for (const animation of spinner.getAnimations?.({ subtree: true }) ?? []) animation.startTime = 0
}

const SyncSpinner = Mount.make('StateDot.SyncSpinner', {}, (element: SVGSVGElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const restart = () => { pinSpinner(element) }
      pinSpinner(element)
      element.addEventListener('animationstart', restart)
      return restart
    }),
    restart => Effect.sync(() => { element.removeEventListener('animationstart', restart) }),
  ).pipe(Effect.as(Component.noop)),
)

/** Native decorative marker with scoped, phase-synchronized spinner animation. */
export const StateDot = Html.component({
  name: 'StateDot',
  model: Schema.Struct({}),
  message: Schema.Never,
  props: Schema.Struct({
    state: Schema.Literals(['done', 'warning', 'ongoing', 'error', 'idle']),
    size: Schema.optional(Schema.Number),
    className: Schema.optional(Schema.String),
    appearance: Schema.optional(Schema.Literals(['dot', 'step'])),
  }),
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const { state, size, className, appearance = 'dot' } = h.props
    const edge = size ?? (state === 'ongoing' ? 14 : 10)
    if (state === 'ongoing') {
      return h.svg.class(css.spinner, className ?? false).attr('data-state', 'ongoing')
        .attr('width', String(edge)).attr('height', String(edge)).attr('viewBox', '0 0 24 24')
        .attr('aria-hidden', 'true').onMount(SyncSpinner()).children(
          h.g.class(css.spinnerMotion).children(
            h.circle.class(css.spinnerTrack).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
            h.circle.class(css.spinnerArc).attr('cx', '12').attr('cy', '12').attr('r', '9.5'),
          ),
        )
    }
    return h.span.class(appearance === 'step' ? css.step : css.dot, className ?? false)
      .attr('data-state', state).style({ width: `${edge}px`, height: `${edge}px` })
      .attr('aria-hidden', 'true').children(
        appearance === 'step' && state === 'done'
          ? IconCheckOutlineRegular(h, { props: { size: edge - 2 } })
          : undefined,
      )
  },
})
