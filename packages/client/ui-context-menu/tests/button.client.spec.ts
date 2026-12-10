// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { ContextMenuButton } from '../src/client/Button.ts'
import type { ContextMenuButtonInjected } from '../src/client/Button.ts'
import type { ContextMenuButtonProps } from '../src/client/types.ts'
import { isContextMenuTrigger } from '../src/client/external-trigger.ts'

declare module '@deepseek-ai/dsh-client-ui-context-menu/client' {
  interface ContextMenuTargetMap {
    header: { readonly sessionId: SessionId }
    entity: { readonly id: string; readonly title: string }
  }
}

const target = (id: string): ContextMenuButtonProps['target'] => ({ kind: 'header', value: { sessionId: brandString<SessionId>(id) } })

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function bench(kinds: readonly string[], overrides: Partial<ContextMenuButtonProps> = {}) {
  const registeredKinds = createSnapshotStore<readonly string[]>(kinds)
  const opener = createSnapshotStore<string | null>(null)
  const toggle = vi.fn()
  const injected: ContextMenuButtonInjected = { sources: { opener, registeredKinds }, toggle }
  const props: ContextMenuButtonProps = { target: target('header'), label: 'Header menu', ...overrides }
  return { registeredKinds, opener, toggle, injected, props }
}

async function mount(injected: ContextMenuButtonInjected, props: ContextMenuButtonProps) {
  return mountComponent(ContextMenuButton as never, { ...props, ...injected } as never)
}

it('appears only while its target kind has a registered contribution', async () => {
  const { registeredKinds, props, injected, toggle } = bench([])
  const mountHandle = await mount(injected, props)
  const button = () => mountHandle.container.querySelector<HTMLButtonElement>('[data-context-menu-trigger]')
  expect(button()).toBeNull()

  registeredKinds.set(['header'])
  await settle()
  expect(button()?.getAttribute('aria-haspopup')).toBe('menu')
  expect(button()?.getAttribute('aria-expanded')).toBe('false')

  registeredKinds.set(['session'])
  await settle()
  expect(button()).toBeNull()
  expect(toggle).not.toHaveBeenCalled()
  await mountHandle.dispose()
})

it('shows the label tooltip on the compact toolbar button but not on row buttons', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })))
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, character => `\\${character}`) })
  const { props, injected } = bench(['header'], { label: 'Row menu' })
  const row = await mount(injected, props)
  const rowButton = row.container.querySelector<HTMLButtonElement>('[data-context-menu-trigger]')!
  rowButton.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
  rowButton.focus()
  await settle()
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
  await row.dispose()

  const compact = await mount(injected, { ...props, label: 'Header menu', size: 'sm' })
  const compactButton = compact.container.querySelector<HTMLButtonElement>('[data-context-menu-trigger]')!
  compactButton.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))
  compactButton.focus()
  await settle()
  expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Header menu')
  await compact.dispose()
})

it('toggles by its own instance, captures the anchor point, and stays expanded while its owner updates display metadata', async () => {
  const { props, injected, opener, toggle } = bench(['header', 'entity'], { label: 'Entity menu', size: 'sm' })
  const before = { kind: 'entity' as const, value: { id: 'same', title: 'before' } }
  const handle = await mount(injected, { ...props, target: before })
  const button = handle.container.querySelector<HTMLButtonElement>('[data-context-menu-trigger]')!
  button.getBoundingClientRect = () => new DOMRect(20, 30, 28, 28)
  button.click()
  expect(toggle).toHaveBeenLastCalledWith(expect.any(String), before, { x: 20, y: 58 })
  const id = toggle.mock.lastCall?.[0] as string
  expect(button.getAttribute('aria-expanded')).toBe('false')

  opener.set(id)
  await settle()
  expect(button.getAttribute('aria-expanded')).toBe('true')

  // Display metadata changing in the target does not remount or close the button.
  await handle.setProps({ ...props, ...injected, target: { ...before, value: { id: 'same', title: 'after' } } } as never)
  const sameButton = handle.container.querySelector<HTMLButtonElement>('[data-context-menu-trigger]')
  expect(sameButton).toBe(button)
  expect(button.getAttribute('aria-expanded')).toBe('true')
  button.click()
  expect(toggle).toHaveBeenLastCalledWith(id, { ...before, value: { id: 'same', title: 'after' } }, { x: 20, y: 58 })
  opener.set(null)
  await settle()
  expect(button.getAttribute('aria-expanded')).toBe('false')
  await handle.dispose()
})

it('recognizes marked elements, SVG descendants and text without treating unrelated or detached nodes as triggers', () => {
  const button = document.createElement('button')
  button.setAttribute('data-context-menu-trigger', '')
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const text = document.createTextNode('More')
  button.append(svg, text)
  expect(isContextMenuTrigger(button)).toBe(true)
  expect(isContextMenuTrigger(svg)).toBe(true)
  expect(isContextMenuTrigger(text)).toBe(true)
  expect(isContextMenuTrigger(document.body)).toBe(false)
  expect(isContextMenuTrigger(document)).toBe(false)
  expect(isContextMenuTrigger(document.createTextNode('Detached'))).toBe(false)
})
