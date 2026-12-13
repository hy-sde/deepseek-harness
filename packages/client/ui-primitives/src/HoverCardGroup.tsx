import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { componentProps } from './props.ts'

/** One physical list and its active portaled card share dwell and exclusive ownership. */
export interface HoverCardGroupState {
  isWarm: () => boolean
  enter: (overCard: boolean) => void
  leave: () => void
  containsCard: (target: EventTarget | null) => boolean
  shown: (owner: string, dismiss: () => void, element: HTMLElement) => void
  release: (owner: string) => void
}

function createGroup(): HoverCardGroupState {
  let pointer: 'outside' | 'list' | 'card' = 'outside'
  let warm = false
  let active: { owner: string; dismiss: () => void; element: HTMLElement } | undefined
  return {
    isWarm: () => warm,
    enter: (overCard) => { pointer = overCard ? 'card' : 'list'; if (overCard) warm = true },
    leave: () => { pointer = 'outside'; if (active === undefined) warm = false },
    containsCard: target => target instanceof Node && active !== undefined && active.element.contains(target),
    shown: (owner, dismiss, element) => {
      if (pointer === 'card') { pointer = 'outside'; warm = false }
      if (pointer === 'list') warm = true
      const previous = active
      active = { owner, dismiss, element }
      if (previous !== undefined && previous.owner !== owner) previous.dismiss()
    },
    release: (owner) => {
      if (active?.owner !== owner) return
      active = undefined
      if (pointer !== 'list') { pointer = 'outside'; warm = false }
    },
  }
}

const TrackList = Mount.make('HoverCardGroup.List', { args: { group: componentProps<HoverCardGroupState>() } }, (node, { group }) => Effect.gen(function*() {
  const root = node as HTMLElement
  const over = (event: PointerEvent) => {
    if (event.pointerType !== 'touch') group.enter(false)
  }
  const out = (event: PointerEvent) => {
    if (!(event.relatedTarget instanceof Node && root.contains(event.relatedTarget))
      && !group.containsCard(event.relatedTarget)) group.leave()
  }
  root.addEventListener('pointerover', over, true)
  root.addEventListener('pointerout', out, true)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    root.removeEventListener('pointerover', over, true)
    root.removeEventListener('pointerout', out, true)
  }))
  yield* Effect.never
  return Component.noop
}))
/** Apply `root` to the physical list; opted-in descendant HoverCards read this native owner. */
export const HoverCardGroup = Html.component({
  name: 'HoverCardGroup',
  model: componentProps<HoverCardGroupState>(),
  message: Schema.Never,
  shares: { value: ({ model }) => model },
}).make({
  init: createGroup,
  update: $ => $.model,
  parts: (p, group) => ({ root: p.part(b => b.onMount(TrackList({ group }))) }),
})
