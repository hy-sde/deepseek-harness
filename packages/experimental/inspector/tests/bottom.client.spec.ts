// @vitest-environment jsdom
/** Bottom Inspector lifetime and shortcuts through the production slot renderer. */
import { afterEach, expect, it } from 'vitest'
import { SlotTestRuntime, settle, syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import ShortcutsService from '@deepseek-ai/dsh-client-shortcuts/client'
import type { ShortcutCommandId } from '@deepseek-ai/dsh-client-shortcuts/client'
import { registerInspectorPage } from '../src/client/bottom/page.ts'
import { inspectorId } from '../src/shared/identity.ts'

const ID = 'inspector.toggle' as ShortcutCommandId
const sourceId = inspectorId<'InspectorSourceId'>('client-page', 'sourceId')
const runtimes: SlotTestRuntime[] = []

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
  localStorage.clear()
})

async function setup() {
  const runtime = await SlotTestRuntime.create()
  runtimes.push(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  locale.setLocale('en')
  await runtime.ctx.plugin(ShortcutsService, syncedConfig({})).await()
  await expect.poll(() => runtime.ctx.shortcuts.config.getSnapshot().status).toBe('ready')
  await runtime.declare({ 'shell.bottom': { kind: 'single', scope: 'root' } })
  const plugin = { inject: ['locale', 'shortcuts', 'slots'], apply: (ctx: typeof runtime.ctx) => { registerInspectorPage(ctx, sourceId) } }
  const provider = await runtime.mount(plugin)
  const body = runtime.renderSlot('shell.bottom', {})
  await settle()
  return { runtime, locale, provider, body, plugin }
}

function press(target: EventTarget = window, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: '>', code: 'Period', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, composed: true, ...options,
  })
  target.dispatchEvent(event)
  return event
}

/** Named element in one mounted slot container. */
function byRole(container: HTMLElement, role: string, name?: string): HTMLElement {
  const elements = [...container.querySelectorAll<HTMLElement>(`[role="${role}"], ${role}`)]
  const found = elements.filter(element => name === undefined
    || (element.getAttribute('aria-label') ?? element.textContent ?? '').trim() === name)
  if (found.length === 0) throw new Error(`no ${role} named ${String(name)}`)
  return found[0]!
}

function byTitle(container: HTMLElement, title: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(`[title="${title}"]`)
  if (found === null) throw new Error(`no title ${title}`)
  return found
}

it('opens on Mod+Shift+Period without a Session or Sidebar and retains the iframe while collapsed', async () => {
  const { runtime, body } = await setup()
  expect(body.container.querySelector('iframe')).toBeNull()
  expect(runtime.ctx.shortcuts.catalog.getSnapshot().find(row => row.id === ID)?.binding)
    .toEqual({ code: 'Period', modifiers: ['control', 'shift'] })
  expect(press(window, { ctrlKey: false }).defaultPrevented).toBe(false)
  expect(body.container.querySelector('iframe')).toBeNull()
  expect(press().defaultPrevented).toBe(true)
  await settle()
  const frame = byTitle(body.container, 'NodeJS inspector')
  expect(frame.getAttribute('src')).toBe('inspector/devtools/devtools_app.html?disableLocaleInfoBar=true&clientSourceId=client-page')
  expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
  expect(frame.getAttribute('name')).toBe('dsh-nodejs-inspector')
  const close = byRole(body.container, 'button', 'Collapse')
  expect(close.textContent).toBe('')
  expect(close.querySelector('svg')).not.toBeNull()
  expect(press(window, { repeat: true }).defaultPrevented).toBe(true)
  await settle()
  expect(body.container.querySelector('section')?.hidden).toBe(false)
  press()
  await settle()
  expect(body.container.querySelector('section')?.hidden).toBe(true)
  press()
  await settle()
  expect(byTitle(body.container, 'NodeJS inspector')).toBe(frame)
  expect(body.container.querySelector('section')?.hidden).toBe(false)
})

it('resizes with the owned pointer, bounds the height, and retains it across collapse', async () => {
  const { body } = await setup()
  press()
  await settle()
  const panel = body.container.querySelector('section')!
  const frame = byTitle(body.container, 'NodeJS inspector')
  const divider = byRole(body.container, 'separator', 'Resize NodeJS inspector panel')
  let captured: number | undefined
  Object.assign(divider, {
    setPointerCapture: (id: number) => { captured = id },
    hasPointerCapture: (id: number) => captured === id,
    releasePointerCapture: () => { captured = undefined },
  })
  const pointer = async (type: string, clientY: number, pointerId = 1, button = 0): Promise<void> => {
    divider.dispatchEvent(new PointerEvent(type, { clientY, pointerId, button, bubbles: true }))
    await settle()
  }
  const height = () => parseFloat(panel.style.getPropertyValue('--inspector-height'))
  await pointer('pointerdown', 500, 1, 2)
  await pointer('pointermove', 400)
  expect(height()).toBe(45)
  await pointer('pointerdown', 500)
  await pointer('pointerdown', 200, 2)
  await pointer('pointermove', 0, 2)
  await pointer('pointerup', 0, 2)
  expect(height()).toBe(45)
  await pointer('pointermove', 500 - window.innerHeight / 10)
  expect(height()).toBeCloseTo(55)
  await pointer('pointerup', 500 - window.innerHeight / 5)
  expect(height()).toBeCloseTo(65)
  expect(captured).toBeUndefined()
  await pointer('pointermove', 0)
  expect(height()).toBeCloseTo(65)
  await pointer('pointerdown', 500)
  await pointer('pointermove', -window.innerHeight)
  expect(height()).toBe(80)
  await pointer('pointermove', window.innerHeight * 2)
  expect(height()).toBe(20)
  await pointer('pointercancel', 0)
  expect(captured).toBeUndefined()
  await pointer('pointermove', 0)
  expect(height()).toBe(20)
  await pointer('pointerdown', 500)
  await pointer('lostpointercapture', 500)
  await pointer('pointermove', 0)
  expect(height()).toBe(20)
  press()
  await settle()
  press()
  await settle()
  expect(height()).toBe(20)
  expect(byTitle(body.container, 'NodeJS inspector')).toBe(frame)
})

