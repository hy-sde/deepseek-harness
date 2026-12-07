// @vitest-environment jsdom
/** Mount one native component with the renderer's own AtomRegistry, as production does. */
import { mountComponent } from '@deepseek-ai/dsh-client-test-runtime'


/** The latest mounted container. */
let activeContainer: HTMLElement | undefined
const mounted: { dispose(): Promise<void> }[] = []

export interface NativeMount {
  container: HTMLDivElement
  dispose(): Promise<void>
}

/**
 * @param component - native component to mount.
 * @param props - its complete data props.
 * @param container - optional existing host element.
 * @returns the mount container and a disposer.
 */
export async function mountNative(component: Parameters<typeof mountComponent>[0], props: object,
  container?: HTMLElement): Promise<NativeMount> {
  const mount = await mountComponent(component, props as never, container === undefined ? {} : { container })
  activeContainer = mount.container
  const handle = { container: mount.container, dispose: () => mount.dispose() }
  mounted.push(handle)
  return handle
}

/** Let the renderer flush its microtasks. */
export async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 0))
}

/** Flush the renderer after a direct store write. */
export async function act(run: () => void): Promise<void> {
  run()
  await settle()
}

/** Query helpers mirror the RTL subset the package specs use. */

function root(): HTMLElement {
  if (activeContainer === undefined) throw new Error('native query before mount')
  return document.body
}

function labelled(rootElement: HTMLElement, label: string): HTMLInputElement | undefined {
  return [...rootElement.querySelectorAll('input, select, textarea')].find((element) => {
    const id = element.getAttribute('id')
    if (id !== null && [...rootElement.querySelectorAll(`label[for="${id}"]`)].some(node => node.textContent?.includes(label))) return true
    const owner = element.closest('label')
    return owner?.textContent?.includes(label) === true
  }) as HTMLInputElement | undefined
}

function role(element: Element): string | null {
  const explicit = element.getAttribute('role')
  if (explicit !== null) return explicit
  if (element instanceof HTMLButtonElement) return 'button'
  if (element instanceof HTMLAnchorElement) return 'link'
  if (/^H[1-6]$/.test(element.tagName)) return 'heading'
  if (element instanceof HTMLInputElement && element.type === 'checkbox') return 'checkbox'
  if (element.tagName === 'TABLE') return 'table'
  if (element.tagName === 'TR') return 'row'
  if (element.tagName === 'SECTION') return 'region'
  return null
}

function named(element: Element, name: string | RegExp | undefined): boolean {
  if (name === undefined) return true
  const label = element instanceof HTMLInputElement
    ? element.closest('label')?.textContent ?? ''
    : ''
  const cells = element.tagName === 'TR'
    ? [...element.querySelectorAll('th, td')].map(cell => cell.textContent ?? '').join(' ')
    : ''
  const text = [element.getAttribute('aria-label'), element.textContent, label, cells].filter(Boolean).join(' ')
  return typeof name === 'string' ? text.includes(name) : name.test(text)
}

export const screen = {
  getByLabelText(label: string): HTMLElement {
    const found = labelled(root(), label)
    if (found === undefined) throw new Error(`no labelled control "${label}"`)
    return found
  },
  queryByLabelText(label: string): HTMLElement | null { return labelled(root(), label) ?? null },
  getByText(text: string): HTMLElement {
    const found = [...root().querySelectorAll('*')].find(node => node.children.length === 0 && node.textContent === text)
    if (found === undefined) throw new Error(`no text "${text}"`)
    return found as HTMLElement
  },
  queryByText(text: string): HTMLElement | null {
    return ([...root().querySelectorAll('*')].find(node => node.children.length === 0 && node.textContent === text) as HTMLElement | undefined) ?? null
  },
  async findByText(text: string): Promise<HTMLElement> {
    return waitFor(() => screen.getByText(text))
  },
  getAllByText(text: string): HTMLElement[] {
    return [...root().querySelectorAll('*')].filter(node => node.children.length === 0 && node.textContent === text) as HTMLElement[]
  },
  getByRole(roleName: string, options?: { name?: string | RegExp }): HTMLElement {
    const found = [...root().querySelectorAll('*')].find(element => role(element) === roleName && named(element, options?.name))
    if (found === undefined) throw new Error(`no role "${roleName}"`)
    return found as HTMLElement
  },
  queryByRole(roleName: string, options?: { name?: string | RegExp }): HTMLElement | null {
    return ([...root().querySelectorAll('*')].find(element => role(element) === roleName && named(element, options?.name)) as HTMLElement | undefined) ?? null
  },
  getAllByRole(roleName: string, options?: { name?: string | RegExp }): HTMLElement[] {
    return [...root().querySelectorAll('*')]
      .filter(element => role(element) === roleName && named(element, options?.name)) as HTMLElement[]
  },
}

export const fireEvent = {
  click(element: Element): void { (element as HTMLElement).click() },
  change(element: HTMLElement, init: { target: { value: string } }): void {
    if (element instanceof HTMLInputElement) element.value = init.target.value
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.dispatchEvent(new Event('change', { bubbles: true }))
  },
}

/** Track the mounted container for the screen helpers. */
export function activate(container: HTMLElement): void { activeContainer = container }




/** Dispose every mount created through this helper. */
export async function cleanup(): Promise<void> {
  for (const mount of mounted.splice(0)) await mount.dispose()
}


/** Poll until an assertion or query succeeds. */
export async function waitFor<T>(read: () => T, timeoutMs = 1000): Promise<T> {
  const started = Date.now()
  for (;;) {
    try { return read() } catch (error) {
      if (Date.now() - started > timeoutMs) throw error
      await new Promise(resolve => setTimeout(() => { resolve(undefined) }, 5))
    }
  }
}

/** Dispatch one keydown on an element (or the document). */
export function keyDown(target: Element | Document, init: { key: string }): void {
  const event = new KeyboardEvent('keydown', { key: init.key, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
}
