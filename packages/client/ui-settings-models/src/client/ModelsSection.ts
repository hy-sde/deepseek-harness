/**
 * Models settings section: the provider rows joined from the configurable
 * directory, settings namespaces, and credential states, with one editor
 * card at a time. Rows retain the account-first order supplied by the store
 * and expose only confirmed API-key state through accessible
 * solid configured or missing dots. A whole-section provider without a
 * configured key renders as its open setup card instead of a row, but only in
 * the first-run posture — no provider on the page can serve requests yet — and
 * only until the user closes that card. A card someone has reached into
 * outlives the posture: the credential that ends it does not replace the card
 * under their cursor. The add flow is one card behind one
 * button: a mode switch chooses between adopting a dormant directory provider
 * (the catalog select over the provider editor) and declaring a custom model
 * API (the create form). A panel mounts the first time its mode is shown and
 * stays mounted, hidden, while the card is open and its mode stays offered,
 * so switching modes discards neither draft and an unvisited mode costs
 * nothing; the switch holds still while either panel has a write or an
 * endpoint interrogation in flight, since a switch underneath one would
 * orphan the answer. Each card kind owns its own open state, so closing one
 * never discards a draft in another. Every
 * mutation writes through the wire, while a provider removal first requires
 * confirmation; the page re-renders from pushed invalidations or the
 * post-apply reload.
 */

