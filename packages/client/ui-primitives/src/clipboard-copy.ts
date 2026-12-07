/** Clipboard writes with component-owned success feedback and cleanup. */
import { Command, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { writeClipboard } from './clipboard.ts'
import { componentProps } from './props.ts'

/** The exact text a copy control writes and how long success feedback stays. */
export interface ClipboardCopyProps {
  readonly text: string
  /** Success-feedback window in ms; defaults to one second. */
  readonly holdMs?: number | undefined
}

const Message = UiSchema.TaggedEnum({
  Copy: {},
  Copied: { accepted: Schema.Boolean },
  Reset: {},
})

const CopyText = Command.make('ClipboardCopy.Write', { args: { text: Schema.String } }, ({ text }) =>
  Effect.promise(() => writeClipboard(text)).pipe(Effect.map(accepted => Message.Copied({ accepted }))))

const ResetTimer = Mount.makeStream('ClipboardCopy.ResetTimer', { args: { copied: Schema.Boolean, holdMs: Schema.Number } }, (node, initial, changes) => {
  const window = (node as HTMLElement).ownerDocument.defaultView
  return Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let timer: number | undefined
    const cancel = (): void => {
      if (timer === undefined) return
      window?.clearTimeout(timer)
      timer = undefined
    }
    const sync = (copied: boolean, holdMs: number): void => {
      cancel()
      if (!copied) return
      timer = window?.setTimeout(() => {
        timer = undefined
        Queue.offerUnsafe(queue, Message.Reset())
      }, holdMs)
    }
    sync(initial.copied, initial.holdMs)
    yield* Effect.addFinalizer(() => Effect.sync(cancel))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { sync(next.copied, next.holdMs) })).pipe(Effect.forkScoped)
    yield* Effect.never
  })))
})

/**
 * Clipboard capability owned by one control: `trigger` decorates the actual
 * control, `copied` reports the one-second success window. Overlapping writes
 * are ignored, a refused write stays unconfirmed, and the reset timer ends
 * with the mounted control.
 */
export const ClipboardCopy = Html.component({
  name: 'ClipboardCopy',
  props: componentProps<ClipboardCopyProps>(),
  model: Schema.Struct({ copied: Schema.Boolean, pending: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ copied: false, pending: false }),
  update: ($, message) => {
    switch (message._tag) {
      case 'Copy':
        if ($.model.copied || $.model.pending) return $.model
        return $.evolve({ pending: true }).run(CopyText.make({ text: $.props.text }))
      case 'Copied':
        return message.accepted
          ? $.set({ copied: true, pending: false })
          : $.set({ copied: false, pending: false })
      case 'Reset':
        return $.evolve({ copied: false })
    }
  },
  parts: (p, model) => ({
    copied: model.copied,
    trigger: p.part(builder => builder
      .onMount(ResetTimer({ copied: model.copied, holdMs: p.props.holdMs ?? 1000 }))
      .on('click', Message.Copy())),
  }),
})
