/** Native commit-driven movement and entry/exit fades for keyed rows. */
import { Component, Mount } from '@effect/ui'
import type { View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import css from './AnimatedRows.module.css'

const ROW_FADE_MS = 100
const ROW_GLIDE_MS = 200

/** Keyed row content, list semantics, and animation readiness. */
export interface AnimatedRowsProps {
  className: string
  role?: Html.AriaRole
  label?: string
  /** Unique DOM-order keys matching the rendered data-row-key attributes. */
  rowKeys: readonly string[]
  ready: boolean
  /** Changes that replace the view or reveal hidden rows settle immediately. */
  resetKey: string
}

interface RowPosition {
  element: HTMLElement
  rect: DOMRect
  opacity: number
}

type Viewport = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>

interface RowSnapshot {
  viewport: Viewport
  positions: Map<string, RowPosition>
}

/** The row element a removed key named, whether the caller handed back the row or a container holding it. */
function removedRow(removed: unknown, key: string): HTMLElement | null {
  if (removed instanceof HTMLElement && removed.dataset.rowKey === key) return removed
  if (!(removed instanceof Element)) return null
  return removed.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`)
}

function sameRows(previous: readonly string[], next: readonly string[]): boolean {
  return previous.length === next.length && previous.every((key, index) => key === next[index])
}

function visibleViewport(list: HTMLElement): Viewport {
  const rect = list.getBoundingClientRect()
  const window = list.ownerDocument.defaultView
  return {
    top: Math.max(0, rect.top), bottom: Math.min(window?.innerHeight ?? rect.bottom, rect.bottom),
    left: Math.max(0, rect.left), right: Math.min(window?.innerWidth ?? rect.right, rect.right),
  }
}

function intersects(row: DOMRect, viewport: Viewport): boolean {
  return row.bottom > viewport.top && row.top < viewport.bottom
    && row.right > viewport.left && row.left < viewport.right
}

function readPositions(list: HTMLElement, movements: ReadonlyMap<HTMLElement, Animation>): Map<string, RowPosition> {
  const rows = list.querySelectorAll<HTMLElement>('[data-row-key]')
  return new Map(Array.from(rows, element => [element.dataset.rowKey as string, {
    element,
    rect: element.getBoundingClientRect(),
    opacity: movements.has(element) ? Number(getComputedStyle(element).opacity) : 1,
  }]))
}

function prefersReducedMotion(list: HTMLElement): boolean {
  return list.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

const Args = Schema.Struct({
  rowKeys: Schema.Array(Schema.String),
  ready: Schema.Boolean,
  resetKey: Schema.String,
})

const Track = Mount.make('AnimatedRows.Track', { args: Args }, (list: HTMLDivElement, initial, changes) =>
  Effect.scoped(Effect.gen(function*() {
    const overlay = list.nextElementSibling as HTMLElement
    const movements = new Map<HTMLElement, Animation>()
    const exits = new Map<string, { element: HTMLElement; animation: Animation }>()
    const removedNodes: Node[] = []
    let armed = false
    let snapshot: RowSnapshot | undefined
    let lastArgs = initial

    const removeExit = (key: string): void => {
      const exit = exits.get(key)
      if (exit === undefined) return
      exit.animation.onfinish = null
      exit.animation.cancel()
      exit.element.remove()
      exits.delete(key)
    }
    const cancelMovements = (): void => {
      for (const animation of movements.values()) {
        animation.onfinish = null
        animation.cancel()
      }
      movements.clear()
    }
    const clear = (): void => {
      cancelMovements()
      for (const key of exits.keys()) removeExit(key)
      snapshot = undefined
    }
    const move = (element: HTMLElement, keyframes: Keyframe[], duration: number): void => {
      const animation = element.animate(keyframes, { duration, easing: 'ease-out' })
      movements.set(element, animation)
      animation.onfinish = () => { movements.delete(element); animation.cancel() }
    }
    const arm = (): void => {
      if (armed) return
      armed = true
      snapshot = { viewport: visibleViewport(list), positions: readPositions(list, movements) }
    }
    const handle = (next: typeof initial): void => {
      const previous = lastArgs
      const rowsChanged = !sameRows(previous.rowKeys, next.rowKeys)
      const resetChanged = previous.resetKey !== next.resetKey
      const readyChanged = previous.ready !== next.ready
      lastArgs = next
      if (!rowsChanged) {
        if (resetChanged || readyChanged) clear()
        return
      }
      if (!armed || !next.ready || !previous.ready || resetChanged
        || typeof list.animate !== 'function' || prefersReducedMotion(list)) {
        clear()
        return
      }
      const before = snapshot
      if (before === undefined) return

      // Mutation records hold the removed subtrees; capture them before measuring.
      for (const record of observer.takeRecords()) for (const node of record.removedNodes) removedNodes.push(node)
      const displayed = new Map<HTMLElement, DOMRect>()
      for (const element of movements.keys()) displayed.set(element, element.getBoundingClientRect())
      cancelMovements()
      const viewport = visibleViewport(list)
      const positions = readPositions(list, movements)
      const nextKeys = new Set(next.rowKeys)

      for (const [key, row] of positions) {
        removeExit(key)
        const previousRow = before.positions.get(key)
        const shown = displayed.get(row.element) ?? previousRow?.rect
        if (!intersects(row.rect, viewport)
          && (shown === undefined || !intersects(shown, before.viewport))) continue
        if (shown === undefined) {
          if (intersects(row.rect, viewport)) move(row.element, [{ opacity: 0 }, { opacity: 1 }], ROW_FADE_MS)
          continue
        }
        const dx = shown.left - row.rect.left
        const dy = shown.top - row.rect.top
        if (dx === 0 && dy === 0 && (previousRow?.opacity ?? 1) === 1) continue
        move(row.element, [
          { transform: `translate(${String(dx)}px, ${String(dy)}px)`, opacity: previousRow?.opacity ?? 1 },
          { transform: 'translate(0, 0)', opacity: 1 },
        ], ROW_GLIDE_MS)
      }
      for (const [key, row] of before.positions) {
        if (nextKeys.has(key) || !intersects(row.rect, before.viewport)) continue
        const removed = removedNodes.findLast(node => node instanceof Node && (
          node instanceof HTMLElement && node.dataset.rowKey === key
          || (node instanceof Element && node.querySelector(`[data-row-key="${CSS.escape(key)}"]`) !== null)
        ))
        const source = removedRow(removed, key)
        if (source === null || source === undefined) continue
        removeExit(key)
        const clone = source.cloneNode(true) as HTMLElement
        clone.removeAttribute('data-row-key')
        clone.inert = true
        clone.style.paddingInlineStart = getComputedStyle(row.element).paddingInlineStart
        const origin = overlay.getBoundingClientRect()
        Object.assign(clone.style, {
          position: 'absolute', margin: '0', transform: 'none', boxSizing: 'border-box',
          left: `${String(row.rect.left - origin.left)}px`,
          top: `${String(row.rect.top - origin.top)}px`,
          width: `${String(row.rect.width)}px`, height: `${String(row.rect.height)}px`,
        })
        overlay.append(clone)
        const animation = clone.animate([{ opacity: row.opacity }, { opacity: 0 }], {
          duration: ROW_FADE_MS, easing: 'ease-out', fill: 'forwards',
        })
        exits.set(key, { element: clone, animation })
        animation.onfinish = () => { removeExit(key) }
      }
      removedNodes.length = 0

      snapshot = { viewport, positions: readPositions(list, movements) }
    }

    const observer = new MutationObserver((records) => {
      for (const record of records) for (const node of record.removedNodes) removedNodes.push(node)
    })
    observer.observe(list, { childList: true, subtree: true })
    list.addEventListener('pointerdown', arm, true)
    list.addEventListener('keydown', arm, true)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      list.removeEventListener('pointerdown', arm, true)
      list.removeEventListener('keydown', arm, true)
      observer.disconnect()
      clear()
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { handle(next) }))
    return Component.noop
  })))

/**
 * Animate keyed rows only when their rendered membership or order changes.
 * Rows must intersect both the list and the browser window before or after
 * the commit. Motion starts after the first pointer or keyboard input inside
 * the mounted list. The parent supplies a positioned container for the inert
 * exit overlay.
 * @param h - The owning component's native HTML helper.
 * @param props - Row keys, animation readiness, and list semantics.
 * @param rows - The keyed row content carrying `data-row-key` attributes.
 * @returns The positioned-row list and its exit overlay.
 */
export function AnimatedRows<Msg, R = never>(
  h: Html.H<Msg>,
  props: AnimatedRowsProps,
  rows: View.Input<Msg, R>,
): View.Content<Msg, R> {
  return h.div.style({ display: 'contents' }).children(
    h.div.class(props.className).attr('role', props.role).attr('aria-label', props.label)
      .onMount(Track({ rowKeys: props.rowKeys, ready: props.ready, resetKey: props.resetKey }))
      .children(rows),
    h.div.class(css.exits).attr('aria-hidden', 'true'),
  )
}
