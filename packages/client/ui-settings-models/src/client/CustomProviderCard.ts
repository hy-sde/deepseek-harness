/**
 * The card that declares a provider pi-ai does not ship — a gateway, a
 * self-hosted server, or a provider newer than the installed catalog.
 *
 * This is a create, not an edit, which is why it is its own form rather than
 * the provider editor with extra fields: the route id is being *chosen* here,
 * and the settings address does not exist until it is. It renders as the
 * custom-API panel of the section's add card; the card's mode switch names it
 * when both modes are offered, and with the custom mode alone the card shows
 * this form directly. One `settings.mutate` sets the whole profile at
 * `providers.<route>`; the key travels separately through `credentials/set`
 * under the reference the profile records, exactly as an existing provider's
 * key does.
 *
 * The three fields a hand-declared route cannot default — endpoint, protocol,
 * and at least one model — are required here rather than at load, so the
 * failure names the field while the user is still looking at it.
 *
 * There is deliberately no provider-scoped reasoning-effort control, here or
 * on the editor card: effort is a per-MODEL capability, and the models under
 * one provider disagree about it, so a provider-scoped control can only be set
 * to a value some of them reject. Each model row of a hand-declared route
 * declares its own `reasoningEfforts` instead, and the composer's model picker
 * offers each model those levels.
 */

