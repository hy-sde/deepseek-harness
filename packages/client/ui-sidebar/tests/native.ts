/** DOM query and event helpers for native-mounted sidebar specs. */
import { settle } from '@deepseek-ai/dsh-client-test-runtime'

export { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'

/** Match a role name and optional accessible-name text. */
function matches(element: Element, role: string, name?: string | RegExp): boolean {
  let roleName = element.getAttribute('role')
  if (roleName === null) {
    if (element instanceof HTMLButtonElement) roleName = 'button'
    else if (element instanceof HTMLAnchorElement) roleName = 'link'
    else if (element instanceof HTMLInputElement) roleName = element.type === 'checkbox' ? 'checkbox' : 'textbox'
    else if (element instanceof HTMLHeadingElement) roleName = 'heading'
    else if (element.tagName === 'NAV') roleName = 'navigation'
    else if (element.tagName === 'DIALOG') roleName = 'dialog'
  }
  if (roleName !== role) return false
  if (name === undefined) return true
  const label = element.getAttribute('aria-label') ?? ''
  const text = [label, element.textContent ?? ''].join(' ')
  return typeof name === 'string' ? text.includes(name) : name.test(text)
}

/**
 * Query one role within a root.
 * @param root - query root.
 * @param role - browser or explicit role.
 * @param name - accessible-name text or pattern.
 * @returns the first match, or null.
 */
export function queryByRole(root: ParentNode, role: string, name?: string | RegExp): HTMLElement | null {
  return [...root.querySelectorAll('*')].find(element => matches(element, role, name)) as HTMLElement | undefined ?? null
}

/**
 * Query one role within a root, failing when absent.
 * @param root - query root.
 * @param role - browser or explicit role.
 * @param name - accessible-name text or pattern.
 * @returns the match.
 */
export function getByRole(root: ParentNode, role: string, name?: string | RegExp): HTMLElement {
  const found = queryByRole(root, role, name)
  if (found === null) throw new Error(`no role "${role}"${name === undefined ? '' : ` named ${String(name)}`}`)
  return found
}

/**
 * Query every match of a role within a root.
 * @param root - query root.
 * @param role - browser or explicit role.
 * @param name - accessible-name text or pattern.
 * @returns the matches.
 */
export function getAllByRole(root: ParentNode, role: string, name?: string | RegExp): HTMLElement[] {
  return [...root.querySelectorAll('*')].filter(element => matches(element, role, name)) as HTMLElement[]
}

/**
 * Query the first element whose own text is exactly `text`.
 * @param root - query root.
 * @param text - exact text.
 * @returns the element, or null.
 */
export function queryByText(root: ParentNode, text: string): HTMLElement | null {
  for (const element of root.querySelectorAll('*')) {
    if (element.children.length === 0 && element.textContent === text) return element as HTMLElement
  }
  return null
}

/**
 * Query the first element whose own text is exactly `text`, failing when absent.
 * @param root - query root.
 * @param text - exact text.
 * @returns the element.
 */
export function getByText(root: ParentNode, text: string): HTMLElement {
  const found = queryByText(root, text)
  if (found === null) throw new Error(`no text "${text}"`)
  return found
}

/**
 * Query every element whose own text is exactly `text`.
 * @param root - query root.
 * @param text - exact text.
 * @returns the elements.
 */
export function getAllByText(root: ParentNode, text: string): HTMLElement[] {
  return [...root.querySelectorAll('*')]
    .filter(element => element.children.length === 0 && element.textContent === text) as HTMLElement[]
}

/** Press and release primary or middle buttons on one element. */
export const fire = {
  click(element: Element): void { (element as HTMLElement).click() },
  focus(element: HTMLElement): void { element.focus() },
  keyDown(target: EventTarget, init: KeyboardEventInit): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  },
  pointerEnter(element: Element): void {
    element.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }))
  },
  pointerLeave(element: Element, relatedTarget?: EventTarget | null): void {
    element.dispatchEvent(new PointerEvent('pointerleave', {
      bubbles: false,
      ...(relatedTarget === undefined ? {} : { relatedTarget }),
    }))
  },
  pointerOver(element: Element, init: PointerEventInit = {}): void {
    element.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, ...init }))
  },
  pointerOut(element: Element, init: PointerEventInit = {}): void {
    element.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, ...init }))
  },
  pointerDown(element: Element, init: PointerEventInit = {}): void {
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, ...init }))
  },
}

/** Let the renderer flush a mutation made outside a view. */
export async function flush(run: () => void): Promise<void> {
  run()
  await settle()
}