import { Command, Component, Mount, UiSchema } from '@effect/ui'
import type { View } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, IconPlusOutlineRegular, Modal, SegmentedControl, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { LlmNativeAuth, SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls this package's SlotMap merge (the two Models child slots).
import type {} from './slot-contract.ts'
import { CustomProviderCard } from './CustomProviderCard.ts'
import { deriveKeyRef, protocolChoices, providerUsable, reasoningLevelChoices } from './store.ts'
import type { ModelsSettingsState, ModelsSettingsStore, ProviderRow } from './store.ts'
import type { ModelsOperations } from './operations.ts'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import { ProviderEditor } from './ProviderEditor.ts'
import type { en } from './locales.ts'
import styles from './ModelsSection.module.css'

/** Injected dependencies of {@link ModelsSection} (slot `inject`). */
export interface ModelsSectionInjected {
  /** The page store (loaded on mount, refreshed on pushed invalidations). */
  controller: ModelsSettingsStore
  sources: {
    /** Page snapshot bound by the UI renderer as a native read. */
    snapshot: ObservableSnapshot<ModelsSettingsState>
  }
  /** The Host operations the section and its cards invoke. */
  operations: ModelsOperations
  /** Settings schema and immutable path callbacks. */
  schema: SettingsSchemaOperations
  /** Section copy. */
  t: (key: keyof typeof en) => string
}

/**
 * The two ways the add card gains a provider: adopt a directory row the
 * adapter already knows, or declare a route it does not.
 */
type AddMode = 'catalog' | 'custom'

/** The child slots this section declares and dispatches (see ./slot-contract.ts). */
type ModelsChildSlots = 'settings.models.provider-card' | 'settings.models.footer'

/** Full component props for the Models section. */
export type ModelsSectionProps = ComposedProps<
  'settings.section', string, ModelsChildSlots, undefined, ModelsSectionInjected, never
>

/** Provider identity shared by row actions and confirmation copy. */
export interface ProviderIdentity {
  /** Stable provider route id. */
  provider: string
  /** Human-facing provider name. */
  displayName: string
}

/** One existing row or dormant directory entry addressed by an editor action. */
interface EditorTarget extends ProviderIdentity {
  settingsNs: string
  settingsPath: readonly string[]
  /** Writable credential identified under this page's conventional reference. */
  credentialRef?: string
  /** The adapter reports this route as one it does not ship (see {@link ProviderEditorProps.declared}). */
  declared?: boolean
  /** The route's catalog endpoint (see {@link ProviderEditorProps.defaultBaseURL}). */
  defaultBaseURL?: string
  /** Environment used to construct an endpoint (see {@link ProviderEditorProps.baseURLEnv}). */
  baseURLEnv?: readonly string[]
  /** The route's native authentication (see {@link ProviderEditorProps.nativeAuth}). */
  nativeAuth?: LlmNativeAuth
}

/** A dormant directory row the add card can adopt, with its registered namespace. */
interface AddableRow {
  row: ProviderRow
  namespace: SettingsNamespaceView
}

/** The catalog draft the add card shows: its editor target and the namespace that takes the write. */
interface CatalogDraft {
  target: EditorTarget
  namespace: SettingsNamespaceView
}

/**
 * Remove one user-added provider and its page-managed credential. Credential
 * removal comes first so a second-step failure leaves the provider row visible
 * and the whole operation safely retryable; both unsets are idempotent.
 * The settings removal names the profile rather than rebuilding its whole
 * namespace from a partial view.
 * @param operations - the page's Host operations.
 * @param controller - the page store to refresh.
 * @param target - the provider's settings address and optional managed credential.
 * @returns the failure message, or undefined once the write and reload landed.
 */
export async function removeProviderProfile(
  operations: ModelsOperations,
  controller: ModelsSettingsStore,
  target: { settingsNs: string; settingsPath: readonly string[]; credentialRef?: string },
): Promise<string | undefined> {
  if (target.credentialRef !== undefined) {
    const credential = await operations.removeCredential(target.credentialRef)
    if (credential !== undefined) return credential
  }
  const written = await operations.writeSettings(
    target.settingsNs,
    [{ op: 'unset', path: [...target.settingsPath] }],
    undefined,
  )
  if (written.kind !== 'written') return written.message
  await controller.load()
  return undefined
}

/**
 * Whether a whole-section provider still needs its first key: an unconfigured
 * credential opens the setup card instead of showing a row. This is the
 * first-run posture alone — a user who can already reach some provider gets an
 * ordinary row with the missing-key dot, since nothing here is blocking them.
 * @param row - the joined provider row.
 * @param anyUsable - whether any joined row can already serve requests.
 * @returns whether to render the setup card.
 */
export function needsSetup(row: ProviderRow, anyUsable: boolean): boolean {
  if (anyUsable) return false
  if (row.entry.settingsPath.length > 0) return false
  return row.credential?.configured !== true
}

/**
 * The provider-card seat's credential fact: the reference this page would use
 * for the row — the profile's `apiKeyEnv`, or the page's derived
 * `<ROUTE>_API_KEY` while the profile names none — confirmed configured. The
 * derived half is what keeps the seat consistent with the editor on the
 * add-provider draft, whose dormant row names no reference yet.
 */
function keyConfiguredOf(row: ProviderRow): boolean {
  return row.apiKeyEnv !== undefined
    ? row.credential?.configured === true
    : row.derivedCredential?.configured === true
}

function targetOf(row: ProviderRow): EditorTarget {
  const managedRef = deriveKeyRef(row.entry.provider)
  const credentialRef = row.apiKeyEnv === managedRef
    && row.credential?.configured === true
    && row.credential.writable
    ? managedRef
    : undefined
  return {
    provider: row.entry.provider,
    displayName: row.entry.displayName,
    settingsNs: row.entry.settingsNs,
    settingsPath: row.entry.settingsPath,
    ...credentialRef === undefined ? {} : { credentialRef },
    // Only declared routes may expose route-owned fields.
    ...row.entry.declared === true ? { declared: true } : {},
    ...row.entry.defaultBaseURL === undefined ? {} : { defaultBaseURL: row.entry.defaultBaseURL },
    ...row.entry.baseURLEnv === undefined ? {} : { baseURLEnv: row.entry.baseURLEnv },
    ...row.entry.nativeAuth === undefined ? {} : { nativeAuth: row.entry.nativeAuth },
  }
}

/** Stable visible and accessible identity for one provider target. */
export function providerTargetLabel(target: ProviderIdentity): string {
  return target.provider === target.displayName
    ? target.provider
    : `${target.displayName} (${target.provider})`
}

/** Replace the one provider placeholder in localized destructive-action copy. */
export function providerCopy(template: string, target: ProviderIdentity): string {
  return template.replace('{provider}', () => providerTargetLabel(target))
}

/** One Models section's local card and confirmation state. */
interface SectionState {
  readonly hasReadySnapshot: boolean
  readonly editing: EditorTarget | undefined
  readonly addOpen: boolean
  readonly addMode: AddMode
  readonly visited: readonly AddMode[]
  readonly catalogBusy: boolean
  readonly customBusy: boolean
  readonly deleteTarget: EditorTarget | undefined
  readonly deleting: boolean
  readonly deleteFailure: string | undefined
  readonly savedTarget: ProviderIdentity | undefined
  readonly dismissedSetup: readonly string[]
  readonly engagedSetup: readonly string[]
}

const Message = UiSchema.TaggedEnum({
  Status: { status: Schema.String },
  Edit: { target: Schema.optional(componentProps<EditorTarget>()) },
  /** The provider picked in the add card's catalog select; the card stays open. */
  CatalogTarget: { target: componentProps<EditorTarget>() },
  OpenAdd: { target: Schema.optional(componentProps<EditorTarget>()), mode: Schema.Literals(['catalog', 'custom']) },
  CloseAdd: {},
  AddMode: { mode: Schema.Literals(['catalog', 'custom']) },
  CatalogBusy: { busy: Schema.Boolean },
  CustomBusy: { busy: Schema.Boolean },
  RequestDelete: { target: componentProps<EditorTarget>() },
  CancelDelete: {},
  ConfirmDelete: {},
  Deleted: {},
  DeleteFailed: { message: Schema.String },
  EditorClosed: { changed: Schema.Boolean, target: componentProps<ProviderIdentity>() },
  SetupClosed: { changed: Schema.Boolean, target: componentProps<ProviderIdentity>() },
  CustomClosed: { changed: Schema.Boolean },
  Saved: { target: componentProps<ProviderIdentity>() },
  ClearSaved: {},
  DismissSetup: { provider: Schema.String },
  SetupEngaged: { provider: Schema.String },
})

const ModelsRead = atomRead('ModelsSection.state', (state: ModelsSettingsState) => state)

const RunAnnounce = Command.make('ModelsSection.announce', {
  args: {
    load: componentProps<() => Promise<void>>(),
    target: componentProps<ProviderIdentity>(),
  },
}, ({ load, target }) => Effect.match(Effect.tryPromise(load), {
  onFailure: (): typeof Message.Type => Message.ClearSaved(),
  onSuccess: () => Message.Saved({ target }),
}))

const RunDelete = Command.make('ModelsSection.delete', {
  args: { remove: componentProps<() => Promise<string | undefined>>() },
}, ({ remove }) => Effect.match(Effect.tryPromise(remove), {
  onFailure: (error): typeof Message.Type => Message.DeleteFailed({ message: String(error) }),
  onSuccess: failure => failure === undefined ? Message.Deleted() : Message.DeleteFailed({ message: failure }),
}))

const WatchStatus = Mount.makeStream('ModelsSection.status', {
  args: { status: Schema.String },
}, (_node, initial, changes) => Stream.concat(
  Stream.succeed(initial.status),
  changes.pipe(Stream.map(next => next.status)),
))

const WatchLoad = Mount.make('ModelsSection.load', {
  args: {
    status: Schema.String,
    load: componentProps<() => void>(),
  },
}, (_node, initial, changes) => Effect.gen(function*() {
  let current = initial
  const sync = (): void => {
    if (current.status === 'idle') current.load()
  }
  yield* Effect.sync(sync)
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; sync() }))
  return Component.noop
}))

