/** Area-local text gestures, action ownership, dismissal, and content-relative placement. */
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {
  TextInteractionGesture, TextInteractionSurface, TextInteractionTrigger,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { readTextSelection, selectedText } from './text-selection.ts'
import type { TextSelection } from './text-selection.ts'

/** The surface currently owned by one registered plugin. */
export interface ActiveTextInteraction {
  readonly id: string
  readonly trigger: TextInteractionTrigger
}

/** Current area-owned surface and its actions. */
export interface TextInteractionBinding extends Omit<TextInteractionSurface, 'trigger'> {
  readonly active: ActiveTextInteraction | null
}

/** Connected business faces the controller dispatches through. */
export interface TextInteractionInput {
  readonly dispatchInteraction: (gesture: TextInteractionGesture) => string | null
  /** Live registered owners used to dismiss removed plugins. */
  readonly registeredIds: readonly string[]
}

interface Target {
  readonly source: HTMLElement
  readonly selection: TextSelection | null
  readonly text: string | null
  readonly point: { readonly x: number; readonly y: number } | null
}

interface Bounds { left: number; top: number; right: number; bottom: number }

function rectBounds(rect: DOMRect): Bounds {
  return { left: rect.left, top: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height }
}

function intersects(a: Bounds, b: Bounds): boolean {
  return a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom
}

function firstVisibleLine(rects: readonly DOMRect[], visible: Bounds): Bounds | undefined {
  const fragments = rects.filter(rect => rect.width > 0 && rect.height > 0 && intersects(rect, visible))
  const first = fragments.shift()
  if (first === undefined) return undefined
  const line = rectBounds(first)
  // A range also returns boxes for fully selected elements, which can span several lines.
  // Require most of both boxes to sit on the same line as the original fragment.
  for (const rect of fragments) {
    const overlap = Math.min(rect.bottom, first.bottom) - Math.max(rect.top, first.top)
    if (overlap * 2 <= Math.max(rect.height, first.height)) continue
    line.left = Math.min(line.left, rect.left)
    line.right = Math.max(line.right, rect.right)
    line.top = Math.min(line.top, rect.top)
    line.bottom = Math.max(line.bottom, rect.bottom)
  }
  return line
}

function sameRange(a: Range | null, b: Range | null): boolean {
  if (a === null || b === null) return a === b
  return a.startOffset === b.startOffset && a.endOffset === b.endOffset
    && a.startContainer === b.startContainer && a.endContainer === b.endContainer
}

function available(root: HTMLElement, target: Target): boolean {
  return root.contains(target.source) && target.source.isConnected
}

function composerSeat(root: HTMLElement): HTMLElement | null {
  return root.closest('[data-conversation-scroll]')?.querySelector<HTMLElement>('[data-composer-seat]') ?? null
}

function visibleBounds(root: HTMLElement, source: HTMLElement, view: Window): Bounds {
  const rootRect = rectBounds(root.getBoundingClientRect())
  const bounds: Bounds = {
    left: Math.max(0, rootRect.left), right: Math.min(view.innerWidth, rootRect.right), top: 0, bottom: view.innerHeight,
  }
  for (let node: HTMLElement | null = source; node !== null; node = node.parentElement) {
    const style = view.getComputedStyle(node)
    const rect = rectBounds(node.getBoundingClientRect())
    if (/(auto|scroll|hidden|clip)/u.test(style.overflowX)) {
      bounds.left = Math.max(bounds.left, rect.left)
      bounds.right = Math.min(bounds.right, rect.right)
    }
    if (/(auto|scroll|hidden|clip)/u.test(style.overflowY)) {
      bounds.top = Math.max(bounds.top, rect.top)
      bounds.bottom = Math.min(bounds.bottom, rect.bottom)
    }
  }
  const composer = composerSeat(root)?.getBoundingClientRect()
  if (composer !== undefined && composer.height > 0
    && composer.right > bounds.left && composer.left < bounds.right) {
    bounds.bottom = Math.min(bounds.bottom, composer.top)
  }
  return bounds
}

/**
 * Own text interactions for one positioned content area and its local surface.
 * The owning component publishes `active` from {@link snapshot} and calls
 * {@link place} after the selected surface renders.
 */
export class TextInteraction {
  private readonly state = createSnapshotStore<ActiveTextInteraction | null>(null)
  private root: HTMLElement | null = null
  private surface: HTMLElement | null = null
  private target: Target | null = null
  private input: TextInteractionInput | null = null
  private mounted = false
  private frame: number | undefined
  private pointerSelecting = false
  private keyboardSelecting = false
  private selectionChangedDuringGesture = false
  private previousRange: Range | null = null
  private readonly listeners: Array<() => void> = []
  private resize: ResizeObserver | null = null
  private mutations: MutationObserver | null = null

  /** Current owner and trigger, for component reads. */
  get snapshot(): ActiveTextInteraction | null { return this.state.getSnapshot() }

  /** Current owner source for native component reads. */
  get source(): SnapshotStore<ActiveTextInteraction | null> { return this.state }

  /**
   * Bind the content root and the absolute surface.
   * @param root - content element with `position: relative`.
   * @param surface - absolute surface inside that element.
   */
  attach(root: HTMLElement, surface: HTMLElement): void {
    this.root = root
    this.surface = surface
    if (this.mounted) this.connectObservers()
  }

  /**
   * Adopt the current dispatch face; a removed owner or new face dismisses the surface.
   * @param input - dispatch callback and live registered owner ids.
   */
  commit(input: TextInteractionInput): void {
    const previous = this.input
    this.input = input
    if (previous === null) return
    if (previous.dispatchInteraction !== input.dispatchInteraction
      || previous.registeredIds !== input.registeredIds) this.dismiss()
  }

  /** Hide the surface and forget its owner. */
  readonly dismiss = (): void => {
    this.target = null
    if (this.surface !== null) this.surface.style.visibility = 'hidden'
    this.state.set(null)
  }

  /** Read the selected text when its source is still live. @returns selected text or null. */
  readonly readText = (): string | null => {
    const root = this.root
    const current = this.target
    if (root === null || current === null || !available(root, current)) return null
    return current.selection === null ? null : selectedText(current.selection)
  }

  /** Clear the area's document selection. */
  readonly clearSelection = (): void => {
    this.root?.ownerDocument.getSelection()?.removeAllRanges()
  }

  /** Mark the area's current selection actionable, if any. */
  readonly refresh = (): void => {
    const root = this.root
    if (root === null) return
    const document = root.ownerDocument
    this.updateSelection(document, () => {})
  }

  /**
   * Position the surface over the current selection or pointer point.
   */
  place = (): void => {
    const root = this.root
    const surface = this.surface
    const current = this.target
    if (root === null || surface === null || current === null) return
    if (!available(root, current)) { this.dismiss(); return }
    const view = root.ownerDocument.defaultView
    if (view === null) return
    const visible = visibleBounds(root, current.source, view)
    let anchor: Bounds | undefined
    if (current.point === null) {
      const range = current.selection?.range
      const rects = range === undefined ? [] : [...range.getClientRects()]
      if (rects.length === 0) rects.push(range?.getBoundingClientRect() ?? current.source.getBoundingClientRect())
      anchor = firstVisibleLine(rects, visible)
    } else {
      const sourceRect = current.source.getBoundingClientRect()
      const x = sourceRect.left + current.point.x - current.source.scrollLeft
      const y = sourceRect.top + current.point.y - current.source.scrollTop
      anchor = { left: x, right: x + 1, top: y, bottom: y + 1 }
    }
    if (anchor === undefined || !intersects(anchor, visible) || visible.right <= visible.left || visible.bottom <= visible.top) {
      surface.style.visibility = 'hidden'
      return
    }
    const gap = 8
    surface.style.maxWidth = `${visible.right - visible.left}px`
    surface.style.maxHeight = `${visible.bottom - visible.top}px`
    const size = surface.getBoundingClientRect()
    const x = current.point === null
      ? (Math.max(anchor.left, visible.left) + Math.min(anchor.right, visible.right) - size.width) / 2
      : anchor.left
    const above = anchor.top - gap - size.height
    const below = anchor.bottom + gap
    const preferredY = current.point === null && above >= visible.top ? above : below
    const left = Math.max(visible.left, Math.min(x, visible.right - size.width))
    const top = Math.max(visible.top, Math.min(preferredY, visible.bottom - size.height))
    const rootRect = root.getBoundingClientRect()
    const scaleX = root.offsetWidth === 0 ? 1 : rootRect.width / root.offsetWidth
    const scaleY = root.offsetHeight === 0 ? 1 : rootRect.height / root.offsetHeight
    surface.style.left = `${(left - rootRect.left) / scaleX - root.clientLeft + root.scrollLeft}px`
    surface.style.top = `${(top - rootRect.top) / scaleY - root.clientTop + root.scrollTop}px`
    surface.style.visibility = 'visible'
  }

  /**
   * Install document listeners and layout observation.
   * @returns disposer for this attachment.
   */
  mount(): () => void {
    if (this.mounted) return () => {}
    const root = this.root
    const surface = this.surface
    if (root === null || surface === null) return () => {}
    this.mounted = true
    const document = root.ownerDocument
    const view = document.defaultView
    if (view === null) { this.mounted = false; return () => {} }
    const schedulePlacement = (): void => {
      if (this.target === null || this.frame !== undefined) return
      this.frame = view.requestAnimationFrame(() => { this.frame = undefined; this.place() })
    }
    const dispatch = (trigger: TextInteractionTrigger, next: Target, event: Event): void => {
      if (!available(root, next)) return
      const id = this.input?.dispatchInteraction({
        trigger, hasSelection: next.selection !== null,
        readText: () => next.text,
        preventDefault: () => { event.preventDefault() },
      }) ?? null
      if (id === null) return
      this.target = next
      this.state.set({ id, trigger })
      schedulePlacement()
    }
    const updateSelection = (event: Event): void => {
      if (this.pointerSelecting || this.keyboardSelecting) { this.selectionChangedDuringGesture = true; return }
      if (this.target !== null && this.target.point !== null) return
      if (this.target !== null && surface.contains(document.activeElement)) return
      const selection = readTextSelection(root, document.getSelection())
      const range = selection?.range ?? null
      if (!this.selectionChangedDuringGesture && sameRange(this.previousRange, range)) return
      this.selectionChangedDuringGesture = false
      this.previousRange = range?.cloneRange() ?? null
      this.dismiss()
      if (selection === null) return
      const text = selectedText(selection)
      if (text === null) return
      dispatch('selection', { source: selection.source, selection: { ...selection, range: selection.range.cloneRange() }, text, point: null }, event)
    }
    const insideSurface = (event: Event): boolean => event.composedPath().includes(surface)
    const pointerDown = (event: PointerEvent): void => {
      if (insideSurface(event)) return
      const selection = document.getSelection()
      this.previousRange = selection?.rangeCount === 1 ? selection.getRangeAt(0).cloneRange() : null
      this.dismiss()
      this.selectionChangedDuringGesture = false
      this.pointerSelecting = event.button === 0 && event.target instanceof Node && root.contains(event.target)
    }
    const pointerUp = (event: PointerEvent): void => {
      if (!this.pointerSelecting) return
      this.pointerSelecting = false
      updateSelection(event)
    }
    const cancel = (): void => { this.pointerSelecting = false; this.keyboardSelecting = false; this.dismiss() }
    const keyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { cancel(); return }
      if (insideSurface(event) || !(event.target instanceof Node) || !root.contains(event.target)) return
      if (event.key === 'Shift' || event.shiftKey) { this.keyboardSelecting = true; this.dismiss() }
    }
    const keyUp = (event: KeyboardEvent): void => {
      if (!this.keyboardSelecting || (event.key !== 'Shift' && event.shiftKey)) return
      this.keyboardSelecting = false
      updateSelection(event)
    }
    const contextMenu = (event: MouseEvent): void => {
      if (insideSurface(event)) return
      const element = event.target instanceof Element ? event.target : null
      const source = element?.closest<HTMLElement>('[data-text-interaction-source]')
      if (source === undefined || source === null || !root.contains(source)
        || element?.closest('[data-text-interaction-exclude], button, input, textarea, [contenteditable="true"]')) return
      this.pointerSelecting = false
      this.dismiss()
      const selected = readTextSelection(root, document.getSelection())
      const keyboard = event.clientX === 0 && event.clientY === 0
      const inSelection = selected?.source === source && (keyboard || [...selected.range.getClientRects()].some(rect =>
        event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom))
      const selection = inSelection ? selected : null
      const bounds = source.getBoundingClientRect()
      dispatch('contextmenu', {
        source, selection: selection === null ? null : { ...selection, range: selection.range.cloneRange() },
        text: selection === null ? null : selectedText(selection),
        point: {
          x: (keyboard ? 0 : event.clientX - bounds.left) + source.scrollLeft,
          y: (keyboard ? 0 : event.clientY - bounds.top) + source.scrollTop,
        },
      }, event)
    }
    document.addEventListener('selectionchange', updateSelection)
    document.addEventListener('pointerdown', pointerDown, true)
    document.addEventListener('pointerup', pointerUp)
    document.addEventListener('pointercancel', cancel)
    document.addEventListener('keydown', keyDown)
    document.addEventListener('keyup', keyUp)
    document.addEventListener('scroll', schedulePlacement, true)
    root.addEventListener('contextmenu', contextMenu)
    view.addEventListener('resize', schedulePlacement)
    view.addEventListener('blur', cancel)
    this.listeners.push(() => {
      document.removeEventListener('selectionchange', updateSelection)
      document.removeEventListener('pointerdown', pointerDown, true)
      document.removeEventListener('pointerup', pointerUp)
      document.removeEventListener('pointercancel', cancel)
      document.removeEventListener('keydown', keyDown)
      document.removeEventListener('keyup', keyUp)
      document.removeEventListener('scroll', schedulePlacement, true)
      root.removeEventListener('contextmenu', contextMenu)
      view.removeEventListener('resize', schedulePlacement)
      view.removeEventListener('blur', cancel)
      if (this.frame !== undefined) view.cancelAnimationFrame(this.frame)
      this.frame = undefined
    })
    this.connectObservers()
    return () => { this.dispose() }
  }

  /** Release listeners and observers. */
  dispose(): void {
    if (!this.mounted) return
    this.mounted = false
    for (const remove of this.listeners.splice(0)) remove()
    this.resize?.disconnect()
    this.resize = null
    this.mutations?.disconnect()
    this.mutations = null
    this.dismiss()
  }

  private connectObservers(): void {
    const root = this.root
    const surface = this.surface
    if (!this.mounted || root === null || surface === null) return
    const view = root.ownerDocument.defaultView
    if (view === null) return
    this.resize?.disconnect()
    this.mutations?.disconnect()
    let frame: number | undefined
    const schedule = (): void => {
      if (frame !== undefined) return
      frame = view.requestAnimationFrame(() => { frame = undefined; this.place() })
    }
    const resize = new ResizeObserver(schedule)
    resize.observe(root)
    resize.observe(surface)
    const composer = composerSeat(root)
    if (composer !== null) resize.observe(composer)
    const mutations = new MutationObserver((records) => {
      if (records.some(record => !surface.contains(record.target))) schedule()
    })
    mutations.observe(root, { childList: true, subtree: true, characterData: true, attributes: true })
    this.resize = resize
    this.mutations = mutations
    this.listeners.push(() => {
      resize.disconnect()
      mutations.disconnect()
      if (frame !== undefined) view.cancelAnimationFrame(frame)
    })
  }

  private updateSelection(document: Document, preventDefault: () => void): void {
    if (this.pointerSelecting || this.keyboardSelecting) { this.selectionChangedDuringGesture = true; return }
    const root = this.root
    const surface = this.surface
    if (root === null || surface === null) return
    if (this.target !== null && this.target.point !== null) return
    if (this.target !== null && surface.contains(document.activeElement)) return
    const selection = readTextSelection(root, document.getSelection())
    const range = selection?.range ?? null
    if (!this.selectionChangedDuringGesture && sameRange(this.previousRange, range)) return
    this.selectionChangedDuringGesture = false
    this.previousRange = range?.cloneRange() ?? null
    this.dismiss()
    if (selection === null) return
    const text = selectedText(selection)
    if (text === null) return
    const next: Target = { source: selection.source, selection: { ...selection, range: selection.range.cloneRange() }, text, point: null }
    if (!available(root, next)) return
    const id = this.input?.dispatchInteraction({
      trigger: 'selection', hasSelection: true,
      readText: () => text,
      preventDefault,
    }) ?? null
    if (id === null) return
    this.target = next
    this.state.set({ id, trigger: 'selection' })
  }
}
