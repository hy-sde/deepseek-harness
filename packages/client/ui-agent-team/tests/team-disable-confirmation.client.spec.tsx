// @vitest-environment jsdom
/** Session-targeted Team disable confirmation: copy, dismissal, single-flight, failures, and replacement. */
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import {
  TeamDisableConfirmation, type TeamDisableConfirmationProps, type TeamDisableRequest,
} from '../src/client/TeamDisableConfirmation.ts'
import { zh } from '../src/client/locales.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

afterEach(() => { document.body.replaceChildren() })

const ORIGINAL = brandString<SessionId>('original-session')
const REPLACEMENT = brandString<SessionId>('replacement-session')

function props(
  request: TeamDisableRequest | null = { sessionId: ORIGINAL },
  disableTeam = vi.fn<TeamDisableConfirmationProps['disableTeam']>(async () => null),
) {
  const disableRequest = createSnapshotStore<TeamDisableRequest | null>(request)
  const cancelDisable = vi.fn<TeamDisableConfirmationProps['cancelDisable']>()
  return {
    props: { sources: { disableRequest }, cancelDisable, disableTeam, t: makeTranslate(zh) } as unknown as TeamDisableConfirmationProps,
    disableRequest,
    cancelDisable,
    disableTeam,
  }
}

function pendingDisable() {
  const result = Promise.withResolvers<string | null>()
  onTestFinished(async () => { result.resolve(null) })
  return result
}

function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(candidate =>
    candidate.getAttribute('aria-label') === name || candidate.textContent === name)
}

function dialog(container: ParentNode): HTMLElement | null {
  return container.querySelector<HTMLElement>('[role="dialog"]')
}

it('renders nothing when no disable request exists', async () => {
  const input = props(null)
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  expect(mount.container.textContent).toBe('')
  expect(dialog(mount.container)).toBeNull()
  expect(mount.container.querySelector('button')).toBeNull()
  expect(input.disableTeam).not.toHaveBeenCalled()
  expect(input.cancelDisable).not.toHaveBeenCalled()
  await mount.dispose()
})