import { Command, UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { apiKeyFailure } from './apiKey.ts'
import { ApiKeyInput } from './ApiKeyInput.ts'
import { EditorFooter } from './EditorFooter.ts'
import { validateDeepSeekModels } from './DeepSeekModelsEditor.ts'
import { ModelListEditor } from './ModelListEditor.ts'
import type { ModelDraft } from './ModelListEditor.ts'
import { validateReasoningEfforts } from './ModelReasoningEfforts.ts'
import { deriveKeyRef } from './store.ts'
import { protocolLabel } from './protocol-label.ts'
import { protocolNeedsKey, protocolReasoningLevels } from './protocol-rules.ts'
import type { ModelsOperations } from './operations.ts'
import type { en, ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

/** The settings namespace a hand-declared provider is written into. */
const NS = 'llm-pi-ai'

/**
 * A route id usable as a settings key AND as the stem of a credential name.
 * The leading letter is the second half of that: `deriveKeyRef` uppercases the
 * id and replaces every non-alphanumeric run with `_`, and a credential
 * reference is a POSIX shell identifier, which cannot start with a digit. A
 * digit-leading id passes every check this card makes and then fails at the
 * credential seam with a raw regular expression the user cannot act on.
 */
const ROUTE_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/**
 * Endpoint examples for protocols whose SDK expects a different base than an
 * OpenAI-compatible `/v1`: Anthropic's SDK appends `/v1/messages`, and the
 * Gemini protocol expects the API version in the base URL.
 */
const BASE_URL_PLACEHOLDERS: Readonly<Record<string, ModelsKey>> = {
  'anthropic-messages': 'customAnthropicBaseUrlPlaceholder',
  'google-generative-ai': 'customGeminiBaseUrlPlaceholder',
}

function isHttpUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** Props of {@link CustomProviderCard}. */
export interface CustomProviderCardProps {
  /** Route ids already declared, so the card refuses to shadow one. */
  taken: readonly string[]
  /** Wire protocols the adapter can serve, in the order it reports them. */
  protocols: readonly string[]
  /** Reasoning levels the adapter's schema accepts, in escalation order; empty shows no reasoning control. */
  reasoningLevels: readonly string[]
  /**
   * Revision of the `llm-pi-ai` user section this card opened at, sent with
   * the create so a route another tab declared meanwhile is a refusal rather
   * than a silent overwrite of its whole profile.
   */
  revision: number
  /** The Host operations this card writes and interrogates through. */
  operations: ModelsOperations
  /** Section copy. */
  t: (key: keyof typeof en) => string
  /** Disable writes (read-only settings provider). */
  readOnly: boolean
}

interface CreateState {
  readonly openedAt: number
  readonly route: string
  readonly displayName: string
  readonly baseURL: string
  readonly protocol: string
  readonly keyDraft: string
  readonly models: readonly ModelDraft[]
  readonly busy: boolean
  readonly listBusy: boolean
  readonly failure: string | undefined
  readonly committed: boolean
}

interface CreateOutcome {
  readonly failure?: string
  readonly committed: boolean
}

const Events = UiSchema.TaggedEnum({
  Closed: { changed: Schema.Boolean },
  Busy: { busy: Schema.Boolean },
})

const Message = UiSchema.TaggedEnum({
  Route: { value: Schema.String },
  DisplayName: { value: Schema.String },
  BaseURL: { value: Schema.String },
  Protocol: { value: Schema.String },
  Key: { value: Schema.String },
  Models: { models: componentProps<readonly ModelDraft[]>() },
  ListBusy: { busy: Schema.Boolean },
  Create: {},
  Cancel: {},
  Created: { failure: Schema.optional(Schema.String), committed: Schema.Boolean },
})

const RunCreate = Command.make('CustomProviderCard.create', {
  args: { run: componentProps<() => Promise<CreateOutcome>>() },
}, ({ run }) => Effect.match(Effect.tryPromise(run), {
  onFailure: (error): typeof Message.Type => Message.Created({ failure: String(error), committed: false }),
  onSuccess: outcome => Message.Created(outcome),
}))

/** Write the profile (once) and then its credential, as the create action reports it. */
async function createOnce(
  props: CustomProviderCardProps,
  state: CreateState,
  normalizedBaseURL: string,
  keyValue: string,
): Promise<CreateOutcome> {
  const keyRef = deriveKeyRef(state.route)
  const storesKey = keyValue.length > 0
  if (!state.committed) {
    const profile = {
      ...state.displayName.length === 0 ? {} : { displayName: state.displayName },
      // The profile names the conventional reference only when this card is
      // about to store a key, matching the editor: a route declared with the
      // key left blank keeps its provider-native auth path (a credential
      // chain, ADC) instead of resolving a reference nothing ever sets.
      ...storesKey ? { apiKeyEnv: keyRef } : {},
      api: state.protocol,
      baseURL: normalizedBaseURL,
      models: state.models.map(model => ({ ...model })),
    }
    // `taken` is a snapshot too, so the id check alone cannot see a route
    // declared after this card opened; the revision makes that race a
    // `settings-conflict` instead of a write over the other profile.
    const written = await props.operations.writeSettings(
      NS,
      [{ op: 'set', path: ['providers', state.route], value: profile as JsonValue }],
      state.openedAt,
    )
    if (written.kind !== 'written') {
      return { failure: written.kind === 'conflict' ? props.t('conflict') : written.message, committed: false }
    }
    // The provider now exists. A retry after the key write below fails must
    // not re-run this mutate: the revision it holds is the one this write
    // just superseded, so the Host would answer `settings-conflict` and the
    // key could never be stored from this card at all.
  }
  if (storesKey) {
    const stored = await props.operations.storeCredential(keyRef, keyValue)
    // The profile landed; saying the key did not is the only honest report,
    // and the retry above now goes straight back to this write.
    if (stored !== undefined) return { failure: stored, committed: true }
  }
  return { committed: true }
}

/** One custom-provider creation card. */
export const CustomProviderCard = Html.component({
  name: 'CustomProviderCard',
  props: componentProps<CustomProviderCardProps>(),
  model: componentProps<CreateState>(),
  message: Message,
  events: Events,
}).make({
  init: ($): CreateState => ({
    openedAt: $.props.revision,
    route: '',
    displayName: '',
    baseURL: '',
    protocol: $.props.protocols[0] ?? '',
    keyDraft: '',
    models: [],
    busy: false,
    listBusy: false,
    failure: undefined,
    committed: false,
  }),
  update: ($, message) => {
    const state = $.model
    switch (message._tag) {
      case 'Route': return { ...state, route: message.value }
      case 'DisplayName': return { ...state, displayName: message.value }
      case 'BaseURL': return { ...state, baseURL: message.value }
      case 'Protocol': return { ...state, protocol: message.value }
      case 'Key': return { ...state, keyDraft: message.value }
      case 'Models': return { ...state, models: message.models }
      case 'ListBusy':
        return $.set({ ...state, listBusy: message.busy }).emit(Events.Busy({ busy: state.busy || message.busy }))
      case 'Created': {
        const next = { ...state, busy: false, committed: message.committed, failure: message.failure }
        if (message.failure !== undefined) return $.set(next).emit(Events.Busy({ busy: state.listBusy }))
        return $.set(next).emit(Events.Closed({ changed: true }))
      }
      case 'Cancel':
        return state.busy ? state : $.emit(Events.Closed({ changed: state.committed }))
      case 'Create': {
        if (state.busy) return state
        const normalizedBaseURL = state.baseURL.trim()
        const keyValue = state.keyDraft.trim()
        return $.set({ ...state, busy: true, failure: undefined })
          .emit(Events.Busy({ busy: true }))
          .run(RunCreate.make({
            run: () => createOnce($.props, state, normalizedBaseURL, keyValue),
          }))
      }
    }
  },
  view: (h, state) => {
    const props = h.props
    const { t, protocols, reasoningLevels, taken } = props
    const disabled = props.readOnly || state.busy
    /** Everything but the key stops being editable once the provider exists. */
    const profileDisabled = disabled || state.committed
    const routeInvalid = state.route.length > 0 && !ROUTE_PATTERN.test(state.route)
    const routeTaken = taken.includes(state.route)
    const normalizedBaseURL = state.baseURL.trim()
    const baseUrlInvalid = state.baseURL.length > 0 && !isHttpUrl(normalizedBaseURL)
    // Rows are checked by the same per-row validator the editor cards use, so a
    // bad row is named by its position here too. Capacities have route-level
    // fallbacks; what a route cannot default is at least one model. Every row of
    // this hand-declared route edits its reasoning levels, so they are checked too.
    const reasoning = protocolReasoningLevels(state.protocol, reasoningLevels)
    const modelFailure = validateDeepSeekModels(state.models)
      ?? validateReasoningEfforts(state.models, reasoning.levelsOnly ? reasoning.levels : undefined)
    // A blank key is a legal choice only where the protocol can authenticate without one.
    const keyMissing = protocolNeedsKey(state.protocol) && state.keyDraft.trim().length === 0
    const keyFailure = keyMissing ? 'keyRequired' as const : apiKeyFailure(state.keyDraft)
    // The typed key with paste whitespace removed. A blank field yields an empty
    // string, which the create path reads as "no key supplied" — a route may
    // legitimately authenticate through the provider's own ambient discovery.
    const keyValue = state.keyDraft.trim()
    const ready = state.route.length > 0 && !routeInvalid && !routeTaken
      && normalizedBaseURL.length > 0 && !baseUrlInvalid && state.models.length > 0 && modelFailure === undefined
      && keyFailure === undefined
    // The one blocked gate worth a line under the form. A satisfied card says
    // nothing at all rather than printing an empty paragraph.
    let hint: string | undefined
    const silent = state.failure !== undefined || ready
      // The key field prints its own failure directly beneath itself, so a card
      // blocked only by the key stays silent here rather than answering with the
      // next unmet gate — which is satisfied, and reads as a second, false fault.
      || keyFailure !== undefined
      // Same for the route id, and it must be tested rather than assumed: the
      // fallback arm below reads "no models yet", so an unmet route gate would
      // fall through to it and contradict the filled-in list right above.
      || state.route.length === 0 || routeInvalid || routeTaken || baseUrlInvalid
    if (!silent) {
      if (normalizedBaseURL.length === 0) hint = t('customNeedsBaseUrl')
      else if (modelFailure !== undefined) hint = `${t('model')} ${String(modelFailure.index + 1)}: ${t(modelFailure.key)}`
      else hint = t('customNeedsModels')
    }
    const routeErrorKey = routeInvalid ? 'customRouteInvalid' : 'customRouteTaken'
    const keyFailureKey = keyFailure === 'keyBlank' ? 'keyBlankNew' : keyFailure
    const keyFailureClass = keyMissing ? 'advancedHint' : 'error'
    const keyFailureCopy = keyFailureKey === undefined ? '' : t(keyFailureKey)
    let probeBlocked: keyof typeof en | undefined = keyFailure
    if (keyFailure === 'keyBlank') probeBlocked = 'keyBlankNew'
    if (baseUrlInvalid) probeBlocked = 'customBaseUrlInvalid'
    return h.div.class(styles['editor']).children(
      h.div.class(styles['field']).children(
        h.span.class(styles['fieldLabel']).children(t('customRoute')),
        h.input.class(styles['input']).attr('type', 'text').value(state.route)
          .attr('placeholder', 'acme-gateway').attr('aria-label', t('customRoute'))
          .prop('disabled', profileDisabled)
          .on('input', ({ value }) => Message.Route({ value })),
      ),
      // A rejected id reads as a fault, not as guidance — the same split the
      // key field below already makes between its failure and its hint.
      routeInvalid || routeTaken
        ? h.p.class(styles['error']).children(t(routeErrorKey))
        : h.p.class(styles['advancedHint']).children(t('customRouteHint')),
      h.div.class(styles['field']).children(
        h.span.class(styles['fieldLabel']).children(t('customDisplayName')),
        h.input.class(styles['input']).attr('type', 'text').value(state.displayName)
          .attr('placeholder', state.route.length === 0 ? t('customDisplayName') : state.route)
          .attr('aria-label', t('customDisplayName'))
          .prop('disabled', profileDisabled)
          .on('input', ({ value }) => Message.DisplayName({ value })),
      ),
      h.div.class(styles['field']).children(
        h.span.class(styles['fieldLabel']).children(t('baseUrl')),
        h.input.class(styles['input']).attr('type', 'text').value(state.baseURL)
          .attr('placeholder', t(BASE_URL_PLACEHOLDERS[state.protocol] ?? 'customBaseUrlPlaceholder'))
          .attr('aria-label', t('baseUrl'))
          .attr('aria-invalid', baseUrlInvalid ? 'true' : 'false')
          .prop('disabled', profileDisabled)
          .on('input', ({ value }) => Message.BaseURL({ value })),
      ),
      baseUrlInvalid ? h.p.class(styles['error']).children(t('customBaseUrlInvalid')) : null,
      h.div.class(styles['field']).children(
        h.span.class(styles['fieldLabel']).children(t('customApi')),
        h.select.class(styles['input'], styles['selectInput']).value(state.protocol)
          .attr('aria-label', t('customApi')).prop('disabled', profileDisabled)
          .on('change', ({ value }) => Message.Protocol({ value }))
          .children(protocols.map(choice =>
            h.option.key(choice).attr('value', choice).children(protocolLabel(t, choice)))),
      ),
      h.div.class(styles['field']).children(
        h.span.class(styles['fieldLabel']).children(t('keyInput')),
        ApiKeyInput(h, {
          props: {
            t,
            value: state.keyDraft,
            placeholder: t('keyPlaceholder'),
            ariaLabel: t('keyInput'),
            required: protocolNeedsKey(state.protocol),
            disabled,
          },
          onEmit: { Edited: ({ value }) => Message.Key({ value }), ClearSaved: () => undefined },
        }),
        // A create card has no stored key to keep, so the blank case says
        // what a blank field means here instead: this route may authenticate
        // through the provider's own ambient discovery or OAuth. A key the
        // protocol requires is a requirement still to meet, not a fault.
        keyFailure === undefined
          ? null
          : h.p.class(styles[keyFailureClass]).children(keyFailureCopy),
      ),
      ModelListEditor(h, {
        onEmit: {
          Changed: ({ models }) => Message.Models({ models }),
          Reset: () => undefined,
          Busy: ({ busy }) => Message.ListBusy({ busy }),
        },
        props: {
          models: state.models,
          reasoningLevels: reasoning.levels,
          reasoningLevelsOnly: reasoning.levelsOnly,
          probe: {
            settingsNs: NS,
            baseURL: normalizedBaseURL,
            api: state.protocol,
            ...keyValue.length === 0 ? {} : { apiKey: keyValue },
          },
          probeBlocked,
          operations: props.operations,
          t,
          disabled: profileDisabled,
        },
      }),
      state.failure === undefined ? null : h.p.class(styles['error']).children(state.failure),
      // Only the gates with something to say render; the route-id gate has its
      // own field-level hint, so its blocked state would print an empty line.
      hint === undefined ? null : h.p.class(styles['advancedHint']).children(hint),
      EditorFooter(h, {
        t,
        busy: state.busy,
        submitDisabled: disabled || !ready,
        submitLabelKey: 'create',
        submitBusyLabelKey: 'creating',
        onCancel: () => Message.Cancel(),
        onSubmit: () => Message.Create(),
      }),
    )
  },
})
