/** Session-targeted confirmation that outlives the model menu which opened it. */
import { Effect, Queue, Schema, Stream } from 'effect'
import { Command, Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Button, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { NS } from './locales.ts'
import css from './TeamDisableConfirmation.module.css'

/** The originating Session remains the target while the dialog is open. */
export interface TeamDisableRequest {
  sessionId: SessionId
}

/** Confirmation request and Session-bound selection callbacks supplied by the plugin. */
export interface TeamDisableConfirmationInjected {
  sources: { disableRequest: HostObservable<TeamDisableRequest | null> }
  cancelDisable: (sessionId: SessionId) => void
  disableTeam: (sessionId: SessionId) => Promise<string | null>
}

/** Root overlay props, independent of the model menu lifetime. */
export type TeamDisableConfirmationProps = PropsRuntime<'shell.overlay'> & PropsRenderSlots<never> & PropsRenderFactories


  & InjectFace<TeamDisableConfirmationInjected> & PropsLocale<typeof NS>

type DisableMessage =
  | { readonly _tag: 'Cancel'; readonly sessionId: SessionId }
  | { readonly _tag: 'Confirm'; readonly sessionId: SessionId }
  | { readonly _tag: 'Settled'; readonly sessionId: SessionId; readonly failure: string | null }

const RequestRead = atomRead('agent-team/disable-request', (request: TeamDisableRequest | null) => request)

/** Escape dismisses the open confirmation unless a write is in flight. */
const EscapeDismissal = Mount.makeStream('TeamDisableConfirmation.Escape', {
  args: { sessionId: Schema.String, saving: Schema.Boolean },
}, (node: HTMLElement, initial, changes) => Stream.callback<DisableMessage>(queue => Effect.scoped(Effect.gen(function*() {
  let current = initial
  const document = node.ownerDocument
  const keydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented || current.saving) return
    event.preventDefault()
    Queue.offerUnsafe(queue, { _tag: 'Cancel', sessionId: current.sessionId as SessionId })
  }
  document.addEventListener('keydown', keydown)
  yield* Effect.addFinalizer(() => Effect.sync(() => { document.removeEventListener('keydown', keydown) }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next })).pipe(Effect.forkScoped)
  yield* Effect.never
}))))

/** Move focus to the safe dismissal action when the dialog appears. */
const FocusCancel = Mount.make('TeamDisableConfirmation.FocusCancel', {}, (node: HTMLButtonElement) => Effect.sync(() => {
  if (!node.disabled) node.focus()
  return Component.noop
}))

/**
 * Render the requested confirmation outside the model menu.
 * @returns the confirmation, or nothing when no request is pending.
 */
export const TeamDisableConfirmation = Html.component({
  name: 'TeamDisableConfirmation',
  props: componentProps<TeamDisableConfirmationProps>(),
  model: Schema.Struct({
    sessionId: Schema.optional(Schema.String),
    saving: Schema.Boolean,
    failure: Schema.optional(Schema.String),
  }),
  message: UiSchema.TaggedEnum({
    Cancel: { sessionId: Schema.String },
    Confirm: { sessionId: Schema.String },
    Settled: { sessionId: Schema.String, failure: Schema.NullOr(Schema.String) },
  }),
  reads: {
    request: { owner: RequestRead, select: (_model, props) => props.sources.disableRequest },
  },
}).make({
  init: () => ({ saving: false }),
  update: ($, message) => {
    const { cancelDisable, disableTeam } = $.props
    if (message._tag === 'Cancel') {
      if ($.model.saving && $.model.sessionId === message.sessionId) return $.model
      cancelDisable(message.sessionId as SessionId)
      return $.model
    }
    if (message._tag === 'Settled') {
      if ($.model.sessionId !== message.sessionId) {
        if (message.failure === null) cancelDisable(message.sessionId as SessionId)
        return $.model
      }
      if (message.failure === null) {
        cancelDisable(message.sessionId as SessionId)
        return $.model
      }
      return $.evolve({ saving: () => false, failure: () => message.failure ?? undefined })
    }
    if ($.model.saving && $.model.sessionId === message.sessionId) return $.model
    const Disable = Command.make(
      'agent-team/disable',
      { args: { sessionId: Schema.String } },
      ({ sessionId }) => Effect.match(
        Effect.tryPromise({ try: () => disableTeam(sessionId as SessionId), catch: cause => cause }),
        {
          onFailure: (cause): DisableMessage => ({
            _tag: 'Settled',
            sessionId: sessionId as SessionId,
            failure: cause instanceof Error ? cause.message : String(cause),
          }),
          onSuccess: (failure): DisableMessage => ({
            _tag: 'Settled',
            sessionId: sessionId as SessionId,
            failure,
          }),
        },
      ),
    )
    return $.evolve({ sessionId: () => message.sessionId, saving: () => true, failure: () => undefined })
      .run(Disable.make({ sessionId: message.sessionId }))
  },
  view: (h, model) => {
    const request = h.reads.request
    if (request === null) return h.el('span').attr('style', 'display: contents')
    const { sessionId } = request
    const { t } = h.props
    const state = model.sessionId === sessionId ? model : { saving: false, failure: undefined }
    const saving =  state.saving
    const error = state.failure
    return h.div
      .class(css.dialog ?? false)
      .attr('role', 'dialog')
      .attr('aria-modal', 'true')
      .attr('aria-label', t('disable.title'))
      .popover('manual', true)
      .onMount(EscapeDismissal({ sessionId, saving }))
      .children(
        h.h2.class(css.title ?? false).children(t('disable.title')),
        h.div.class(css.copy).children(
          h.p.children(t('disable.description')),
          h.p.children(t('disable.warning')),
        ),
        error === undefined
          ? undefined
          : h.p.class(css.error).attr('role', 'alert').children(t('mode.failed', { message: error })),
        h.div.class(css.actions ?? false).children(
          Button(h, { variant: 'ghost' })
            .attr('aria-label', t('disable.close'))
            .on('click', () => ({ _tag: 'Cancel', sessionId }))
            .children(t('disable.close')),
          Button(h, { variant: 'outline' })
            .attr('disabled', saving ? 'true' : undefined)
            .attr('data-modal-autofocus', '')
            .onMount(FocusCancel())
            .on('click', () => ({ _tag: 'Cancel', sessionId }))
            .children(t('disable.cancel')),
          Button(h, { variant: 'primary' })
            .attr('disabled', saving ? 'true' : undefined)
            .on('click', () => ({ _tag: 'Confirm', sessionId }))
            .children(t('disable.confirm')),
        ),
      )
  },
})