/** The provider-removal confirmation, split out so the section view stays shallow. */
function deleteDialog<Msg>(
  h: Html.H<Msg>,
  props: {
    readonly open: boolean
    readonly title: string
    readonly description: string
    readonly closeLabel: string
    readonly cancelLabel: string
    readonly confirmLabel: string
    readonly deleting: boolean
    readonly failure: string | undefined
    readonly requestClose: () => Msg | undefined
    readonly confirm: () => Msg | undefined
  },
): View.Content<Msg> {
  return Modal(h, {
    props: {
      open: props.open,
      title: props.title,
      closeLabel: props.closeLabel,
      description: props.description,
      className: styles['deleteDialog'] as string,
    },
    onEmit: { RequestedClose: () => props.requestClose() },
    slots: {
      body: props.failure === undefined ? null : h.p.class(styles['error']).children(props.failure),
      footer: [
        Button(h, { variant: 'outline' }).attr('data-modal-autofocus', '')
          .prop('disabled', props.deleting)
          .on('click', () => props.requestClose())
          .children(props.cancelLabel),
        Button(h, { variant: 'outline', className: styles['deleteConfirm'] as string })
          .prop('disabled', props.deleting)
          .on('click', () => props.confirm())
          .children(props.confirmLabel),
      ],
    },
  })
}

