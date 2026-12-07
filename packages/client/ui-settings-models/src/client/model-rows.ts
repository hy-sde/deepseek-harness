/** Editor-local model row identities and draft text, kept with their rows through moves and removals. */
import type { DeepSeekModelDraft } from './DeepSeekModelsEditor.ts'

/** Text fields whose unfinished spelling belongs to one draft row. */
export type CapacityField = 'contextWindow' | 'maxTokens'

/** One editor-local identity; editing a model ID never replaces its controls. */
export interface ModelRowState {
  readonly key: number
  readonly expanded: boolean
  readonly editing: ReadonlyMap<CapacityField, string>
}

/** Row identities, drag state, and the next unused identity within one editor. */
export interface ModelRowsState {
  readonly rows: readonly ModelRowState[]
  readonly nextKey: number
  readonly dragged: number | undefined
  readonly target: { readonly key: number; readonly half: 'before' | 'after' } | undefined
}

function createRow(key: number): ModelRowState {
  return { key, expanded: false, editing: new Map() }
}

/**
 * Allocate one identity per current model row.
 * @param count - number of model rows.
 * @returns fresh row state.
 */
export function initialModelRows(count: number): ModelRowsState {
  const rows: ModelRowState[] = []
  for (let index = 0; index < count; index += 1) rows.push(createRow(index))
  return { rows, nextKey: count, dragged: undefined, target: undefined }
}

/**
 * Grow the row identities to the current model count without disturbing existing rows.
 * @param state - current editor row state.
 * @param count - current model count.
 * @returns state whose rows cover every model.
 */
export function ensureModelRows(state: ModelRowsState, count: number): ModelRowsState {
  if (state.rows.length >= count) return state
  const rows = [...state.rows]
  let nextKey = state.nextKey
  while (rows.length < count) rows.push(createRow(nextKey++))
  return { ...state, rows, nextKey }
}

/**
 * Replace one row's state.
 * @param state - current editor row state.
 * @param index - row position.
 * @param change - the replacement state.
 * @returns updated state.
 */
export function updateRow(
  state: ModelRowsState,
  index: number,
  change: (row: ModelRowState) => ModelRowState,
): ModelRowsState {
  return { ...state, rows: state.rows.map((row, at) => at === index ? change(row) : row) }
}

/**
 * Reorder rows and clear the drag markers.
 * @param state - current editor row state.
 * @param from - source position.
 * @param to - destination position after removal.
 * @returns reordered state.
 */
export function moveRows(state: ModelRowsState, from: number, to: number): ModelRowsState {
  if (from === to) return { ...state, dragged: undefined, target: undefined }
  const rows = [...state.rows]
  const moved = rows.splice(from, 1)
  rows.splice(to, 0, ...moved)
  return { ...state, rows, dragged: undefined, target: undefined }
}

/**
 * Drop one row identity and any drag marker referring to it.
 * @param state - current editor row state.
 * @param index - removed position.
 * @returns state without that row.
 */
export function forgetRow(state: ModelRowsState, index: number): ModelRowsState {
  const removed = state.rows[index]?.key
  return {
    ...state,
    rows: state.rows.filter((_row, at) => at !== index),
    dragged: state.dragged === removed ? undefined : state.dragged,
    target: state.target?.key === removed ? undefined : state.target,
  }
}

/**
 * Read a row's in-progress capacity text.
 * @param state - current editor row state.
 * @param index - row position.
 * @param field - capacity field.
 * @returns typed text, or undefined when the field is not being edited.
 */
export function editingText(
  state: ModelRowsState,
  index: number,
  field: CapacityField,
): string | undefined {
  return state.rows[index]?.editing.get(field)
}

/**
 * Adapter fields this editor writes for one catalog row.
 * @param model - stored model row.
 * @param field - capacity field.
 * @returns the numeric value when stored, else undefined.
 */
export function numberOf(model: DeepSeekModelDraft, field: string): number | undefined {
  const value = model[field]
  return typeof value === 'number' ? value : undefined
}
