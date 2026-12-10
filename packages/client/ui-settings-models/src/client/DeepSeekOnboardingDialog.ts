/**
 * Official-DeepSeek first-run step. Readiness comes from the same
 * provider/settings/credential join as the Models page: any provider the user
 * can already talk to ends the step, and only a user with none is offered the
 * official DeepSeek route. The step reuses that page's credential editor in
 * the onboarding plugin's shared modal, so the key is entered once.
 */
import type { TrackProductEvent } from '@deepseek-ai/dsh-client-product-analytics/client'
import { Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import type { ObservableSnapshot, SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { Modal, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { ModelsSettingsState, ModelsSettingsStore } from './store.ts'
import { onboardingReadiness } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import { ProviderEditor } from './ProviderEditor.ts'
import type {} from './slot-contract.ts'
import type { en } from './locales.ts'
import { OnboardingBody } from './OnboardingModal.ts'
import onboardingCss from './OnboardingModal.module.css'
import styles from './DeepSeekOnboardingDialog.module.css'

/** Registration-side dependencies of {@link DeepSeekOnboardingDialog}. */
export interface DeepSeekOnboardingInjected {
  /** Desktop-only event collection. */
  track?: TrackProductEvent
  sources: {
    /** Shared Models-page join state, bound by the slot renderer. */
    models: SnapshotStore<ModelsSettingsState>
    /**
     * Whether first-run setup should show automatically; the step reads it once when it mounts, so a later change
     * never withdraws a step that already took its turn. Explicit requests remain available.
     */
    automatic: ObservableSnapshot<boolean>
  }
  /** Shared Models-page join controller. */
  controller: ModelsSettingsStore
  /** The Host operations the reused Models credential editor writes through. */
  operations: ModelsOperations
  /** Settings schema and immutable path callbacks. */
  schema: SettingsSchemaOperations
  /** Feature copy. */
  t: (key: keyof typeof en) => string
}

/** Slot owner props plus the feature's injected dependencies. */
export type DeepSeekOnboardingDialogProps = ComposedProps<
  'settings.onboarding', string, never, undefined, DeepSeekOnboardingInjected
>

/* v8 ignore next 3 -- closed-union defaults only defend future source widening */
function assertNever(_value: never): never {
  throw new Error('unexpected DeepSeek onboarding state')
}

const ModelsRead = atomRead('DeepSeekOnboarding.models', (state: ModelsSettingsState) => state)
const AutomaticRead = atomRead('DeepSeekOnboarding.automatic', (value: boolean) => value)

interface DialogState {
  /** Captured on the first render so a later change never withdraws this turn. */
  readonly automatic: boolean | undefined
  readonly gone: boolean
}

const Message = UiSchema.TaggedEnum({
  CaptureAutomatic: { value: Schema.Boolean },
  Dismissed: {},
  CredentialClosed: { changed: Schema.Boolean },
})

const CaptureAutomatic = Mount.make('DeepSeekOnboarding.capture', {
  args: { value: Schema.Boolean },
}, (_node, { value }) => Effect.sync(() => value).pipe(
  Effect.map(captured => Message.CaptureAutomatic({ value: captured })),
))

const WatchReadiness = Mount.make('DeepSeekOnboarding.readiness', {
  args: {
    load: Schema.Boolean,
    complete: Schema.Boolean,
    runLoad: componentProps<() => void>(),
    runComplete: componentProps<() => void>(),
  },
}, (_node, initial, changes) => Effect.gen(function*() {
  let current = initial
  let completed = false
  const sync = (): void => {
    if (current.load) current.runLoad()
    if (current.complete && !completed) {
      completed = true
      current.runComplete()
    }
  }
  yield* Effect.sync(sync)
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; sync() }))
  return Component.noop
}))

/**
 * Prompt a first-run user for the official DeepSeek credential while no
 * provider can serve requests and that credential is writable.
 * @param h - the owning view helper.
 * @returns the onboarding modal or null when onboarding needs no intervention.
 */
