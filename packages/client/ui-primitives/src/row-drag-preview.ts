/** Offscreen row snapshots for native browser dragging. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import css from './RowDragPreview.module.css'

/** The preview surface class and computed custom properties it inherits. */
export interface RowDragPreviewProps {
  /** Preview background matching the row's surface. */
  readonly className: string
  /** Custom-property names whose computed values the preview needs. */
  readonly inheritedProperties?: readonly `--${string}`[] | undefined
}

/** Imperative lifetime one row owns while its drag preview is visible. */
interface RowDragPreviewState {
  row: HTMLElement | null
  preview: HTMLDivElement | null
  dragging: boolean
}

function clearDragPreview(state: RowDragPreviewState): boolean {
  const wasDragging = state.dragging
  state.dragging = false
  state.preview?.remove()
  state.preview = null
  return wasDragging
}

function startDragPreview(
  state: RowDragPreviewState,
  event: DragEvent,
  row: HTMLElement,
  className: string,
  inheritedProperties: readonly `--${string}`[] | undefined,
): void {
  clearDragPreview(state)
  state.dragging = true
  const rect = row.getBoundingClientRect()
  const style = getComputedStyle(row)
  const copy = row.cloneNode(true) as HTMLElement
  copy.removeAttribute('data-row-key')
  copy.tabIndex = -1
  for (const control of copy.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, [tabindex], [contenteditable]',
  )) control.tabIndex = -1
  copy.style.color = style.color
  copy.style.paddingInlineStart = style.paddingInlineStart
  const image = row.ownerDocument.createElement('div')
  image.className = `${css.preview ?? ''} ${className}`
  image.inert = true
  image.setAttribute('aria-hidden', 'true')
  inheritedProperties?.forEach((property) => {
    image.style.setProperty(property, style.getPropertyValue(property))
  })
  Object.assign(image.style, {
    left: `${String(-rect.width)}px`, width: `${String(rect.width)}px`,
    height: `${String(rect.height)}px`, font: style.font,
  })
  image.append(copy)
  row.ownerDocument.body.append(image)
  state.preview = image
  try {
    event.dataTransfer?.setDragImage(image, event.clientX - rect.left, event.clientY - rect.top)
  } catch {
    // Browsers may reject a custom image; retain native dragging without the copy.
    image.remove()
    state.preview = null
  }
}


const RowLifecycle = Mount.make('RowDragPreview.Row', {
  args: {
    state: componentProps<RowDragPreviewState>(),
    className: Schema.String,
    inherited: Schema.optional(componentProps<readonly `--${string}`[]>()),
  },
}, (node, initial, changes) => Effect.scoped(Effect.gen(function*() {
  const row = node as HTMLElement
  let current = initial
  current.state.row = row
  const dragstart = (event: Event): void => {
    const source = current.state.row
    if (source === null) return
    startDragPreview(current.state, event as DragEvent, source, current.className, current.inherited)
  }
  const dragend = (): void => { clearDragPreview(current.state) }
  row.addEventListener('dragstart', dragstart)
  row.addEventListener('dragend', dragend)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    row.removeEventListener('dragstart', dragstart)
    row.removeEventListener('dragend', dragend)
    if (current.state.row === row) current.state.row = null
    clearDragPreview(current.state)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.inherited !== current.inherited || next.className !== current.className) clearDragPreview(current.state)
    current = next
  }))
  return Component.noop
})))

const HandleDrag = Mount.make('RowDragPreview.Handle', {
  args: {
    state: componentProps<RowDragPreviewState>(),
    className: Schema.String,
    inherited: Schema.optional(componentProps<readonly `--${string}`[]>()),
  },
}, (node, initial, changes) => Effect.scoped(Effect.gen(function*() {
  const element = node as HTMLElement
  let current = initial
  const dragstart = (event: Event): void => {
    const row = current.state.row
    if (row === null) return
    startDragPreview(current.state, event as DragEvent, row, current.className, current.inherited)
  }
  const dragend = (): void => { clearDragPreview(current.state) }
  element.addEventListener('dragstart', dragstart)
  element.addEventListener('dragend', dragend)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    element.removeEventListener('dragstart', dragstart)
    element.removeEventListener('dragend', dragend)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next }))
  return Component.noop
})))

/**
 * Own a row's inert drag preview until drag end, replacement, or unmount.
 * The offscreen copy keeps WebKit snapshots separate from overlapping panels.
 * The wrapper copies only explicitly requested computed custom properties.
 * Its cloned slot DOM remains in document.body for that lifetime; query live rows
 * within their list to exclude duplicate text and element IDs.
 *
 * `row` decorates the draggable row; `handle` starts the same preview from a
 * child handle, using the row part as the source. Start accepts the row when a
 * child handle owns the drag event; cleanup reports whether this row started a
 * drag, even when its preview failed or the row became non-draggable first.
 */
export const RowDragPreview = Html.component({
  name: 'RowDragPreview',
  props: componentProps<RowDragPreviewProps>(),
  model: componentProps<RowDragPreviewState>(),
  message: Schema.Never,
}).make({
  init: () => ({ row: null, preview: null, dragging: false }),
  update: $ => $.model,
  parts: (p, model) => {
    const state = model
    const className = p.props.className
    const inherited = p.props.inheritedProperties
    return {
      row: p.part(builder => builder.onMount(RowLifecycle({ state, className, inherited }))),
      handle: p.part(builder => builder.onMount(HandleDrag({ state, className, inherited }))),
    }
  },
})
