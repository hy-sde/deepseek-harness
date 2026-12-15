/** Shared model fields and actions for both adapter catalog editors. */

import { Component, Mount, type View } from '@effect/ui'
import type { Html } from '@effect/ui/html'
import {
  IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, IconDragHandleOutlineRegular,
  IconPlusOutlineRegular, IconTrashOutlineRegular, RowDragPreview, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { Effect, type Scope } from 'effect'
import type { DeepSeekModelDraft } from './DeepSeekModelsEditor.ts'
import type { ModelsKey } from './locales.ts'
import { ModelInputTypes } from './ModelInputTypes.ts'
import { ModelReasoningEfforts } from './ModelReasoningEfforts.ts'
import styles from './ModelsSection.module.css'

/** A capacity's editable text and adapter-specific inherited hint. */
interface CapacityInput<Msg = never> {
  value: string
  placeholder: string
  onChange: (value: string) => Msg | undefined
  onBlur?: () => Msg | undefined
}

/** Drag state and actions for one model row within its editor. */
export interface ModelRowOrder<Msg = never> {
  dragging: boolean
  target: 'before' | 'after' | undefined
  canDrop: boolean
  onStart: () => Msg | undefined
  onEnd: () => Msg | undefined
  onOver: (half: 'before' | 'after') => Msg | undefined
  onLeave: () => Msg | undefined
  onDrop: (half: 'before' | 'after') => Msg | undefined
  onMove: (offset: -1 | 1) => Msg | undefined
}

/** Adapter-owned data and actions for one model row. */
export interface ModelRowProps<Msg = never> {
  model: DeepSeekModelDraft
  rowKey: number
  position: number
  order: ModelRowOrder<Msg>
  inputField: 'inputModalities' | 'input'
  inputFallback?: readonly string[] | undefined
  inputLoading?: boolean
  /** Levels the row's `reasoningEfforts` may declare; absent or empty shows no reasoning control. */
  reasoningLevels?: readonly string[] | undefined
  /** Whether the route's protocol accepts only {@link reasoningLevels}, each sent under its own name. */
  reasoningLevelsOnly?: boolean | undefined
  expanded: boolean
  disabled: boolean
  t: (key: ModelsKey) => string
  contextWindow: CapacityInput<Msg>
  maxTokens: CapacityInput<Msg>
  onFieldChange: (field: 'id' | 'name', value: string | undefined) => Msg | undefined
  onIdBlur?: (value: string) => Msg | undefined
  onChange: (model: DeepSeekModelDraft) => Msg | undefined
  onToggle: () => Msg | undefined
  onRemove: () => Msg | undefined
}

const DRAG_TYPE = 'application/x-dsh-model-order'

/**
 * Keep focus on the disclosure a press uses to hide the fields below it.
 * The field that had focus is hidden by that collapse, and a button takes no
 * focus from a click in WebKit, which would leave focus on the document. The
 * press, not the click, records whether this press collapses the row: the
 * click message renders before the button's own listener runs.
 */
const FocusDisclosureOnCollapse = Mount.make('ModelRow.focusDisclosureOnCollapse', {}, (node: HTMLButtonElement) =>
  Effect.gen(function*() {
    let collapses = false
    const remember = (): void => { collapses = node.getAttribute('aria-expanded') === 'true' }
    const keepFocus = (): void => {
      if (collapses) node.focus({ preventScroll: true })
      collapses = false
    }
    node.addEventListener('pointerdown', remember)
    node.addEventListener('click', keepFocus)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      node.removeEventListener('pointerdown', remember)
      node.removeEventListener('click', keepFocus)
    }))
    return Component.noop
  }))

/**
 * Render model fields with the display name in the expanded area of narrow rows.
 * @param h - the owning view helper.
 * @param props - drafted fields and their owning editor's actions.
 * @returns one expandable model entry.
 */
