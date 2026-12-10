/** Native mount and DOM-query helpers for ui-tool specs. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { View } from '@effect/ui'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ContextMenuPart } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import {
  mountComponent, settle, type ComponentMount,
} from '@deepseek-ai/dsh-client-test-runtime'

export { settle } from '@deepseek-ai/dsh-client-test-runtime'

/**
 * A pure native builder: the component-level equivalent of a view function.
 * The content requirement stays open because the views under test pull
 * renderers from the mounted tree, whose requirement type is not `never`.
 */
export type ViewBuilder<Props extends object> = (h: Html.H<never>, props: Props) => View.Content<never, unknown>

/** The props-independent part of a mount: all a cleanup list needs to release it. */
export type MountHandle = Pick<ComponentMount<object>, 'container' | 'dispose'>

/** File gesture for a direct fixture whose menu never opens: decorates nothing. */
export const noFileGesture: ContextMenuPart = builder => builder

/**
 * Wrap one pure builder as a mountable native component.
 * @param name - component name for diagnostics.
 * @param build - the builder to run with the mounted props.
 * @returns the mountable component.
 */
export function builderComponent<Props extends object>(name: string, build: ViewBuilder<Props>) {
  return Html.component({
    name,
    props: componentProps<Props>(),
    model: Schema.Null,
    message: Schema.Never,
  }).make({ init: () => null, update: $ => $.model, view: h => build(h as Html.H<never>, h.props) as View.Content<never> })
}

/**
 * Mount one pure builder as a native component.
 * @param name - component name for diagnostics.
 * @param build - the builder under test.
 * @param props - its data props.
 * @returns the live mount.
 */
export function mountView<Props extends object>(
  name: string,
  build: ViewBuilder<Props>,
  props: Props,
): Promise<ComponentMount<Props>> {
  return mountComponent(builderComponent(name, build) as never, props)
}

/** Dispatch a bubbling, cancelable click. */
export function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

/** Dispatch a bubbling keydown. */
export function keydown(element: Element | null | undefined, key: string): void {
  element?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

/** Render all text below one element. */
export function text(element: Element): string {
  return element.textContent ?? ''
}

/** Collapse whitespace the way a reader sees inline text. */
export function squash(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/gu, ' ').trim()
}

/** The first element whose whole text equals `value`. */
export function findText(container: Element, value: string): Element | undefined {
  const wanted = squash(value)
  for (const element of container.querySelectorAll('*')) {
    if (squash(element.textContent) === wanted) return element
  }
  return undefined
}

/** Every leaf element whose text equals `value` (one per visible copy). */
export function allText(container: Element, value: string): Element[] {
  const wanted = squash(value)
  return [...container.querySelectorAll('*')]
    .filter(element => element.children.length === 0 && squash(element.textContent) === wanted)
}

/** The first element whose text equals `value` verbatim (whitespace preserved). */
export function findRaw(container: Element, value: string): Element | undefined {
  for (const element of container.querySelectorAll('*')) {
    if (element.textContent === value) return element
  }
  return undefined
}

/** A button by its visible label. */
export function button(container: Element, label: string): HTMLElement | undefined {
  return [...container.querySelectorAll<HTMLElement>('button')]
    .find(element => (element.getAttribute('aria-label') ?? element.textContent) === label)
}

/** The disclosure trigger of a row, by its expanded state when given. */
export function disclosure(container: Element, expanded?: boolean): HTMLElement | undefined {
  const row = container.querySelector<HTMLElement>('[data-disclosure-row][role="button"]')
  if (row === null) return undefined
  if (expanded !== undefined && row.getAttribute('aria-expanded') !== String(expanded)) return undefined
  return row
}

/** Poll the rendered tree until `read` returns a value. */
export async function until<T>(read: () => T | null | undefined, what: string): Promise<T> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = read()
    if (value !== null && value !== undefined) return value
    await settle()
  }
  throw new Error(`timed out waiting for ${what}`)
}
