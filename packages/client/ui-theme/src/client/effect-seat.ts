/** Effect-reader seat for the theme domain (see client/index.ts for the React face). */
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ThemeRuntime, ThemeSnapshot } from './index.ts'

/**
 * Theme snapshot source for Effect readers. `ThemeRuntime` publishes the
 * `theme/change` Cordis event only, so the read face rides it; the snapshot
 * identity is the runtime's own immutable one.
 * @param theme - the installed theme runtime (`ctx.theme`).
 * @param ctx - Cordis context carrying the `theme/change` event.
 * @returns the Effect-reader theme source.
 */
export function themeSource(
  theme: ThemeRuntime,
  ctx: Pick<ThemeRuntime['ctx'], 'on'>,
): ObservableSnapshot<ThemeSnapshot> {
  return {
    getSnapshot: () => theme.getTheme(),
    subscribe: fn => ctx.on('theme/change', fn),
  }
}
