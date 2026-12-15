/**
 * The model list of one pi-ai provider profile, plus the action that asks the
 * provider what it serves.
 *
 * The list is the profile's `models` array as the card holds it: an empty list
 * means "serve this route's built-in catalog", and any entry replaces that
 * catalog, so a row is only ever added deliberately. Fetching asks the endpoint
 * **the form currently shows** — including a key typed but not yet saved — so
 * adding a provider is one pass instead of save-then-return; the reply is
 * candidates the user picks from, never configuration written behind them. The
 * picker opens with the configured models checked, so confirming it adds the
 * newly checked candidates and removes the unchecked configured ones in the
 * draft; configured rows the reply does not list are kept, and a confirmation
 * that would empty the list is refused.
 *
 * A provider that cannot be interrogated (an unreachable endpoint, a protocol
 * with no readable listing) is not a dead end: the failure is shown next to the
 * rows the user can still fill in by hand.
 */

import { Command, Mount, UiSchema } from '@effect/ui'
import { Effect, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import type { LlmDiscoveredModel } from '@deepseek-ai/dsh-api-remotes/client'
import {
  AnimatedRows, Button, Modal, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import { formatCapacity, parseCapacity } from './DeepSeekModelsEditor.ts'
import type { ModelsOperations } from './operations.ts'
import type { DeepSeekModelDraft } from './DeepSeekModelsEditor.ts'
import type { en } from './locales.ts'
import { AddModelButton, ModelRow } from './ModelRow.ts'
import {
  editingText, ensureModelRows, forgetRow, initialModelRows, moveRows, numberOf, updateRow,
} from './model-rows.ts'
import type { CapacityField, ModelRowsState } from './model-rows.ts'
import styles from './ModelsSection.module.css'

/**
 * One configured model row. Fields this card does not edit must survive an
 * edit rather than being dropped by a rebuild.
 */
export type ModelDraft = DeepSeekModelDraft

/** A row's text field, or the empty string when unset or not a string. */
function textOf(model: ModelDraft, key: string): string {
  const value = model[key]
  return typeof value === 'string' ? value : ''
}

/** What an interrogation needs, taken from the live form. */
export interface ProbeTarget {
  /** Settings namespace whose adapter family answers. */
  settingsNs: string
  /**
   * Route being edited, when the card edits one. An adapter that already
   * describes it answers from its own registry, so such a card can ask without
   * an endpoint at all.
   */
  provider?: string
  /** Endpoint as the form currently shows it. */
  baseURL?: string
  /** Wire protocol the form names, when it names one. */
  api?: string
  /** Key typed into the form and not yet stored, when there is one. */
  apiKey?: string
}

/** Props of {@link ModelListEditor}. */
export interface ModelListEditorProps {
  /** The rows as currently drafted. */
  models: readonly ModelDraft[]
  /** Installed provider whose catalog supplies defaults without endpoint I/O. */
  catalogProvider?: string | undefined
  /**
   * Reasoning levels the rows may declare in `reasoningEfforts`, in
   * escalation order; absent or empty shows no reasoning control.
   */
  reasoningLevels?: readonly string[] | undefined
  /** Whether the route's protocol accepts only {@link reasoningLevels}, each sent under its own name. */
  reasoningLevelsOnly?: boolean | undefined
  /** Route input types for models absent from the installed catalog. */
  defaultInput?: readonly string[] | undefined
  /** Whether the user layer currently owns the whole array; absent on a create. */
  overridden?: boolean
  /** Endpoint facts for the fetch action. */
  probe: ProbeTarget
  /**
   * Copy key naming why the fetch action is unavailable, or `undefined` when
   * it is. The card owns this because the key it would send is judged there:
   * asking with a key the form has already refused spends a round trip to be
   * told what the field already says.
   */
  probeBlocked?: keyof typeof en | undefined
  /** The Host operations whose interrogation answers the fetch action. */
  operations: ModelsOperations
  /** Section copy. */
  t: (key: keyof typeof en) => string
  /** Disable every control (read-only deployment or a pending write). */
  disabled: boolean
}

/**
 * What an empty capacity field is worth, shown as its placeholder so a row left
 * blank does not read as a model with no capacity at all.
 *
 * These hints match llm-pi-ai's built-in `defaultContextWindow` and
 * `defaultMaxTokens` in decimal K/M notation. Provider overrides are not
 * available to this component and are not reflected in the hints.
 */
const CAPACITY_HINT: Readonly<Record<CapacityField, string>> = {
  contextWindow: '1M',
  maxTokens: '128K',
}

/**
 * Spell a stored count for a field that may be unset. The spelling itself is
 * {@link formatCapacity}, shared with the DeepSeek catalog editor so both
 * surfaces read and write one K/M vocabulary.
 * @param value - stored capacity, or `undefined` for an unset field.
 * @returns the field text, empty when unset.
 */
function capacitySpelling(value: number | undefined): string {
  return value === undefined ? '' : formatCapacity(value)
}

/** Adopt a candidate, preserving disclosed capacities and input types. */
function adopt(candidate: LlmDiscoveredModel): ModelDraft {
  return {
    id: candidate.id,
    ...candidate.name === undefined ? {} : { name: candidate.name },
    ...candidate.contextWindow === undefined ? {} : { contextWindow: candidate.contextWindow },
    ...candidate.maxTokens === undefined ? {} : { maxTokens: candidate.maxTokens },
    ...candidate.inputModalities === undefined ? {} : { input: [...candidate.inputModalities] },
  }
}

/** One editor's local mirror of rows, catalog answer, and picker state. */
interface ModelListState {
  readonly rows: ModelRowsState
  readonly busy: boolean
  readonly failure: string | undefined
  readonly catalog: { readonly provider: string; readonly models: readonly LlmDiscoveredModel[] } | undefined
  readonly candidates: readonly LlmDiscoveredModel[] | undefined
  readonly flipped: ReadonlySet<string>
  readonly candidateQuery: string
}

const Events = UiSchema.TaggedEnum({
  Changed: { models: componentProps<readonly DeepSeekModelDraft[]>() },
  Reset: {},
  Busy: { busy: Schema.Boolean },
})

const Message = UiSchema.TaggedEnum({
  Toggle: { index: Schema.Number },
  Field: { index: Schema.Number, field: Schema.Literals(['id', 'name']), value: Schema.optional(Schema.String) },
  Capacity: { index: Schema.Number, field: Schema.Literals(['contextWindow', 'maxTokens']), text: Schema.String },
  SettleCapacity: { index: Schema.Number, field: Schema.Literals(['contextWindow', 'maxTokens']) },
  Replace: { index: Schema.Number, model: componentProps<DeepSeekModelDraft>() },
  Remove: { index: Schema.Number },
  Add: {},
  Reset: {},
  DragStart: { index: Schema.Number },
  DragEnd: {},
  Over: { index: Schema.Number, half: Schema.Literals(['before', 'after']) },
  Leave: {},
  Drop: { index: Schema.Number, half: Schema.Literals(['before', 'after']) },
  Move: { index: Schema.Number, offset: Schema.Union([Schema.Literal(-1), Schema.Literal(1)]) },
  Fetch: {},
  CatalogLoaded: {
    provider: Schema.String,
    models: componentProps<readonly LlmDiscoveredModel[]>(),
    failure: Schema.optional(Schema.String),
  },
  Fetched: {
    models: Schema.optional(componentProps<readonly LlmDiscoveredModel[]>()),
    failure: Schema.optional(Schema.String),
  },
  ClosePicker: {},
  ToggleCandidate: { id: Schema.String },
  ToggleVisible: { ids: componentProps<readonly string[]>() },
  SearchCandidates: { value: Schema.String },
  Adopt: {},
})

const RunFetch = Command.make('ModelListEditor.fetch', {
  args: Schema.Struct({
    settingsNs: Schema.String,
    request: componentProps<
      Omit<ProbeTarget, 'settingsNs'>
    >(),
    discover: componentProps<ModelsOperations['discoverModels']>(),
  }),
}, ({ settingsNs, request, discover }) => Effect.match(
  Effect.tryPromise(() => discover(settingsNs, {
    ...request.provider === undefined ? {} : { provider: request.provider },
    ...request.baseURL === undefined || request.baseURL.length === 0 ? {} : { baseURL: request.baseURL },
    ...request.api === undefined ? {} : { api: request.api },
    ...request.apiKey === undefined ? {} : { apiKey: request.apiKey },
  })),
  {
    onFailure: (error): typeof Message.Type => Message.Fetched({ failure: String(error) }),
    onSuccess: answer => answer.kind === 'refused'
      ? Message.Fetched({ failure: answer.message })
      : Message.Fetched({ models: answer.models }),
  },
))

const FetchCatalog = Mount.makeStream('ModelListEditor.catalog', {
  args: Schema.Struct({
    provider: Schema.optional(Schema.String),
    settingsNs: Schema.String,
    discover: componentProps<ModelsOperations['discoverModels']>(),
  }),
}, (_node, initial, changes) => {
  let last = initial.provider
  const run = (provider: string) => Effect.match(
    Effect.tryPromise(() => initial.discover(initial.settingsNs, { provider })),
    {
      onFailure: (error): typeof Message.Type => Message.CatalogLoaded({ provider, models: [], failure: String(error) }),
      onSuccess: answer => answer.kind === 'refused'
        ? Message.CatalogLoaded({ provider, models: [], failure: answer.message })
        : Message.CatalogLoaded({ provider, models: answer.models }),
    },
  )
  const later = changes.pipe(
    Stream.map((next) => {
      if (next.provider === undefined || next.provider === last) return undefined
      last = next.provider
      return next.provider
    }),
    Stream.filter((provider): provider is string => provider !== undefined),
    Stream.mapEffect(provider => run(provider)),
  )
  return initial.provider === undefined
    ? later
    : Stream.concat(Stream.fromEffect(run(initial.provider)), later)
})

/** Candidate ids the configured list already owns. */
function configuredIdsOf(models: readonly ModelDraft[]): ReadonlySet<string> {
  return new Set(models.map(model => textOf(model, 'id')).filter(id => id.length > 0))
}

/** Whether a candidate starts checked: every candidate does when the list names none. */
function pickedByDefault(configuredIds: ReadonlySet<string>, id: string): boolean {
  return configuredIds.size === 0 || configuredIds.has(id)
}

/** The picker's checked state for one candidate. */
function isPicked(configuredIds: ReadonlySet<string>, flipped: ReadonlySet<string>, id: string): boolean {
  return pickedByDefault(configuredIds, id) !== flipped.has(id)
}

/** One model-list editor's native component. */
export const ModelListEditor = Html.component({
  name: 'ModelListEditor',
  props: componentProps<ModelListEditorProps>(),
  model: componentProps<ModelListState>(),
  message: Message,
  events: Events,
}).make({
  init: ($): ModelListState => ({
    rows: initialModelRows($.props.models.length),
    busy: false,
    failure: undefined,
    catalog: undefined,
    candidates: undefined,
    flipped: new Set(),
    candidateQuery: '',
  }),
  update: ($, message) => {
    const props = $.props
    const state = $.model
    const rows = ensureModelRows(state.rows, props.models.length)
    const models = props.models
    const emitChanged = (nextModels: ModelDraft[]) => $.emit(Events.Changed({ models: nextModels }))
    const commit = (nextState: ModelListState, nextModels: ModelDraft[]) =>
      $.set(nextState).emit(Events.Changed({ models: nextModels }))
    const move = (from: number, to: number) => {
      if (props.disabled || from === to || from < 0 || to < 0 || to >= models.length) return state
      const order = [...models]
      const moved = order.splice(from, 1)
      order.splice(to, 0, ...moved)
      return commit({ ...state, rows: moveRows(rows, from, to) }, order)
    }
    switch (message._tag) {
      case 'Toggle':
        return { ...state, rows: updateRow(rows, message.index, row => ({ ...row, expanded: !row.expanded })) }
      case 'Field': {
        const row = models[message.index]
        if (row === undefined) return state
        const next = { ...row }
        if (message.value === undefined) Reflect.deleteProperty(next, message.field)
        else next[message.field] = message.value
        return emitChanged(models.map((model, at) => at === message.index ? next : model))
      }
      case 'Capacity': {
        const row = models[message.index]
        if (row === undefined) return state
        return commit(
          {
            ...state,
            rows: updateRow(rows, message.index, current => ({
              ...current,
              editing: new Map(current.editing).set(message.field, message.text),
            })),
          },
          models.map((model, at) => {
            if (at !== message.index) return model
            const next = { ...model }
            const parsed = parseCapacity(message.text)
            if (parsed === undefined) Reflect.deleteProperty(next, message.field)
            else next[message.field] = parsed
            return next
          }),
        )
      }
      case 'SettleCapacity': {
        const typed = editingText(rows, message.index, message.field)
        if (typed === undefined) return state
        const parsed = parseCapacity(typed)
        if (parsed !== undefined && Number.isNaN(parsed)) return state
        return {
          ...state,
          rows: updateRow(rows, message.index, (row) => {
            const editing = new Map(row.editing)
            editing.delete(message.field)
            return { ...row, editing }
          }),
        }
      }
      case 'Replace': {
        if (models[message.index] === undefined) return state
        return emitChanged(models.map((model, at) => at === message.index ? message.model : model))
      }
      case 'Remove': {
        if (models[message.index] === undefined) return state
        return commit({ ...state, rows: forgetRow(rows, message.index) }, models.filter((_model, at) => at !== message.index))
      }
      case 'Add':
        return commit({ ...state, rows: ensureModelRows(rows, models.length + 1) }, [...models, { id: '' }])
      case 'Reset':
        return $.set({ ...state, rows: initialModelRows(models.length) }).emit(Events.Reset())
      case 'DragStart': {
        const key = rows.rows[message.index]?.key
        return { ...state, rows: { ...rows, dragged: key } }
      }
      case 'DragEnd':
        return { ...state, rows: { ...rows, dragged: undefined, target: undefined } }
      case 'Over': {
        const key = rows.rows[message.index]?.key
        if (key === undefined) return state
        const current = rows.target
        if (current?.key === key && current.half === message.half) return state
        return { ...state, rows: { ...rows, target: { key, half: message.half } } }
      }
      case 'Leave':
        return rows.target === undefined ? state : { ...state, rows: { ...rows, target: undefined } }
      case 'Drop': {
        const from = rows.rows.findIndex(row => row.key === rows.dragged)
        const targetRow = rows.rows[message.index]
        if (from < 0 || targetRow === undefined) return { ...state, rows: { ...rows, dragged: undefined, target: undefined } }
        const insertion = message.index + (message.half === 'after' ? 1 : 0)
        return move(from, insertion > from ? insertion - 1 : insertion)
      }
      case 'Move':
        return move(message.index, message.index + message.offset)
      case 'Fetch':
        if (state.busy || props.disabled || props.probeBlocked !== undefined) return state
        return $.set({ ...state, busy: true, failure: undefined })
          .emit(Events.Busy({ busy: true }))
          .run(RunFetch.make({
            settingsNs: props.probe.settingsNs,
            request: {
              ...props.probe.provider === undefined ? {} : { provider: props.probe.provider },
              ...props.probe.baseURL === undefined ? {} : { baseURL: props.probe.baseURL },
              ...props.probe.api === undefined ? {} : { api: props.probe.api },
              ...props.probe.apiKey === undefined ? {} : { apiKey: props.probe.apiKey },
            },
            discover: props.operations.discoverModels,
          }))
      case 'Fetched': {
        if (message.failure !== undefined) {
          return $.set({ ...state, busy: false, failure: message.failure }).emit(Events.Busy({ busy: false }))
        }
        const found = message.models ?? []
        if (found.length === 0) {
          return $.set({ ...state, busy: false, failure: props.t('fetchEmpty') }).emit(Events.Busy({ busy: false }))
        }
        return $.set({
          ...state,
          busy: false,
          candidates: [...new Map(found.map(model => [model.id, model])).values()],
          flipped: new Set(),
          candidateQuery: '',
          // A manual read answers the same question as the mounted one, so what
          // it found replaces a failed catalog read for input inheritance.
          ...props.catalogProvider === undefined
            ? {}
            : { catalog: { provider: props.catalogProvider, models: found } },
        }).emit(Events.Busy({ busy: false }))
      }
      case 'CatalogLoaded':
        if (props.catalogProvider !== message.provider) return state
        return {
          ...state,
          catalog: { provider: message.provider, models: message.models },
          ...message.failure === undefined ? {} : { failure: message.failure },
        }
      case 'ClosePicker':
        return { ...state, candidates: undefined, flipped: new Set(), candidateQuery: '' }
      case 'SearchCandidates':
        return { ...state, candidateQuery: message.value }
      case 'ToggleCandidate': {
        const flipped = new Set(state.flipped)
        if (!flipped.delete(message.id)) flipped.add(message.id)
        return { ...state, flipped }
      }
      case 'ToggleVisible': {
        const configuredIds = configuredIdsOf(models)
        const target = !message.ids.every(id => isPicked(configuredIds, state.flipped, id))
        const flipped = new Set(state.flipped)
        for (const id of message.ids) {
          if (pickedByDefault(configuredIds, id) === target) flipped.delete(id)
          else flipped.add(id)
        }
        return { ...state, flipped }
      }
      case 'Adopt': {
        const configuredIds = configuredIdsOf(models)
        const listed = new Set((state.candidates ?? []).map(candidate => candidate.id))
        const removedRows = new Set<number>()
        models.forEach((model, at) => {
          const id = textOf(model, 'id')
          if (listed.has(id) && !isPicked(configuredIds, state.flipped, id)) removedRows.add(at)
        })
        const keptRows = models.filter((_model, at) => !removedRows.has(at))
        const keptIds = new Set(keptRows.map(model => textOf(model, 'id')))
        const addedRows = (state.candidates ?? [])
          .filter(candidate => isPicked(configuredIds, state.flipped, candidate.id) && !keptIds.has(candidate.id))
          .map(adopt)
        let nextRows = rows
        for (const index of [...removedRows].sort((left, right) => right - left)) {
          nextRows = forgetRow(nextRows, index)
        }
        return commit(
          { ...state, rows: nextRows, candidates: undefined, flipped: new Set(), candidateQuery: '' },
          [...keptRows, ...addedRows],
        )
      }
    }
  },
  view: (h, state) => {
    const props = h.props
    const rows = ensureModelRows(state.rows, props.models.length)
    const models = props.models
    const catalog = state.catalog !== undefined && state.catalog.provider === props.catalogProvider
      ? state.catalog.models
      : undefined
    const inputDefaults = new Map(catalog?.map(model => [model.id, model.inputModalities]))
    const catalogProvider = props.catalogProvider
    const configuredIds = configuredIdsOf(models)
    const activeCandidates = state.candidates ?? []
    const candidateIndex = new TextSearchIndex(activeCandidates, candidate => ({ fuzzy: [candidate.id, candidate.name] }))
    const visibleCandidates = candidateIndex.search(state.candidateQuery)
    const listed = new Set(activeCandidates.map(candidate => candidate.id))
    const removedRows = new Set<number>()
    models.forEach((model, at) => {
      const id = textOf(model, 'id')
      if (listed.has(id) && !isPicked(configuredIds, state.flipped, id)) removedRows.add(at)
    })
    const keptRows = models.filter((_model, at) => !removedRows.has(at))
    const keptIds = new Set(keptRows.map(model => textOf(model, 'id')))
    const addedRows = activeCandidates
      .filter(candidate => isPicked(configuredIds, state.flipped, candidate.id) && !keptIds.has(candidate.id))
      .map(adopt)
    const emptiesList = models.length > 0 && keptRows.length === 0 && addedRows.length === 0
    const allVisibleCandidatesPicked = visibleCandidates.length > 0
      && visibleCandidates.every(candidate => isPicked(configuredIds, state.flipped, candidate.id))
    const askable = props.probe.provider !== undefined
      || (props.probe.baseURL !== undefined && props.probe.baseURL.length > 0)
    const capacityText = (model: ModelDraft, index: number, field: CapacityField): string =>
      editingText(rows, index, field) ?? capacitySpelling(numberOf(model, field))
    const capacityInput = (index: number, field: CapacityField) => ({
      value: capacityText(models[index] ?? {}, index, field),
      placeholder: CAPACITY_HINT[field],
      onChange: (text: string) => Message.Capacity({ index, field, text }),
    })
    const overriddenLabel = props.overridden ? props.t('modelsCustomized') : props.t('modelsInherited')
    let fetchTitle: string | undefined
    if (props.probeBlocked !== undefined) fetchTitle = props.t(props.probeBlocked)
    else if (!askable) fetchTitle = props.t('fetchNeedsBaseUrl')
    return h.section.class(styles['modelCatalog']).attr('aria-label', props.t('models')).children(
      h.div.class(styles['modelListHead']).children(
        h.div.class(styles['modelCatalogHeading']).children(
          h.span.class(styles['modelCatalogTitle']).children(props.t('models')),
          props.overridden === undefined
            ? null
            : h.span.class(styles['modelCatalogMeta']).children(overriddenLabel),
        ),
        props.overridden === true
          ? h.button.attr('type', 'button').class(styles['linkButton']).prop('disabled', props.disabled)
            .on('click', Message.Reset()).children(props.t('resetModels'))
          : null,
        h.button.attr('type', 'button').class(styles['linkButton'])
          .prop('disabled', props.disabled || state.busy || !askable || props.probeBlocked !== undefined)
          .attr('title', fetchTitle)
          .on('click', Message.Fetch())
          .children(state.busy ? props.t('fetching') : props.t('fetchModels')),
      ),
      models.length === 0 ? h.p.class(styles['modelEmpty']).children(props.t('modelsEmpty')) : null,
      AnimatedRows(h, {
        className: styles['modelList'] as string,
        rowKeys: rows.rows.map(row => String(row.key)),
        ready: true,
        resetKey: '',
      }, rows.rows.map((row, index) => {
        const model = models[index] ?? {}
        return ModelRow(h, {
          rowKey: row.key,
          model,
          position: index + 1,
          inputField: 'input',
          inputFallback: inputDefaults.get(textOf(model, 'id')) ?? props.defaultInput,
          inputLoading: catalogProvider !== undefined && catalog === undefined,
          reasoningLevels: props.reasoningLevels,
          reasoningLevelsOnly: props.reasoningLevelsOnly,
          expanded: row.expanded,
          disabled: props.disabled,
          t: props.t,
          contextWindow: capacityInput(index, 'contextWindow'),
          maxTokens: capacityInput(index, 'maxTokens'),
          onFieldChange: (field, value) => Message.Field({ index, field, value }),
          onChange: next => Message.Replace({ index, model: next }),
          onToggle: () => Message.Toggle({ index }),
          onRemove: () => Message.Remove({ index }),
          order: {
            dragging: rows.dragged === row.key,
            target: rows.target?.key === row.key ? rows.target.half : undefined,
            canDrop: !props.disabled && rows.dragged !== undefined,
            onStart: () => Message.DragStart({ index }),
            onEnd: () => Message.DragEnd(),
            onOver: half => Message.Over({ index, half }),
            onLeave: () => Message.Leave(),
            onDrop: half => Message.Drop({ index, half }),
            onMove: offset => Message.Move({ index, offset }),
          },
        })
      })),
      AddModelButton(h, {
        label: props.t('addModel'),
        disabled: props.disabled,
        onAdd: () => Message.Add(),
      }),
      state.failure === undefined ? null : h.p.class(styles['error']).children(state.failure),
      Modal(h, {
        props: {
          open: state.candidates !== undefined,
          title: props.t('fetchTitle'),
          closeLabel: props.t('close'),
          description: props.t('fetchDescription'),
          className: styles['fetchDialog'] as string,
        },
        onEmit: { RequestedClose: () => Message.ClosePicker() },
        slots: {
          body: [
            h.div.class(styles['candidateToolbar']).children(
              h.input.class(styles['input'], styles['candidateSearch'])
                .attr('type', 'search').value(state.candidateQuery)
                .attr('placeholder', props.t('fetchSearch')).attr('aria-label', props.t('fetchSearch'))
                .on('input', ({ value }) => Message.SearchCandidates({ value })),
              Button(h, { variant: 'ghost', size: 'sm' })
                .prop('disabled', visibleCandidates.length === 0)
                .on('click', Message.ToggleVisible({ ids: visibleCandidates.map(candidate => candidate.id) }))
                .children(props.t(allVisibleCandidatesPicked ? 'fetchDeselectAll' : 'fetchSelectAll')),
            ),
            visibleCandidates.length === 0
              ? h.p.class(styles['candidateEmpty']).attr('role', 'status').children(props.t('fetchNoMatches'))
              : h.ul.class(styles['candidateList']).children(visibleCandidates.map(candidate =>
                h.li.key(candidate.id).class(styles['candidate']).children(
                  h.label.class(styles['candidateLabel']).children(
                    h.input.attr('type', 'checkbox')
                      .checked(isPicked(configuredIds, state.flipped, candidate.id))
                      .on('change', () => Message.ToggleCandidate({ id: candidate.id })),
                    h.span.class(styles['candidateId']).attr('title', candidate.name ?? candidate.id)
                      .children(candidate.id),
                  ),
                ))),
          ],
          footer: [
            Button(h, { variant: 'outline' }).on('click', Message.ClosePicker()).children(props.t('cancel')),
            Button(h, { variant: 'outline' })
              .prop('disabled', emptiesList)
              .attr('title', emptiesList ? props.t('fetchKeepOne') : undefined)
              .on('click', Message.Adopt())
              .children(props.t('fetchAdopt')),
          ],
        },
      }),
      h.span.attr('hidden', '').onMount(FetchCatalog({
        ...catalogProvider === undefined ? {} : { provider: catalogProvider },
        settingsNs: props.probe.settingsNs,
        discover: props.operations.discoverModels,
      }).pipe(Mount.map(message => message))),
    )
  },
})
