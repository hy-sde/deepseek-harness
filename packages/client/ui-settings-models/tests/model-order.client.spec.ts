// @vitest-environment jsdom
/**
 * Provider-local ordering preserves row instances and unfinished model edits.
 *
 * Both adapters' catalogs mount through the native renderer, and drag gestures
 * reach them as the host's own drag events: `dragstart` puts the row's position
 * on the transfer, `dragenter`/`dragover` reach the innermost registered drop
 * target at most once per frame, and `drop` carries the pointer's position
 * inside that target.
 */
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeepSeekModelsEditor } from '../src/client/DeepSeekModelsEditor.ts'
import type { DeepSeekModelDraft } from '../src/client/DeepSeekModelsEditor.ts'
import { ModelListEditor } from '../src/client/ModelListEditor.ts'
import type { ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

const DRAG_TYPE = 'application/x-dsh-model-order'

const t = (key: keyof typeof en): string => en[key]

const mounts: ComponentMount[] = []
afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** The editor's parent: it owns the draft the editor reports its changes to. */
interface CatalogProps {
  family: 'deepseek' | 'pi-ai'
  initial: readonly DeepSeekModelDraft[]
  changed: (models: DeepSeekModelDraft[]) => void
  disabled?: boolean | undefined
}

const CatalogMessage = UiSchema.TaggedEnum({
  Changed: { models: componentProps<readonly DeepSeekModelDraft[]>() },
  Reset: {},
})

/** The operations a list editor reaches; ordering never interrogates a provider. */
const unusedOperations = {
  discoverModels: vi.fn(), storeCredential: vi.fn(), removeCredential: vi.fn(), writeSettings: vi.fn(),
} as unknown as ModelsOperations

const Catalog = Html.component({
  name: 'ModelOrderCatalog',
  props: componentProps<CatalogProps>(),
  model: componentProps<{ models: readonly DeepSeekModelDraft[] }>(),
  message: CatalogMessage,
}).make({
  init: $ => ({ models: $.props.initial }),
  update: ($, message) => message._tag === 'Changed' ? { models: message.models } : { models: $.props.initial },
  view: (h, model) => {
    const disabled = h.props.disabled === true
    const report = (models: readonly DeepSeekModelDraft[]): void => { h.props.changed([...models]) }
    if (h.props.family === 'deepseek') {
      return DeepSeekModelsEditor(h, {
        props: {
          models: model.models, overridden: true,
          defaultContextWindow: undefined, defaultMaxTokens: undefined, t, disabled,
        },
        onEmit: {
          Changed: ({ models }) => { report(models); return CatalogMessage.Changed({ models }) },
          Reset: () => { report(h.props.initial); return CatalogMessage.Reset() },
        },
      })
    }
    return ModelListEditor(h, {
      props: {
        models: model.models, overridden: true, probe: { settingsNs: 'llm-pi-ai' },
        operations: unusedOperations, t, disabled,
      },
      onEmit: {
        Changed: ({ models }) => { report(models); return CatalogMessage.Changed({ models }) },
        Reset: () => { report(h.props.initial); return CatalogMessage.Reset() },
        Busy: () => undefined,
      },
    })
  },
})

/** Mount one adapter's catalog editor under a parent that keeps its draft. */
async function mountCatalog(
  family: 'deepseek' | 'pi-ai',
  initial: readonly DeepSeekModelDraft[],
  disabled = false,
): Promise<{ container: HTMLElement; changed: ReturnType<typeof vi.fn<(models: DeepSeekModelDraft[]) => void>> }> {
  const changed = vi.fn<(models: DeepSeekModelDraft[]) => void>()
  const mount = await mountComponent(Catalog as never, { family, initial, changed, disabled } as never)
  await settle()
  mounts.push(mount)
  return { container: mount.container, changed }
}

function labelled(scope: ParentNode, label: string): HTMLElement {
  const found = [...scope.querySelectorAll<HTMLElement>('[aria-label]')]
    .find(node => node.getAttribute('aria-label') === label)
  if (found === undefined) throw new Error(`no control labelled "${label}"`)
  return found
}

function query(scope: ParentNode, label: string): HTMLElement | null {
  return [...scope.querySelectorAll<HTMLElement>('[aria-label]')]
    .find(node => node.getAttribute('aria-label') === label) ?? null
}

function handle(scope: ParentNode, position: number): HTMLElement {
  return labelled(scope, `${en.reorderModel} ${String(position)}`)
}

function disclosure(scope: ParentNode, position: number): HTMLElement {
  return labelled(scope, `${en.modelAdvanced} ${String(position)}`)
}

/** The row element a control belongs to, found by the row key the list renders. */
function rowOf(element: Element): HTMLElement {
  const row = element.closest('[data-row-key]')
  if (!(row instanceof HTMLElement)) throw new Error('Model row is missing')
  return row
}

/** The list element the rows live in, which outlives an emptied catalog. */
function listOf(scope: ParentNode): HTMLElement {
  const list = rowOf(handle(scope, 1)).parentElement
  if (list === null) throw new Error('Model list is missing')
  return list
}

function type(element: Element, value: string): void {
  ;(element as HTMLInputElement).value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

async function press(element: Element): Promise<void> {
  ;(element as HTMLElement).click()
  await settle()
}

/** A disclosure press that collapses the row moves focus back to it, so it records the press first. */
async function pressDisclosure(element: Element): Promise<void> {
  element.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  ;(element as HTMLElement).click()
  await settle()
}

async function moveFocus(element: HTMLElement): Promise<void> {
  element.focus()
  await settle()
}

async function pressKey(element: Element, key: string): Promise<void> {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await settle()
}

/** One drag's transfer: the host reads its types, puts the source's strings on it, and draws the preview. */
interface Transfer {
  types: readonly string[]
  getData(type: string): string
  setData(type: string, value: string): void
  setDragImage(image: HTMLElement, x: number, y: number): void
  effectAllowed: string
  dropEffect: string
}

function transfer(types: readonly string[] = [DRAG_TYPE]): Transfer {
  const data = new Map<string, string>()
  return {
    types,
    getData: type => data.get(type) ?? '',
    setData: vi.fn((type: string, value: string) => { data.set(type, value) }),
    setDragImage: vi.fn(),
    effectAllowed: '',
    dropEffect: '',
  }
}

/** The button whose visible text is `text`, which is how these actions are named. */
function buttonByText(scope: ParentNode, text: string): HTMLElement {
  const found = [...scope.querySelectorAll('button')].find(button => button.textContent?.trim() === text)
  if (found === undefined) throw new Error(`no button "${text}"`)
  return found
}

function dragEvent(target: EventTarget, eventType: string, dragged: Transfer, clientY?: number): void {
  const event = new Event(eventType, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    dataTransfer: { value: dragged },
    ...clientY === undefined ? {} : { clientY: { value: clientY } },
  })
  target.dispatchEvent(event)
}

/** Await the frame in which the host sends its coalesced `dragover`, then the render it causes. */
async function frame(): Promise<void> {
  await new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { resolve() })
    else setTimeout(() => { resolve() }, 16)
  })
  await settle()
}

