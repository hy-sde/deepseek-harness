/** Shared modal chrome for every step registered by this onboarding plugin. */

import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Effect, Schema } from 'effect'
import type { Html } from '@effect/ui/html'
import css from './OnboardingModal.module.css'

/**
 * Mark everything beside the mounted dialog inert, for as long as it is up.
 *
 * The step renders inside the application root, so marking that root inert also
 * marks the dialog's own controls: pointer events land on the body and the
 * dialog cannot be dismissed. Walk from the dialog's modal surface to the root
 * instead, marking each ancestor's other children, and leave a sibling that
 * already carries `inert` to its owner. Attributes rather than `.inert` because
 * the focus trap and the hover controls probe `[inert]` selectors.
 */
const KeepProductInert = Mount.make('OnboardingModal.inertProduct', {}, (node: HTMLElement) => Effect.scoped(Effect.gen(function*() {
  const appRoot = node.closest('#root')
  if (appRoot === null) return Component.noop
  const inerted: HTMLElement[] = []
  let child: HTMLElement = node.closest<HTMLElement>('[popover]') ?? node
  while (child !== appRoot) {
    const parent = child.parentElement
    if (parent === null) break
    for (const sibling of parent.children) {
      if (sibling === child || !(sibling instanceof HTMLElement) || sibling.hasAttribute('inert')) continue
      sibling.setAttribute('inert', '')
      inerted.push(sibling)
    }
    child = parent
  }
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    for (const element of inerted) element.removeAttribute('inert')
  }))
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
 * Render the shared onboarding dialog body and keep the product behind it inert.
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
    .onMount(KeepProductInert())
    .children(
      h.h2.class(css.title).attr('tabindex', props.focusTitle === true ? '-1' : undefined)
        .onMount(FocusTitle({ focus: props.focusTitle === true }))
        .children(props.title),
      h.div.class(css.body).children(...children),
    )
}
