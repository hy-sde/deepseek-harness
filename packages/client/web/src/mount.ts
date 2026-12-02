/**
 * Application mount through a dependency fiber, so replacing `uiRenderer`
 * remounts the application. Shared by `AppWebEntry` and the test carrier.
 * @module @deepseek-ai/dsh-client-web/src/mount
 */
import type { Context } from '@deepseek-ai/cordis'
import type { } from '@deepseek-ai/dsh-client-ui-renderer/client'

/**
 * Milliseconds the seat wait allows before giving up. Hydration normally
 * commits within the first animation frame; the cap covers slow compositions,
 * not indefinite waiting.
 */
const SEAT_WAIT_TIMEOUT_MS = 5_000

/**
 * Mount the UI renderer into `container` through a dependency fiber on
 * `uiRenderer`: the mount effect installs when the service is provided and
 * reinstalls when it is replaced.
 * @param ctx - booted root Context.
 * @param container - application mount point.
 * @returns resolves once the dependency fiber exists; with `uiRenderer`
 * already provided (as after `bootClient`) the mount effect is installed by
 * then, otherwise it installs when the service arrives.
 */
export async function mountClient(ctx: Context, container: HTMLElement): Promise<void> {
  const mounted = ctx.inject(['uiRenderer'], (scope) => {
    scope.effect(() => scope.uiRenderer.mount(container), 'web boot: application mount')
  })
  await mounted
  await mountEffectSeat(ctx)
}

/**
 * Mount the Effect seat ('shell.effect') after the React application, through
 * the same dependency-fiber discipline: the mount installs when the
 * `effectRenderer` service is provided and dies with the boot fiber.
 *
 * The seat element is rendered by the React tree, whose hydration commit
 * lands after the inject fiber resolves, so the wait observes the DOM with a
 * MutationObserver (event-driven, no macrotask polling) and gives up loudly
 * once `SEAT_WAIT_TIMEOUT_MS` passes.
 * @param ctx - booted root Context.
 */
async function mountEffectSeat(ctx: Context): Promise<void> {
  const container = await seatElement()
  if (container === null) return
  if (ctx.get('effectRenderer')?.hasEntry('shell.effect') === false) return
  await ctx.inject(['effectRenderer'], (scope) => {
    scope.effect(() => scope.effectRenderer.mount('shell.effect', container).dispose, 'web boot: effect seat mount')
  })
}

/**
 * Wait for the Effect seat element through a MutationObserver over
 * `documentElement`, covering elements present now and added later.
 * @returns the seat element, or null once `SEAT_WAIT_TIMEOUT_MS` passes
 * without one (reported in development).
 */
function seatElement(): Promise<HTMLElement | null> {
  return new Promise((resolvePromise) => {
    const found = document.querySelector<HTMLElement>('[data-shell-effect]')
    if (found !== null) {
      resolvePromise(found)
      return
    }
    const observer = new MutationObserver(() => {
      const added = document.querySelector<HTMLElement>('[data-shell-effect]')
      if (added === null) return
      observer.disconnect()
      clearTimeout(timer)
      resolvePromise(added)
    })
    observer.observe(document.documentElement, { childList: true, subtree: true })
    const timer = setTimeout(() => {
      observer.disconnect()
      console.error(`web boot: effect seat element [data-shell-effect] not found within ${SEAT_WAIT_TIMEOUT_MS}ms`)
      resolvePromise(null)
    }, SEAT_WAIT_TIMEOUT_MS)
  })
}
