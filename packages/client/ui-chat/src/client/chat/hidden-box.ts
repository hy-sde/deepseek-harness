/** Searchable hidden state and fold transitions bound to one stable native element. */
import { Component, Mount } from '@effect/ui'
import { Effect, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { hiddenOrCollapsing, motionEnabled, type FlowMotionRows } from './flow-motion.ts'

/** Visibility inputs one stable row box applies on every render. */
export interface HiddenBoxArgs {
  /** Owning viewport's row transitions; undefined applies visibility synchronously. */
  readonly motion: FlowMotionRows | undefined
  /** Desired hidden state. */
  readonly hidden: boolean
  /** Whether newly visible content grows to its natural size. */
  readonly grow: boolean
  /** Whether this row belongs to a foldable Turn process. */
  readonly member: boolean
  /** Called when in-page search or browser focus lands on hidden content. */
  readonly onReveal?: (() => void) | undefined
  /** Called when a process member finishes collapsing into its Turn disclosure. */
  readonly onCollapsed?: (() => void) | undefined
}

/** Reports the row being found by in-page search and a newly collapsed process member. */
export type HiddenBoxMessage =
  | { readonly _tag: 'Reveal' }
  | { readonly _tag: 'Collapsed' }

/**
 * Apply searchable hiding to one row root: browser find reveals through
 * `beforematch`, a hidden row holding focus reports `Reveal` instead of
 * disappearing, and fold motion stays with the owning viewport.
 */
export const HiddenBox = Mount.make(
  'Chat.HiddenBox',
  { args: { value: componentProps<HiddenBoxArgs>() } },
  (element: HTMLElement, initial: { readonly value: HiddenBoxArgs },
    changes: Stream.Stream<{ readonly value: HiddenBoxArgs }>) => Effect.scoped(Effect.gen(function*() {
    let current = initial.value
    let mounted = false
    const reveal = (): void => { current.onReveal?.() }
    const commit = (hidden: boolean): void => {
      if (hidden) element.setAttribute('hidden', 'until-found')
      else element.removeAttribute('hidden')
    }
    const apply = (next: HiddenBoxArgs): void => {
      current = next
      if (next.hidden && element.contains(element.ownerDocument.activeElement)) {
        reveal()
        return
      }
      const motion = next.motion
      const animate = mounted && motionEnabled(element)
      mounted = true
      if (next.hidden) {
        if (hiddenOrCollapsing(element)) return
        if (animate && element.closest('[data-chat-motion]') !== null && motion !== undefined) motion.collapse(element, () => { commit(true) })
        else if (animate && motion?.hideNow !== undefined) motion.hideNow(element, () => { commit(true) })
        else commit(true)
        if (next.member && hiddenOrCollapsing(element)) next.onCollapsed?.()
        return
      }
      motion?.cancelMotion(element)
      const wasHidden = element.hasAttribute('hidden')
      commit(false)
      if (wasHidden && animate && next.grow) motion?.reveal(element)
    }
    element.addEventListener('beforematch', reveal)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      element.removeEventListener('beforematch', reveal)
      current.motion?.cancelMotion(element)
    }))
    apply(current)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { apply(next.value) }))
    return Component.noop
  })),
)

/** Visibility inputs for a header that toggles its plain hidden attribute on the fold clock. */
export interface PlainHiddenArgs {
  readonly motion: FlowMotionRows | undefined
  readonly hidden: boolean
}

/** Toggle a plain hidden attribute on the fold clock, growing newly revealed content. */
export const PlainHidden = Mount.make(
  'Chat.PlainHidden',
  { args: { value: componentProps<PlainHiddenArgs>() } },
  (element: HTMLElement, initial: { readonly value: PlainHiddenArgs },
    changes: Stream.Stream<{ readonly value: PlainHiddenArgs }>) => Effect.scoped(Effect.gen(function*() {
    let mounted = false
    const commit = (hidden: boolean): void => {
      if (hidden) element.setAttribute('hidden', '')
      else element.removeAttribute('hidden')
    }
    const apply = (next: PlainHiddenArgs): void => {
      const animate = mounted && motionEnabled(element)
      mounted = true
      if (next.hidden) {
        if (element.hasAttribute('hidden')) return
        if (animate && next.motion !== undefined) next.motion.collapse(element, () => { commit(true) })
        else if (animate && next.motion?.hideNow !== undefined) next.motion.hideNow(element, () => { commit(true) })
        else commit(true)
        return
      }
      next.motion?.cancelMotion(element)
      const wasHidden = element.hasAttribute('hidden')
      commit(false)
      if (wasHidden && animate) next.motion?.reveal(element)
    }
    apply(initial.value)
    yield* Stream.runForEach(changes, next => Effect.sync(() => { apply(next.value) }))
    return Component.noop
  })),
)
