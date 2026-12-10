// @vitest-environment jsdom
/** The Factory that renders one settings page wherever a surface shows it. */
import { expect, it, vi } from 'vitest'
import type { Html } from '@effect/ui/html'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import { SettingsSectionView } from '../src/client/SettingsSectionView.ts'

it('renders the requested entry with the caller\'s leave action', async () => {
  const close = vi.fn()
  const renderSlot = vi.fn((h: Html.H<never>) => h.p.children('page body'))
  const mount = await mountComponent(SettingsSectionView as never, { id: 'timeline', close, renderSlot } as never)
  try {
    await settle()
    expect(mount.container.textContent).toBe('page body')
    expect(renderSlot).toHaveBeenCalledExactlyOnceWith(
      expect.anything(), 'settings.section', { close }, { only: 'timeline' },
    )
  } finally {
    await mount.dispose()
  }
})
