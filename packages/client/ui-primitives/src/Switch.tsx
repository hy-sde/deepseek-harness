import { Component, Mount } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import { Effect } from 'effect'
import css from './Switch.module.css'

/** Controlled switch state and caller-owned accessible copy. */
export interface SwitchProps {
  checked: boolean
  label: string
  disabled?: boolean
  title?: string | undefined
  className?: string | undefined
  autoFocus?: boolean
  describedBy?: string | undefined
}

const FocusSwitch = Mount.make('Switch.Focus', {}, (node: HTMLButtonElement) => Effect.sync(() => {
  if (!node.disabled) node.focus()
  return Component.noop
}))

/**
 * Build a controlled switch with a native button target.
 * @param h - The owning component's native HTML helper.
 * @param props - Current checked state, localized name and optional chrome.
 * @returns A button builder; the owner attaches `.on('click', message)` and updates checked.
 */
export function Switch<Msg>(h: Html.H<Msg>, { checked, label, disabled = false, title, className, autoFocus, describedBy }: SwitchProps) {
  const button = h.button.attr('type', 'button').attr('role', 'switch')
    .attr('aria-checked', checked ? 'true' : 'false').attr('aria-label', label)
    .attr('aria-describedby', describedBy).attr('title', title)
    .prop('disabled', disabled).class(css.switch, className ?? false)
    .children(h.span.class(css.thumb))
  return autoFocus ? button.onMount(FocusSwitch()) : button
}