export const DeepSeekOnboardingDialog = Html.component({
  name: 'DeepSeekOnboardingDialog',
  props: componentProps<DeepSeekOnboardingDialogProps>(),
  model: componentProps<DialogState>(),
  message: Message,
  reads: {
    models: { owner: ModelsRead, select: (_model, props) => props.sources.models },
    automaticSource: { owner: AutomaticRead, select: (_model, props) => props.sources.automatic },
  },
}).make({
  init: () => ({ automatic: undefined, gone: false }),
  update: ($, message) => {
    if (message._tag === 'CaptureAutomatic') {
      return $.model.automatic === undefined ? { ...$.model, automatic: message.value } : $.model
    }
    if (message._tag === 'CredentialClosed') {
      if (message.changed) void $.props.controller.load()
      else $.props.complete()
    }
    return $.model
  },
  view: (h, model) => {
    const { complete, controller, operations, schema, t, explicit = false } = h.props
    const state = h.reads.models
    const automatic = model.automatic ?? h.reads.automaticSource
    const readiness = onboardingReadiness(state)
    const shouldLoad = (automatic || explicit) && state.status === 'idle'
    const shouldComplete = (!automatic && !explicit)
      || readiness.kind === 'adapter-absent'
      || (!explicit && readiness.kind === 'provider-ready')
      || readiness.kind === 'unavailable'
    const watchers = [
      h.span.attr('hidden', '').onMount(CaptureAutomatic({ value: h.reads.automaticSource })),
      h.span.attr('hidden', '').onMount(WatchReadiness({
        load: shouldLoad,
        complete: shouldComplete,
        runLoad: () => { void controller.load() },
        runComplete: () => { complete() },
      })),
    ]
    if (!automatic && !explicit) return h.span.attr('hidden', '').children(...watchers)
    switch (readiness.kind) {
      case 'loading':
      case 'adapter-absent':
      case 'unavailable':
        return h.span.attr('hidden', '').children(...watchers)
      case 'provider-ready':
        if (!explicit) return h.span.attr('hidden', '').children(...watchers)
        break
      case 'credential-missing':
        break
      /* v8 ignore next -- every current readiness variant is handled above */
      default:
        return assertNever(readiness)
    }
    const row = state.rows.find(candidate =>
      candidate.entry.provider === 'deepseek-official'
      && candidate.entry.settingsNs === 'llm-deepseek'
      && candidate.entry.settingsPath.length === 0)
    const namespace = state.namespaces.get('llm-deepseek')
    /* v8 ignore next 2 -- credential-missing is derived only from this exact joined row. */
    if (row === undefined || namespace === undefined) return h.span.attr('hidden', '').children(...watchers)
    return h.span.style({ display: 'contents' }).children(
      h.span.attr('hidden', '').children(...watchers),
      Modal(h, {
        props: {
          open: true,
          title: t('onboardingTitle'),
          headless: true,
          className: onboardingCss.dialog as string,
        },
        onEmit: { RequestedClose: () => Message.Dismissed() },
        slots: {
          body: OnboardingBody(h, { title: t('onboardingTitle') },
            h.p.class(styles['description']).children(t('onboardingDescription')),
            h.div.class(styles['editor']).children(
              ProviderEditor(h, {
                onEmit: {
                  Closed: ({ changed }) => Message.CredentialClosed({ changed }),
                  Busy: () => undefined,
                  Engaged: () => undefined,
                },
                props: {
                  provider: row.entry.provider,
                  displayName: row.entry.displayName,
                  namespace,
                  schema,
                  settingsPath: row.entry.settingsPath,
                  operations,
                  t,
                  readOnly: false,
                  hideTitle: true,
                  credentialOnly: true,
                  onSubmitCredential: () => { h.props.track?.('api_key_save_click', {}) },
                  credentialRequired: true,
                  autoFocusCredential: true,
                  cancelLabelKey: 'onboardingLater',
                  submitLabelKey: 'onboardingSave',
                  submitBusyLabelKey: 'onboardingSaving',
                },
              }),
            ),
          ),
        },
      }),
    )
  },
})