it('resizes the horizontal divider with arrow keys and Home or End', async () => {
  const { body } = await setup()
  press()
  await settle()
  const divider = byRole(body.container, 'separator')
  expect(divider.getAttribute('aria-orientation')).toBe('horizontal')
  expect(divider.getAttribute('aria-controls')).toBe(body.container.querySelector('section')!.id)
  for (const [key, value] of [['ArrowUp', '50'], ['ArrowDown', '45'], ['Home', '20'], ['End', '80']] as const) {
    expect(press(divider, { key, code: key, ctrlKey: false, shiftKey: false }).defaultPrevented).toBe(true)
    await settle()
    expect(divider.getAttribute('aria-valuenow')).toBe(value)
  }
  expect(press(divider, { key: 'a', code: 'KeyA', ctrlKey: false, shiftKey: false }).defaultPrevented).toBe(false)
  expect(divider.getAttribute('aria-valuenow')).toBe('80')
})

it('routes frame input through the effective binding and restores opener focus', async () => {
  const { runtime, body } = await setup()
  const opener = document.createElement('input')
  document.body.append(opener)
  try {
    opener.focus()
    press(opener)
    await settle()
    const frame = byTitle(body.container, 'NodeJS inspector') as HTMLIFrameElement
    const document = frame.contentDocument!
    frame.focus()
    expect(press(document).defaultPrevented).toBe(true)
    await settle()
    expect(body.container.querySelector('section')?.hidden).toBe(true)
    expect(opener.ownerDocument.activeElement).toBe(opener)
    press(opener)
    press(document, { isComposing: true })
    await settle()
    expect(body.container.querySelector('section')?.hidden).toBe(false)
    const { revision } = runtime.ctx.shortcuts.config.getSnapshot()
    await runtime.ctx.shortcuts.edit({ type: 'set', id: ID, binding: { code: 'Comma', modifiers: ['primary', 'shift'] } }, revision)
    await settle()
    expect(press(document).defaultPrevented).toBe(false)
    expect(body.container.querySelector('section')?.hidden).toBe(false)
    expect(press(document, { code: 'Comma', key: '<', ctrlKey: true }).defaultPrevented).toBe(true)
    await settle()
    expect(body.container.querySelector('section')?.hidden).toBe(true)
  } finally { opener.remove() }
})

it('keeps modal arbitration and updates locale without replacing the iframe', async () => {
  const { locale, body } = await setup()
  const modal = document.createElement('div')
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  document.body.append(modal)
  try {
    press()
    await settle()
    expect(body.container.querySelector('iframe')).toBeNull()
  } finally { modal.remove() }
  press()
  await settle()
  const frame = byTitle(body.container, 'NodeJS inspector')
  locale.setLocale('zh')
  await settle()
  expect(byTitle(body.container, 'NodeJS 诊断')).toBe(frame)
  byRole(body.container, 'button', '收起').click()
  await settle()
  expect(body.container.querySelector('section')?.hidden).toBe(true)
})

it('removes the command and frame on unload and starts a fresh closed panel on reload', async () => {
  const { runtime, locale, provider, body, plugin } = await setup()
  press()
  await settle()
  const frame = byTitle(body.container, 'NodeJS inspector')
  await provider.dispose()
  expect(runtime.ctx.shortcuts.catalog.getSnapshot().find(row => row.id === ID)).toBeUndefined()
  expect(frame.isConnected).toBe(false)
  expect(locale.bind('inspectorPanel')('frameTitle')).toBe('frameTitle')
  await runtime.mount(plugin)
  await settle()
  expect(body.container.querySelector('iframe')).toBeNull()
  press()
  await settle()
  expect(byTitle(body.container, 'NodeJS inspector')).not.toBe(frame)
})

it('uses Japanese panel and shortcut labels through the production registration', async () => {
  const { runtime, locale, body } = await setup()
  locale.addLanguage({ id: 'ja', label: '日本語', fallback: 'en' })
  locale.setLocale('ja')
  await settle()
  press()
  await settle()
  expect(byRole(body.container, 'button', '折りたたむ')).toBeTruthy()
  expect(byTitle(body.container, 'NodeJS インスペクター')).toBeTruthy()
  expect(body.container.querySelector('section')?.getAttribute('aria-label')).toBe('NodeJS インスペクター')
  expect(runtime.ctx.shortcuts.catalog.getSnapshot().find(row => row.id === ID)?.label).toBe('NodeJS インスペクターの表示切り替え')
})
