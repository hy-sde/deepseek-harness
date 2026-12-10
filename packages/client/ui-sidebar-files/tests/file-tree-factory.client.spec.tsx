// @vitest-environment jsdom
/** Real Factory composition, local Component identity, locale, and missing-definition fallback. */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { expect, it, onTestFinished, vi } from 'vitest'
import { fireEvent, within } from '@testing-library/dom'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FactoryLocalComponentPropsOf, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import { makeTranslate, SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { FileTree } from '../src/client/FileTree.ts'
import type { FileTreeInput } from '../src/client/FileTree.ts'
import { en } from '../src/client/locales.ts'

/** The accessory's own counter: one message per press, kept while the owner draws it again. */
const CounterAccessory = Html.component({
  name: '@dsh/test/files-tree-counter-accessory',
  props: componentProps<FactoryLocalComponentPropsOf<'sidebar.files.tree', 'accessory'>>(),
  model: Schema.Struct({ count: Schema.Number }),
  message: UiSchema.TaggedEnum({ Count: {} }),
}).make({
  init: () => ({ count: 0 }),
  update: $ => $.evolve({ count: $.model.count + 1 }),
  view: (h, model) => h.button
    .attr('type', 'button')
    .on('click', { _tag: 'Count' } as never)
    .children(`${h.props.entry.path}: ${String(model.count)}`),
})

/** A selected accessory that draws nothing. */
const EmptyAccessory = Html.component({
  name: '@dsh/test/files-tree-empty-accessory',
  props: componentProps<FactoryLocalComponentPropsOf<'sidebar.files.tree', 'accessory'>>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({ init: () => null, update: $ => $.model, view: h => h.text('') })

/** The owner's input store, set by the spec before the frame mounts. */
let store: SnapshotStore<FileTreeInput>

const RootMessage = UiSchema.TaggedEnum({ Input: { input: componentProps<FileTreeInput>() } })

/** Report each write to the owner's input store, as a caller redrawing the page reports new data. */
const WatchInput = Mount.makeStream('TreeFactory.WatchInput', {
  args: { store: componentProps<SnapshotStore<FileTreeInput>>() },
}, (_node, initial) => Stream.callback<typeof RootMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  const unsubscribe = initial.store.subscribe(() => {
    // The store freezes its snapshots; a message payload must stay extensible for the runtime's equality tag.
    Queue.offerUnsafe(queue, RootMessage.Input({ input: { ...initial.store.getSnapshot() } }))
  })
  yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
  yield* Effect.never
  return Component.noop
}))))

/** The owner of the three occurrences: one with a selected accessory, one bare, one selecting an empty accessory. */
const Root = Html.component({
  name: '@dsh/test/files-tree-factory-root',
  props: componentProps<PropsRenderFactories>(),
  model: Schema.Struct({ input: componentProps<FileTreeInput>() }),
  message: RootMessage,
}).make({
  init: () => ({ input: store.getSnapshot() }),
  update: ($, message) => $.evolve({ input: message.input }),
  view: (h, model) => h.div.children(
    h.span.style({ display: 'contents' }).onMount(WatchInput({ store })),
    h.section.attr('data-case', 'custom').children(h.props.renderFactorySlot(h, 'sidebar.files.tree', model.input, {
      key: 'custom', slots: { accessory: CounterAccessory }, fallback: h.p.children('Unavailable'),
    })),
    h.section.attr('data-case', 'default').children(h.props.renderFactorySlot(h, 'sidebar.files.tree', model.input, { key: 'default' })),
    h.section.attr('data-case', 'empty').children(h.props.renderFactorySlot(h, 'sidebar.files.tree', model.input, {
      key: 'empty', slots: { accessory: EmptyAccessory },
    })),
  ),
})

it('composes independent local accessories and preserves their state across input updates', async () => {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(() => runtime.dispose())
  const revision = { revision: 0 }
  runtime.slots.installLocale({
    getSnapshot: () => revision, subscribe: () => () => {}, bind: () => makeTranslate(en),
  })
  const unregister = runtime.slots.registerFactory({
    name: 'sidebar.files.tree', scope: 'root', locale: 'sidebarFiles', slots: { accessory: { scope: 'root' } },
  }, FileTree)
  const input = createSnapshotStore<FileTreeInput>({
    root: 'pr', entries: [{ path: 'pr/a', name: 'a' }], expanded: [], onToggle: vi.fn(), onOpen: vi.fn(),
  })
  store = input
  await runtime.root.declare({}, Root as never)
  const view = runtime.renderRoot()
  const page = within(view.container)
  fireEvent.click(page.getByRole('button', { name: 'pr/a: 0' }))
  await runtime.flush()
  expect(page.getByRole('button', { name: 'pr/a: 1' })).toBeTruthy()
  for (const variant of ['default', 'empty']) {
    expect(view.container.querySelector(`[data-case="${variant}"] [data-files-path] button`)?.nextElementSibling?.textContent).toBe('')
  }
  input.set({ root: 'pr', entries: [{ path: 'pr/a', name: 'renamed' }], expanded: [], onToggle: vi.fn(), onOpen: vi.fn() })
  await runtime.flush()
  expect(page.getByRole('button', { name: 'pr/a: 1' })).toBeTruthy()
  input.set({ root: 'pr', entries: [], expanded: [], onToggle: vi.fn(), onOpen: vi.fn() })
  await runtime.flush()
  expect(page.getAllByText(en.empty)).toHaveLength(3)
  unregister()
  await runtime.flush()
  expect(page.getByText('Unavailable')).toBeTruthy()
  expect(view.container.querySelector('[data-case="default"]')?.textContent).toBe('')
})
