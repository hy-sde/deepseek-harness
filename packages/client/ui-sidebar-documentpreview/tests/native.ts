import type { Component, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { afterEach } from 'vitest'
import { mountComponent } from '@deepseek-ai/dsh-client-test-runtime'

/** A mounted native component with prop replacement and scope ownership. */
export interface NativeView<Props> {
  readonly container: HTMLDivElement
  setProps: (props: Props) => void
  unmount: () => Promise<void>
}

const mounted = new Set<() => Promise<void>>()

/** Let native rendering, commands, and subscriptions settle. */
export async function settle(ms = 30): Promise<void> {
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, ms))
}

afterEach(async () => {
  for (const unmount of [...mounted]) await unmount()
})

/**
 * Mount a native component into a real document with its own AtomRegistry.
 * @param component - native component.
 * @param props - its initial props.
 * @param container - optional pre-existing container.
 * @returns the mounted view.
 */
export async function mountNative<Props extends object>(
  component: Component.Any,
  props: Props,
  container: HTMLDivElement = document.body.appendChild(document.createElement('div')),
): Promise<NativeView<Props>> {
  const mount = await mountComponent<Props>(component as never, props, { container })
  const unmount = async (): Promise<void> => {
    if (!mounted.delete(unmount)) return
    await mount.dispose()
  }
  mounted.add(unmount)
  return {
    container: mount.container as HTMLDivElement,
    setProps: (props) => { mount.setProps(props) },
    unmount,
  }
}

/**
 * Mount a native view built by a fixture component.
 * @param view - builder using the fixture's helper.
 * @param props - the fixture's props.
 * @returns the mounted view.
 */
export function mountView(view: (h: Html.H<never>) => View.Content<never>, props: object = {}) {
  const Fixture = Html.component({
    name: 'PreviewFixture',
    props: Schema.Struct({}),
    model: Schema.Void,
    message: Schema.Never,
  }).make({
    init: () => undefined,
    update: $ => $.model,
    view,
  })
  return mountNative(Fixture, props)
}

/**
 * Poll until an assertion holds.
 * @param check - assertion to retry.
 * @param timeoutMs - maximum wait.
 */
export async function until(check: () => void, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let last: unknown
  for (;;) {
    try {
      check()
      return
    } catch (error) {
      last = error
      if (Date.now() >= deadline) throw last
      await settle(10)
    }
  }
}
