/**
 * One provider's editor card, hand-written per adapter family: the primary
 * field is a single write-only **API key** input (the page never asks for an
 * environment-variable name — a typed key stores through `credentials/set`
 * under the profile's reference, deriving `<ROUTE>_API_KEY` when the profile
 * has none. The pi-ai profile records that derivation as `apiKeyEnv` only when
 * a key is entered; a blank key materializes a reference-free profile for
 * provider-native authentication);
 * the collapsed 自定义设置 area carries the per-family extras (`baseURL` and
 * `retryPolicy` for both families, DeepSeek's id/name/context-window model
 * catalog, and the display name and wire protocol of a pi-ai route the
 * adapter does not ship — the two fields the create card asked that route
 * for, editable here for the same reason).
 * Reasoning effort is deliberately absent: it is a per-MODEL capability, and
 * the models under one provider disagree about it, so a provider-scoped
 * control can only be set to a value some of them reject. The composer's
 * model picker offers each model its own levels; `cordis.patch.yml` keeps the
 * profile field for a deployment that knows its route. Everything else stays
 * owned by `cordis.patch.yml`. Profile edits land as minimal `settings.mutate`
 * path ops against the stored section — the card names only the fields it can
 * see instead of rebuilding the whole subtree from a partial descriptor.
 */

