/** Shared ellipsis control for explicit context-menu targets. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import {
  Button, ButtonIcon, IconEllipsisOutlineRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryComponentPropsOf } from '@deepseek-ai/dsh-client-ui-slots'
import type { ContextMenuTarget, MenuPoint } from './types.ts'

/** Menu facts and the per-button toggle, bound by the factory registration. */
export interface ContextMenuButtonInjected {
  sources: {
    /** Instance id of the shared button that opened the current popup; null for gestures and after dismissal. */
    opener: ObservableSnapshot<string | null>
    registeredKinds: ObservableSnapshot<readonly string[]>
  }
  /**
   * Close the popup this button opened, or open a new one for its target.
   * @param button - instance id of the activated button.
   * @param target - captured object.
   * @param point - viewport anchor below the button.
   */
  toggle: (button: string, target: ContextMenuTarget, point: MenuPoint) => void
}

const OpenerRead = atomRead('ContextMenuButton.opener', (value: string | null) => value)
const KindsRead = atomRead('ContextMenuButton.kinds', (value: readonly string[]) => value)

interface GestureArgs {
  readonly button: string
  readonly target: ContextMenuTarget
  readonly toggle: ContextMenuButtonInjected['toggle']
}

/** The anchor's own DOM gesture: focus, measure, then report the toggle. */
const ButtonGesture = Mount.make('ContextMenuButtonGesture', {
  args: { button: Schema.String, target: Schema.Unknown, toggle: Schema.Unknown },
}, (node: HTMLButtonElement, initial: unknown, changes: Stream.Stream<unknown>) => Effect.scoped(Effect.gen(function*() {
  let current = initial as GestureArgs
  const stop = (event: Event): void => { event.stopPropagation() }
  const activate = (event: MouseEvent): void => {
    event.stopPropagation()
    node.focus({ preventScroll: true })
    const rect = node.getBoundingClientRect()
    current.toggle(current.button, current.target, { x: rect.left, y: rect.bottom })
  }
  node.addEventListener('pointerdown', stop)
  node.addEventListener('click', activate)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    node.removeEventListener('pointerdown', stop)
    node.removeEventListener('click', activate)
  }))
  yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args as GestureArgs }))
  return Component.noop
})))

/** Props resolved by the runtime for one shared button occurrence. */
type Props = FactoryComponentPropsOf<'contextMenu.button'>

/**
 * Render the menu trigger while its target kind has a registered contribution.
 * @param props - Localized owner data and framework-bound menu facts.
 * @returns An available target's menu trigger, or nothing.
 */
export const ContextMenuButton = Html.component({
  name: 'ContextMenuButton',
  props: componentProps<Props>(),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: {
    opener: { owner: OpenerRead, select: (_model, props) => props.sources.opener },
    kinds: { owner: KindsRead, select: (_model, props) => props.sources.registeredKinds },
  },
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: (h) => {
    const props = h.props
    if (!h.reads.kinds.includes(props.target.kind)) return h.text('')
    const id = h.id('button')
    const expanded = h.reads.opener === id
    const anchor = (props.size === 'sm'
      ? Button(h, { size: 'sm', className: props.className })
      : h.button.class(props.className ?? false))
      .attr('type', 'button')
      .attr('data-context-menu-trigger', '')
      .attr('aria-label', props.label)
      .attr('aria-haspopup', 'menu')
      .attr('aria-expanded', expanded ? 'true' : 'false')
      .onMount(ButtonGesture({ button: id, target: props.target, toggle: props.toggle }) as never)
    const icon = IconEllipsisOutlineRegular(h, { props: {} })
    if (props.size !== 'sm') return anchor.children(icon)
    return Tooltip(h, {
      props: { label: props.label, side: 'bottom', align: 'end', portal: true },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(anchor.children(ButtonIcon(h).children(icon))),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})
