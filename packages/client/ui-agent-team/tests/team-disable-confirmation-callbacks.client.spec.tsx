// @vitest-environment jsdom
/** Repeated activations during one pending disable stay single-flight without optional stylesheet classes. */
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { TeamDisableConfirmation, type TeamDisableConfirmationProps, type TeamDisableRequest } from '../src/client/TeamDisableConfirmation.ts'
import { zh } from '../src/client/locales.ts'
import { brandString } from '@deepseek-ai/dsh-brand'

afterEach(() => { document.body.replaceChildren() })

function button(container: ParentNode, name: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find(candidate => candidate.textContent === name)
}

it('keeps one disable operation pending despite repeated callbacks without optional stylesheet classes', async () => {
  const pending = Promise.withResolvers<string | null>()
  onTestFinished(async () => { pending.resolve(null) })
  const sessionId = brandString<SessionId>('pending-disable-session')
  const disableTeam = vi.fn<TeamDisableConfirmationProps['disableTeam']>(() => pending.promise)
  const cancelDisable = vi.fn<TeamDisableConfirmationProps['cancelDisable']>()
  const disableRequest = createSnapshotStore<TeamDisableRequest | null>({ sessionId })
  const props = { sources: { disableRequest }, disableTeam, cancelDisable, t: makeTranslate(zh) } as unknown as TeamDisableConfirmationProps
  const mount = await mountComponent(TeamDisableConfirmation as never, props as never)
  const confirm = button(mount.container, zh['disable.confirm'])!
  confirm.click()
  await settle()
  expect(button(mount.container, zh['disable.confirm'])!.hasAttribute('disabled')).toBe(true)
  button(mount.container, zh['disable.confirm'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  button(mount.container, zh['disable.cancel'])!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
  expect(disableTeam).toHaveBeenCalledExactlyOnceWith(sessionId)
  expect(cancelDisable).not.toHaveBeenCalled()
  expect(mount.container.querySelector(`[role="dialog"][aria-label="${zh['disable.title']}"]`)).toBeTruthy()
  pending.resolve(null)
  await vi.waitFor(() => { expect(cancelDisable).toHaveBeenCalledExactlyOnceWith(sessionId) })
  await mount.dispose()
})
