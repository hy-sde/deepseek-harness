// @vitest-environment jsdom
/** Cleanup errors remain reachable after the terminal tab has disappeared. */
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { TerminalCloseFailure } from '@deepseek-ai/dsh-api-terminal-controller/client'
import type { WebTerminalId } from '@deepseek-ai/dsh-api-terminal-controller/types'
import { makeTranslate, mountComponent } from '@deepseek-ai/dsh-client-test-runtime'
import { TerminalCleanup } from '../src/client/TerminalCleanup.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { document.body.replaceChildren() })

const t = makeTranslate(en)
const unused = (): never => { throw new Error('Terminal cleanup does not consume other shares') }

function bench(failures: readonly TerminalCloseFailure[]) {
  const source = createSnapshotStore<readonly TerminalCloseFailure[]>(failures)
  const retryClose = vi.fn<(id: WebTerminalId) => void>()
  const props = { sources: { closeFailures: source }, retryClose, t }
  return { source, retryClose, props }
}

it('stays absent for ordinary closes and offers a retry only after cleanup fails', async () => {
  const value = bench([])
  const mount = await mountComponent(TerminalCleanup as never, value.props as never)
  expect(mount.container.childElementCount).toBe(0)
  value.source.set([{ id: 'terminal' as WebTerminalId, title: 'Build', message: 'Host unavailable' }])
  await mount.setProps(value.props as never)
  expect(mount.container.querySelector('[role="alert"]')?.textContent).toContain('Terminal “Build” could not be ended: Host unavailable')
  mount.container.querySelector<HTMLButtonElement>('button')!.click()
  expect(value.retryClose).toHaveBeenCalledWith('terminal')
  value.source.set([])
  await mount.setProps(value.props as never)
  expect(mount.container.childElementCount).toBe(0)
  await mount.dispose()
  void unused
})

it('keeps cleanup failures separate and retries the terminal selected by the user', async () => {
  const value = bench([
    { id: 'build' as WebTerminalId, title: 'Build', message: 'Host unavailable' },
    { id: 'tests' as WebTerminalId, title: 'Tests', message: 'Process did not exit' },
  ])
  const mount = await mountComponent(TerminalCleanup as never, value.props as never)
  const notices = [...mount.container.querySelectorAll('[role="alert"]')]
  expect(notices.map(notice => notice.textContent)).toEqual([
    'Terminal “Build” could not be ended: Host unavailableRetry',
    'Terminal “Tests” could not be ended: Process did not exitRetry',
  ])
  notices[1]!.querySelector('button')!.click()
  expect(value.retryClose).toHaveBeenCalledExactlyOnceWith('tests')
  await mount.dispose()
})
