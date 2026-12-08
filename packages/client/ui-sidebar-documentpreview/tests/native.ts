import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import type { Component, Renderer, View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { BrowserHost } from '@effect/ui/html'
import { Schema } from 'effect'
import { afterEach } from 'vitest'

/** A mounted native component with prop replacement and scope ownership. */
export interface NativeView<Props> {
  readonly container: HTMLDivElement
  readonly root: { adopted: Effect.Effect<unknown>; setProps: (props: Props) => void }
  setProps: (props: Props) => void
  unmount: () => Promise<void>
}

const mounted = new Set<() => Promise<void>>()
let key = 0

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
export async function mountNative<Props>(
  component: Component.Any,
  props: Props,
  container: HTMLDivElement = document.body.appendChild(document.createElement('div')),
): Promise<NativeView<Props>> {
  const scope = Effect.runSync(Scope.make())
  const registry = AtomRegistry.make()
  const unmount = async (): Promise<void> => {
    if (!mounted.delete(unmount)) return
    registry.dispose()
    await Effect.runPromise(Scope.close(scope, Exit.void))
    container.remove()
  }
  mounted.add(unmount)
  const program = BrowserHost.mountEffect(component as never, props, container, {
    key: String(key++),
  }) as Effect.Effect<Renderer.Root<unknown, unknown, Props>, never, Scope.Scope>
  const root = await Effect.runPromise(program.pipe(
    Scope.provide(scope),
    Effect.provideService(AtomRegistry.AtomRegistry, registry),
  ))
  await Effect.runPromise(root.adopted)
  return {
    container,
    root,
    setProps: (props) => { root.setProps(props) },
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
