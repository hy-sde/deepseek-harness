/**
 * Effect UI spike: a minimal `Html.component` Counter exercising the
 * UiSchema.TaggedEnum message / Schema.Struct model / `$.evolve` update /
 * Command / Subscription pipeline end to end. M0 compiles and exports it;
 * a boot-graph mount seam lands in M1.
 * @module @deepseek-ai/dsh-client-web/src/effect-spike/Counter.component
 */
import { Command, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schedule, Schema, Stream } from 'effect'

/** Messages the Counter reacts to. */
export const Message = UiSchema.TaggedEnum({
  ClickedIncrement: {},
  TickObserved: {},
})

/** The Counter's observable model. */
export const Model = Schema.Struct({
  count: Schema.Number,
  ticks: Schema.Number,
})

/** Initial model handed to the component's `init`. */
export const initial: typeof Model.Type = {
  count: 0,
  ticks: 0,
}

/**
 * Command issued from the update step: sleeps one second, then issues the
 * TickObserved message. Proves the Command pipeline (issue → async body →
 * message dispatch) compiles against the model.
 */
export const ObserveTick = Command.make('ObserveTick', {}, () =>
  Effect.as(Effect.sleep('1 seconds'), Message.TickObserved()))

export const Counter = Html.component({
  name: 'Counter',
  model: Model,
  message: Message,
}).make({
  init: () => initial,
  update: {
    ClickedIncrement: $ =>
      $.evolve({ count: $.model.count + 1 }).run(ObserveTick.make({})),
    TickObserved: $ => $.evolve({ ticks: $.model.ticks + 1 }),
  },
  view: (h, model) =>
    h.main(
      h.button.class('count').on('click', Message.ClickedIncrement()).children(
        `Count ${model.count}`,
      ),
      h.p.class('ticks').children(`Ticks ${model.ticks}`),
    ),
  subscriptions: () => [
    Subscription.make(
      '@effect-spike/counter/tick',
      Stream.fromSchedule(Schedule.spaced('5 seconds')).pipe(
        Stream.map(() => Message.TickObserved()),
      ),
    ),
  ],
})
