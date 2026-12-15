/** Display the Host's effective admission interval before selecting per-run conversations. */
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Button, StateDot, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import css from './TaskManagerPage.module.css'

/** Inputs of the new-Session interval notice. */
export interface NewSessionLimitProps {
  /** Failure-contained interval read; undefined means the read failed. */
  readonly load: () => Promise<number | undefined>
  /** Localized copy. */
  readonly t: TranslateNS<'schedule.manager'>
}

type IntervalState = number | 'loading' | 'error'

const Message = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Loaded'), seconds: Schema.NullOr(Schema.Number) }),
  Schema.Struct({ _tag: Schema.Literal('Retry') }),
])

const LoadInterval = Mount.makeStream(
  'NewSessionLimit.Load',
  {
    args: {
      attempt: Schema.Number,
      load: componentProps<() => Promise<number | undefined>>(),
    },
  },
  (_element, initial, changes) => Stream.callback<{ _tag: 'Loaded'; seconds: number | null }>(queue => Effect.gen(function*() {
    const run = (load: () => Promise<number | undefined>) => Effect.promise(async () => {
      try {
        const seconds = await load()
        Queue.offerUnsafe(queue, { _tag: 'Loaded', seconds: seconds ?? null })
      } catch {
        // A rejected read shows the same retryable failure as an undefined result.
        Queue.offerUnsafe(queue, { _tag: 'Loaded', seconds: null })
      }
    })
    yield* run(initial.load)
    yield* Stream.runForEach(changes, next => run(next.load))
  })),
)

/** Read the configured interval; failed reads stay visible and retryable. */
export const NewSessionLimit = Html.component({
  name: 'NewSessionLimit',
  props: componentProps<NewSessionLimitProps>(),
  model: Schema.Struct({
    interval: Schema.Union([Schema.Number, Schema.Literals(['loading', 'error'])]),
    attempt: Schema.Number,
  }),
  message: Message,
}).make({
  init: () => ({ interval: 'loading' as IntervalState, attempt: 0 }),
  update: ($, message) => {
    if (message._tag === 'Retry') return { interval: 'loading', attempt: $.model.attempt + 1 }
    return { interval: message.seconds ?? 'error', attempt: $.model.attempt }
  },
  view: (h, model) => {
    const { t, load } = h.props
    const onMount = LoadInterval({ attempt: model.attempt, load })
    if (model.interval === 'loading') {
      return h.div.class(css.saveNotice ?? false).attr('role', 'status').attr('aria-label', t('host.limitsLoading'))
        .onMount(onMount).children(StateDot(h, { props: { state: 'ongoing' } }))
    }
    if (model.interval === 'error') {
      return h.div.class(css.notice ?? false).onMount(onMount).children(
        h.p.attr('role', 'alert').children(t('host.limitsError')),
        Button(h, { size: 'sm' }).on('click', () => ({ _tag: 'Retry' })).children(t('list.retry')),
      )
    }
    const interval = model.interval
    let unit: 'hour' | 'minute' | 'second'
    let divisor: number
    if (interval % 3_600 === 0) {
      unit = 'hour'
      divisor = 3_600
    } else if (interval % 60 === 0) {
      unit = 'minute'
      divisor = 60
    } else {
      unit = 'second'
      divisor = 1
    }
    const value = interval / divisor
    const label = new Intl.NumberFormat(t('time.locale'), { style: 'unit', unit, unitDisplay: 'long' }).format(value)
    return h.p.class(css.saveNotice ?? false).onMount(onMount).children(t('host.newSessionInterval', { interval: label }))
  },
})
