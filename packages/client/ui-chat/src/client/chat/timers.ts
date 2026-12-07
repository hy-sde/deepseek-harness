/** Native clocks for chat chrome whose labels advance on wall time. */
import { Mount } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { msUntilNextLocalMidnight, startOfLocalDay } from './message-chrome.ts'

const DayArgs = Schema.Struct({})

/**
 * Emit the local calendar day now and after each local midnight.
 * `data-chat-day-clock` is decorative: the mount only needs an element host.
 */
export const CalendarDayTick = Mount.makeStream('Chat.CalendarDay', { args: DayArgs }, (_node: HTMLElement) =>
  Stream.callback<number>(queue => Effect.gen(function*() {
    Queue.offerUnsafe(queue, startOfLocalDay(Date.now()))
    while (true) {
      yield* Effect.sleep(msUntilNextLocalMidnight(Date.now()))
      Queue.offerUnsafe(queue, startOfLocalDay(Date.now()))
    }
  })))

/** Interval and pause state of one live elapsed-time clock. */
export interface IntervalTickArgs {
  /** Interval between emitted timestamps in milliseconds. */
  readonly intervalMs: number
  /** Whether the clock is currently paused; paused clocks emit nothing. */
  readonly paused: boolean
}

/** Emit `Date.now()` immediately and on each interval while not paused. */
export const IntervalTick = Mount.makeStream(
  'Chat.IntervalTick',
  { args: { value: componentProps<IntervalTickArgs>() } },
  (
    _node: HTMLElement, initial: { readonly value: IntervalTickArgs },
    changes: Stream.Stream<{ readonly value: IntervalTickArgs }>,
  ) => Stream.callback<number>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial.value
    if (!current.paused) Queue.offerUnsafe(queue, Date.now())
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next.value })).pipe(Effect.forkScoped)
    while (true) {
      yield* Effect.sleep(current.intervalMs)
      if (!current.paused) Queue.offerUnsafe(queue, Date.now())
    }
  }))),
)
