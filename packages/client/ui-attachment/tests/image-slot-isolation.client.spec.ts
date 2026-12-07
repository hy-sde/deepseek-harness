// @vitest-environment jsdom
/** Independent domain image positions with one shared official gallery Factory. */
import * as fileDragPlugin from '@deepseek-ai/dsh-client-ui-file-drag/client'
import { afterEach, describe, expect, it, onTestFinished } from 'vitest'
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { UiConversation } from '@deepseek-ai/dsh-client-ui-conversation/src/client/conversation/assembly.ts'
import { en, zh } from '@deepseek-ai/dsh-client-ui-conversation/src/client/locales.ts'
import * as attachmentPlugin from '../src/client/index.ts'
import { MessageImages } from '../src/client/MessageImages.ts'

afterEach(() => { document.body.replaceChildren() })

const SLOTS = [
  'conversation.chat.user.images', 'conversation.chat.message.images',
  'conversation.trajectory.images', 'tool.call.images',
] as const

const contextMenuPart = () => (builder: unknown) => builder

const Override = Html.component({
  name: 'DomainOverride',
  props: componentProps<Record<never, never>>(),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: $ => $.model,
  view: h => h.span.children('Domain override'),
})

async function bench() {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(() => runtime.dispose())
  const locale = new LocaleRuntime(runtime.ctx)
  locale.register('conversation', { en, zh })
  locale.setLocale('en')
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  new UiConversation(runtime.ctx, runtime.sessions)
  await runtime.mount(fileDragPlugin)
  runtime.slots.provideRoot({ props: { contextMenuPart } })
  await runtime.declare({
    'conversation.chat.user.images': { kind: 'single', scope: 'session' },
    'conversation.chat.message.images': { kind: 'single', scope: 'session' },
    'conversation.trajectory.images': { kind: 'single', scope: 'session' },
    'tool.call.images': { kind: 'single', scope: 'session' },
  })
  await runtime.mount(attachmentPlugin)
  return runtime
}

describe('domain image Slots', () => {
  it.each(SLOTS)('replaces only %s and restores the shared gallery on disposal', async (name) => {
    const runtime = await bench()
    for (const slot of SLOTS) {
      expect(runtime.slots.entries(slot)).toMatchObject([{
        component: MessageImages, options: { priority: 100 },
      }])
    }
    const override = await runtime.mount({ inject: ['slots'], apply(ctx) {
      ctx.slots.register({ name, priority: 0 } as never, Override as never)
    } })
    expect(runtime.slots.entries(name).map(entry => entry.component === Override)).toEqual([true, false])
    for (const other of SLOTS.filter(slot => slot !== name)) {
      expect(runtime.slots.entries(other)).toMatchObject([{
        component: MessageImages, options: { priority: 100 },
      }])
    }
    await override.dispose()
    for (const slot of SLOTS) {
      expect(runtime.slots.entries(slot)).toMatchObject([{
        component: MessageImages, options: { priority: 100 },
      }])
    }
  })
})
