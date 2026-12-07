/** Shared modal chrome for every step registered by this onboarding plugin. */

import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Effect, Schema } from 'effect'
import type { Html } from '@effect/ui/html'
import css from './OnboardingModal.module.css'

const KeepRootInert = Mount.make('OnboardingModal.inertRoot', {}, () => Effect.scoped(Effect.gen(function*() {
  const appRoot = document.getElementById('root')
  if (appRoot === null) return Component.noop
  const previous = appRoot.inert
  appRoot.inert = true
  yield* Effect.addFinalizer(() => Effect.sync(() => { appRoot.inert = previous }))
  yield* Effect.never
  return Component.noop
})))

const FocusTitle = Mount.make('OnboardingModal.focusTitle', {
  args: { focus: Schema.Boolean },
}, (node: HTMLHeadingElement, { focus }) => Effect.sync(() => {
  if (focus) node.focus()
  return Component.noop
}))

/** Props of the shared onboarding body. */
export interface OnboardingBodyProps {
  /** Accessible and visible dialog title. */
  title: string
  /** Focus the title when the step has no form control. */
  focusTitle?: boolean
}

/**
 * Render the shared onboarding dialog body and keep the application root inert.
 * @param h - the owning view helper.
 * @param props - dialog title and title focus.
 * @param children - step-owned body and actions.
 * @returns the body content for a headless modal.
 */
export function OnboardingBody<Msg>(
  h: Html.H<Msg>,
  props: OnboardingBodyProps,
  ...children: ReadonlyArray<View.Input<Msg>>
): View.Content<Msg> {
  return h.div.class(css.content)
    .onMount(KeepRootInert())
    .children(
      h.h2.class(css.title).attr('tabindex', props.focusTitle === true ? '-1' : undefined)
        .onMount(FocusTitle({ focus: props.focusTitle === true }))
        .children(props.title),
      h.div.class(css.body).children(...children),
    )
}
