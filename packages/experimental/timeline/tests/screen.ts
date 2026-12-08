import { Effect, Exit, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import type { Component, Renderer } from '@effect/ui'
import { BrowserHost } from '@effect/ui/html'
import { afterEach } from 'vitest'

/** A mounted native component with prop replacement and scope ownership. */
export interface NativeView<Props> {
  readonly container: HTMLDivElement
  setProps: (props: Props) => void
  unmount: () => Promise<void>
}

const mounted = new Set<() => Promise<void>>()
let key = 0

afterEach(async () => { for (const unmount of [...mounted]) await unmount() })

export async function mountNative<Props>(
  component: Component.Any,
  props: Props,
  container: HTMLDivElement = document.body.appendChild(document.createElement('div')),
): Promise<NativeView<Props>> {
  const scope = Effect.runSync(Scope.make())
  const readers = AtomRegistry.make()
  const unmount = async (): Promise<void> => {
    if (!mounted.delete(unmount)) return
    await Effect.runPromise(Scope.close(scope, Exit.void))
    readers.dispose()
    container.remove()
  }
  mounted.add(unmount)
  const program = BrowserHost.mountEffect(component as never, props, container, {
    key: String(key++),
  }) as Effect.Effect<Renderer.Root<unknown, unknown, Props>, never, Scope.Scope>
  const root = await Effect.runPromise(program.pipe(
    Scope.provide(scope), Effect.provideService(AtomRegistry.AtomRegistry, readers),
  ))
  await Effect.runPromise(root.adopted)
  return { container, setProps: (next) => { root.setProps(next) }, unmount }
}

// jsdom does not install the CSS namespace the native tooltip uses for selector ids.
if (globalThis.CSS === undefined) {
  (globalThis as { CSS?: { escape(value: string): string } }).CSS = { escape: value => value.replace(/["\\]/g, '\\$&') }
}



/** Let native rendering, commands, and subscriptions settle. */
export function settle(ms = 20): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>()
  setTimeout(() => { resolve(undefined) }, ms)
  return promise
}

/** Accessible-name element queries over one mounted container. */
export class Screen {
  constructor(readonly container: HTMLElement) {}

  private elements(role: string): HTMLElement[] {
    const tag = role === 'progressbar' ? 'progress' : role === 'region' ? 'section' : role
    return [...this.container.querySelectorAll<HTMLElement>(`[role="${role}"], ${tag}`)]
  }

  private nameOf(element: HTMLElement): string {
    return (element.getAttribute('aria-label') ?? element.textContent ?? '').trim()
  }

  /**
   * Resolve one element by role and accessible name.
   * @param role - ARIA role or tag name.
   * @param name - exact accessible name when supplied.
   * @returns the matching element.
   */
  getByRole(role: string, options: { name?: string | RegExp } = {}): HTMLElement {
    const found = this.queryAllByRole(role, options)
    if (found.length === 0) throw new Error(`no ${role} named ${String(options.name)}`)
    return found[0]!
  }

  /**
   * Resolve matching elements by role and accessible name.
   * @param role - ARIA role or tag name.
   * @param name - exact accessible name when supplied.
   * @returns every matching element.
   */
  queryAllByRole(role: string, options: { name?: string | RegExp } = {}): HTMLElement[] {
    return this.elements(role).filter(element => options.name === undefined
      || (typeof options.name === 'string' ? this.nameOf(element) === options.name : options.name.test(this.nameOf(element))))
  }

  /**
   * Read an optional element by role and name.
   * @param role - ARIA role or tag name.
   * @param name - exact accessible name when supplied.
   * @returns the element or null.
   */
  queryByRole(role: string, options: { name?: string | RegExp } = {}): HTMLElement | null {
    return this.queryAllByRole(role, options)[0] ?? null
  }

  /**
   * Read the first element whose text content contains a string.
   * @param text - exact or contained text.
   * @returns the matching element.
   */
  getByText(text: string): HTMLElement {
    const element = [...this.container.querySelectorAll<HTMLElement>('*')]
      .find(candidate => candidate.children.length === 0 && (candidate.textContent ?? '').includes(text))
    if (element === undefined) throw new Error(`no element containing ${text}`)
    return element
  }

  /**
   * Read one element by its `aria-label`.
   * @param label - exact label.
   * @returns the labelled element.
   */
  getByLabelText(label: string): HTMLElement {
    const element = this.container.querySelector<HTMLElement>(`[aria-label="${label}"]`)
    if (element === null) throw new Error(`no element labelled ${label}`)
    return element
  }

  /**
   * Read one element by its `data-testid`.
   * @param id - test id.
   * @returns the element.
   */
  getByTestId(id: string): HTMLElement {
    const element = this.container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    if (element === null) throw new Error(`no element with test id ${id}`)
    return element
  }
}
