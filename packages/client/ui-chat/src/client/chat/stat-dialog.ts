/** One trigger-anchored stat dialog seat shared by the Turn and session statistics pills. */
import { Mount } from '@effect/ui'
import type { Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './stat-dialog.module.css'

/** Accessible name of the dialog a stat pill opens. */
export interface StatDialogProps {
  /** Localized dialog title, also its accessible name. */
  readonly label: string
}

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Toggle') }),
  Schema.Struct({ _tag: Schema.Literal('Close') }),
])

const DismissArgs = Schema.Struct({ open: Schema.Boolean })
const Dismiss = Mount.makeStream('StatDialog.Dismiss', { args: DismissArgs }, (node: HTMLElement, initial, changes) =>
  Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial
    const document = node.ownerDocument
    const close = (): void => { Queue.offerUnsafe(queue, { _tag: 'Close' }) }
    const outside = (event: Event): void => {
      if (!current.open) return
      if (event.target instanceof Node && node.contains(event.target)) return
      close()
    }
    const key = (event: KeyboardEvent): void => {
      if (current.open && event.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('click', outside, true)
    document.addEventListener('keydown', key)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('keydown', key)
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  }))))

/**
 * Open state, CSS anchor identity, and the three decorated parts of one
 * trigger-anchored dialog. The caller keeps the panel's content; the seat
 * owns opening, Escape, and outside-pointer dismissal.
 */
export const StatDialog = Html.component({
  name: 'StatDialog',
  props: componentProps<StatDialogProps>(),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ open: false }),
  update: ($, message) => message._tag === 'Toggle'
    ? { open: !$.model.open }
    : { open: false },
  parts: (p, model) => {
    const anchorName = `--dsh-stat-${p.id('anchor')}`
    return {
      open: model.open,
      anchor: p.part('span', builder => builder
        .attr('style', `anchor-name:${anchorName}`)
        .onMount(Dismiss({ open: model.open }))),
      trigger: p.part(builder => builder
        .attr('type', 'button')
        .attr('aria-haspopup', 'dialog')
        .attr('aria-expanded', model.open ? 'true' : 'false')
        .on('click', { _tag: 'Toggle' })),
      panel: p.part('div', builder => builder
        .class(css.panel)
        .attr('role', 'dialog')
        .attr('aria-label', p.props.label)
        .style({ positionAnchor: anchorName })),
    }
  },
})

/** The concrete headless contract of one stat dialog seat. */
export type StatDialogParts = Component.Headless.Parts<typeof StatDialog>
