// @vitest-environment jsdom
/** Contributed sections without a glyph of their own share the fallback gear in the assembled client. */
import type { Context } from '@deepseek-ai/cordis'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'
import type { TestClient } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/test-client.ts'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { act, fireEvent, screen } from '@testing-library/react'
import { expect, onTestFinished } from 'vitest'

usePinnedBrowserLanguages('en-US')

const it = createClientTest({
  roster: webApp.without(['@deepseek-ai/dsh-client-ui-settings-models']),
}, { mount: true })

/** A section entry with no body: the nav row is what this spec reads. */
const Section = Html.component({
  name: 'SettingsSpecSection', model: Schema.Struct({}), message: Schema.Struct({}),
}).make({ init: () => ({}), update: {}, view: h => h.div })

/** Let the renderer flush the mount work a menu opens and the panel portals. */
const settle = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0) })

const contribution = {
  name: 'test-settings-sections',
  inject: ['slots'],
  apply(ctx: Context) {
    for (const [id, label] of [['alpha', 'Alpha'], ['beta', 'Beta']] as const) {
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section', id, label,
      }, Section as never))
    }
  },
}

it('renders a gear for every contributed section that has no glyph of its own', async ({ start }: { start: () => Promise<TestClient> }) => {
  // jsdom omits the browser method used when the settings row receives focus.
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value() {} })
  onTestFinished(() => {
    if (descriptor === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    else Object.defineProperty(Element.prototype, 'scrollIntoView', descriptor)
  })
  const c = await start()
  const plugin = c.ctx.plugin(contribution)
  await act(async () => { await plugin })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    await settle()
  })
  await act(async () => {
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }))
    await settle()
  })
  expect(screen.getByRole('dialog')).toBeTruthy()
  for (const name of ['General', 'Alpha', 'Beta']) {
    const row = screen.getByRole('button', { name })
    expect(row.querySelector('svg')?.getAttribute('data-icon')).toBe('dsw-icon-settings-outline-medium')
  }
  expect(screen.getByRole('button', { name: 'Alpha' })
    .querySelector('[data-slot="settings.section.icon"]')?.tagName).toBe('SPAN')
}, 60_000)
