/** Native menu gesture bindings owned by one menu plugin instance. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import type { ContextMenuPartFactory, ContextMenuTarget, MenuPoint } from './types.ts'

interface TriggerArgs {
  readonly target: ContextMenuTarget | (() => ContextMenuTarget) | undefined
  readonly open: (target: ContextMenuTarget, point: MenuPoint) => void
  readonly active: () => boolean
}

/**
 * Attach the shared menu gesture to the caller's own anchor element. A
 * secondary press and the keyboard menu key capture the current target and
 * report one settled intent; nothing is wrapped and no event leaves the
 * anchor because the gesture consumes it.
 */
const ContextMenuTrigger = Mount.make('ContextMenuTrigger', {
  args: {
    target: Schema.Unknown,
    open: Schema.Unknown,
    active: Schema.Unknown,
  },
}, (node: HTMLElement, initial: unknown, changes: Stream.Stream<unknown>) => Effect.scoped(Effect.gen(function*() {
  let current = initial as TriggerArgs
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0
  const show = (event: Event, x: number, y: number): void => {
    if (event.defaultPrevented || !current.active()) return
    const target = typeof current.target === 'function' ? current.target() : current.target
    if (target === undefined) return
    event.preventDefault()
    event.stopPropagation()
    node.focus({ preventScroll: true })
    current.open(target, { x, y })
  }
  const contextMenu = (event: MouseEvent): void => {
    const rect = event.clientX === 0 && event.clientY === 0 ? node.getBoundingClientRect() : undefined
    show(event, rect?.left ?? event.clientX, rect?.bottom ?? event.clientY)
  }
  const keyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey || event.altKey || event.metaKey
      || !(event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) return
    const rect = node.getBoundingClientRect()
    show(event, rect.left, rect.bottom)
  }
  node.addEventListener('contextmenu', contextMenu)
  node.addEventListener('keydown', keyDown)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    node.removeEventListener('contextmenu', contextMenu)
    node.removeEventListener('keydown', keyDown)
  }))
  yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as TriggerArgs }))
  return Component.noop
})))

/**
 * Create the shared menu gesture capability for one plugin lifetime.
 * @param open - Open against a captured target at the gesture position.
 * @param active - Whether the plugin still owns its service.
 * @returns A target-bound decorator factory for owner anchors.
 */
export function createContextMenuPart(
  open: (target: ContextMenuTarget, point: MenuPoint) => void, active: () => boolean,
): ContextMenuPartFactory {
  return target => builder => target === undefined
    ? builder
    // The mount binds to the caller's HTMLElement, which the erased builder
    // type cannot name; `onMount` returns the builder's own class either way.
    : builder.onMount(ContextMenuTrigger({ target, open, active }) as never) as typeof builder
}
