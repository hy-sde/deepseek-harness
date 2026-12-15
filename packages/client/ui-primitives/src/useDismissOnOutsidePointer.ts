/**
 * Attach outside-pointer dismissal for a native trigger and optional portaled surface.
 * @param root - trigger root whose own pointer events are ignored.
 * @param dismiss - called on an outside pointerdown.
 * @param portal - resolves the optional portaled surface treated as inside.
 * @returns disposer that removes the listener.
 */
export function listenForOutsidePointer(
  root: HTMLElement,
  dismiss: () => void,
  portal?: () => HTMLElement | null,
): () => void {
  const closeOutside = (event: PointerEvent) => {
    const path = event.composedPath()
    const surface = portal?.()
    if (!path.includes(root) && (surface == null || !path.includes(surface))) dismiss()
  }
  root.ownerDocument.addEventListener('pointerdown', closeOutside)
  return () => { root.ownerDocument.removeEventListener('pointerdown', closeOutside) }
}
