/**
 * Application mount through a dependency fiber, so replacing `effectRenderer`
 * remounts the application. Shared by `AppWebEntry` and the test carrier.
 * @module @deepseek-ai/dsh-client-web/src/mount
 */
import type { Context } from '@deepseek-ai/cordis'
import { DocumentStyles } from '@deepseek-ai/dsh-client-ui-renderer/src/client/styles/document-styles.ts'
import { buildFrameRenderProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/effect-assembly.ts'
import type { } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { } from '@deepseek-ai/dsh-client-ui-layout/client'

/**
 * Mount the Effect application root into `container` through a dependency
 * fiber on `effectRenderer`: the mount effect installs when the service is
 * provided and reinstalls when it is replaced.
 *
 * The Effect renderer mounts the registered 'root' component. Static compiled
 * library stylesheets install with it, and the layout owner's frame facts flow
 * into the mounted root as props (viewport measurement, drag callbacks,
 * transition state). `layout` is optional: boot machinery rosters mount
 * without a layout owner, and the facts then arrive only when one appears.
 * @param ctx - booted root Context.
 * @param container - application mount point.
 * @returns resolves once the dependency fiber exists; with `effectRenderer`
 * already provided (as after `bootClient`) the mount effect is installed by
 * then, otherwise it installs when the service arrives.
 */
export async function mountClient(ctx: Context, container: HTMLElement): Promise<void> {
  await ctx.inject(['effectRenderer', 'modules', 'slots'], (scope) => {
    // Compiled static-library stylesheets travel outside the Effect tree;
    // they install once per application mount and dispose with it.
    const styles = new DocumentStyles(container.ownerDocument.head, scope.modules)
    // The first draw needs the frame facts already resolved: the view reads
    // `cols` unconditionally, and a crashed view stands as an empty fallback.
    const layout = scope.get('layout')
    if (layout !== undefined) {
      // Resolve the frame width before the first draw: the mounting box is the
      // authoritative frame once laid out, and the viewport is the sane answer
      // when layout has not happened yet (an observer-less host or first paint).
      const measured = container.getBoundingClientRect().width
      const initialWidth = measured > 0 ? measured : window.innerWidth
      if (initialWidth > 0) layout.setViewport(initialWidth)
    }
    const root = scope.effectRenderer.mount('root', container, {
      ...buildFrameRenderProps(scope.slots.slotOutletFace()),
      ...(layout !== undefined ? layout.frameProps.getSnapshot() : {}),
    })
    styles.mount()
    scope.effect(() => root.dispose, 'web boot: application mount')
    if (layout === undefined) return
    const observer = new ResizeObserver((entries) => {
      const width = entries.at(-1)?.contentRect.width
      if (width !== undefined && width > 0) layout.setViewport(width)
    })
    observer.observe(container)
    const pushFacts = () => {
      root.setProps({ ...layout.frameProps.getSnapshot() })
    }
    pushFacts()
    const disposeFacts = layout.frameProps.subscribe(pushFacts)
    scope.effect(() => () => {
      observer.disconnect()
      disposeFacts()
    }, 'web boot: frame facts wiring')
  })
}
