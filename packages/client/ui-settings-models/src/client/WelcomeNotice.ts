/** Product-wide, versioned preview notice. */

import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { Button, Modal, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { WelcomeNoticeState, WelcomeNoticeStore } from './welcome-store.ts'
import type { en } from './locales.ts'
import { OnboardingBody } from './OnboardingModal.ts'
import onboardingCss from './OnboardingModal.module.css'
import css from './WelcomeNotice.module.css'

/** Registration-side dependencies of {@link WelcomeNotice}. */
export interface WelcomeNoticeInjected {
  sources: {
    /** Durable acknowledgement state. */
    welcome: ObservableSnapshot<WelcomeNoticeState>
  }
  /** Welcome acknowledgement controller. */
  controller: WelcomeNoticeStore
  /** Onboarding copy. */
  t: (key: keyof typeof en) => string
}

/** Coordinator owner props plus this step's injected face. */
export type WelcomeNoticeProps = ComposedProps<
  'settings.onboarding', string, never, undefined, WelcomeNoticeInjected
>

const WelcomeRead = atomRead('WelcomeNotice.state', (state: WelcomeNoticeState) => state)

const Message = UiSchema.TaggedEnum({
  Acknowledge: {},
  Acknowledged: { ok: Schema.Boolean },
  Dismissed: {},
})

const RunAcknowledge = Command.make('WelcomeNotice.acknowledge', {
  args: { run: componentProps<() => Promise<boolean>>() },
}, ({ run }) => Effect.match(Effect.tryPromise(run), {
  onFailure: (): typeof Message.Type => Message.Acknowledged({ ok: false }),
  onSuccess: ok => Message.Acknowledged({ ok }),
}))

const WatchWelcome = Mount.make('WelcomeNotice.watch', {
  args: {
    status: Schema.String,
    acknowledged: Schema.Boolean,
    load: componentProps<() => void>(),
    finish: componentProps<() => void>(),
  },
}, (_node, initial, changes) => Effect.gen(function*() {
  let current = initial
  let finished = false
  const sync = (): void => {
    if (current.status === 'idle') current.load()
    if (current.acknowledged && !finished) {
      finished = true
      current.finish()
    }
  }
  yield* Effect.sync(sync)
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; sync() }))
  return Component.noop
}))

/**
 * Render the current notice until its exact copy version is acknowledged.
 * @param h - the owning view helper.
 * @returns the welcome modal or null while the step decides not to show.
 */
export const WelcomeNotice = Html.component({
  name: 'WelcomeNotice',
  props: componentProps<WelcomeNoticeProps>(),
  model: Schema.Struct({ gone: Schema.Boolean }),
  message: Message,
  reads: { state: { owner: WelcomeRead, select: (_model, props) => props.sources.welcome } },
}).make({
  init: () => ({ gone: false }),
  update: ($, message) => {
    if (message._tag === 'Acknowledge') {
      return $.run(RunAcknowledge.make({ run: () => $.props.controller.acknowledge() }))
    }
    if (message._tag === 'Acknowledged') return message.ok ? { gone: true } : $.model
    return $.model
  },
  view: (h, model) => {
    const state = h.reads.state
    const { t } = h.props
    if (model.gone || state.status === 'idle' || state.status === 'loading' || state.acknowledged) {
      return h.span.attr('hidden', '').onMount(WatchWelcome({
        status: state.status,
        acknowledged: state.acknowledged,
        load: () => { void h.props.controller.load() },
        finish: () => { h.props.complete() },
      }))
    }
    const paragraphs = t('welcomeBody').split('\n\n')
    return Modal(h, {
      props: {
        open: true,
        title: t('welcomeTitle'),
        headless: true,
        className: onboardingCss.dialog as string,
      },
      onEmit: { RequestedClose: () => Message.Dismissed() },
      slots: {
        body: OnboardingBody(h, { title: t('welcomeTitle'), focusTitle: true },
          h.div.class(css.copy).children(paragraphs.map(paragraph =>
            h.p.key(paragraph).children(paragraph))),
          state.error === null ? null : h.p.class(css.error).attr('role', 'alert').children(t('welcomeError')),
          h.div.class(css.actions).children(
            Button(h, { variant: 'primary', className: css.primary as string })
              .prop('disabled', state.status === 'saving')
              .on('click', Message.Acknowledge())
              .children(t('welcomeContinue')),
          ),
        ),
      },
    })
  },
})