export function ModelRow<Msg>(h: Html.H<Msg>, props: ModelRowProps<Msg>): View.Child<Msg, Scope.Scope> {
  const { model, position, t, disabled } = props
  const modelText = (field: 'id' | 'name'): string => typeof model[field] === 'string' ? model[field] : ''
  const dropPosition = (y: number, height: number): 'before' | 'after' => y < height / 2 ? 'before' : 'after'
  const modelField = (field: 'id' | 'name') => h.label.class(styles['modelField'], field === 'name' && styles['modelName']).children(
    field === 'name'
      ? h.span.class(styles['modelFieldLabel'], styles['modelNameLabel']).children(t('modelName'))
      : null,
    h.input.class(styles['input'])
      .attr('type', 'text')
      .value(modelText(field))
      .attr('placeholder', t(field === 'id' ? 'modelId' : 'modelName'))
      .attr('aria-label', `${t(field === 'id' ? 'modelId' : 'modelName')} ${String(position)}`)
      .prop('disabled', disabled)
      .on('focus', () => field === 'name' && !props.expanded ? props.onToggle() : undefined)
      .on('input', ({ value }) => props.onFieldChange(field, field === 'name' && value === '' ? undefined : value))
      .on('blur', () => field === 'id' ? props.onIdBlur?.(modelText(field)) : undefined),
  )
  const handle = h.button.attr('type', 'button')
    .class(styles['iconButton'], styles['modelDragHandle'])
    .attr('aria-label', `${t('reorderModel')} ${String(position)}`)
    .attr('aria-keyshortcuts', 'ArrowUp ArrowDown')
    .attr('aria-description', t('reorderModelHelp'))
    .prop('disabled', disabled)
    .prop('draggable', !disabled)
    .on('dragstart', () => props.order.onStart())
    .on('dragend', () => props.order.onEnd())
    .on('keydown', ({ key }) => {
      if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined
      return props.order.onMove(key === 'ArrowUp' ? -1 : 1)
    }, { preventDefault: true })
    .children(IconDragHandleOutlineRegular(h, { props: { size: 14 } }))
  const draggableHandle = disabled ? handle : handle.draggable({ [DRAG_TYPE]: String(position) }, { effectAllowed: 'move' })
  const advancedSection = (() => {
    if (!props.expanded) return null
    const reasoning = props.reasoningLevels !== undefined && props.reasoningLevels.length > 0
      ? ModelReasoningEfforts(h, {
        props: {
          model, levels: props.reasoningLevels, levelsOnly: props.reasoningLevelsOnly === true,
          position, disabled, t,
        },
        onEmit: { Changed: ({ model: next }) => props.onChange(next) },
      })
      : null
    return h.div.class(styles['modelAdvanced']).children(
      ...(['contextWindow', 'maxTokens'] as const).map(field => h.label.key(field).class(styles['modelField']).children(
        h.span.class(styles['modelFieldLabel']).children(t(field)),
        h.input.class(styles['input'])
          .attr('type', 'text').attr('inputmode', 'numeric')
          .value(props[field].value)
          .attr('placeholder', props[field].placeholder)
          .attr('aria-label', `${t(field)} ${String(position)}`)
          .prop('disabled', disabled)
          .on('input', ({ value }) => props[field].onChange(value))
          .on('blur', () => props[field].onBlur?.()),
      )),
      ModelInputTypes(h, {
        model, field: props.inputField, position,
        fallback: props.inputFallback, disabled: disabled || props.inputLoading === true,
        t, onChange: props.onChange,
      }),
      reasoning,
    )
  })()
  const row = h.div.class(styles['modelEntry'])
    .attr('data-row-key', String(props.rowKey))
    .attr('data-dragging', props.order.dragging ? '' : undefined)
    .attr('data-drop-target', props.order.dragging ? undefined : props.order.target)
    // The host sends dragover and drop only to a registered drop target.
    .dropTarget({ accepts: [DRAG_TYPE], dropEffect: 'move' })
    .on('dragover', ({ y, height }) => props.order.canDrop
      ? props.order.onOver(dropPosition(y, height))
      : undefined)
    .on('dragleave', () => props.order.onLeave())
    .on('drop', ({ y, height }) => props.order.canDrop
      ? props.order.onDrop(dropPosition(y, height))
      : undefined)
    .children(
      h.div.class(styles['modelRow']).attr('data-expanded', props.expanded ? '' : undefined).children(
        Tooltip(h, {
          props: { label: t('reorderModelHelp'), portal: true },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(draggableHandle),
            tip.open ? tip.popup(h.span) : null,
          ),
        }),
        modelField('id'),
        h.button.attr('type', 'button').class(styles['iconButton'])
          .attr('aria-label', `${t('modelAdvanced')} ${String(position)}`)
          .attr('aria-expanded', props.expanded ? 'true' : 'false')
          .attr('title', t('modelAdvanced'))
          .onMount(FocusDisclosureOnCollapse())
          .on('click', () => props.onToggle())
          .children(props.expanded ? IconChevronDownOutlineRegular(h, {}) : IconChevronRightOutlineRegular(h, {})),
        h.button.attr('type', 'button').class(styles['iconButton'], styles['iconButtonDanger'])
          .attr('aria-label', `${t('removeModel')} ${String(position)}`)
          .attr('title', t('removeModel'))
          .prop('disabled', disabled)
          .on('click', () => props.onRemove())
          .children(IconTrashOutlineRegular(h, { props: { size: 14 } })),
        modelField('name'),
        advancedSection,
      ),
    )
  // The drag preview clones the row from a child handle, keeping the list's layout intact.
  // The row key is the child identity, so a reorder moves the row element and the
  // focused control inside it instead of rewriting the row that held that position.
  return RowDragPreview(h, {
    key: String(props.rowKey),
    props: { className: styles['modelDragPreview'] as string },
    view: parts => parts.row(row),
  })
}

/**
 * The add-row control every model list ends with.
 * @param h - the owning view helper.
 * @param props - label, disabled state, and add action.
 * @returns the add button.
 */
export function AddModelButton<Msg>(
  h: Html.H<Msg>,
  props: { label: string; disabled: boolean; onAdd: () => Msg | undefined },
): View.Content<Msg> {
  return h.button.attr('type', 'button').class(styles['addModelButton']).prop('disabled', props.disabled)
    .on('click', () => props.onAdd())
    .children(IconPlusOutlineRegular(h, { props: { size: 14 } }), props.label)
}