/** Await the host's deferred window-leave check, then the render it causes. */
async function task(): Promise<void> {
  await new Promise<void>((resolve) => { setTimeout(() => { resolve() }, 0) })
  await settle()
}

describe.each(['deepseek', 'pi-ai'] as const)('%s model ordering', (family) => {
  it('keeps name editing expanded after blur and restores disclosure focus on collapse', async () => {
    const { container } = await mountCatalog(family, [{ id: 'first', name: 'First' }])
    const name = labelled(container, `${en.modelName} 1`)
    const toggle = disclosure(container, 1)
    await moveFocus(name)
    // Typing a display name opens the row's options and leaves them open.
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await moveFocus(handle(container, 1))
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    await moveFocus(name)
    await pressDisclosure(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(toggle)
    expect(labelled(container, `${en.modelName} 1`)).toBe(name)
  })

  it('moves a complete model and its expanded capacity draft to the drop position', async () => {
    const first = { id: 'first', name: 'First', contextWindow: 4096, input: ['image'], hidden: { preserved: true } }
    const second = { id: 'second', maxTokens: 1024 }
    const third = { id: 'third' }
    const { container, changed } = await mountCatalog(family, [first, second, third])
    const identity = labelled(container, `${en.modelId} 1`)
    const source = handle(container, 1)
    const destination = rowOf(handle(container, 3))
    await press(disclosure(container, 1))
    type(labelled(container, `${en.contextWindow} 1`), 'unfinished')
    type(labelled(container, `${en.maxTokens} 1`), '2000')
    await settle()
    changed.mockClear()

    const dragged = transfer()
    dragEvent(source, 'dragstart', dragged)
    await settle()
    expect(dragged.setData).toHaveBeenCalledExactlyOnceWith(DRAG_TYPE, '1')
    // The drop lands on the upper half of the third row, so the model goes between the other two.
    vi.spyOn(destination, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    dragEvent(destination, 'dragenter', dragged, 110)
    dragEvent(destination, 'dragover', dragged, 110)
    await frame()
    expect(destination.dataset.dropTarget).toBe('before')
    expect(changed).not.toHaveBeenCalled()
    dragEvent(destination, 'drop', dragged, 110)
    await settle()
    dragEvent(source, 'dragend', dragged)
    await settle()

    expect(changed).toHaveBeenCalledExactlyOnceWith([
      second, { ...first, contextWindow: Number.NaN, maxTokens: 2000 }, third,
    ])
    // The row's controls are the ones that moved, and they keep the text being typed.
    expect(labelled(container, `${en.modelId} 2`)).toBe(identity)
    expect((labelled(container, `${en.contextWindow} 2`) as HTMLInputElement).value).toBe('unfinished')
    expect((labelled(container, `${en.maxTokens} 2`) as HTMLInputElement).value).toBe('2000')
    expect(query(container, `${en.contextWindow} 1`)).toBeNull()
    expect(first.contextWindow).toBe(4096)
  })

  it('moves with arrow keys, retains focus, and ignores moves past either end', async () => {
    const { container, changed } = await mountCatalog(family, [{ id: 'first' }, { id: 'second' }])
    const source = handle(container, 1)
    expect(source.getAttribute('aria-description')).toBe(en.reorderModelHelp)
    source.focus()
    await pressKey(source, 'ArrowUp')
    expect(changed).not.toHaveBeenCalled()
    await pressKey(source, 'ArrowDown')
    // The moved row keeps the element the keyboard is on.
    expect(handle(container, 2)).toBe(source)
    expect(document.activeElement).toBe(source)
    expect(changed).toHaveBeenCalledExactlyOnceWith([{ id: 'second' }, { id: 'first' }])
    await pressKey(source, 'ArrowDown')
    await pressKey(source, 'ArrowUp')
    expect(changed).toHaveBeenCalledTimes(2)
    expect(changed).toHaveBeenLastCalledWith([{ id: 'first' }, { id: 'second' }])
  })

  it('marks and inserts before or after a row, ignoring insertions that keep the order', async () => {
    const { container, changed } = await mountCatalog(family, [{ id: 'first' }, { id: 'second' }, { id: 'third' }])
    const source = handle(container, 3)
    const destination = rowOf(handle(container, 1))
    vi.spyOn(destination, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    const dragged = transfer()
    dragEvent(source, 'dragstart', dragged)
    dragEvent(destination, 'dragenter', dragged, 110)
    dragEvent(destination, 'dragover', dragged, 110)
    await frame()
    expect(destination.dataset.dropTarget).toBe('before')
    dragEvent(destination, 'dragover', dragged, 130)
    await frame()
    expect(destination.dataset.dropTarget).toBe('after')
    dragEvent(destination, 'drop', dragged, 110)
    await settle()
    dragEvent(source, 'dragend', dragged)
    await settle()
    expect(changed).toHaveBeenCalledExactlyOnceWith([{ id: 'third' }, { id: 'first' }, { id: 'second' }])
    expect(destination.dataset.dropTarget).toBeUndefined()
    changed.mockClear()

    // Dropping a row into the gap it already fills keeps the order.
    const adjacent = rowOf(handle(container, 2))
    vi.spyOn(adjacent, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    dragEvent(handle(container, 2), 'dragstart', dragged)
    dragEvent(adjacent, 'drop', dragged, 130)
    await settle()
    dragEvent(handle(container, 2), 'dragend', dragged)
    await settle()
    dragEvent(handle(container, 3), 'dragstart', dragged)
    dragEvent(adjacent, 'drop', dragged, 110)
    await settle()
    dragEvent(handle(container, 3), 'dragend', dragged)
    await settle()
    expect(changed).not.toHaveBeenCalled()
  })

  it('previews the whole expanded row from its handle and cleans it up at drag end or unmount', async () => {
    const { container } = await mountCatalog(family, [{ id: 'first' }])
    const source = handle(container, 1)
    await press(disclosure(container, 1))
    const dragged = transfer()
    dragEvent(source, 'dragstart', dragged)
    await settle()
    const preview = vi.mocked(dragged.setDragImage).mock.calls[0]![0]
    expect(preview.inert).toBe(true)
    expect(preview.getAttribute('aria-hidden')).toBe('true')
    expect(preview.querySelector('[data-row-key]')).toBeNull()
    expect((labelled(preview, `${en.modelId} 1`) as HTMLInputElement).value).toBe('first')
    expect((labelled(preview, `${en.contextWindow} 1`) as HTMLElement).tabIndex).toBe(-1)
    expect(source.getAttribute('draggable')).toBe('true')
    dragEvent(source, 'dragend', dragged)
    await settle()
    expect(preview.isConnected).toBe(false)
    dragEvent(source, 'dragend', dragged)
    await settle()
    dragEvent(source, 'dragstart', dragged)
    await settle()
    const nextPreview = vi.mocked(dragged.setDragImage).mock.calls[1]![0]
    for (const mount of mounts.splice(0)) await mount.dispose()
    expect(nextPreview.isConnected).toBe(false)
  })

  it('keeps canceled, same-row, foreign, and disabled drops from changing the draft', async () => {
    const { container, changed } = await mountCatalog(family, [{ id: 'first' }, { id: 'second' }])
    const destination = rowOf(handle(container, 2))
    vi.spyOn(destination, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    const dragged = transfer()
    // A drop with no drag behind it moves nothing.
    dragEvent(destination, 'drop', dragged, 110)
    await settle()
    // A canceled drag leaves nothing to drop.
    dragEvent(handle(container, 1), 'dragstart', dragged)
    dragEvent(handle(container, 1), 'dragend', dragged)
    await settle()
    dragEvent(destination, 'drop', dragged, 110)
    await settle()
    // A row dropped on the gap it already fills moves nothing.
    dragEvent(handle(container, 1), 'dragstart', dragged)
    dragEvent(destination, 'drop', dragged, 110)
    await settle()
    dragEvent(handle(container, 1), 'dragend', dragged)
    await settle()
    // A drag carrying another type is not a model reorder at all.
    dragEvent(handle(container, 1), 'dragstart', transfer(['text/plain']))
    dragEvent(destination, 'drop', transfer(['text/plain']), 110)
    await settle()
    dragEvent(handle(container, 1), 'dragend', dragged)
    await settle()
    expect(changed).not.toHaveBeenCalled()

    const disabled = await mountCatalog(family, [{ id: 'first' }, { id: 'second' }], true)
    const disabledDestination = rowOf(handle(disabled.container, 2))
    vi.spyOn(disabledDestination, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    const disabledHandle = handle(disabled.container, 1)
    expect((disabledHandle as HTMLButtonElement).disabled).toBe(true)
    expect(disabledHandle.getAttribute('draggable')).toBe('false')
    await pressKey(disabledHandle, 'ArrowDown')
    dragEvent(disabledHandle, 'dragstart', dragged)
    dragEvent(disabledDestination, 'drop', dragged, 110)
    await settle()
    expect(disabled.changed).not.toHaveBeenCalled()
  })

  it('clears an outside insertion marker without clearing an internal move or another row', async () => {
    const { container, changed } = await mountCatalog(family, [{ id: 'first' }, { id: 'second' }, { id: 'third' }])
    const source = handle(container, 1)
    const second = rowOf(handle(container, 2))
    const third = rowOf(handle(container, 3))
    vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    vi.spyOn(third, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
    const dragged = transfer()
    dragEvent(source, 'dragstart', dragged)
    dragEvent(second, 'dragenter', dragged, 130)
    dragEvent(second, 'dragover', dragged, 130)
    await frame()
    expect(second.dataset.dropTarget).toBe('after')
    // A pointer move between the row and its own controls sends nothing.
    dragEvent(second.querySelector('input')!, 'dragenter', dragged, 130)
    dragEvent(second, 'dragleave', dragged, 130)
    await task()
    expect(second.dataset.dropTarget).toBe('after')
    // Reaching another row clears the one left behind.
    dragEvent(third, 'dragenter', dragged, 130)
    await settle()
    expect(second.dataset.dropTarget).toBeUndefined()
    dragEvent(third, 'dragover', dragged, 130)
    await frame()
    expect(third.dataset.dropTarget).toBe('after')
    // Leaving the window with no row entered clears the marker too.
    dragEvent(third, 'dragleave', dragged, 130)
    await task()
    expect(third.dataset.dropTarget).toBeUndefined()
    dragEvent(source, 'dragend', dragged)
    await settle()
    expect(changed).not.toHaveBeenCalled()
  })

  it('keeps the animated list mounted when its last row is removed', async () => {
    const { container } = await mountCatalog(family, [{ id: 'first' }])
    const list = listOf(container)
    await press(labelled(container, `${en.removeModel} 1`))
    expect(list.isConnected).toBe(true)
    expect(container.textContent).toContain(en.modelsEmpty)
  })

  it('keeps blank rows distinct through editing, moves, removal, and addition', async () => {
    const { container } = await mountCatalog(family, [{ id: '' }, { id: '' }])
    const first = labelled(container, `${en.modelId} 1`)
    const second = labelled(container, `${en.modelId} 2`)
    first.focus()
    await settle()
    type(first, 'renamed')
    await settle()
    expect(document.activeElement).toBe(first)
    await pressKey(handle(container, 1), 'ArrowDown')
    expect(labelled(container, `${en.modelId} 2`)).toBe(first)
    expect(labelled(container, `${en.modelId} 1`)).toBe(second)
    await press(labelled(container, `${en.removeModel} 1`))
    expect(labelled(container, `${en.modelId} 1`)).toBe(first)
    await press(buttonByText(container, en.addModel))
    expect(labelled(container, `${en.modelId} 2`)).not.toBe(second)
    await pressKey(handle(container, 2), 'ArrowUp')
    expect(labelled(container, `${en.modelId} 2`)).toBe(first)
  })

  it('restores inherited order and clears row drafts when defaults are restored', async () => {
    const { container } = await mountCatalog(family, [{ id: 'first' }, { id: 'second' }])
    await press(disclosure(container, 1))
    type(labelled(container, `${en.contextWindow} 1`), 'bad')
    await settle()
    await pressKey(handle(container, 1), 'ArrowDown')
    await press(buttonByText(container, en.resetModels))
    expect((labelled(container, `${en.modelId} 1`) as HTMLInputElement).value).toBe('first')
    expect(query(container, `${en.contextWindow} 1`)).toBeNull()
    await press(disclosure(container, 1))
    expect((labelled(container, `${en.contextWindow} 1`) as HTMLInputElement).value).toBe('')
  })
})

it('does not accept another provider editor\'s dragged model', async () => {
  const first = await mountCatalog('pi-ai', [{ id: 'a' }, { id: 'b' }])
  const second = await mountCatalog('deepseek', [{ id: 'c' }, { id: 'd' }])
  const source = handle(first.container, 1)
  const destination = rowOf(handle(second.container, 2))
  vi.spyOn(destination, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 200, 40))
  const dragged = transfer()
  dragEvent(source, 'dragstart', dragged)
  dragEvent(destination, 'dragenter', dragged, 110)
  dragEvent(destination, 'dragover', dragged, 110)
  await frame()
  dragEvent(destination, 'drop', dragged, 110)
  await settle()
  dragEvent(source, 'dragend', dragged)
  await settle()
  expect(first.changed).not.toHaveBeenCalled()
  expect(second.changed).not.toHaveBeenCalled()
})
