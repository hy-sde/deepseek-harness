// @vitest-environment jsdom
import type { Context } from '@deepseek-ai/cordis'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/props.ts'
import { expect, onTestFinished } from 'vitest'

usePinnedBrowserLanguages('en-US')

const it = createClientTest({
  roster: webApp.without(['@deepseek-ai/dsh-client-ui-settings-models']),
}, { mount: true })

/** A section entry with no body: the nav row is what this spec reads. */
const Section = Html.component({
  name: 'SettingsSpecSection', model: Schema.Struct({}), message: Schema.Struct({}),
}).make({ init: () => ({}), update: {}, view: h => h.div })

/** A contributed glyph: its size and active state reach the rendered SVG. */
const SectionIcon = Html.component({
  name: 'SettingsSpecSectionIcon',
  props: componentProps<PropsRuntime<'settings.section.icon'>>(),
  model: Schema.Struct({}),
  message: Schema.Struct({}),
}).make({
  init: () => ({}),
  update: {},
  view: h => h.svg
    .attr('width', String(h.props.size))
    .attr('data-testid', 'section-icon')
    .attr('data-active', String(h.props.active))
    .children(h.circle.attr('cx', '8').attr('cy', '8').attr('r', '6').attr('fill', 'currentColor')),
})

const contribution = {
  name: 'test-settings-icon',
  inject: ['slots'],
  apply(ctx: Context) {
    ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: 'custom', label: 'Custom', order: -1,
    }, Section as never))
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon', id: 'custom', label: 'Unused icon label',
    }, SectionIcon as never))
    ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
      name: 'settings.section.icon', id: 'unmatched',
    }, SectionIcon as never))
  },
}

it('renders a contributed section icon and restores the default after its plugin unloads', async ({ start }) => {
  // jsdom omits the browser method used when the settings row receives focus.
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView')
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value() {} })
  onTestFinished(() => {
    if (descriptor === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    else Object.defineProperty(Element.prototype, 'scrollIntoView', descriptor)
  })
  const c = await start()
  const plugin = c.ctx.plugin(contribution)
  await plugin
  await c.flush()
  const byRole = (name: string) => [...document.querySelectorAll('button')]
    .find(button => button.textContent?.includes(name) || button.getAttribute('aria-label') === name)
  const accountMenu = [...document.querySelectorAll('button')]
    .find(button => button.getAttribute('aria-label') === 'Account menu')
  if (accountMenu === undefined) throw new Error('the settings host rendered no account menu')
  accountMenu.click()
  await c.flush()
  const settingsItem = [...document.querySelectorAll('[role="menuitem"]')]
    .find(item => item.textContent === 'Settings')
  if (settingsItem === undefined) throw new Error('the account menu rendered no Settings item')
  ;(settingsItem as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }))
  // The panel mounts on a later tick than the menu that opens it.
  for (let attempt = 0; attempt < 20 && document.querySelector('[role="dialog"]') === null; attempt += 1) {
    await c.flush()
    await new Promise(resolve => setTimeout(resolve, 10))
  }

  // The account menu mounts the shell's sidebar row; its own trigger opens the panel.
  if (document.querySelector('[role="dialog"]') === null) {
    const shellTrigger = [...document.querySelectorAll<HTMLElement>('button, [role="button"]')]
      .find(element => element.getAttribute('aria-label') === 'Settings' || element.textContent === 'Settings')
    if (shellTrigger === undefined) throw new Error('the shell rendered no settings trigger')
    shellTrigger.click()
    await c.flush()
  }
  const row = byRole('Custom')
  if (row === undefined) throw new Error('the ledged section rendered no nav row')
  const icon = row.querySelector('[data-testid="section-icon"]')
  if (icon === null) throw new Error('the contributed section rendered no icon')
  expect(row.querySelector('[data-slot="settings.section.icon"]')?.tagName).toBe('SPAN')
  expect(document.querySelectorAll('[data-testid="section-icon"]')).toHaveLength(1)
  expect(icon.getAttribute('width')).toBe('16')
  // The contributed section sorts first, so the shell renders it as the active one.
  expect(icon.getAttribute('data-active')).toBe('true')
  expect(row.textContent).toBe('Custom')
  expect(row.getAttribute('aria-current')).toBe('true')
  const general = byRole('General')
  if (general === undefined) throw new Error('the shell rendered no General nav row')
  expect(general.querySelector('[data-slot="settings.section.icon"]')?.tagName).toBe('SPAN')
  const fallback = general.querySelector('svg')?.getAttribute('data-icon')
  expect(fallback).toBeTruthy()

  const replacement = c.ctx.plugin({
    name: 'test-settings-icon-replacement', inject: ['slots'],
    apply(ctx) {
      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon', id: 'general',
      }, SectionIcon as never))
    },
  })
  await replacement
  await c.flush()
  expect(general.querySelector('[data-testid="section-icon"]')).not.toBeNull()
  await replacement.dispose()
  await c.flush()
  expect(general.querySelector('svg')?.getAttribute('data-icon')).toBe(fallback)
  await plugin.dispose()
  await c.flush()
  expect(byRole('Custom')).toBeUndefined()
  expect(c.ctx.slots.entries('settings.section.icon')).toHaveLength(0)
}, 60_000)
