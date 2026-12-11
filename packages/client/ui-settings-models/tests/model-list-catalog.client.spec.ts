// @vitest-environment jsdom
/** Catalog reads preserve draft ownership and discard responses for a previous provider. */
import { screen, waitFor, within } from '@testing-library/dom'
import { afterEach, expect, it, vi } from 'vitest'
import { Html } from '@effect/ui/html'
import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { ModelListEditor } from '../src/client/ModelListEditor.ts'
import type { ModelDiscoveryOutcome, ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

const mounts: ComponentMount[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const HarnessMessage = UiSchema.TaggedEnum({ Models: { models: Schema.Array(Schema.Unknown) } })

/** Parent that owns the list, as the provider editor does: an edit returns as new props. */
const ListHarness = Html.component({
  name: 'ModelListHarness',
  props: componentProps<{ input: Record<string, unknown>; onChanged: (models: readonly unknown[]) => void }>(),
  model: componentProps<{ models: readonly unknown[] | undefined }>(),
  message: HarnessMessage,
}).make({
  init: () => ({ models: undefined }),
  update: ($, message) => ({ ...$.model, models: message.models }),
  // Before the first edit the editor sees the caller's own props object, so the
  // catalog read it started stays the one running instead of restarting per render.
  view: (h, model) => ModelListEditor(h, {
    props: (model.models === undefined
      ? h.props.input
      : { ...h.props.input, models: model.models }) as never,
    onEmit: {
      Changed: ({ models }) => {
        h.props.onChanged(models)
        return HarnessMessage.Models({ models })
      },
      Busy: () => undefined,
      Reset: () => undefined,
    },
  }),
})

/** Mount the model list on its own, so a props change reaches its catalog read directly. */
async function mountDirect(props: Record<string, unknown>): Promise<ComponentMount> {
  const mount = await mountComponent(ModelListEditor as never, props as never)
  await settle()
  mounts.push(mount)
  return mount
}

/** Mount the model list under a parent that keeps it fed, and hand that parent fresh props later. */
async function mountList(
  props: Record<string, unknown>,
  onChanged: (models: readonly unknown[]) => void,
): Promise<{ setProps(props: Record<string, unknown>): Promise<void> }> {
  const bind = (next: Record<string, unknown>) => ({ input: next, onChanged })
  const mount = await mountComponent(ListHarness as never, bind(props) as never)
  await settle()
  mounts.push(mount)
  return { setProps: async (next) => { mount.setProps(bind(next) as never); await settle() } }
}

/** Press an element and let the renderer commit what the press changed. */
async function click(element: Element): Promise<void> {
  ;(element as HTMLElement).click()
  await settle()
}

/** Type into a control the way the browser reports it, then commit the render. */
async function change(element: Element, value: string): Promise<void> {
  if ('value' in element) (element as HTMLInputElement).value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}

function operations(discoverModels: ModelsOperations['discoverModels']): ModelsOperations {
  return {
    discoverModels,
    storeCredential: vi.fn(),
    removeCredential: vi.fn(),
    writeSettings: vi.fn(),
  }
}

it('ignores a catalog answer that names a provider other than the current one', async () => {
  // The mounted read never answers, so the only catalog facts this draft sees
  // are the ones pushed below, one for the route it shows and one for another.
  const pending = Promise.withResolvers<ModelDiscoveryOutcome>()
  const onChange = vi.fn()
  const view = await mountDirect({
    models: [{ id: 'm' }],
    onChange,
    operations: operations(() => pending.promise),
    disabled: false,
    t: (key: keyof typeof en) => en[key],
    onBusyChange: () => {},
    catalogProvider: 'new',
    probe: { settingsNs: 'llm-pi-ai', provider: 'new' },
  })
  await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
  const image = screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage })
  expect(image.disabled).toBe(true)

  view.send({ _tag: 'CatalogLoaded', provider: 'old', models: [{ id: 'm', inputModalities: ['text', 'image'] }] })
  await settle()
  // A response the previous provider asked for must not reach this route's draft.
  expect(image.disabled).toBe(true)

  view.send({ _tag: 'CatalogLoaded', provider: 'new', models: [{ id: 'm', inputModalities: ['text', 'image'] }] })
  await settle()
  expect(image.disabled).toBe(false)
  expect(image.checked).toBe(true)
  expect(onChange).not.toHaveBeenCalled()
})

