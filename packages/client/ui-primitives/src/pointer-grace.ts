/** Time allowed to cross the visual gap between an anchor and its popup. */
export const POINTER_GRACE_MS = 200

export interface PointerGrace {
  arm: () => void
  cancel: () => void
}

/** Create a pointer grace timer. The owning native Mount must finalize `cancel`. */
export function createPointerGrace(close: () => void): PointerGrace {
  let timer: number | undefined
  const cancel = () => {
    window.clearTimeout(timer)
    timer = undefined
  }
  return {
    cancel,
    arm: () => {
      cancel()
      timer = window.setTimeout(() => { timer = undefined; close() }, POINTER_GRACE_MS)
    },
  }
}
