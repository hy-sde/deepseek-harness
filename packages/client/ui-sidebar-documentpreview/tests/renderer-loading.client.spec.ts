// @vitest-environment jsdom
/** Renderer-owned loads retain displayed versions and retire work on reload. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { expect, it, vi } from 'vitest'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DocumentContent } from '../src/client/contract/document.ts'
import type { DocumentPreviewDefinition } from '../src/client/contract/document.ts'
import { TextPreview } from '../src/client/document/TextPreview.ts'

import { harness, settle, slotStub, TAB_ID } from './fixtures.client.ts'
import { mountNative, until } from './native.ts'

const Message = UiSchema.TaggedEnum({ Loaded: { text: Schema.String, version: Schema.String, revision: Schema.Number } })

function customBody(read: (signal: AbortSignal) => Promise<{ text: string; version: string }>) {
  const Watch = Mount.makeStream('CustomBody.Watch', { args: { request: componentProps<Extract<DocumentContent, { kind: 'renderer' }>>() } },
    (node: HTMLElement, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
      void node
      let controller: AbortController | undefined
      let current = initial.request
      const run = (request: Extract<DocumentContent, { kind: 'renderer' }>): void => {
        controller?.abort()
        const lifetime = new AbortController()
        controller = lifetime
        void read(lifetime.signal).then((file) => {
          if (!lifetime.signal.aborted) Queue.offerUnsafe(queue, Message.Loaded({ ...file, revision: request.revision }))
        })
      }
      run(initial.request)
      yield* Effect.addFinalizer(() => Effect.sync(() => { controller?.abort() }))
      yield* Stream.runForEach(changes, next => Effect.sync(() => {
        const changed = next.request.revision !== current.revision
        current = next.request
        if (changed) run(next.request)
      }))
      return Component.noop
    }))))
  return Html.component({
    name: 'CustomBody',
    props: componentProps<{ content: DocumentContent }>(),
    model: Schema.Struct({ text: Schema.UndefinedOr(Schema.String), revision: Schema.UndefinedOr(Schema.Number) }),
    message: Message,
  }).make({
    init: () => ({ text: undefined, revision: undefined }),
    update: ($, message) => {
      if ($.props.content.kind !== 'renderer') return $.model
      $.props.content.loaded(message.version)
      return { text: message.text, revision: message.revision }
    },
    view: (h, model) => {
      const request = h.props.content.kind === 'renderer' ? h.props.content : undefined
      if (request === undefined) return h.span.attr('hidden', '')
      const shown = model.revision === request.revision ? model.text : undefined
      return h.div.onMount(Watch({ request })).children(shown ?? 'Loading custom content')
    },
  })
}

const custom: DocumentPreviewDefinition = { id: 'custom-viewer', extensions: ['md'], binaryExtensions: ['md'], title: () => 'Custom', loading: 'renderer' }

function preview(h: ReturnType<typeof harness>, read: (signal: AbortSignal) => Promise<{ text: string; version: string }>) {
  const Body = customBody(read)
  return mountNative(TextPreview, h.props({
    definitions: [custom],
    renderSlot: slotStub((hh, key, owner) => key === 'sidebar.right.tab.document' ? Body(hh, { props: { content: (owner as { content: DocumentContent }).content } }) : null),
  }))
}

it('lets a renderer load content, report its version, and reload through the shared toolbar', async () => {
  const h = harness()
  const initial = Promise.withResolvers<{ text: string; version: string }>()
  const reloaded = Promise.withResolvers<{ text: string; version: string }>()
  const read = vi.fn<(signal: AbortSignal) => Promise<{ text: string; version: string }>>()
    .mockImplementation(() => read.mock.calls.length <= 1 ? initial.promise : reloaded.promise)
  const root = await preview(h, read)
  await settle()
  expect(root.container.textContent).toContain('Loading custom content')
  expect(h.instance.getSnapshot().byTab[TAB_ID]?.version).toBeUndefined()
  initial.resolve({ text: 'Custom content v1', version: 'v1' })
  await until(() => { expect(root.container.textContent).toContain('Custom content v1') })
  expect(h.instance.getSnapshot().byTab[TAB_ID]?.version).toBe('v1')
  h.instance.actions.toggledAutoRefresh(TAB_ID)
  h.setVersion('v2')
  await until(() => { expect(root.container.textContent).toContain('changed') })
  root.container.querySelector<HTMLButtonElement>('[data-textpreview-reload-now]')!.click()
  await until(() => { expect(root.container.textContent).toContain('Loading custom content') })
  reloaded.resolve({ text: 'Custom content v2', version: 'v2' })
  await until(() => { expect(root.container.textContent).toContain('Custom content v2') })
  expect(read).toHaveBeenCalledTimes(2)
  expect(h.instance.getSnapshot().byTab[TAB_ID]?.version).toBe('v2')
  expect(h.read).not.toHaveBeenCalled()
  expect(h.bytes).not.toHaveBeenCalled()
})

it('retains renderer content across a body remount', async () => {
  const h = harness()
  const read = vi.fn(async () => ({ text: 'kept', version: 'v1' }))
  const first = await preview(h, read)
  await until(() => { expect(first.container.textContent).toContain('kept') })
  await first.unmount()
  await preview(h, read)
  await settle()
  expect(h.instance.getSnapshot().byTab[TAB_ID]?.version).toBe('v1')
  expect(read.mock.calls.length).toBeGreaterThanOrEqual(1)
})
