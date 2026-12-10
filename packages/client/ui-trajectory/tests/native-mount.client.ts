// @vitest-environment jsdom
/**
 * Native mount helpers for the trajectory specs: the package's views are plain
 * Effect UI view functions (`View(h, props)`), so a spec mounts a fixture
 * component that renders one and hands it the view's props.
 */
import { afterEach } from 'vitest'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/props.ts'
import { mountComponent, settle, type ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'

const mounts: { dispose(): Promise<void> }[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
})

/**
 * Mount a view function with the props it would receive from its owner.
 * @param props - the view's props (replaceable through the mount's `setProps`).
 * @param view - the view function under test.
 * @returns the native mount; `container` is the rendered root's host element.
 */
export async function mountView<Props extends object>(
  props: Props,
  view: (h: Html.H<never>, props: Props) => View.Content<never>,
): Promise<ComponentMount<Props>> {
  const Fixture = Html.component({
    name: 'TrajectorySpecFixture',
    props: componentProps<Props>(),
    model: Schema.Struct({}),
    message: Schema.Never,
  }).make({
    init: () => ({}),
    update: $ => $.model,
    view: h => view(h as never, h.props),
  })
  const mount = await mountComponent(Fixture as never, props)
  await settle()
  mounts.push(mount)
  return mount
}
