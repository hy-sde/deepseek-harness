import { Effect, Exit, Schema, Scope } from 'effect'
import type { Component, View } from '@effect/ui'
import { BrowserHost, Html } from '@effect/ui/html'
import { afterEach } from 'vitest'

type NativeIcon<Props> = Component.Component<string, Props, void, never, never, never, Html.Elements>
const mounted = new Set<() => Promise<void>>()
let rootKey = 0

export async function cleanupNativeIcons(): Promise<void> {
  for (const dispose of [...mounted]) await dispose()
}

afterEach(cleanupNativeIcons)

/** Mount through the real native browser renderer and close its scope after the spec. */
export async function renderNativeIcon<Props>(component: NativeIcon<Props>, props: Props) {
  const scope = Effect.runSync(Scope.make())
  const container = document.createElement('div')
  document.body.append(container)
  const unmount = async () => {
    if (!mounted.delete(unmount)) return
    await Effect.runPromise(Scope.close(scope, Exit.void))
    container.remove()
  }
  mounted.add(unmount)
  const root = await Effect.runPromise(BrowserHost.mountEffect(component, props, container, {
    key: String(rootKey++),
  }).pipe(
    Scope.provide(scope),
  ))
  await Effect.runPromise(root.adopted)
  return {
    container,
    unmount,
    async rerender(next: Props) {
      root.setProps(next)
      // Pure icon views commit in the native renderer's next microtask flush.
      const { promise, resolve } = Promise.withResolvers<undefined>()
      queueMicrotask(() => { resolve(undefined) })
      await promise
    },
  }
}

/** Mount native fragments together so repeated components share one document tree. */
export function renderNativeIcons(view: (h: Html.H<never>) => View.Input<never>) {
  const Fixture = Html.component({
    name: 'IconFixture',
    props: Schema.Struct({}),
    model: Schema.Void,
    message: Schema.Never,
  }).make({
    init: () => undefined,
    update: $ => $.model,
    view: h => h.span.style({ display: 'contents' }).children(view(h)),
  })
  return renderNativeIcon(Fixture, {})
}
