/** Small native mount helpers shared by the Models settings cards. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'

/** Report one card's combined write/interrogation busy state to its owner. */
export const ReportBusy = Mount.make('ModelsSettings.reportBusy', {
  args: {
    busy: Schema.Boolean,
    report: Schema.optional(componentProps<(busy: boolean) => void>()),
  },
}, (_node, initial, changes) => Effect.gen(function*() {
  let current = initial
  yield* Effect.sync(() => { current.report?.(current.busy) })
  yield* Stream.runForEach(changes, (next) => {
    current = next
    return Effect.sync(() => { current.report?.(next.busy) })
  })
  return Component.noop
}))

/** Run one synchronous callback when the element first mounts. */
export const OnMountRun = Mount.make('ModelsSettings.onMountRun', {
  args: { run: componentProps<() => void>() },
}, (_node, { run }) => Effect.sync(run).pipe(Effect.as(Component.noop)))
