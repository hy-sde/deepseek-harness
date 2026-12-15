/**
 * Curated editor for the direct DeepSeek adapter's advisory model catalog.
 * The settings layer replaces `models` as one array, so the parent supplies
 * the effective inherited rows until the first edit materializes a user
 * override; reset removes that override instead of copying defaults into it.
 */

import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { AnimatedRows, componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { en } from './locales.ts'
import { AddModelButton, ModelRow } from './ModelRow.ts'
import {
  editingText, ensureModelRows, forgetRow, initialModelRows, moveRows, numberOf, updateRow,
} from './model-rows.ts'
import type { CapacityField, ModelRowsState } from './model-rows.ts'
import styles from './ModelsSection.module.css'

/** One catalog entry kept structurally open so hidden or future fields survive an edit. */
export type DeepSeekModelDraft = Record<string, unknown>

/** The catalog fields this editor writes. */
type CatalogField = 'id' | 'name' | 'contextWindow' | 'maxTokens'

/** Accepted capacity spellings: a decimal count with an optional K/M suffix. */
const CAPACITY_PATTERN = /^(\d+(?:\.\d+)?)([km])?$/i

/** Decimal suffix scales — `1M` is 1000K, matching how model capacities are quoted. */
const CAPACITY_SCALE = { k: 1_000, m: 1_000_000 } as const

/**
 * Read a typed capacity, so a user can write `256K` or `1M` instead of counting
 * zeroes. The stored value stays a plain token count.
 * @param text - raw field text.
 * @returns the count; `undefined` when blank (inherit), `NaN` when unreadable
 * (rejected by {@link validateDeepSeekModels} before any write).
 */
export function parseCapacity(text: string): number | undefined {
  const trimmed = text.trim()
  if (trimmed.length === 0) return undefined
  const match = CAPACITY_PATTERN.exec(trimmed)
  if (match === null) return Number.NaN
  const suffix = match[2]?.toLowerCase()
  const scale = suffix === 'k' || suffix === 'm' ? CAPACITY_SCALE[suffix] : 1
  const scaled = Number(match[1]) * scale
  // A decimal multiple is exact in intent but not in binary floating point
  // (2.3 * 1e6 lands a few ULPs high), so an integral intent snaps back.
  const rounded = Math.round(scaled)
  return Math.abs(scaled - rounded) < 1e-6 ? rounded : scaled
}

/**
 * Spell a stored count back in the shortest form that survives a round trip
 * through {@link parseCapacity}; a count that is not a whole number of
 * thousands stays written out.
 * @param value - stored capacity.
 * @returns the field text.
 */
export function formatCapacity(value: number): string {
  if (!Number.isInteger(value) || value <= 0) return String(value)
  if (value % CAPACITY_SCALE.m === 0) return `${String(value / CAPACITY_SCALE.m)}M`
  if (value % CAPACITY_SCALE.k === 0) return `${String(value / CAPACITY_SCALE.k)}K`
  return String(value)
}

/** A localized validation failure for one user-owned model array. */
export interface DeepSeekModelsValidationFailure {
  /** Zero-based model position. */
  index: number
  /** Message key owned by the Models settings section. */
  key: 'modelIdRequired' | 'modelIdDuplicate' | 'modelNameInvalid' | 'modelContextInvalid'
  | 'modelMaxTokensInvalid'
}

/**
 * Convert a schema-validated catalog value into records without dropping hidden fields.
 * @param value - user-owned `models` value.
 * @returns the model records, or an empty list when the value is not an array.
 */
export function modelDrafts(value: unknown): DeepSeekModelDraft[] {
  if (!Array.isArray(value)) return []
  return value.map(entry =>
    typeof entry === 'object' && entry !== null && !Array.isArray(entry)
      ? entry as DeepSeekModelDraft
      : {})
}

/**
 * Validate adapter constraints that the serialized schema cannot express.
 * @param value - user-owned `models` value, or undefined while inherited.
 * @returns the first invalid row, or undefined when the adapter will accept it.
 */
export function validateDeepSeekModels(value: unknown): DeepSeekModelsValidationFailure | undefined {
  if (value === undefined) return undefined
  const models = modelDrafts(value)
  const seen = new Set<string>()
  for (const [index, model] of models.entries()) {
    // Compared trimmed: surrounding whitespace is a paste artifact the adapter
    // would never match, and an untrimmed compare lets `model ` slip past the
    // duplicate check against its own twin.
    const id = model['id']
    const trimmed = typeof id === 'string' ? id.trim() : undefined
    if (trimmed === undefined || trimmed.length === 0) return { index, key: 'modelIdRequired' }
    if (seen.has(trimmed)) return { index, key: 'modelIdDuplicate' }
    seen.add(trimmed)
    const name = model['name']
    if (name !== undefined && (typeof name !== 'string' || name.length === 0)) {
      return { index, key: 'modelNameInvalid' }
    }
    const contextWindow = model['contextWindow']
    if (contextWindow !== undefined
      && (typeof contextWindow !== 'number' || !Number.isInteger(contextWindow) || contextWindow <= 0)) {
      return { index, key: 'modelContextInvalid' }
    }
    const maxTokens = model['maxTokens']
    if (maxTokens !== undefined
      && (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens <= 0)) {
      return { index, key: 'modelMaxTokensInvalid' }
    }
  }
  return undefined
}

/** Props of {@link DeepSeekModelsEditor}. */
export interface DeepSeekModelsEditorProps {
  /** Effective rows: inherited until the parent materializes an override. */
  models: readonly DeepSeekModelDraft[]
  /** Whether the user layer currently owns the whole array. */
  overridden: boolean
  /** Fallback context capacity used when a row omits its exact value. */
  defaultContextWindow: number | undefined
  /** Fallback output cap used when a row omits its exact value. */
  defaultMaxTokens: number | undefined
  /** Section copy. */
  t: (key: keyof typeof en) => string
  /** Disable every mutation. */
  disabled: boolean
}

const Events = UiSchema.TaggedEnum({
  Changed: { models: componentProps<readonly DeepSeekModelDraft[]>() },
  Reset: {},
})

const Message = UiSchema.TaggedEnum({
  Toggle: { index: Schema.Number },
  Field: { index: Schema.Number, field: Schema.Literals(['id', 'name']), value: Schema.optional(Schema.String) },
  TrimId: { index: Schema.Number, value: Schema.String },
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
})

/** Replace one catalog field of one row, or remove it when the value is undefined. */
function withField(model: DeepSeekModelDraft, key: CatalogField, value: unknown): DeepSeekModelDraft {
  const copy = { ...model }
  if (value === undefined) Reflect.deleteProperty(copy, key)
  else copy[key] = value
  return copy
}

/** One catalog editor's native component. */
export const DeepSeekModelsEditor = Html.component({
  name: 'DeepSeekModelsEditor',
  props: componentProps<DeepSeekModelsEditorProps>(),
  model: componentProps<ModelRowsState>(),
  message: Message,
  events: Events,
}).make({
  init: $ => initialModelRows($.props.models.length),
  update: ($, message) => {
    const props = $.props
    const state = ensureModelRows($.model, props.models.length)
    const models = props.models
    const commit = (nextState: ModelRowsState, nextModels: DeepSeekModelDraft[]) =>
      $.set(nextState).emit(Events.Changed({ models: nextModels }))
    const move = (from: number, to: number) => {
      if (props.disabled || from === to || from < 0 || to < 0 || to >= models.length) return $.model
      const order = [...models]
      const moved = order.splice(from, 1)
      order.splice(to, 0, ...moved)
      return commit(moveRows(state, from, to), order)
    }
    switch (message._tag) {
      case 'Toggle':
        return updateRow(state, message.index, row => ({ ...row, expanded: !row.expanded }))
      case 'Field': {
        const row = models[message.index]
        if (row === undefined) return state
        return commit(state, models.map((model, at) => at === message.index
          ? withField(model, message.field, message.value)
          : model))
      }
      case 'TrimId': {
        const row = models[message.index]
        if (row === undefined || row['id'] === message.value) return state
        return commit(state, models.map((model, at) => at === message.index ? withField(model, 'id', message.value) : model))
      }
      case 'Capacity': {
        const row = models[message.index]
        if (row === undefined) return state
        return commit(
          updateRow(state, message.index, current => ({
            ...current,
            editing: new Map(current.editing).set(message.field, message.text),
          })),
          models.map((model, at) => at === message.index
            ? withField(model, message.field, parseCapacity(message.text))
            : model),
        )
      }
      case 'SettleCapacity': {
        const typed = editingText(state, message.index, message.field)
        if (typed === undefined) return state
        const parsed = parseCapacity(typed)
        if (parsed !== undefined && Number.isNaN(parsed)) return state
        return updateRow(state, message.index, (row) => {
          const editing = new Map(row.editing)
          editing.delete(message.field)
          return { ...row, editing }
        })
      }
      case 'Replace': {
        if (models[message.index] === undefined) return state
        return commit(state, models.map((model, at) => at === message.index ? message.model : model))
      }
      case 'Remove': {
        if (models[message.index] === undefined) return state
        return commit(forgetRow(state, message.index), models.filter((_model, at) => at !== message.index))
      }
      case 'Add':
        return commit(ensureModelRows(state, models.length + 1), [...models.map(model => ({ ...model })), { id: '' }])
      case 'Reset':
        return $.set(initialModelRows(models.length)).emit(Events.Reset())
      case 'DragStart':
        return { ...state, dragged: state.rows[message.index]?.key }
      case 'DragEnd':
        return { ...state, dragged: undefined, target: undefined }
      case 'Over': {
        const key = state.rows[message.index]?.key
        if (key === undefined) return state
        const current = state.target
        if (current?.key === key && current.half === message.half) return state
        return { ...state, target: { key, half: message.half } }
      }
      case 'Leave':
        return state.target === undefined ? state : { ...state, target: undefined }
      case 'Drop': {
        const from = state.rows.findIndex(row => row.key === state.dragged)
        const targetRow = state.rows[message.index]
        if (from < 0 || targetRow === undefined) return { ...state, dragged: undefined, target: undefined }
        const insertion = message.index + (message.half === 'after' ? 1 : 0)
        return move(from, insertion > from ? insertion - 1 : insertion)
      }
      case 'Move':
        return move(message.index, message.index + message.offset)
    }
  },
  view: (h, state) => {
    const props = h.props
    const rows = ensureModelRows(state, props.models.length)
    const capacityText = (model: DeepSeekModelDraft, index: number, field: CapacityField): string => {
      const typed = editingText(rows, index, field)
      if (typed !== undefined) return typed
      const value = numberOf(model, field)
      return value === undefined ? '' : formatCapacity(value)
    }
    const capacityInput = (index: number, field: CapacityField, fallback: number | undefined) => {
      const placeholderKey = field === 'contextWindow' ? 'contextWindowPlaceholder' : 'maxTokensPlaceholder'
      return {
        value: capacityText(props.models[index] ?? {}, index, field),
        placeholder: fallback === undefined ? props.t(placeholderKey) : formatCapacity(fallback),
        onChange: (text: string) => Message.Capacity({ index, field, text }),
        onBlur: () => Message.SettleCapacity({ index, field }),
      }
    }
    return h.section.class(styles['modelCatalog']).attr('aria-label', props.t('models')).children(
      h.div.class(styles['modelListHead']).children(
        h.div.class(styles['modelCatalogHeading']).children(
          h.span.class(styles['modelCatalogTitle']).children(props.t('models')),
          h.span.class(styles['modelCatalogMeta']).children(
            props.overridden ? props.t('modelsCustomized') : props.t('modelsInherited'),
          ),
        ),
        props.overridden
          ? h.button.attr('type', 'button').class(styles['linkButton']).prop('disabled', props.disabled)
            .on('click', Message.Reset()).children(props.t('resetModels'))
          : null,
      ),
      AnimatedRows(h, {
        className: styles['modelList'] as string,
        rowKeys: rows.rows.map(row => String(row.key)),
        ready: true,
        resetKey: '',
      }, [
        props.models.length === 0 ? h.p.class(styles['modelEmpty']).children(props.t('modelsEmpty')) : null,
        ...rows.rows.map((row, index) => {
          const model = props.models[index] ?? {}
          return ModelRow(h, {
            rowKey: row.key,
            model,
            position: index + 1,
            inputField: 'inputModalities',
            expanded: row.expanded,
            disabled: props.disabled,
            t: props.t,
            contextWindow: capacityInput(index, 'contextWindow', props.defaultContextWindow),
            maxTokens: capacityInput(index, 'maxTokens', props.defaultMaxTokens),
            onFieldChange: (field, value) => Message.Field({ index, field, value }),
            onIdBlur: value => Message.TrimId({ index, value: value.trim() }),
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
        }),
      ]),
      AddModelButton(h, {
        label: props.t('addModel'),
        disabled: props.disabled,
        onAdd: () => Message.Add(),
      }),
    )
  },
})
