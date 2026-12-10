// @vitest-environment jsdom
/** Direct component fixtures bind the production menu gesture and report activations. */
import { expect, it, vi } from 'vitest'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { brandString } from '@deepseek-ai/dsh-brand'
import { componentProps } from '@deepseek-ai/dsh-client-ui-renderer/src/client/props.ts'
import type { FixtureProps } from './fixture-props.client.ts'
import type { ContextMenuTarget } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { contextMenuHook } from '../src/context-menu.ts'
import { SlotTestRuntime } from '../src/index.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'trt.menu': { kind: 'single'; scope: 'root' }
  }
}

it('reports a secondary press through the supplied activation observer', async () => {
  const runtime = await SlotTestRuntime.create()
  const target: ContextMenuTarget = { kind: 'file', value: { sessionId: brandString<SessionId>('fixture'), path: '/file' } }
  const open = vi.fn()
  const part = contextMenuHook(open)
  const Button = Html.component({
    name: 'TrtMenuFixture',
    props: componentProps<FixtureProps<'trt.menu'>>(),
    model: Schema.Null,
    message: UiSchema.TaggedEnum({}),
  }).make({
    init: () => null,
    update: () => null,
    view: h => part(target)(h.button).children('File'),
  })
  await runtime.declare({ 'trt.menu': { kind: 'single', scope: 'root' } })
  runtime.slots.register({ name: 'trt.menu' }, Button)
  const view = runtime.renderSlot('trt.menu', {})

  const button = view.container.querySelector('button')
  expect(button).not.toBeNull()
  button!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 1, clientY: 2 }))
  expect(open).toHaveBeenCalledWith(target, { x: 1, y: 2 })
  await runtime.dispose()
})
