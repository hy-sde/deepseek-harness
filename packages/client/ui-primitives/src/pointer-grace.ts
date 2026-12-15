/** Time allowed to cross the visual gap between an anchor and its popup. */
export const POINTER_GRACE_MS = 200

/** Timer that delays closing a popup while the pointer crosses the gap. */
export interface PointerGrace {
  /** Start the grace period, replacing any pending close. */
  arm: () => void
  /** Cancel a pending close. */
  cancel: () => void
}

/**
 * Create a pointer grace timer. The owning native Mount must finalize `cancel`.
 * @param close - called after the grace period expires.
 * @returns the timer with arm and cancel controls.
 */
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
