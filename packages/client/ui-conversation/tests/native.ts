/** Native mount and DOM gesture helpers for ui-conversation specs. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'

export { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
export type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'

/**
 * An empty native component for specs that need a registered occupant, not its markup.
 * @param name - component name for diagnostics.
 * @returns the mountable component.
 */
export function stubComponent(name: string) {
  return Html.component({ name, model: Schema.Struct({}), message: Schema.Struct({}) })
    .make({ init: () => ({}), update: {}, view: h => h.el('div') })
}

/** The props-independent part of a mount: all a cleanup list needs to release it. */
export type MountHandle = Pick<ComponentMount<object>, 'container' | 'dispose'>

/**
 * Dispatch a bubbling, cancelable keydown.
 * @param target - element the gesture lands on.
 * @param init - KeyboardEvent fields, such as key, modifiers, or the legacy keyCode.
 * @returns whether the browser keeps its native behavior (no listener called preventDefault).
 */
export function keyDown(target: EventTarget, init: KeyboardEventInit = {}): boolean {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return !event.defaultPrevented
}

/**
 * Dispatch one IME composition event.
 * @param target - element whose composition listeners observe the phase.
 * @param type - the composition phase to enter or leave.
 */
export function composition(target: EventTarget, type: 'compositionstart' | 'compositionend'): void {
  target.dispatchEvent(new CompositionEvent(type, { bubbles: true }))
}

/**
 * Dispatch a bubbling, cancelable paste carrying the given clipboard stand-in.
 * @param target - element the gesture lands on.
 * @param init - the clipboardData the listener reads (jsdom's default is null) and whether the event leaves a shadow root.
 * @returns whether the browser keeps its native behavior (no listener called preventDefault).
 */
export function paste(
  target: EventTarget,
  init: { clipboardData?: ClipboardEvent['clipboardData'] | unknown; composed?: boolean } = {},
): boolean {
  // jsdom defines no ClipboardEvent constructor; the listener reads only clipboardData and the event facts.
  const event = new Event('paste', { bubbles: true, cancelable: true, composed: init.composed ?? false }) as ClipboardEvent
  Object.defineProperty(event, 'clipboardData', {
    value: (init.clipboardData ?? null) as ClipboardEvent['clipboardData'],
    configurable: true,
  })
  target.dispatchEvent(event)
  return !event.defaultPrevented
}
