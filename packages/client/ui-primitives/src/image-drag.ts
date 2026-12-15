/** Image gestures delegate file preparation and transport to the owning feature. */
import type { FileDragActions, FileDragSource, PreparedFileDrag } from './file-drag-actions.ts'

interface Preparation { abort: AbortController; prepared?: PreparedFileDrag; failed: boolean }

/**
 * Bind original-file gestures for the mounted image; release every listener and preparation on disposal.
 * @param image - image element receiving the gestures.
 * @param actions - drag preparation, start, and failure callbacks.
 * @param src - image source URL.
 * @param name - suggested file name.
 * @param original - original file, when known.
 * @param resourceAddress - owning resource address, when known.
 * @returns disposer that releases every listener and preparation.
 */
export function bindImageDrag(
  image: HTMLImageElement, actions: FileDragActions, src: string, name: string, original?: File, resourceAddress?: string,
): () => void {
  const source: FileDragSource = original === undefined
    ? { kind: 'url', url: src, name, mediaType: '', resourceAddress }
    : { kind: 'blob', blob: original, name, mediaType: original.type, resourceAddress }
  let state: Preparation | undefined
  let dragged = false
  const window = image.ownerDocument.defaultView
  if (window === null) throw new Error('image drag requires a window')
  const release = (): void => {
    const previous = state
    state = undefined
    previous?.abort.abort()
    previous?.prepared?.release()
  }
  const prepare = (): void => {
    if (src === '' || state !== undefined) return
    const current: Preparation = { abort: new AbortController(), failed: false }
    state = current
    window.addEventListener('pointerup', (event) => { if (event.target !== image) release() }, { signal: current.abort.signal })
    window.addEventListener('blur', release, { once: true, signal: current.abort.signal })
    void actions.prepare(source, current.abort.signal).then((prepared) => {
      if (current.abort.signal.aborted) prepared.release()
      else current.prepared = prepared
    }, (_error: unknown) => { current.failed = true })
  }
  const intent = (event: PointerEvent): void => {
    if (!event.defaultPrevented && image.draggable && (resourceAddress === undefined || event.type === 'pointerdown')) prepare()
  }
  const down = (event: PointerEvent): void => { dragged = false; if (event.button === 0) intent(event) }
  const leave = (event: PointerEvent): void => { if (event.buttons !== 1) release() }
  const start = (event: DragEvent): void => {
    if (event.defaultPrevented || src === '') return
    dragged = true
    const current = state
    if (current?.prepared !== undefined) {
      if (event.dataTransfer === null || !current.prepared.start(event.dataTransfer, image)) { event.preventDefault(); release() }
      return
    }
    const url = new URL(src, window.location.href)
    if (original === undefined && (url.protocol === 'https:' || url.protocol === 'http:') && url.origin !== window.location.origin) return
    event.preventDefault()
    if (current?.failed === true) { actions.reportFailure(); release() }
    prepare()
  }
  const click = (event: MouseEvent): void => {
    if (event.detail === 0) { dragged = false; return }
    if (!dragged) return
    event.preventDefault(); event.stopPropagation(); dragged = false
  }
  image.addEventListener('pointerenter', intent)
  image.addEventListener('pointerdown', down)
  image.addEventListener('pointerleave', leave)
  image.addEventListener('dragstart', start)
  image.addEventListener('dragend', release)
  image.addEventListener('click', click, true)
  return () => {
    release()
    image.removeEventListener('pointerenter', intent)
    image.removeEventListener('pointerdown', down)
    image.removeEventListener('pointerleave', leave)
    image.removeEventListener('dragstart', start)
    image.removeEventListener('dragend', release)
    image.removeEventListener('click', click, true)
  }
}