it('shows the localized title, two paragraphs, and actions without a checkbox', async () => {
  const input = props()
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  const window = dialog(mount.container)!
  expect(window.getAttribute('aria-label')).toBe('确认关闭智能体团队协作？')
  expect(window.querySelector('h2')?.textContent).toBe('确认关闭智能体团队协作？')
  const paragraphs = [...window.querySelectorAll('p')]
  expect(paragraphs.map(node => node.textContent)).toEqual([zh['disable.description'], zh['disable.warning']])
  const cancel = button(window, zh['disable.cancel'])!
  expect(cancel.hasAttribute('disabled')).toBe(false)
  expect(document.activeElement).toBe(cancel)
  expect(button(window, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(false)
  expect(button(window, zh['disable.close'])).toBeTruthy()
  expect(window.querySelector('[role="checkbox"]')).toBeNull()
  expect(window.querySelector('[role="alert"]')).toBeNull()
  expect(input.disableTeam).not.toHaveBeenCalled()
  await mount.dispose()
})

it.each(['cancel', 'close', 'Escape'] as const)('dismisses through %s without disabling Team', async (action) => {
  const input = props()
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  if (action === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  else button(mount.container, zh[`disable.${action}`])!.click()
  await settle()
  expect(input.cancelDisable).toHaveBeenCalledExactlyOnceWith(ORIGINAL)
  expect(input.disableTeam).not.toHaveBeenCalled()
  input.disableRequest.set(null)
  await settle()
  expect(dialog(mount.container)).toBeNull()
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(input.cancelDisable).toHaveBeenCalledTimes(1)
  await mount.dispose()
})

it('disables the originating Session once and blocks cancellation until success', async () => {
  const result = pendingDisable()
  const input = props({ sessionId: ORIGINAL }, vi.fn(() => result.promise))
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  const confirm = button(mount.container, zh['disable.confirm'])!
  confirm.click()
  await settle()
  expect(input.disableTeam).toHaveBeenCalledExactlyOnceWith(ORIGINAL)
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(true)
  const cancel = button(mount.container, zh['disable.cancel'])!
  expect(cancel.hasAttribute('disabled')).toBe(true)
  button(mount.container, zh['disable.confirm'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  button(mount.container, zh['disable.cancel'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  button(mount.container, zh['disable.close'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await settle()
  expect(input.disableTeam).toHaveBeenCalledTimes(1)
  expect(input.cancelDisable).not.toHaveBeenCalled()
  expect(dialog(mount.container)).toBeTruthy()
  result.resolve(null)
  await vi.waitFor(() => { expect(input.cancelDisable).toHaveBeenCalledExactlyOnceWith(ORIGINAL) })
  input.disableRequest.set(null)
  await settle()
  expect(dialog(mount.container)).toBeNull()
  await mount.dispose()
})

it.each(['returned', 'error', 'string'] as const)('keeps a %s failure visible and allows retry', async (failure) => {
  const result = pendingDisable()
  const disableTeam = vi.fn<TeamDisableConfirmationProps['disableTeam']>()
    .mockImplementationOnce(async () => {
      if (failure === 'error') throw new Error('offline')
      if (failure === 'string') throw 'offline'
      return 'offline'
    })
    .mockImplementationOnce(() => result.promise)
  const input = props({ sessionId: ORIGINAL }, disableTeam)
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  button(mount.container, zh['disable.confirm'])!.click()
  await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toBe(input.props.t('mode.failed', { message: 'offline' })) })
  expect(input.cancelDisable).not.toHaveBeenCalled()
  expect(button(mount.container, zh['disable.cancel'])!.hasAttribute('disabled')).toBe(false)
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(false)
  input.disableRequest.set({ sessionId: ORIGINAL })
  await settle()
  expect(mount.container.querySelector('[role="alert"]')?.textContent).toContain('offline')
  button(mount.container, zh['disable.confirm'])!.click()
  await settle()
  expect(disableTeam.mock.calls).toEqual([[ORIGINAL], [ORIGINAL]])
  expect(mount.container.querySelector('[role="alert"]')).toBeNull()
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(true)
  result.resolve(null)
  await vi.waitFor(() => { expect(input.cancelDisable).toHaveBeenCalledExactlyOnceWith(ORIGINAL) })
  await mount.dispose()
})

it('clears the previous failure when the request targets a different Session', async () => {
  const input = props({ sessionId: ORIGINAL }, vi.fn<TeamDisableConfirmationProps['disableTeam']>()
    .mockResolvedValueOnce('old failure').mockResolvedValueOnce(null))
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  button(mount.container, zh['disable.confirm'])!.click()
  await vi.waitFor(() => { expect(mount.container.querySelector('[role="alert"]')?.textContent).toContain('old failure') })
  input.disableRequest.set({ sessionId: REPLACEMENT })
  await settle()
  expect(mount.container.querySelector('[role="alert"]')).toBeNull()
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(false)
  button(mount.container, zh['disable.confirm'])!.click()
  await vi.waitFor(() => { expect(input.cancelDisable).toHaveBeenCalledExactlyOnceWith(REPLACEMENT) })
  expect(input.disableTeam.mock.calls).toEqual([[ORIGINAL], [REPLACEMENT]])
  await mount.dispose()
})

it.each(['success', 'returned', 'error'] as const)('isolates a replacement request from the old pending %s', async (outcome) => {
  const original = pendingDisable()
  const replacement = pendingDisable()
  const input = props({ sessionId: ORIGINAL }, vi.fn<TeamDisableConfirmationProps['disableTeam']>()
    .mockImplementationOnce(() => original.promise).mockImplementationOnce(() => replacement.promise))
  const mount = await mountComponent(TeamDisableConfirmation as never, input.props as never)
  button(mount.container, zh['disable.confirm'])!.click()
  await settle()
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(true)
  input.disableRequest.set({ sessionId: REPLACEMENT })
  await settle()
  const confirm = button(mount.container, zh['disable.confirm'])!
  expect(confirm.hasAttribute('disabled')).toBe(false)
  expect(button(mount.container, zh['disable.cancel'])!.hasAttribute('disabled')).toBe(false)
  expect(mount.container.querySelector('[role="alert"]')).toBeNull()
  confirm.click()
  await settle()
  expect(input.disableTeam.mock.calls).toEqual([[ORIGINAL], [REPLACEMENT]])
  if (outcome === 'error') original.reject(new Error('old failure'))
  else original.resolve(outcome === 'success' ? null : 'old failure')
  await settle()
  expect(mount.container.querySelector('[role="dialog"]')).toBeTruthy()
  expect(mount.container.querySelector('[role="alert"]')).toBeNull()
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(true)
  if (outcome === 'success') expect(input.cancelDisable).toHaveBeenCalledExactlyOnceWith(ORIGINAL)
  else expect(input.cancelDisable).not.toHaveBeenCalled()
  button(mount.container, zh['disable.confirm'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await settle()
  expect(input.disableTeam).toHaveBeenCalledTimes(2)
  expect(input.cancelDisable).not.toHaveBeenCalledWith(REPLACEMENT)
  replacement.resolve(null)
  await vi.waitFor(() => {
    expect(input.cancelDisable.mock.calls).toEqual(outcome === 'success' ? [[ORIGINAL], [REPLACEMENT]] : [[REPLACEMENT]])
  })
  await mount.dispose()
})
