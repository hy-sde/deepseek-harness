// Test-only native mount helpers for the Models settings specs.
import { mountComponent, settle as harnessSettle } from '@deepseek-ai/dsh-client-test-runtime'
import { fireEvent, screen, waitFor, within } from '@testing-library/dom'

export { fireEvent, screen, waitFor, within }

/** Let the native renderer, commands and controlled-property restoration settle. */
export async function settle(): Promise<void> {
  await harnessSettle()
}

/** One mounted native component with reusable DOM interactions. */
export interface NativeRender<Props extends object> {
  readonly container: HTMLElement
  setProps(props: Props): Promise<void>
  rerender(props: Props): Promise<void>
  unmount(): Promise<void>
}

/**
 * Mount a native component with its own AtomRegistry and bound sources.
 * @param component - the component definition.
 * @param props - component props; observable `sources` bind to atoms.
 * @returns the mounted container and controls.
 */
export async function renderNative<Props extends object>(
  component: unknown,
  props: Props,
): Promise<NativeRender<Props>> {
  const mounted = await mountComponent(component as never, props, {})
  return {
    container: mounted.container,
    setProps: async (next) => { mounted.setProps(next); await settle() },
    rerender: async (next) => { mounted.setProps(next); await settle() },
    unmount: () => mounted.dispose(),
  }
}

/** Set an input's value and send the native `input` event a controlled field listens for. */
export function edit(element: Element, value: string): void {
  fireEvent.input(element, { target: { value } })
}

/** Change a checkbox/switch native state. */
export function check(element: Element, checked: boolean): void {
  fireEvent.change(element, { target: { checked } })
}

/** Remove every mounted container between tests. */
export function cleanupDom(): void {
  document.body.replaceChildren()
}