import { Command, UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { CredentialInfo, LlmNativeAuth, SettingsNamespaceView, SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { Tooltip, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import {
  DeepSeekModelsEditor, modelDrafts, validateDeepSeekModels,
} from './DeepSeekModelsEditor.ts'
import type { DeepSeekModelsValidationFailure } from './DeepSeekModelsEditor.ts'
import { apiKeyFailure } from './apiKey.ts'
import { EditorFooter } from './EditorFooter.ts'
import { ModelListEditor } from './ModelListEditor.ts'
import { validateReasoningEfforts } from './ModelReasoningEfforts.ts'
import type { ReasoningEffortsFailure } from './ModelReasoningEfforts.ts'
import { deriveKeyRef, protocolChoices, reasoningLevelChoices } from './store.ts'
import { protocolLabel } from './protocol-label.ts'
import { protocolNeedsKey, protocolReasoningLevels } from './protocol-rules.ts'
import type { ModelsOperations } from './operations.ts'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import type { en } from './locales.ts'
import { ApiKeyInput } from './ApiKeyInput.ts'
import { RetryPolicyEditor, retryPolicyDefaults, retryPolicyFailure } from './RetryPolicyEditor.ts'
import styles from './ModelsSection.module.css'

/** Per-adapter-family curated field sets (unknown namespaces get the hint alone). */
type EditorLayout = 'deepseek' | 'pi-ai' | 'unknown'

/** Props of {@link ProviderEditor}. */
export interface ProviderEditorProps {
  /** Provider route id. */
  provider: string
  /** Display name for the card title. */
  displayName: string
  /** Hide the title row (the add card renders its own provider select). */
  hideTitle?: boolean
  /**
   * Whether the adapter reports this route as hand-declared — absent from its
   * installed catalog. Such a route carries its own wire protocol, chosen when
   * it was created and editable here for the same reason; a catalog route's
   * models each carry theirs, so a route-level protocol there could only
   * override every one of them and the card does not offer it.
   */
  declared?: boolean
  /** The owning namespace view (schema, layers, secrets). */
  namespace: SettingsNamespaceView
  /** Settings-owned synchronous schema and immutable path operations. */
  schema: SettingsSchemaOperations
  /** Path from the section root to this provider's profile. */
  settingsPath: readonly string[]
  /** The Host operations this card writes and interrogates through. */
  operations: ModelsOperations
  /** Endpoint the route uses when its profile sets no `baseURL`; absent when the adapter reports none. */
  defaultBaseURL?: string
  /** Environment variables used by the provider to construct its endpoint. */
  baseURLEnv?: readonly string[]
  /** Authentication the route performs when its profile names no credential reference; absent when the adapter reports none. */
  nativeAuth?: LlmNativeAuth
  /** Redacted state of the profile's named credential reference, from the page snapshot. */
  credential?: CredentialInfo
  /** Redacted checks for the profile's named reference or the provider's native variables. */
  credentialChecks?: Readonly<Record<string, CredentialInfo>>
  /** Section copy. */
  t: (key: keyof typeof en) => string
  /** Disable writes (read-only settings provider). */
  readOnly: boolean
  /** Render only the credential field and actions, without provider settings. */
  credentialOnly?: boolean
  /** Require a newly entered credential before this editor can submit. */
  credentialRequired?: boolean
  /** Give the credential field initial focus when this editor mounts. */
  autoFocusCredential?: boolean
  /** Override the dismiss action copy. */
  cancelLabelKey?: keyof typeof en
  /** Override the idle commit action copy. */
  submitLabelKey?: keyof typeof en
  /** Override the in-flight commit action copy. */
  submitBusyLabelKey?: keyof typeof en
  /** Called on a credential form submission before the save starts. */
  onSubmitCredential?: () => void
}

/** A user-section subtree as a plain draft object (absent → empty). */
function draftAt(
  schema: SettingsSchemaOperations,
  namespace: SettingsNamespaceView,
  path: readonly string[],
): Record<string, unknown> {
  const subtree = schema.getPath(namespace.user, path)
  if (typeof subtree !== 'object' || subtree === null || Array.isArray(subtree)) return {}
  return structuredClone(subtree) as Record<string, unknown>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The minimal path ops carrying `after` over `before`, both as the card sees
 * them. Only keys the card observed are named; fields absent from both sides
 * produce no op, which is why edits are path-addressed rather than a rebuilt
 * section. Objects are diffed field by field, so an omitted field keeps the
 * value an unset restores from the inherited layer instead of a whole-object
 * set discarding it.
 * @param base - path of the edited subtree inside the user section.
 * @param before - the subtree as loaded, or undefined when it is new.
 * @param after - the subtree as edited.
 * @returns ordered set/unset ops; empty when nothing changed.
 */
export function pathOps(
  base: readonly string[],
  before: unknown,
  after: Record<string, unknown>,
): SettingsPathOpView[] {
  const previous = isRecord(before) ? before : {}
  const ops: SettingsPathOpView[] = []
  for (const [key, value] of Object.entries(after)) {
    const prior = previous[key]
    if (JSON.stringify(prior) === JSON.stringify(value)) continue
    if (isRecord(value) && (prior === undefined || isRecord(prior))) ops.push(...pathOps([...base, key], prior, value))
    else ops.push({ op: 'set', path: [...base, key], value: value as JsonValue })
  }
  for (const key of Object.keys(previous)) {
    if (!(key in after)) ops.push({ op: 'unset', path: [...base, key] })
  }
  return ops
}

/** The editor layout the owning namespace selects. */
function layoutOf(ns: string): EditorLayout {
  if (ns === 'llm-deepseek') return 'deepseek'
  if (ns === 'llm-pi-ai') return 'pi-ai'
  return 'unknown'
}

/** The credential reference this profile resolves keys through. */
function refFor(
  schema: SettingsSchemaOperations,
  namespace: SettingsNamespaceView,
  path: readonly string[],
  provider: string,
): string {
  const profile = schema.getPath(namespace.value, path)
  const named = typeof profile === 'object' && profile !== null && 'apiKeyEnv' in profile
    ? profile.apiKeyEnv
    : undefined
  return typeof named === 'string' && named.length > 0 ? named : deriveKeyRef(provider)
}

/** A staged whole-key removal, or a typed replacement draft. */
type KeyDraft = string | { readonly ref: string; readonly removed?: true }

interface ProviderEditorState {
  readonly draft: Record<string, unknown>
  readonly keyDraft: KeyDraft | undefined
  readonly busy: boolean
  readonly listBusy: boolean
  readonly failure: string | undefined
  readonly customizedOpen: boolean
  readonly committedOriginal: unknown
  readonly expectedRevision: number | undefined
}

interface ApplyOutcome {
  /** The refusal text, when the write did not land. */
  readonly failure?: string
  /** Advanced retry baselines after a settings success. */
  readonly draft?: Record<string, unknown>
  readonly committedOriginal?: unknown
  readonly expectedRevision?: number
  /** A credential removal already applied and therefore not retryable. */
  readonly keyRemoval?: { readonly ref: string; readonly removed: true }
  /** Whether the card may close as applied. */
  readonly applied: boolean
}

const Events = UiSchema.TaggedEnum({
  Closed: { changed: Schema.Boolean },
  Busy: { busy: Schema.Boolean },
  /** The person reached into this card, so its host must not take it away. */
  Engaged: {},
})

const Message = UiSchema.TaggedEnum({
  EditField: { key: Schema.String, value: Schema.optional(Schema.String) },
  ApplyModels: { models: componentProps<readonly Record<string, unknown>[]>() },
  RetryPolicySet: { value: componentProps<Record<string, unknown>>() },
  KeyText: { value: Schema.String },
  KeyStage: { ref: Schema.String },
  KeyClearStage: {},
  KeyRemovedStage: { ref: Schema.String },
  Customized: { open: Schema.Boolean },
  ListBusy: { busy: Schema.Boolean },
  Apply: {},
  Cancel: {},
  Applied: { outcome: componentProps<ApplyOutcome>() },
})

const RunApply = Command.make('ProviderEditor.apply', {
  args: { run: componentProps<() => Promise<ApplyOutcome>>() },
}, ({ run }) => Effect.match(Effect.tryPromise(run), {
  onFailure: (error): typeof Message.Type => Message.Applied({
    outcome: { failure: String(error), applied: false },
  }),
  onSuccess: outcome => Message.Applied({ outcome }),
}))

/** The catalog beneath the user layer: what the composition entry pinned, or the schema default. */
function inheritedModelsOf(
  schema: SettingsSchemaOperations,
  namespace: SettingsNamespaceView,
  settingsPath: readonly string[],
): unknown {
  const pinned = schema.getPath(namespace.base, [...settingsPath, 'models'])
  return pinned ?? schema.nodeAtPath(schema.rehydrate(namespace.schema), [...settingsPath, 'models'])?.meta.default
}

/** What one apply attempts: the same steps the rendered card gates on. */
async function applyOnce(
  props: ProviderEditorProps,
  state: ProviderEditorState,
): Promise<ApplyOutcome> {
  const { namespace, schema, settingsPath, operations, t } = props
  const layout = layoutOf(namespace.ns)
  const keyText = typeof state.keyDraft === 'string' ? state.keyDraft : ''
  const keyRemoval = typeof state.keyDraft === 'object' ? state.keyDraft : undefined
  const keyValue = keyText.trim()
  const keyRef = refFor(schema, namespace, settingsPath, props.provider)
  const root = schema.rehydrate(namespace.schema)
  const node = schema.nodeAtPath(root, settingsPath)
  const fallback = schema.getPath(namespace.value, settingsPath)
  const stringAt = (source: unknown, key: string): string | undefined => {
    const value = schema.getPath(source, [key])
    return typeof value === 'string' && value.trim().length > 0 ? value : undefined
  }
  const probeApi = stringAt(state.draft, 'api') ?? stringAt(fallback, 'api')
  const reasoning = protocolReasoningLevels(probeApi, reasoningLevelChoices(namespace, schema))
  const editsReasoning = reasoning.levels.length > 0
  const reasoningValidationLevels = reasoning.levelsOnly ? reasoning.levels : undefined
  const validateModels = (value: unknown): DeepSeekModelsValidationFailure | ReasoningEffortsFailure | undefined =>
    validateDeepSeekModels(value)
    ?? (editsReasoning ? validateReasoningEfforts(value, reasoningValidationLevels) : undefined)
  const clearsDerivedRef = keyRemoval !== undefined && layout === 'pi-ai'
    && props.nativeAuth !== undefined && stringAt(state.draft, 'apiKeyEnv') === deriveKeyRef(props.provider)
  // Removing a catalog route's conventional reference restores native auth.
  const profileDraft = clearsDerivedRef ? schema.deletePath(state.draft, ['apiKeyEnv']) : state.draft
  // A pi-ai profile names the conventional reference only when this page is
  // about to store a key. Otherwise the provider keeps its native auth path.
  const next = layout === 'pi-ai' && stringAt(profileDraft, 'apiKeyEnv') === undefined
    && stringAt(schema.getPath(namespace.base, settingsPath), 'apiKeyEnv') === undefined && keyValue.length > 0
    ? schema.setPath(profileDraft, ['apiKeyEnv'], keyRef)
    : profileDraft
  if (props.credentialOnly !== true) {
    const failure = validateModels(schema.getPath(next, ['models']))
    /* v8 ignore next 3 -- unreachable from the card: the same failure disables submit */
    if (failure !== undefined) return { failure: `${t('model')} ${String(failure.index + 1)}: ${t(failure.key)}`, applied: false }
  }
  /* v8 ignore next -- apply is only reachable from the rendered card, which required a resolved node */
  if (props.credentialOnly !== true && node !== undefined && settingsPath.length === 0) {
    const sectionError = schema.validate(node, next)
    if (sectionError !== undefined) return { failure: sectionError, applied: false }
  }
  const materializesNativeProfile = layout === 'pi-ai'
    && fallback === undefined
    && state.committedOriginal === undefined
    && Object.keys(next).length === 0
  let ops: SettingsPathOpView[]
  if (props.credentialOnly === true) ops = []
  else if (materializesNativeProfile) ops = [{ op: 'set', path: [...settingsPath], value: {} }]
  else ops = pathOps(settingsPath, state.committedOriginal, next)
  let keyRemovalStage = state.keyDraft
  if (keyRemoval !== undefined && keyRemoval.removed !== true) {
    const removed = await operations.removeCredential(keyRemoval.ref)
    if (removed !== undefined) return { failure: removed, applied: false }
    // A later settings failure cannot restore a secret that was deleted.
    keyRemovalStage = { ...keyRemoval, removed: true }
  }
  const advanced: { draft?: Record<string, unknown>; committedOriginal?: unknown; expectedRevision?: number } = {}
  if (ops.length > 0) {
    const written = await operations.writeSettings(namespace.ns, ops, state.expectedRevision)
    if (written.kind !== 'written') {
      return {
        failure: written.kind === 'conflict' ? t('conflict') : written.message,
        applied: false,
        ...keyRemovalStage !== undefined && typeof keyRemovalStage === 'object'
          ? { keyRemoval: { ref: keyRemovalStage.ref, removed: true as const } } : {},
      }
    }
    advanced.draft = next
    advanced.committedOriginal = schema.getPath(written.view.user, settingsPath)
    advanced.expectedRevision = written.view.revision
  }
  if (keyValue.length > 0) {
    const stored = await operations.storeCredential(keyRef, keyValue)
    if (stored !== undefined) {
      return {
        failure: stored,
        applied: false,
        ...advanced,
        ...keyRemovalStage !== undefined && typeof keyRemovalStage === 'object'
          ? { keyRemoval: { ref: keyRemovalStage.ref, removed: true as const } } : {},
      }
    }
  }
  return {
    applied: true,
    ...advanced,
    ...keyRemovalStage !== undefined && typeof keyRemovalStage === 'object'
      ? { keyRemoval: { ref: keyRemovalStage.ref, removed: true as const } } : {},
  }
}

/** Initial draft, naming the inherited retry mode when a stored policy omits it. */
function initialDraft(props: ProviderEditorProps): Record<string, unknown> {
  const { schema, namespace, settingsPath } = props
  const loaded = draftAt(schema, namespace, settingsPath)
  const policy = loaded['retryPolicy']
  // A stored retry policy without a mode edits under the mode it inherits;
  // the draft names it so a saved policy always carries one.
  if (!isRecord(policy) || policy['mode'] !== undefined) return loaded
  const path = [...settingsPath, 'retryPolicy']
  const node = schema.nodeAtPath(schema.rehydrate(namespace.schema), path)
  /* v8 ignore next -- a stored retryPolicy implies the schema declares one */
  if (node === undefined) return loaded
  const { mode } = retryPolicyDefaults(schema, node, schema.getPath(namespace.base, path))
  return { ...loaded, retryPolicy: { ...policy, mode } }
}

/** One provider's editing card. */
export const ProviderEditor = Html.component({
  name: 'ProviderEditor',
  props: componentProps<ProviderEditorProps>(),
  model: componentProps<ProviderEditorState>(),
  message: Message,
  events: Events,
}).make({
  init: ($): ProviderEditorState => ({
    draft: initialDraft($.props),
    keyDraft: undefined,
    busy: false,
    listBusy: false,
    failure: undefined,
    customizedOpen: false,
    committedOriginal: $.props.schema.getPath($.props.namespace.user, $.props.settingsPath),
    expectedRevision: $.props.namespace.revision,
  }),
  update: ($, message) => {
    const state = $.model
    const props = $.props
    switch (message._tag) {
      case 'EditField': {
        // A value of nothing but whitespace is cleared, not stored: the field
        // renders it as absent, so the draft must not carry the spaces into
        // `cordis.patch.yml`, where both adapters would accept them.
        const value = message.value === undefined || message.value.trim().length === 0 ? undefined : message.value
        return $.set({
          ...state,
          draft: value === undefined
            ? props.schema.deletePath(state.draft, [message.key])
            : props.schema.setPath(state.draft, [message.key], value),
        }).emit(Events.Engaged())
      }
      case 'ApplyModels':
        return $.set({ ...state, draft: props.schema.setPath(state.draft, ['models'], message.models) })
          .emit(Events.Engaged())
      case 'RetryPolicySet':
        return $.set({ ...state, draft: props.schema.setPath(state.draft, ['retryPolicy'], message.value) })
          .emit(Events.Engaged())
      case 'KeyText':
        return { ...state, keyDraft: message.value, failure: undefined }
      case 'KeyStage':
        return { ...state, keyDraft: { ref: message.ref }, failure: undefined }
      case 'KeyClearStage':
        return { ...state, keyDraft: undefined }
      case 'KeyRemovedStage':
        return { ...state, keyDraft: { ref: message.ref, removed: true } }
      case 'Customized':
        return $.set({ ...state, customizedOpen: message.open }).emit(Events.Engaged())
      case 'ListBusy':
        return $.set({ ...state, listBusy: message.busy }).emit(Events.Busy({ busy: state.busy || message.busy }))
      case 'Cancel':
        return state.busy ? state : $.emit(Events.Closed({ changed: false }))
      case 'Apply': {
        if (state.busy) return state
        return $.set({ ...state, busy: true, failure: undefined })
          .emit(Events.Busy({ busy: true }))
          .run(RunApply.make({
            run: () => applyOnce(props, state),
          }))
      }
      case 'Applied': {
        const outcome = message.outcome
        const next: ProviderEditorState = {
          ...state,
          busy: false,
          failure: outcome.failure,
          ...outcome.draft === undefined ? {} : { draft: outcome.draft },
          ...outcome.committedOriginal === undefined ? {} : { committedOriginal: outcome.committedOriginal },
          ...outcome.expectedRevision === undefined ? {} : { expectedRevision: outcome.expectedRevision },
          ...outcome.keyRemoval === undefined ? {} : { keyDraft: outcome.keyRemoval },
        }
        if (outcome.applied) return $.set(next).emit(Events.Closed({ changed: true }))
        return $.set(next).emit(Events.Busy({ busy: next.listBusy }))
      }
    }
  },
  view: (h, state) => {
    const props = h.props
    const { namespace, schema, settingsPath, operations, t } = props
    const layout = layoutOf(namespace.ns)
    const keyText = typeof state.keyDraft === 'string' ? state.keyDraft : ''
    const keyRemoval = typeof state.keyDraft === 'object' ? state.keyDraft : undefined
    const root = schema.rehydrate(namespace.schema)
    const node = schema.nodeAtPath(root, settingsPath)
    const fallback = schema.getPath(namespace.value, settingsPath)
    const disabled = props.readOnly || state.busy
    // The same schema read the create card makes, so the choices offered here
    // and there cannot drift apart: both come from the adapter's own `Config`.
    const protocols = layout === 'pi-ai' ? protocolChoices(namespace, schema) : []
    const stringAt = (source: unknown, key: string): string | undefined => {
      const value = schema.getPath(source, [key])
      return typeof value === 'string' && value.trim().length > 0 ? value : undefined
    }
    const setField = (key: string, next: string | undefined) => Message.EditField({ key, value: next })
    const clearsDerivedRef = keyRemoval !== undefined && layout === 'pi-ai'
      && props.nativeAuth !== undefined && stringAt(state.draft, 'apiKeyEnv') === deriveKeyRef(props.provider)
    // The model list is validated by the same per-row checker for both families,
    // so a bad row is named by its position rather than by a blanket message.
    const schemaReasoningLevels = layout === 'pi-ai' ? reasoningLevelChoices(namespace, schema) : []
    // What the form currently shows, which is what an interrogation must ask and
    // what decides the protocol's own constraints: an edited-but-unsaved protocol.
    const probeApi = stringAt(state.draft, 'api') ?? stringAt(fallback, 'api')
    const reasoning = protocolReasoningLevels(probeApi, schemaReasoningLevels)
    const editsReasoning = reasoning.levels.length > 0
    const reasoningValidationLevels = reasoning.levelsOnly ? reasoning.levels : undefined
    const validateModels = (value: unknown): DeepSeekModelsValidationFailure | ReasoningEffortsFailure | undefined =>
      validateDeepSeekModels(value)
      ?? (editsReasoning ? validateReasoningEfforts(value, reasoningValidationLevels) : undefined)
    // Inherited models are checked too where the protocol narrows their levels.
    const modelFailure = validateModels(schema.getPath(state.draft, ['models'])
      ?? (reasoning.levelsOnly ? schema.getPath(fallback, ['models']) : undefined))
    const retryNode = layout === 'unknown' ? undefined : schema.nodeAtPath(root, [...settingsPath, 'retryPolicy'])
    const retryDefaults = retryNode === undefined
      ? undefined
      : retryPolicyDefaults(schema, retryNode, schema.getPath(namespace.base, [...settingsPath, 'retryPolicy']))
    const retryFailure = retryNode === undefined || retryDefaults === undefined || props.credentialOnly === true
      ? undefined
      : retryPolicyFailure(schema, retryNode, schema.getPath(state.draft, ['retryPolicy']), retryDefaults, t)
    const keyFailure = apiKeyFailure(keyText)
    // What a probe or a write must carry: the typed key with paste whitespace
    // removed. A blank field yields an empty string, which both call sites read
    // as "no key supplied" rather than as a key.
    const keyValue = keyText.trim()
    // A route whose protocol cannot authenticate without a key needs a key reference or a typed key.
    const protocolNeedsKeyHere = layout === 'pi-ai' && protocolNeedsKey(probeApi)
      && stringAt(state.draft, 'apiKeyEnv') === undefined && stringAt(fallback, 'apiKeyEnv') === undefined
    const protocolKeyMissing = protocolNeedsKeyHere && keyValue.length === 0
    const credentialRequiredFailure = (props.credentialRequired === true
      && keyText.length > 0 && keyValue.length === 0) || protocolKeyMissing
      ? 'keyRequired' as const
      : undefined
    const shownKeyFailure = credentialRequiredFailure ?? keyFailure
    // An edited-but-unsaved endpoint, and a key typed but not yet stored.
    const probeBaseURL = stringAt(state.draft, 'baseURL') ?? stringAt(fallback, 'baseURL')
    const probe = {
      settingsNs: namespace.ns,
      // Naming the route lets an adapter that already describes it answer from
      // its own registry — better metadata, no network call, no endpoint needed.
      provider: props.provider,
      ...probeBaseURL === undefined ? {} : { baseURL: probeBaseURL },
      ...probeApi === undefined ? {} : { api: probeApi },
      ...keyValue.length === 0 ? {} : { apiKey: keyValue },
    }
    if (node === undefined) {
      // A directory entry addressing a position its schema cannot resolve is a
      // host-side inconsistency; showing it beats a blank card.
      return h.p.class(styles['error']).children(`${props.provider}: ${t('settingsPathUnresolvable')}`)
    }
    /**
     * The curated fields of one known adapter family. The family arrives
     * narrowed so the per-family branches below are total: an unknown namespace
     * renders the hint instead and never reaches this body.
     */
    const curatedFields = (family: 'deepseek' | 'pi-ai') => {
      // What a hand-declared route names for itself and nothing else can supply.
      const ownsIdentity = family === 'pi-ai' && props.declared === true
      const customModels = schema.getPath(state.draft, ['models'])
      const modelsOverridden = schema.hasPath(state.draft, ['models'])
      const models = modelDrafts(modelsOverridden ? customModels : inheritedModelsOf(schema, namespace, settingsPath))
      const defaultContextWindow = schema.getPath(fallback, ['defaultContextWindow'])
      const defaultMaxTokens = schema.getPath(fallback, ['maxTokens'])
      const defaultInput = schema.getPath(fallback, ['defaultInput'])
      const baseURL = stringAt(fallback, 'baseURL') ?? props.defaultBaseURL
      const endpointEnv = props.baseURLEnv ?? []
      let endpointHint: string | undefined
      if (family === 'deepseek') endpointHint = t('deepSeekEndpointHint')
      else if (baseURL === undefined && endpointEnv.length > 0) {
        endpointHint = t('baseUrlEnvironment').replace('{env}', () => endpointEnv.join(', '))
      }
      // A named reference is the only credential the adapter reads for this
      // route. Without one, a catalog route authenticates the way the directory
      // reports, and a declared route sends no key at all.
      const namedRef = clearsDerivedRef
        ? stringAt(schema.getPath(namespace.base, settingsPath), 'apiKeyEnv')
        : stringAt(fallback, 'apiKeyEnv')
      const nativeAuth = namedRef === undefined ? props.nativeAuth : undefined
      // Display method-neutral references without changing the adapter's lookup.
      const authRefs = namedRef === undefined
        ? (nativeAuth?.env ?? []).filter(ref => !endpointEnv.includes(ref)) : [namedRef]
      const visibleRefs = authRefs.filter(ref => !ref.toLowerCase().includes('oauth'))
      const keyHint = visibleRefs[0]
      const checkedRefs = authRefs.map(ref => [
        ref, props.credentialChecks?.[ref] ?? (ref === namedRef ? props.credential : undefined),
      ] as const)
      const detected = checkedRefs.find(([, info]) => info?.configured === true)
      const detectedRef = detected?.[0]
      const detectedVisibleRef = detectedRef === undefined || !visibleRefs.includes(detectedRef) ? undefined : detectedRef
      const missingRefs = checkedRefs.length > 0 && checkedRefs.every(([, info]) => info?.configured === false)
      const detectedInfo = detected?.[1]
      const savedCredential = detectedInfo?.source === 'file' && detectedVisibleRef !== undefined
      let credentialHint: string | undefined
      if (props.credentialRequired !== true) {
        if (keyText.length > 0) {
          if (savedCredential) credentialHint = t('keyReplacePending')
        } else if (keyRemoval !== undefined) {
          if (keyRemoval.removed === true) credentialHint = t('keyRemoveApplied')
          else if (keyHint === undefined) credentialHint = t('keyRemovePending')
          else credentialHint = t('keyRemovePendingEnvironment').replace('{hint}', () => keyHint)
        } else if (keyHint !== undefined) {
          if (savedCredential) credentialHint = t('keySaved')
          else {
            let fallbackKey: 'keyFallbackMissing' | 'keyFallbackUnchecked'
              | 'keyFallbackDetectedHidden' | 'keyFallbackDetected'
            if (detectedRef === undefined) fallbackKey = missingRefs ? 'keyFallbackMissing' : 'keyFallbackUnchecked'
            else if (detectedVisibleRef === undefined) fallbackKey = 'keyFallbackDetectedHidden'
            else fallbackKey = 'keyFallbackDetected'
            credentialHint = t(fallbackKey).replace('{hint}', () => detectedVisibleRef ?? keyHint)
          }
        }
      }
      const keyHelp = visibleRefs.length === 0
        ? undefined
        : t('keyHelp').replace('{env}', () => visibleRefs.join(' / '))
      const authHelp = keyHelp === undefined ? null : Tooltip(h, {
        props: { label: keyHelp, side: 'right', delayMs: 0, focusDelayMs: 0, portal: true, openOnClick: true },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button.attr('type', 'button').class(styles['helpButton'])
            .attr('aria-label', t('authHelp')).children('?')),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
      // A provider with no native key authentication has no key for this field to store.
      const keylessNativeAuth = nativeAuth?.env.length === 0 && nativeAuth.oauth
      const keyPlaceholder = keyHint === undefined || props.credentialRequired === true
        ? t('keyPlaceholder')
        : t('keyPlaceholderFallback').replace('{hint}', () => keyHint)
      /** What both family editors take: the rows, whose layer owns them, and the two writes. */
      const catalogProps = {
        models,
        overridden: modelsOverridden,
        t,
        disabled,
      }
      const keyField = (() => {
        if (keylessNativeAuth) return null
        const keyHintStyle = (() => {
          if (keyRemoval !== undefined || missingRefs) return 'notice'
          if (keyText.length > 0 || detectedRef === undefined) return 'advancedHint'
          return 'savedNotice'
        })()
        const keyFailureStyle = protocolKeyMissing ? 'advancedHint' : 'error'
        return h.div.class(styles['field']).children(
          h.span.class(styles['fieldLabel']).children(t('keyInput'), authHelp),
          ApiKeyInput(h, {
            onEmit: {
              Edited: ({ value }) => {
                if (value === '' && savedCredential && detected !== undefined) {
                  return  detectedInfo?.writable
                    ? Message.KeyStage({ ref: detected[0] })
                    : Message.KeyClearStage()
                }
                return Message.KeyText({ value })
              },
              ClearSaved: () => {
                if (detected === undefined) return undefined
                if (detectedInfo?.writable === true) return Message.KeyStage({ ref: detected[0] })
                return Message.KeyClearStage()
              },
            },
            props: {
              t,
              value: keyText,
              // The mask stands for the saved value alone: a typed draft is
              // the user's own text, so it is revealable and copyable.
              ...state.keyDraft === undefined && savedCredential && detected !== undefined ? {
                saved: { masked: detectedInfo?.masked ?? '' },
              } : {},
              placeholder: keyPlaceholder,
              ariaLabel: t('keyInput'),
              ariaInvalid: shownKeyFailure !== undefined && !protocolKeyMissing,
              ariaDescribedBy: credentialHint === undefined ? undefined : `${props.provider}-credential-hint`,
              required: props.credentialRequired === true || protocolNeedsKeyHere,
              autoFocus: props.autoFocusCredential === true,
              disabled: disabled || keyRemoval?.removed === true,
            },
          }),
          credentialHint === undefined ? null : h.p.attr('id', `${props.provider}-credential-hint`)
            .class(styles[keyHintStyle])
            .children(credentialHint),
          // A key the protocol requires is a requirement still to meet, not a fault.
          shownKeyFailure === undefined
            ? null
            : h.p.class(styles[keyFailureStyle]).children(t(shownKeyFailure)),
        )
      })()
      const customizedFields = (() => {
        if (props.credentialOnly === true) return null
        const baseUrlPlaceholder = (() => {
          if (family === 'deepseek') return t('deepSeekBaseUrl')
          if (baseURL === undefined) return t(endpointEnv.length > 0 ? 'baseUrlConfigured' : 'baseUrlDefault')
          return t('baseUrlPlaceholder').replace('{url}', () => baseURL)
        })()
        const probeUnsetOption = probeApi === undefined
          ? h.option.attr('value', '').children(t('customApiUnset'))
          : null
        const modelsEditor = (() => {
          if (family === 'deepseek') {
            const defaultContextWindowValue = typeof defaultContextWindow === 'number' ? defaultContextWindow : undefined
            const defaultMaxTokensValue = typeof defaultMaxTokens === 'number' ? defaultMaxTokens : undefined
            return DeepSeekModelsEditor(h, {
              onEmit: {
                Changed: ({ models }) => Message.ApplyModels({ models }),
                Reset: () => Message.EditField({ key: 'models' }),
              },
              props: {
                ...catalogProps,
                defaultContextWindow: defaultContextWindowValue,
                defaultMaxTokens: defaultMaxTokensValue,
              },
            })
          }
          const catalogProvider = props.declared === true ? undefined : props.provider
          const defaultInputValue = Array.isArray(defaultInput) ? defaultInput as string[] : undefined
          const probeBlockedValue = keyRemoval !== undefined ? 'keyRemovePending' : shownKeyFailure
          return ModelListEditor(h, {
            onEmit: {
              Changed: ({ models }) => Message.ApplyModels({ models }),
              Reset: () => Message.EditField({ key: 'models' }),
              Busy: ({ busy }) => Message.ListBusy({ busy }),
            },
            props: {
              ...catalogProps,
              catalogProvider,
              reasoningLevels: reasoning.levels,
              reasoningLevelsOnly: reasoning.levelsOnly,
              defaultInput: defaultInputValue,
              probe,
              probeBlocked: probeBlockedValue,
              operations,
            },
          })
        })()
        return h.details.class(styles['customized'])
          .prop('open', state.customizedOpen)
          .on('toggle', ({ open }) => Message.Customized({ open }))
          .children(
            h.summary.class(styles['customizedSummary']).children(t('customized')),
            h.div.class(styles['customizedBody']).children(
              // The name and the protocol are the create card's two remaining
              // profile fields; a route the adapter ships defaults both from
              // its catalog entry and neither belongs on its card.
              ownsIdentity
                ? h.div.class(styles['field']).children(
                  h.span.class(styles['fieldLabel']).children(t('customDisplayName')),
                  h.input.class(styles['input']).attr('type', 'text')
                    .value(stringAt(state.draft, 'displayName') ?? '')
                    // What this route is called the moment the field is
                    // cleared, which is the layer beneath the one this field
                    // edits.
                    .attr('placeholder', stringAt(schema.getPath(namespace.base, settingsPath), 'displayName') ?? props.provider)
                    .attr('aria-label', t('customDisplayName'))
                    .prop('disabled', disabled)
                    .on('input', ({ value }) => setField('displayName', value)),
                )
                : null,
              h.div.class(styles['field']).children(
                h.span.class(styles['fieldLabel']).children(t('baseUrl')),
                h.input.class(styles['input']).attr('type', 'text')
                  .value(stringAt(state.draft, 'baseURL') ?? '')
                  .attr('placeholder', baseUrlPlaceholder)
                  .attr('aria-describedby', endpointHint === undefined ? undefined : `${props.provider}-endpoint-hint`)
                  .attr('aria-label', t('baseUrl'))
                  .prop('disabled', disabled)
                  .on('input', ({ value }) => setField('baseURL', value === '' ? undefined : value)),
                endpointHint === undefined ? null : h.span.attr('id', `${props.provider}-endpoint-hint`)
                  .class(styles['advancedHint']).children(endpointHint),
              ),
              // The protocol sits beside the endpoint it describes, as it does
              // on the create card.
              ownsIdentity
                ? h.div.class(styles['field']).children(
                  h.span.class(styles['fieldLabel']).children(t('customApi')),
                  h.select.class(styles['input'], styles['selectInput'])
                    .value(probeApi ?? '')
                    .attr('aria-label', t('customApi'))
                    .prop('disabled', disabled)
                    .on('change', ({ value }) => setField('api', value))
                    .children(
                      // A profile naming no protocol selects nothing rather than
                      // reading as if it had picked the first choice.
                      probeUnsetOption,
                      ...protocols.map(choice => h.option.key(choice).attr('value', choice).children(protocolLabel(t, choice))),
                    ),
                )
                : null,
              retryDefaults === undefined
                ? null
                : RetryPolicyEditor(h, {
                  onEmit: {
                    Changed: ({ policy }) => Message.RetryPolicySet({ value: policy }),
                    Cleared: () => Message.EditField({ key: 'retryPolicy' }),
                  },
                  props: {
                    policy: schema.getPath(state.draft, ['retryPolicy']),
                    defaults: retryDefaults,
                    failure: retryFailure,
                    failureId: `${props.provider}-retry-failure`,
                    showFailure: state.customizedOpen,
                    t,
                    disabled,
                  },
                }),
              // Both families edit the same rows through the same contract; only
              // the extras differ — DeepSeek's inherited capacities, pi-ai's
              // endpoint interrogation.
              modelsEditor,
            ),
          )
      })()
      return [keyField, customizedFields]
    }
    const routeLabel = props.provider !== props.displayName
      ? h.span.class(styles['editorRoute']).children(props.provider)
      : null
    return h.div.class(props.credentialOnly === true ? styles['addBlock'] : styles['editor']).children(
      props.hideTitle === true
        ? null
        : h.div.class(styles['editorHeader']).children(
          h.span.class(styles['editorTitle']).children(props.displayName),
          routeLabel,
        ),
      layout === 'unknown'
        ? h.p.class(styles['advancedHint']).children(`${t('advancedHint')} (${namespace.ns})`)
        : curatedFields(layout),
      state.failure === undefined ? null : h.p.class(styles['error']).children(state.failure),
      props.credentialOnly === true || modelFailure === undefined
        ? null
        : h.p.class(styles['advancedHint']).children(
          `${t('model')} ${String(modelFailure.index + 1)}: ${t(modelFailure.key)}`,
        ),
      // A closed fold hides the fields, so a refused stored policy still explains a disabled Apply.
      retryFailure === undefined || state.customizedOpen
        ? null
        : h.p.attr('id', `${props.provider}-retry-failure`).class(styles['error']).children(retryFailure.message),
      EditorFooter(h, {
        t,
        busy: state.busy,
        submitDisabled: disabled || layout === 'unknown'
          || (props.credentialOnly !== true && modelFailure !== undefined)
          || retryFailure !== undefined
          || shownKeyFailure !== undefined
          || (props.credentialRequired === true && keyValue.length === 0),
        submitLabelKey: props.submitLabelKey ?? 'apply',
        submitBusyLabelKey: props.submitBusyLabelKey ?? 'applying',
        cancelLabelKey: keyRemoval?.removed === true ? 'close' : props.cancelLabelKey ?? 'cancel',
        onCancel: () => Message.Cancel(),
        onSubmit: () => { props.onSubmitCredential?.(); return Message.Apply() },
      }),
    )
  },
})
