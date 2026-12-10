// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { SlotTestRuntime, contextMenuHook, mountComponent, settle, syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { View } from '@effect/ui'
import { apply, inject } from '../src/client/index.ts'
import type { ContextMenuPartFactory, ContextMenuTarget, MenuPoint } from '../src/client/types.ts'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const target = (id: string): ContextMenuTarget => ({ kind: 'session', value: { sessionId: brandString<SessionId>(id), displayTitle: id } })
const point = (x: number, y: number): MenuPoint => ({ x, y })

function fixture(view: (h: Html.H<never>, part: ContextMenuPartFactory) => View.Content<never>) {
  return Html.component({
    name: 'TriggerFixture',
    props: componentProps<{ part: ContextMenuPartFactory }>(),
    model: Schema.Struct({}),
    message: Schema.Never,
  }).make({ init: () => ({}), update: $ => $.model, view: h => view(h as Html.H<never>, h.props.part) })
}

function contextMenu(element: Element, x = 0, y = 0): boolean {
  return element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }))
}

it('binds targets in loops, captures deferred identity before focus changes it, and composes existing handlers', async () => {
  const open = vi.fn(), previous = vi.fn(), clicked = vi.fn()
  let selected = 'first'
  const part = contextMenuHook(open, () => true)
  const mount = await mountComponent(fixture((h, part) => h.div.children(
    ...['one', 'two'].map(id => part(target(id))(h.button.on('contextmenu', previous)).children(id)),
    part(() => target(selected))(h.button.attr('tabIndex', '-1').on('focus', () => { selected = 'changed' }).on('click', clicked)).children('Captured'),
  )) as never, { part } as never)
  const buttons = [...mount.container.querySelectorAll('button')]
  for (const [index, id] of ['one', 'two'].entries()) {
    contextMenu(buttons[index]!, 12, 23)
    expect(open).toHaveBeenLastCalledWith(target(id), point(12, 23))
  }
  expect(previous).toHaveBeenCalledTimes(2)
  const button = buttons[2]!
  button.getBoundingClientRect = () => new DOMRect(30, 40, 50, 20)
  const focus = vi.spyOn(button, 'focus')
  button.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }))
  expect(open).toHaveBeenLastCalledWith(target('first'), point(30, 60))
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  expect(button.tabIndex).toBe(-1)
  expect(clicked).not.toHaveBeenCalled()
  contextMenu(button)
  expect(open).toHaveBeenLastCalledWith(target('changed'), point(30, 60))
  await mount.dispose()
})

it('honors prevented and nested gestures, repeats, composition, and missing targets', async () => {
  const open = vi.fn(), outer = vi.fn(), existing = vi.fn()
  const part = contextMenuHook(open, () => true)
  const outerPart = contextMenuHook(outer, () => true)
  const mount = await mountComponent(fixture((h, part) => outerPart(target('outer'))(h.div
    .children(
      part(target('inner'))(h.button).children('Inner'),
      part(target('blocked'))(h.button).children('Blocked'),
      part(undefined)(h.button.on('keydown', existing)).children('Native'),
    ))) as never, { part } as never)
  const [inner, blocked, native] = [...mount.container.querySelectorAll('button')]
  void part
  contextMenu(inner!, 1, 2)
  inner!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }))
  expect(open).toHaveBeenCalledTimes(2)
  expect(open).toHaveBeenLastCalledWith(target('inner'), point(0, 0))
  const prevent = (event: Event): void => { event.preventDefault() }
  window.addEventListener('contextmenu', prevent, { capture: true })
  contextMenu(blocked!)
  window.removeEventListener('contextmenu', prevent, { capture: true })
  window.addEventListener('keydown', prevent, { capture: true })
  blocked!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true }))
  window.removeEventListener('keydown', prevent, { capture: true })
  for (const extra of [{ repeat: true }, { isComposing: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }, { key: 'Enter' }]) {
    inner!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, cancelable: true, ...extra }))
  }
  const prevented = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  prevented.preventDefault()
  inner!.dispatchEvent(prevented)
  expect(open).toHaveBeenCalledTimes(2)
  expect(outer).not.toHaveBeenCalled()
  native!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
  await settle()
  expect(existing).toHaveBeenCalledOnce()
  await mount.dispose()
})

it('supplies the gesture through the root Slot and leaves a retired decorator inert', async () => {
  const runtime = await SlotTestRuntime.create()
  try {
    runtime.ctx.provide('shortcuts', { catalog: createSnapshotStore([]) } as never)
    runtime.ctx.provide('locale', { register: () => () => {}, bind: () => (key: string) => key } as never)
    let received: ContextMenuPartFactory | undefined
    const RootFrame = Html.component({
      name: 'RootFrame',
      props: componentProps<{ contextMenuPart?: ContextMenuPartFactory }>(),
      model: Schema.Null,
      message: Schema.Never,
    }).make({ init: () => null, update: $ => $.model, view: (h) => { received = h.props.contextMenuPart; return h.div } })
    await runtime.root.declare({}, RootFrame as never)
    const plugin = await runtime.mount({ inject, apply }, syncedConfig({ resolutionTimeoutMs: 1000 }))
    const root = runtime.renderRoot()
    await runtime.flush()
    expect(typeof received).toBe('function')
    const testPart = received
    await root.dispose()

    await plugin.dispose()
    const mount = await mountComponent(fixture((h, _part) => (testPart as ContextMenuPartFactory)(target('retired'))(h.button).children('Retired')) as never, { part: testPart } as never)
    const button = mount.container.querySelector('button')!
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    button.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    await mount.dispose()
  } finally {
    await runtime.dispose()
  }
})

it('opens menus from anchors mounted outside the owner tree', async () => {
  const open = vi.fn()
  const part = contextMenuHook(open, () => true)
  const mount = await mountComponent(fixture((h, part) => part(target('detached'))(h.button).children('Detached')) as never, { part } as never)
  contextMenu(mount.container.querySelector('button')!, 4, 5)
  expect(open).toHaveBeenLastCalledWith(target('detached'), point(4, 5))
  await mount.dispose()
})
