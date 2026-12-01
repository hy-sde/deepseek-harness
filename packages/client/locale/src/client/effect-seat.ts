/** Effect-reader seat for the locale domain (see client/index.ts for the React face). */
import type { LocaleFace, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'

/** Locale seat face: the revision snapshot plus the namespace `t` binder. */
export interface LocaleSeat {
  /** Locale revision snapshot; increments on every locale switch. */
  snapshot: ObservableSnapshot<{ revision: number }>
  /** The namespace-bound `t` seat (same reference the React seat receives). */
  bind(ns: string): Translate
}

/**
 * Locale seat for Effect readers. `LocaleFace` is already an observable
 * snapshot source, so this is a projection, not a wrapper: the `t` seat is
 * re-bound onto the face's live revision subscription by the readers.
 * @param locale - the installed locale face (`ctx.locale`).
 * @returns the Effect-reader locale seat.
 */
export function localeSource(locale: LocaleFace): LocaleSeat {
  return {
    snapshot: locale,
    bind: ns => locale.bind(ns),
  }
}