/** Render the Models section content column. */
export const ModelsSection = Html.component({
  name: 'ModelsSection',
  props: componentProps<ModelsSectionProps>(),
  model: componentProps<SectionState>(),
  message: Message,
  reads: { state: { owner: ModelsRead, select: (_model, props) => props.sources.snapshot } },
}).make({
  init: (): SectionState => ({
    hasReadySnapshot: false,
    editing: undefined,
    addOpen: false,
    addMode: 'catalog',
    visited: [],
    catalogBusy: false,
    customBusy: false,
    deleteTarget: undefined,
    deleting: false,
    deleteFailure: undefined,
    savedTarget: undefined,
    dismissedSetup: [],
    engagedSetup: [],
  }),
  update: ($, message) => {
    const state = $.model
    const props = $.props
    switch (message._tag) {
      case 'Status': {
        if (message.status === 'ready' && !state.hasReadySnapshot) return { ...state, hasReadySnapshot: true }
        if (message.status === 'error' && state.hasReadySnapshot) return { ...state, hasReadySnapshot: false }
        return state
      }
      case 'Edit':
        return {
          ...state,
          savedTarget: undefined,
          addOpen: false,
          editing: message.target,
        }
      case 'CatalogTarget':
        return { ...state, savedTarget: undefined, editing: message.target }
      case 'OpenAdd':
        return {
          ...state,
          savedTarget: undefined,
          editing: message.target,
          addOpen: true,
          addMode: message.mode,
          visited: state.visited.includes(message.mode) ? state.visited : [...state.visited, message.mode],
        }
      case 'CloseAdd':
        return { ...state, editing: undefined, addOpen: false, catalogBusy: false, customBusy: false }
      case 'AddMode':
        return {
          ...state,
          addMode: message.mode,
          visited: state.visited.includes(message.mode) ? state.visited : [...state.visited, message.mode],
        }
      case 'CatalogBusy':
        return { ...state, catalogBusy: message.busy }
      case 'CustomBusy':
        return { ...state, customBusy: message.busy }
      case 'RequestDelete':
        return { ...state, savedTarget: undefined, deleteFailure: undefined, deleteTarget: message.target }
      case 'CancelDelete':
        if (state.deleting) return state
        return { ...state, deleteTarget: undefined, deleteFailure: undefined }
      case 'ConfirmDelete': {
        const target = state.deleteTarget
        /* v8 ignore next -- the action only renders with a target and is disabled while a deletion is pending */
        if (target === undefined || state.deleting) return state
        return $.set({ ...state, deleting: true, deleteFailure: undefined }).run(RunDelete.make({
          remove: () => removeProviderProfile(props.operations, props.controller, target),
        }))
      }
      case 'Deleted':
        return { ...state, deleting: false, deleteTarget: undefined }
      case 'DeleteFailed':
        return { ...state, deleting: false, deleteFailure: message.message }
      case 'EditorClosed': {
        const next: SectionState = { ...state, editing: undefined, addOpen: false, catalogBusy: false, customBusy: false }
        return message.changed
          ? $.set(next).run(RunAnnounce.make({ load: () => props.controller.load(), target: message.target }))
          : next
      }
      case 'SetupClosed': {
        const next: SectionState = {
          ...state,
          dismissedSetup: state.dismissedSetup.includes(message.target.provider)
            ? state.dismissedSetup
            : [...state.dismissedSetup, message.target.provider],
        }
        return message.changed
          ? $.set(next).run(RunAnnounce.make({ load: () => props.controller.load(), target: message.target }))
          : next
      }
      case 'CustomClosed':
        if (message.changed) void props.controller.load()
        return { ...state, editing: undefined, addOpen: false, catalogBusy: false, customBusy: false }
      case 'Saved':
        return { ...state, savedTarget: message.target }
      case 'ClearSaved':
        return { ...state, savedTarget: undefined }
      case 'DismissSetup':
        return {
          ...state,
          dismissedSetup: state.dismissedSetup.includes(message.provider)
            ? state.dismissedSetup
            : [...state.dismissedSetup, message.provider],
        }
      case 'SetupEngaged':
        return state.engagedSetup.includes(message.provider)
          ? state
          : { ...state, engagedSetup: [...state.engagedSetup, message.provider] }
    }
  },
  view: (h, model) => {
    const { controller, operations, schema, t, renderSlot } = h.props
    const state = h.reads.state
    const statusWatcher = h.span.attr('hidden', '').onMount(WatchStatus({ status: state.status }).pipe(
      Mount.map(status => Message.Status({ status })),
    ))
    const loadWatcher = h.span.attr('hidden', '').onMount(WatchLoad({
      status: state.status,
      load: () => { void controller.load() },
    }))
    if (state.status === 'error') {
      /* v8 ignore next -- an error status always carries text; the fallback satisfies the nullable type */
      const errorText = state.error ?? ''
      return h.div.class(styles['section']).children(
        statusWatcher,
        loadWatcher,
        h.p.class(styles['error']).children(`${t('loadFailed')}: ${errorText}`),
        h.button.attr('type', 'button').class(styles['secondaryButton'])
          .on('click', () => { void controller.load() })
          .children(t('retry')),
      )
    }
    if (!model.hasReadySnapshot && state.status !== 'ready') {
      return h.div.class(styles['section']).children(
        statusWatcher,
        loadWatcher,
        h.h2.class(styles['title']).children(t('title')),
        h.p.class(styles['intro']).children(t('intro')),
      )
    }
    // The saved provider as the directory currently names it. The route id is
    // what the apply cannot change, so it is what the notice is keyed by; a row
    // the same apply removed keeps the captured identity, since nothing newer
    // exists to name it with.
    const savedRow = model.savedTarget === undefined
      ? undefined
      : state.rows.find(row => row.entry.provider === model.savedTarget?.provider)
    const savedIdentity = savedRow === undefined
      ? model.savedTarget
      : { provider: savedRow.entry.provider, displayName: savedRow.entry.displayName }
    // One fact decides both first-run postures on this page and the onboarding
    // step: whether the user already has a provider to talk to.
    const anyUsable = state.rows.some(providerUsable)
    const configured = state.rows.filter(row => row.configured)
    const configurable = state.rows.filter(row => state.namespaces.has(row.entry.settingsNs))
    const addable: AddableRow[] = state.rows.flatMap((row) => {
      const namespace = state.namespaces.get(row.entry.settingsNs)
      return namespace === undefined || row.configured ? [] : [{ row, namespace }]
    })
    // Hand-declared routes live in the pi-ai namespace, which is also the only
    // one whose schema names the protocols one may speak; without it mounted
    // there is nothing to declare and the mode is not offered.
    const piAi = state.namespaces.get('llm-pi-ai')
    const protocols = protocolChoices(piAi, schema)
    const reasoningLevels = reasoningLevelChoices(piAi, schema)
    // Each mode is offered while its namespace is mounted and enabled while it
    // has something to offer; the card shows the chosen mode where both are
    // offered, else the only one there is.
    const catalogOffered = configurable.length > 0
    const catalogEnabled = addable.length > 0
    const customOffered = piAi !== undefined
    const customEnabled = protocols.length > 0
    const bothOffered = catalogOffered && customOffered
    const mode: AddMode = bothOffered ? model.addMode : customOffered ? 'custom' : 'catalog'
    const mounted = (candidate: AddMode): boolean => mode === candidate || model.visited.includes(candidate)
    const switchLocked = model.catalogBusy || model.customBusy
    // The catalog draft: the row the user chose, kept through a refresh that
    // adopts or withdraws it elsewhere so a typed key is never discarded, for
    // as long as its namespace can still take the write; else the first row
    // still addable.
    const draft = ((): CatalogDraft | undefined => {
      if (!model.addOpen || !catalogOffered) return undefined
      const kept = model.editing === undefined ? undefined : state.namespaces.get(model.editing.settingsNs)
      if (model.editing !== undefined && kept !== undefined) return { target: model.editing, namespace: kept }
      const first = addable[0]
      return first === undefined ? undefined : { target: targetOf(first.row), namespace: first.namespace }
    })()
    // The draft's directory row, for the card extension seat.
    const addRow = draft === undefined
      ? undefined
      : state.rows.find(row => row.entry.provider === draft.target.provider)
    const seat = (ownerRow: ProviderRow) => renderSlot(
      h,
      'settings.models.provider-card',
      { provider: ownerRow.entry, configured: ownerRow.configured, keyConfigured: keyConfiguredOf(ownerRow) },
      { entryKey: ownerRow.entry.settingsNs },
    )
    const providerEditor = (
      target: EditorTarget,
      row: ProviderRow,
      namespace: SettingsNamespaceView,
      closed: (changed: boolean) => typeof Message.Type,
      options: {
        busy?: ((busy: boolean) => typeof Message.Type) | undefined
        engaged?: (() => typeof Message.Type) | undefined
        hideTitle?: boolean | undefined
        /** Identity of this card among the section's children, where its seat is not the row's own. */
        seatKey?: string | undefined
      } = {},
    ) => ProviderEditor(h, {
      key: options.seatKey ?? target.settingsNs,
      onEmit: {
        Closed: ({ changed }) => closed(changed),
        Busy: ({ busy: value }) => options.busy?.(value),
        Engaged: () => options.engaged?.(),
      },
      props: {
        provider: target.provider,
        displayName: target.displayName,
        ...options.hideTitle === true ? { hideTitle: true } : {},
        settingsPath: target.settingsPath,
        ...target.declared === true ? { declared: true } : {},
        ...target.defaultBaseURL === undefined ? {} : { defaultBaseURL: target.defaultBaseURL },
        ...target.baseURLEnv === undefined ? {} : { baseURLEnv: target.baseURLEnv },
        ...target.nativeAuth === undefined ? {} : { nativeAuth: target.nativeAuth },
        ...row.credential === undefined ? {} : { credential: row.credential },
        ...row.credentialChecks === undefined ? {} : { credentialChecks: row.credentialChecks },
        namespace,
        schema,
        operations,
        t,
        readOnly: !state.writable,
      },
    })
    const addId = h.id('models-add')
    return h.div.class(styles['section']).children(
      statusWatcher,
      loadWatcher,
      h.div.class(styles['sectionHeader']).children(
        h.h2.class(styles['title']).children(t('title')),
        h.p.class(styles['intro']).children(t('intro')),
      ),
      !state.writable && state.status === 'ready' ? h.p.class(styles['notice']).children(t('readOnly')) : null,
      savedIdentity === undefined
        ? null
        : h.p.class(styles['savedNotice']).attr('role', 'status').attr('aria-live', 'polite')
          .children(providerCopy(t('savedProvider'), savedIdentity)),
      h.ul.class(styles['rows']).children(configured.map((row) => {
        const target = targetOf(row)
        const namespace = state.namespaces.get(target.settingsNs)
        /* v8 ignore next -- the join marks a row configured only when its namespace resolved */
        if (namespace === undefined) return null
        const error = row.entry.error === undefined
          ? null
          : h.p.attr('role', 'alert').class(styles['error']).children(row.entry.error)
        const setupPosture = needsSetup(row, anyUsable)
        if ((setupPosture || model.engagedSetup.includes(row.entry.provider))
          && !model.dismissedSetup.includes(row.entry.provider)) {
          // First-run posture: the provider exists but has no key — the setup
          // card IS its presence on the page, until the user closes it. A card
          // someone has reached into also stays after a credential lands and
          // ends that posture, because nothing has saved its edits yet.
          return h.li.key(row.entry.provider).class(styles['setupCard']).children(
            error,
            providerEditor(target, row, namespace, changed => Message.SetupClosed({ changed, target }), {
              engaged: () => Message.SetupEngaged({ provider: row.entry.provider }),
              seatKey: `setup:${target.settingsNs}:${target.settingsPath.join('/')}`,
            }),
            seat(row),
          )
        }
        const open = !model.addOpen && model.editing?.provider === row.entry.provider
        const credentialConfigured = row.credential?.configured === true
        const credentialMissing = !credentialConfigured
          && row.apiKeyEnv !== undefined
          && row.credential?.configured === false
        return h.li.key(row.entry.provider).class(styles['rowCard']).children(
          h.div.class(styles['rowHead']).children(
            h.span.class(styles['rowIdentity']).children(
              h.span.class(styles['rowName']).children(row.entry.displayName),
              // Only the adapter can tell a hand-declared route from a shipped
              // one it also has a stored profile for, so the tag follows its
              // answer and stays off when it gives none.
              row.entry.declared === true
                ? h.span.class(styles['rowTag']).children(t('customTag'))
                : null,
              credentialConfigured
                ? h.span.class(styles['credentialDot'], styles['credentialDotConfigured'])
                  .attr('role', 'img').attr('aria-label', t('credentialConfigured'))
                  .attr('title', t('credentialConfigured'))
                : credentialMissing
                  ? h.span.class(styles['credentialDot'], styles['credentialDotMissing'])
                    .attr('role', 'img').attr('aria-label', t('credentialMissing'))
                    .attr('title', t('credentialMissing'))
                  : null,
            ),
            h.span.class(styles['rowActions']).children(
              h.button.attr('type', 'button').class(styles['secondaryButton'])
                .attr('aria-label', providerCopy(t('editProvider'), target))
                .prop('disabled', !open && state.status !== 'ready')
                .on('click', () => {
                  if (!open && controller.store.getSnapshot().status !== 'ready') return
                  // One card at a time: the add card closes with whatever it
                  // held, since closing either card would otherwise discard the
                  // other's draft.
                  return Message.Edit({ target: open ? undefined : target })
                })
                .children(t('edit')),
              row.removable
                ? h.button.attr('type', 'button').class(styles['dangerButton'])
                  .attr('aria-label', providerCopy(t('removeProvider'), target))
                  .prop('disabled', !state.writable || state.status !== 'ready')
                  .on('click', () => {
                    if (controller.store.getSnapshot().status !== 'ready') return
                    return Message.RequestDelete({ target })
                  })
                  .children(t('remove'))
                : null,
            ),
          ),
          error,
          seat(row),
          open
            ? providerEditor(target, row, namespace, changed => Message.EditorClosed({ changed, target }))
            : null,
        )
      })),
      h.div.class(styles['addBlock']).children(
        model.addOpen
          ? h.div.class(styles['addCard']).children(
            h.div.class(styles['addModes']).children(
              bothOffered
                ? SegmentedControl(h, {
                  props: {
                    id: addId,
                    label: t('addMode'),
                    value: mode,
                    disabled: switchLocked,
                    options: [
                      {
                        value: 'catalog',
                        label: t('addCatalog'),
                        disabled: !catalogEnabled,
                        ...catalogEnabled ? {} : { title: t('addCatalogExhausted') },
                      },
                      {
                        value: 'custom',
                        label: t('addCustom'),
                        disabled: !customEnabled,
                        ...customEnabled ? {} : { title: t('addCustomUnavailable') },
                      },
                    ],
                  },
                  onEmit: { Selected: ({ value }) => Message.AddMode({ mode: value as AddMode }) },
                })
                : h.div.class(styles['editorHeader']).children(
                  // One mode alone has no switch to name it, so the card
                  // carries the mode as its title instead.
                  h.span.class(styles['editorTitle']).children(t(mode === 'catalog' ? 'addCatalog' : 'addCustom')),
                ),
              h.p.class(styles['advancedHint']).children(t(mode === 'catalog' ? 'addCatalogHint' : 'addCustomHint')),
            ),
            mounted('catalog') && draft !== undefined
              ? h.div.attr('id', `${addId}-catalog-panel`)
                .attr('role', bothOffered ? 'tabpanel' : undefined)
                .attr('aria-labelledby', bothOffered ? `${addId}-catalog` : undefined)
                .attr('hidden', mode !== 'catalog' ? '' : undefined)
                .class(styles['addPanel']).children(
                  h.div.class(styles['field']).children(
                    h.span.class(styles['fieldLabel']).children(t('provider')),
                    h.select.class(styles['input'], styles['selectInput'])
                      .value(draft.target.provider)
                      .attr('aria-label', t('provider'))
                      .prop('disabled', model.catalogBusy)
                      .on('change', ({ value }) => {
                        const picked = addable.find(candidate => candidate.row.entry.provider === value)
                        /* v8 ignore next -- the select only lists addable rows */
                        if (picked === undefined) return
                        return Message.CatalogTarget({ target: targetOf(picked.row) })
                      })
                      .children(addable.map(({ row }) =>
                        h.option.key(row.entry.provider).attr('value', row.entry.provider).children(row.entry.displayName))),
                  ),
                  providerEditor(
                    draft.target,
                    addRow ?? {
                      entry: {
                        provider: draft.target.provider,
                        displayName: draft.target.displayName,
                        settingsNs: draft.target.settingsNs,
                        settingsPath: draft.target.settingsPath,
                        active: false,
                      },
                      configured: false,
                      removable: false,
                      apiKeyEnv: undefined,
                      credential: undefined,
                    },
                    draft.namespace,
                    changed => Message.EditorClosed({ changed, target: draft.target }),
                    { busy: busy => Message.CatalogBusy({ busy }), hideTitle: true, seatKey: 'add-draft' },
                  ),
                  addRow === undefined ? null : seat(addRow),
                )
              : null,
            mounted('custom') && piAi !== undefined
              ? h.div.attr('id', `${addId}-custom-panel`)
                .attr('role', bothOffered ? 'tabpanel' : undefined)
                .attr('aria-labelledby', bothOffered ? `${addId}-custom` : undefined)
                .attr('hidden', mode !== 'custom' ? '' : undefined)
                .class(styles['addPanel']).children(
                  CustomProviderCard(h, {
                    onEmit: {
                      Closed: ({ changed }) => Message.CustomClosed({ changed }),
                      Busy: ({ busy }) => Message.CustomBusy({ busy }),
                    },
                    props: {
                      taken: state.rows.map(row => row.entry.provider),
                      protocols,
                      reasoningLevels,
                      revision: piAi.revision,
                      operations,
                      t,
                      readOnly: !state.writable,
                    },
                  }),
                )
              : null,
          )
          : catalogOffered || customOffered
            ? (
              // One entry for both ways to gain a provider; the card behind it
              // splits them. Full width, so it lines up with the rows above.
              h.div.class(styles['addActions']).children(
                h.button.attr('type', 'button').class(styles['addButton'])
                  .prop('disabled', !state.writable || state.status !== 'ready' || (!catalogEnabled && !customEnabled))
                  .on('click', () => {
                    if (controller.store.getSnapshot().status !== 'ready') return
                    const first = addable[0]
                    const initial: AddMode = catalogEnabled ? 'catalog' : 'custom'
                    return Message.OpenAdd({ target: first === undefined ? undefined : targetOf(first.row), mode: initial })
                  })
                  .children(
                    IconPlusOutlineRegular(h, { props: { size: 14 } }),
                    t('add'),
                  ),
              )
            )
            : null,
      ),
      renderSlot(h, 'settings.models.footer', {}),
      deleteDialog(h, {
        open: model.deleteTarget !== undefined,
        title: model.deleteTarget === undefined ? '' : providerCopy(t('deleteTitle'), model.deleteTarget),
        description: model.deleteTarget === undefined
          ? ''
          : providerCopy(
            model.deleteTarget.credentialRef === undefined
              ? t('deleteDescription')
              : t('deleteDescriptionWithCredential'),
            model.deleteTarget,
          ),
        closeLabel: t('close'),
        cancelLabel: t('cancel'),
        confirmLabel: model.deleteTarget === undefined
          ? ''
          : providerCopy(model.deleting ? t('deleting') : t('deleteConfirm'), model.deleteTarget),
        deleting: model.deleting,
        failure: model.deleteFailure,
        requestClose: () => Message.CancelDelete(),
        confirm: () => Message.ConfirmDelete(),
      }),
    )
  },
})
