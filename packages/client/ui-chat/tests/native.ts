/** Native component mount harness for Chat specs. */
import { mountComponent, settle as settleRenderer } from '@deepseek-ai/dsh-client-test-runtime'

/** One live native mount. */
export interface NativeMount {
  /** Mount container; its subtree is the component's output. */
  readonly container: HTMLElement
  /** Unmount and release the renderer's AtomRegistry. */
  dispose(): Promise<void>
}

/**
 * Mount one native component through the shared test runtime, which binds
 * observable `sources`/`keyedSources` props to atoms the component reads.
 * `mountComponent`'s published parameter type cannot express a `.make()`
 * component (the generic inference collapses to `unknown` members), so the
 * cast stays in this one helper rather than at every call site.
 * @param component - native component definition.
 * @param props - mount-time data props.
 * @returns the live mount.
 */
export async function mountNative(component: object, props: object): Promise<NativeMount> {
  return mountComponent(component as never, props as never)
}

/** Let native render, commands, and timers settle. */
export async function settle(ms = 40): Promise<void> {
  await settleRenderer()
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, ms))
}

/** Dispatch a bubbling click on one element. */
export function click(element: Element | null | undefined): void {
  element?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

/** Copy all text the container renders. */
export function text(container: HTMLElement): string {
  return container.textContent ?? ''
}
