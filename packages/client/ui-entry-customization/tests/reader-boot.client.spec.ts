// @vitest-environment jsdom
/** The shipped Web client boots and the More menus keep their rows. */
import { expect } from 'vitest'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'

const webClient = createClientTest({ roster: webApp })

webClient('boots the shipped Web client with the entry-customization rows', async ({ start }) => {
  const c = await start()
  expect(c.ctx.slots.entries('sidebar.panellist.actions').map(entry => entry.options.id)).toContain('entry-customization')
}, 60_000)
