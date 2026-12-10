// @vitest-environment jsdom
/**
 * Mount one native component directly and query the DOM it draws, standing in
 * for the React Testing Library render these specs used before the renderer
 * migration: the view spreads the DOM Testing Library queries over the mount
 * container, and `setProps` re-renders it in place.
 */
import { within } from '@testing-library/dom'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'

/** A mounted component: its container, the queries over it, and its lifecycle. */
export type NativeView<Props extends object> =
  & ReturnType<typeof within>
  & {
    readonly container: HTMLElement
    /** Replace every prop and flush the renderer's work. */
    setProps(next: Props): Promise<void>
    /** Unmount the tree and release its AtomRegistry. */
    unmount(): Promise<void>
  }

/** Views a spec mounted, disposed together as the React Testing Library cleanup did. */
const mounted: { dispose(): Promise<void> }[] = []

/**
 * Mount a component into a caller-owned container and register it for cleanup.
 * @param component - the native component definition.
 * @param props - its data props.
 * @param container - the element the renderer draws into.
 * @returns the mount handle.
 */
export async function mountInto<Props extends object>(component: unknown, props: Props, container: HTMLElement) {
  const mount = await mountComponent(component as never, props, { container })
  mounted.push(mount)
  return mount
}

/**
 * Mount a component into a fresh container appended to the document.
 * @param component - the native component definition.
 * @param props - its data props.
 * @returns the mounted view.
 */
export async function renderNative<Props extends object>(
  component: unknown,
  props: Props,
): Promise<NativeView<Props>> {
  const container = document.createElement('div')
  document.body.append(container)
  const mount = await mountInto(component, props, container)
  return {
    ...within(mount.container),
    container: mount.container,
    setProps: async (next: Props) => {
      mount.setProps(next)
      await settle()
    },
    unmount: () => mount.dispose(),
  }
}

/** Unmount every view a spec mounted. */
export async function cleanupMounts(): Promise<void> {
  for (const mount of mounted.splice(0)) await mount.dispose()
}

/**
 * Run one mutation and let the native renderer flush it, as React's `act` did
 * for the mounts these specs used before the migration.
 * @param run - the mutation, which may be asynchronous.
 * @returns completion of the flush.
 */
export async function act<T>(run: () => T | Promise<T>): Promise<T> {
  const value = await run()
  await settle()
  return value
}
