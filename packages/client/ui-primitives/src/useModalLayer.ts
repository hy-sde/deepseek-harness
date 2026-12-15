/** Shared modal keyboard ownership and scoped focus lifetime. */
import { Mount } from '@effect/ui'
import { Dismissal } from '@effect/ui-kit'
import { Effect, Queue, Schema, Stream } from 'effect'
import { observeComposition } from './keyboard-composition.ts'
import { focusWithoutRing } from './focus.ts'

/** Active menu popups, including search controls outside the menu's ARIA row group. */
export const menuPopupSelector = '[data-menu-popup], [role="menu"]'

/** Dialog and menu elements whose document order determines foreground shortcut ownership. */
export const modalSelector = `[role="dialog"][aria-modal="true"], ${menuPopupSelector}`

const layers = new WeakMap<Document, { element: HTMLElement; close: () => void }[]>()

/**
 * Request closure of the foreground registered modal, never the layer behind a newer popup.
 * @param document - document whose modal layer stack to inspect.
 */
export function closeTopModal(document: Document): void {
  const top = layers.get(document)?.at(-1)
  if (top === undefined) return
  const foreground = [...document.querySelectorAll(modalSelector)].at(-1)
  if (foreground === top.element) top.close()
}

/**
 * Whether an anchor belongs behind the modal that currently owns keyboard input.
 * @param anchor - anchor element to check.
 * @returns true when a top modal exists and does not contain the anchor.
 */
export function isBehindModal(anchor: HTMLElement | null): boolean {
  if (anchor === null) return false
  const top = layers.get(anchor.ownerDocument)?.at(-1)
  return top !== undefined && !top.element.contains(anchor)
}

const focusable = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]'

function registerModalLayer(element: HTMLElement, close: () => void): () => void {
  const document = element.ownerDocument
  const composition = observeComposition(document)
  const previous = document.activeElement
  const stack = layers.get(document) ?? []
  layers.set(document, stack)
  const layer = { element, close }
  stack.push(layer)
  const initial = element.querySelector<HTMLElement>('[data-modal-autofocus]')
    ?? [...element.querySelectorAll<HTMLElement>(focusable)].find(item => !item.closest('[inert], [hidden]')) ?? element
  if (!element.contains(document.activeElement)) focusWithoutRing(initial)
  const keydown = (event: KeyboardEvent): void => {
    if (stack.at(-1) !== layer || event.defaultPrevented || composition.guards(event)
      || event.ctrlKey || event.altKey || event.metaKey || event.key !== 'Tab') return
    if (document.activeElement?.closest(menuPopupSelector)) return
    const items = [...element.querySelectorAll<HTMLElement>(focusable)]
      .filter(item => !item.closest('[inert], [hidden]'))
    const first = items[0] ?? element
    const last = items.at(-1) ?? element
    const atEdge = event.shiftKey ? document.activeElement === first : document.activeElement === last
    if (document.activeElement === element || !element.contains(document.activeElement) || atEdge) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }
  document.addEventListener('keydown', keydown)
  return () => {
    composition.dispose()
    const wasTop = stack.at(-1) === layer
    stack.splice(stack.indexOf(layer), 1)
    document.removeEventListener('keydown', keydown)
    if (stack.length === 0) layers.delete(document)
    if (!wasTop) return
    // Do not replace a target explicitly focused by the owner before closing.
    const active = document.activeElement
    if (active !== document.body && active !== null && !element.contains(active)) return
    const target = previous instanceof HTMLElement && previous.isConnected ? previous : stack.at(-1)?.element
    if (target !== undefined && !target.closest('[inert], [hidden]') && !isBehindModal(target)) {
      focusWithoutRing(target, { preventScroll: true })
    }
  }
}

/**
 * Native modal ownership mount. Attach to the actual dialog, and map its void
 * result to the owner's close message. Changing `open` releases/reacquires the
 * layer without remounting a retained settings panel or drawer.
 */
export const ModalLayer = Mount.makeStream('DshModalLayer', {
  args: { open: Schema.Boolean },
  beforeCommit: true,
}, (element: HTMLElement, args, changes) => {
  let acceptsEscape = true
  const capture = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      acceptsEscape = !event.repeat && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
    }
  }
  const ownership = Stream.callback<void>(queue => Effect.scoped(Effect.gen(function*() {
    let dispose = (): void => {}
    element.ownerDocument.addEventListener('keydown', capture, true)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      element.ownerDocument.removeEventListener('keydown', capture, true)
      dispose()
    }))
    yield* Stream.runForEach(changes, current => Effect.sync(() => {
      dispose()
      dispose = current.open ? registerModalLayer(element, () => { Queue.offerUnsafe(queue, undefined) }) : () => {}
    }))
  })))
  const reasons = (open: boolean): Dismissal.TrackDismissalArgs => ({
    reasons: open ? ['escape-key', 'close-watcher'] : [],
  })
  const dismissal = Dismissal.trackDismissal(element, reasons(args.open), Stream.map(changes, current => reasons(current.open)))
    .pipe(
      Stream.filter(request => request.reason !== 'escape-key' || acceptsEscape),
      Stream.map(() => undefined),
    )
  return Stream.merge(ownership, dismissal)
})