it('uses provider input defaults for a model absent from the installed catalog', async () => {
  const onChange = vi.fn()
  await mountList({
    models: [{ id: 'custom' }],
    onChange,
    defaultInput: ['image'],
    catalogProvider: 'openai',
    probe: { settingsNs: 'llm-pi-ai', provider: 'openai' },
    disabled: false,
    t: (key: keyof typeof en) => en[key],
    onBusyChange: () => {},
    operations: operations(() => Promise.resolve({ kind: 'found', models: [] })),
  }, onChange)
  await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
  const text = screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputText })
  await waitFor(() => { expect(text.disabled).toBe(false) })
  expect(text.checked).toBe(false)
  await click(text)
  expect(onChange).toHaveBeenCalledWith([{ id: 'custom', input: ['text', 'image'] }])
})

it('inherits catalog inputs once an incomplete draft has a model id', async () => {
  const onChange = vi.fn()
  const props = {
    onChange,
    catalogProvider: 'openai',
    probe: { settingsNs: 'llm-pi-ai', provider: 'openai' },
    disabled: false,
    t: (key: keyof typeof en) => en[key],
    onBusyChange: () => {},
    operations: operations(() => Promise.resolve({
      kind: 'found', models: [{ id: 'vision', inputModalities: ['text', 'image'] }],
    })),
  }
  const view = await mountList({ ...props, models: [{}] }, onChange)
  await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
  const image = screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage })
  await waitFor(() => { expect(image.disabled).toBe(false) })
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputText }).checked).toBe(true)
  expect(image.checked).toBe(false)
  expect(onChange).not.toHaveBeenCalled()

  const id = screen.getByLabelText<HTMLInputElement>(`${en.modelId} 1`)
  expect(id.value).toBe('')
  await change(id, 'vision')
  expect(onChange).toHaveBeenCalledExactlyOnceWith([{ id: 'vision' }])
  await view.setProps({ ...props, models: [{ id: 'vision' }] })
  expect(image.checked).toBe(true)
  expect(onChange).toHaveBeenCalledTimes(1)
})

it('restores inherited image input after a failed catalog read is retried manually', async () => {
  const discover = vi.fn<ModelsOperations['discoverModels']>()
    .mockResolvedValueOnce({ kind: 'refused', message: 'Catalog unavailable' })
    .mockResolvedValueOnce({ kind: 'found', models: [{ id: 'vision', inputModalities: ['text', 'image'] }] })
  const onChange = vi.fn()
  await mountList({
    models: [{ id: 'vision' }],
    onChange,
    catalogProvider: 'openai',
    probe: { settingsNs: 'llm-pi-ai', provider: 'openai' },
    disabled: false,
    t: (key: keyof typeof en) => en[key],
    onBusyChange: () => {},
    operations: operations(discover),
  }, onChange)
  await screen.findByText('Catalog unavailable')
  await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
  const image = screen.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage })
  expect(image.checked).toBe(false)

  await click(screen.getByRole('button', { name: en.fetchModels }))
  const picker = await screen.findByRole('dialog', { name: en.fetchTitle })
  await click(within(picker).getByRole('button', { name: en.cancel }))
  await waitFor(() => { expect(image.checked).toBe(true) })
  expect(screen.queryByText('Catalog unavailable')).toBeNull()
  expect(discover).toHaveBeenCalledTimes(2)
  expect(onChange).not.toHaveBeenCalled()
})
