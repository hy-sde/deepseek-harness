// @vitest-environment jsdom
/** Reasoning levels of pi-ai models: echo, level rows, API values, refusals, and placement. */
import { screen, within } from '@testing-library/dom'
import { UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { mountComponent, settle } from '@deepseek-ai/dsh-client-test-runtime'
import type { ComponentMount } from '@deepseek-ai/dsh-client-test-runtime'
import type { DeepSeekModelDraft } from '../src/client/DeepSeekModelsEditor.ts'
import { validateDeepSeekModels } from '../src/client/DeepSeekModelsEditor.ts'
import { ModelListEditor } from '../src/client/ModelListEditor.ts'
import { ModelReasoningEfforts, validateReasoningEfforts } from '../src/client/ModelReasoningEfforts.ts'
import type { ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en): string => en[key]

const mounts: ComponentMount[] = []

afterEach(async () => {
  for (const mount of mounts.splice(0).reverse()) await mount.dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** Mount a component and keep it for teardown. */
async function mount(props: { component: unknown; props: object }): Promise<ComponentMount> {
  const mount = await mountComponent(props.component as never, props.props as never)
  await settle()
  mounts.push(mount)
  return mount
}

/** Press an element and let the renderer commit what the press changed. */
async function click(element: Element): Promise<void> {
  ;(element as HTMLElement).click()
  await settle()
}

/** Type into or pick a control the way the browser reports it, then commit the render. */
async function change(
  element: Element,
  init: { target: { value?: string } },
): Promise<void> {
  if (init.target.value !== undefined && 'value' in element) (element as HTMLInputElement).value = init.target.value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}

/** Leave a field, the way a tab-out reports it, then commit the render. */
async function blur(element: Element): Promise<void> {
  element.dispatchEvent(new FocusEvent('blur'))
  await settle()
}

/** Focus a field, then commit the render. */
async function focus(element: Element): Promise<void> {
  element.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  await settle()
}

/** What the group writes when the switch turns on with no stored levels. */
const DEFAULTS = { off: null, low: 'low', medium: 'medium', high: 'high' }

/** The levels llm-pi-ai's schema lists today. */
const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** Parent that owns one model row, as the provider editor does. */
const GroupMessage = UiSchema.TaggedEnum({ Draft: { draft: componentProps<DeepSeekModelDraft>() } })

const GroupHarness = Html.component({
  name: 'ReasoningGroupHarness',
  props: componentProps<{
    model: DeepSeekModelDraft
    levels: readonly string[]
    levelsOnly: boolean
    disabled: boolean
    onChanged: (next: DeepSeekModelDraft) => void
  }>(),
  model: componentProps<{ draft: DeepSeekModelDraft | undefined }>(),
  message: GroupMessage,
}).make({
  init: () => ({ draft: undefined }),
  update: (_, message) => ({ draft: message.draft }),
  view: (h, model) => ModelReasoningEfforts(h, {
    props: {
      model: model.draft ?? h.props.model,
      levels: h.props.levels,
      levelsOnly: h.props.levelsOnly,
      position: 1,
      disabled: h.props.disabled,
      t,
    },
    onEmit: {
      Changed: ({ model: next }) => {
        h.props.onChanged(next)
        return GroupMessage.Draft({ draft: next })
      },
    },
  }),
})

/** Render the group over a parent that owns the draft, reporting every write. */
async function renderGroup(
  initial: DeepSeekModelDraft,
  options: { disabled?: boolean; levels?: readonly string[]; levelsOnly?: boolean } = {},
): Promise<{ writes: DeepSeekModelDraft[]; efforts: () => unknown }> {
  const writes: DeepSeekModelDraft[] = []
  await mount({
    component: GroupHarness,
    props: {
      model: initial,
      levels: options.levels ?? LEVELS,
      levelsOnly: options.levelsOnly ?? false,
      disabled: options.disabled ?? false,
      onChanged: (next: DeepSeekModelDraft) => { writes.push(next) },
    },
  })
  return { writes, efforts: () => writes.at(-1)?.['reasoningEfforts'] }
}

const toggle = () => screen.getByRole('switch', { name: `${en.modelReasoning} 1` })
const levels = () => screen.queryAllByRole<HTMLSelectElement>('combobox').map(select => select.value)
const select = (row: number) => screen.getByRole<HTMLSelectElement>('combobox', { name: `${en.modelReasoningLevel} ${String(row)}` })
const value = (level: string) => screen.getByRole<HTMLInputElement>('textbox', { name: `${level} ${en.modelReasoningValue}` })
const remove = (level: string) => screen.getByRole<HTMLButtonElement>('button', { name: `${en.modelReasoningRemove} ${level}` })
const add = () => screen.getByRole<HTMLButtonElement>('button', { name: en.modelReasoningAdd })
const entriesOf = (efforts: unknown) => Object.entries(efforts as object)

/** Parent that owns the model list, as the provider editor does. */
const ListMessage = UiSchema.TaggedEnum({ Models: { models: componentProps<readonly DeepSeekModelDraft[]>() } })

const ListHarness = Html.component({
  name: 'ReasoningListHarness',
  props: componentProps<{
    models: readonly DeepSeekModelDraft[]
    extra: Record<string, unknown>
    onChanged: (models: readonly DeepSeekModelDraft[]) => void
  }>(),
  model: componentProps<{ models: readonly DeepSeekModelDraft[] | undefined }>(),
  message: ListMessage,
}).make({
  init: () => ({ models: undefined }),
  update: (_, message) => ({ models: message.models }),
  view: (h, model) => ModelListEditor(h, {
    props: (model.models === undefined
      ? { models: h.props.models, ...h.props.extra }
      : { models: model.models, ...h.props.extra }) as never,
    onEmit: {
      Changed: ({ models }) => {
        h.props.onChanged(models)
        return ListMessage.Models({ models })
      },
      Busy: () => undefined,
      Reset: () => undefined,
    },
  }),
})

describe('ModelReasoningEfforts', () => {
  it.each([
    ['absent', { id: 'chat' }],
    ['false', { id: 'chat', reasoningEfforts: false }],
  ])(
    'shows a model whose field is %s as switched off without writing', async (_label, model) => {
      const { writes } = await renderGroup(model)
      expect(toggle().getAttribute('aria-checked')).toBe('false')
      expect(levels()).toEqual([])
      expect(writes).toEqual([])
    })

  it('echoes stored levels in their stored order with their API values', async () => {
    await renderGroup({ id: 'gateway', reasoningEfforts: { off: null, max: 'ultra', high: 'high' } })
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('button', { name: en.modelReasoningHelp })).toBeTruthy()
    expect(levels()).toEqual(['off', 'max', 'high'])
    expect(value('off').value).toBe('')
    expect(value('off').placeholder).toBe(en.modelReasoningOffValuePlaceholder)
    expect(value('off').disabled).toBe(true)
    expect(value('max').value).toBe('ultra')
    expect(value('high').value).toBe('high')
    // Each select offers its own level and the levels no other row uses.
    expect([...select(3).options].map(option => option.value)).toEqual(['minimal', 'low', 'medium', 'high', 'xhigh'])
    expect(screen.queryByText(en.modelReasoningValueRequired)).toBeNull()
  })

  it('turns on with off, low, medium, and high while keeping other fields', async () => {
    const { writes } = await renderGroup({ id: 'chat', contextWindow: 131072, compat: { supportsDeveloperRole: false } })
    await click(toggle())
    expect(writes.at(-1)).toEqual({
      id: 'chat', contextWindow: 131072, compat: { supportsDeveloperRole: false }, reasoningEfforts: DEFAULTS,
    })
    expect(levels()).toEqual(['off', 'low', 'medium', 'high'])
  })

  it('removes the field when switched off and starts from the defaults when switched back on', async () => {
    const { writes } = await renderGroup({ id: 'chat', reasoningEfforts: { off: 'none', high: 'deep' } })
    await click(toggle())
    expect(writes[0]).toEqual({ id: 'chat' })
    await click(toggle())
    expect(writes[1]).toEqual({ id: 'chat', reasoningEfforts: DEFAULTS })
  })

  it('appends the next unused level above the highest row, then the lowest unused one', async () => {
    const { efforts } = await renderGroup({ id: 'chat', reasoningEfforts: { low: 'low', max: 'max' } })
    await click(add())
    expect(levels()).toEqual(['low', 'max', 'off'])
    expect(entriesOf(efforts())).toEqual([['low', 'low'], ['max', 'max'], ['off', null]])
    await click(add())
    expect(levels()).toEqual(['low', 'max', 'off', 'minimal'])
    expect(entriesOf(efforts())).toEqual([['low', 'low'], ['max', 'max'], ['off', null], ['minimal', 'minimal']])
  })

  it('stops adding once every level has a row', async () => {
    await renderGroup({ id: 'chat', reasoningEfforts: { off: null, minimal: 'minimal', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh' } })
    await click(add())
    expect(levels()).toHaveLength(7)
    expect(add().disabled).toBe(true)
  })

  it('changes a level in place, carrying a custom value only between thinking levels', async () => {
    const { efforts } = await renderGroup({ id: 'chat', reasoningEfforts: { low: 'low', high: 'deep', max: 'max' } })
    await change(select(1), { target: { value: 'xhigh' } })
    expect(levels()).toEqual(['xhigh', 'high', 'max'])
    expect(entriesOf(efforts())).toEqual([['xhigh', 'xhigh'], ['high', 'deep'], ['max', 'max']])
    await change(select(2), { target: { value: 'medium' } })
    expect(entriesOf(efforts())).toEqual([['xhigh', 'xhigh'], ['medium', 'deep'], ['max', 'max']])
    await change(select(2), { target: { value: 'off' } })
    expect(entriesOf(efforts())).toEqual([['xhigh', 'xhigh'], ['off', null], ['max', 'max']])
    await change(select(2), { target: { value: 'low' } })
    expect(entriesOf(efforts())).toEqual([['xhigh', 'xhigh'], ['low', 'low'], ['max', 'max']])
  })

  it('edits API values, storing the level name for a cleared field and showing it once the field is left', async () => {
    const { efforts } = await renderGroup({ id: 'gateway', reasoningEfforts: { off: 'none', high: 'high' } })
    expect(value('off').value).toBe('none')
    await change(value('high'), { target: { value: ' deep ' } })
    expect(efforts()).toEqual({ off: 'none', high: 'deep' })
    await change(value('high'), { target: { value: '' } })
    expect(value('high').value).toBe('')
    expect(efforts()).toEqual({ off: 'none', high: 'high' })
    await blur(value('high'))
    expect(value('high').value).toBe('high')
  })

  it.each([
    ['a level besides off without a value', { off: null, high: null }, 'high'],
    ['an empty value', { off: null, high: '' }, 'high'],
    ['an empty off value', { off: '', high: 'high' }, 'off'],
  ])(
    'flags %s that the adapter refuses', async (_label, stored, level) => {
      await renderGroup({ id: 'chat', reasoningEfforts: stored })
      expect(value(level).getAttribute('aria-invalid')).toBe('true')
      expect(screen.getByText(en.modelReasoningValueRequired)).toBeTruthy()
    })

  it('repairs a refused value with the level name once its field is left', async () => {
    const { efforts } = await renderGroup({ id: 'chat', reasoningEfforts: { off: null, high: null } })
    expect(value('high').value).toBe('')
    await focus(value('high'))
    await blur(value('high'))
    expect(efforts()).toEqual({ off: null, high: 'high' })
    expect(value('high').getAttribute('aria-invalid')).toBe('false')
    expect(screen.queryByText(en.modelReasoningValueRequired)).toBeNull()
  })

  it('leaves an accepted value alone when its field is left', async () => {
    const { writes } = await renderGroup({ id: 'chat', reasoningEfforts: { high: 'deep' } })
    await blur(value('high'))
    expect(writes).toEqual([])
  })

  it('shows a valueless field as switched on with no levels, which the adapter refuses', async () => {
    const { writes } = await renderGroup({ id: 'chat', reasoningEfforts: null })
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(levels()).toEqual([])
    expect(screen.getByText(en.modelReasoningNeedsLevel)).toBeTruthy()
    await click(add())
    expect(writes.at(-1)).toEqual({ id: 'chat', reasoningEfforts: { off: null } })
  })

  it('deletes a row and requires a level besides off', async () => {
    const { efforts } = await renderGroup({ id: 'chat', reasoningEfforts: { off: null, high: 'high' } })
    expect(screen.queryByText(en.modelReasoningNeedsLevel)).toBeNull()
    await click(remove('high'))
    expect(levels()).toEqual(['off'])
    expect(efforts()).toEqual({ off: null })
    expect(screen.getByText(en.modelReasoningNeedsLevel)).toBeTruthy()
    await click(remove('off'))
    expect(levels()).toEqual([])
    expect(efforts()).toEqual({})
  })

  it('offers the levels it is given, seeding only the defaults the list names', async () => {
    const { efforts } = await renderGroup({ id: 'gateway' }, { levels: ['off', 'low', 'high', 'ultra'] })
    await click(toggle())
    expect(entriesOf(efforts())).toEqual([['off', null], ['low', 'low'], ['high', 'high']])
    expect([...select(3).options].map(option => option.value)).toEqual(['high', 'ultra'])
    await click(add())
    expect(levels()).toEqual(['off', 'low', 'high', 'ultra'])
    expect(add().disabled).toBe(true)
  })

  it('keeps a stored key the offered levels do not name', async () => {
    const { efforts } = await renderGroup({ id: 'gateway', reasoningEfforts: { turbo: 'turbo-x', high: 'high' } })
    expect(levels()).toEqual(['turbo', 'high'])
    expect([...select(1).options].map(option => option.value)).toEqual(['turbo', 'off', 'minimal', 'low', 'medium', 'xhigh', 'max'])
    await change(value('high'), { target: { value: 'deep' } })
    expect(entriesOf(efforts())).toEqual([['turbo', 'turbo-x'], ['high', 'deep']])
  })

  it('disables every control while read-only or saving', async () => {
    const { writes } = await renderGroup({ id: 'chat', reasoningEfforts: { high: 'deep' } }, { disabled: true })
    expect((toggle() as HTMLButtonElement).disabled).toBe(true)
    expect(select(1).disabled).toBe(true)
    expect(value('high').disabled).toBe(true)
    expect(remove('high').disabled).toBe(true)
    expect(add().disabled).toBe(true)
    toggle().click()
    remove('high').click()
    add().click()
    expect(writes).toEqual([])
  })
})

describe('levels a protocol fixes', () => {
  const GEMINI = ['minimal', 'low', 'medium', 'high']

  it('starts without off, offers only its levels, and fixes each value to the level name', async () => {
    const { efforts } = await renderGroup({ id: 'gemini' }, { levels: GEMINI, levelsOnly: true })
    await click(toggle())
    expect(efforts()).toEqual({ low: 'low', medium: 'medium', high: 'high' })
    expect([...select(1).options].map(option => option.value)).toEqual(['minimal', 'low'])
    expect(value('low').disabled).toBe(true)
    expect(screen.queryByText(en.modelReasoningLevelsOnly)).toBeNull()
  })

  it('resets a custom value to the new level name when a row changes level', async () => {
    const { efforts } = await renderGroup({ id: 'gemini', reasoningEfforts: { high: 'ultra' } }, { levels: GEMINI, levelsOnly: true })
    await change(select(1), { target: { value: 'medium' } })
    expect(efforts()).toEqual({ medium: 'medium' })
  })

  it('names a stored level or value outside the fixed levels', async () => {
    await renderGroup({ id: 'gemini', reasoningEfforts: { off: null, high: 'ultra' } }, { levels: GEMINI, levelsOnly: true })
    expect(screen.getByText(en.modelReasoningLevelsOnly)).toBeTruthy()
  })

  it.each([
    [{ off: null, high: 'high' }],
    [{ high: 'ultra' }],
    [{ xhigh: 'xhigh' }],
  ])(
    'refuses %j on a protocol accepting only its own level names', async (stored) => {
      expect(validateReasoningEfforts([{ id: 'ok' }, { id: 'gemini', reasoningEfforts: stored }], GEMINI))
        .toEqual({ index: 1, key: 'modelReasoningLevelsOnly' })
    })

  it('accepts its own level names', async () => {
    expect(validateReasoningEfforts([{ id: 'gemini', reasoningEfforts: { minimal: 'minimal', high: 'high' } }], GEMINI))
      .toBeUndefined()
  })
})

describe('reasoning-level validation', () => {
  it.each([
    [{}],
    [null],
    [{ off: null }],
    [{ off: 'none' }],
  ])(
    'refuses %j, which offers nothing beyond off', async (stored) => {
      expect(validateReasoningEfforts([{ id: 'ok' }, { id: 'chat', reasoningEfforts: stored }]))
        .toEqual({ index: 1, key: 'modelReasoningNeedsLevel' })
    })

  it.each([
    [{ high: null }],
    [{ off: null, high: '' }],
    [{ off: '', high: 'high' }],
  ])(
    'refuses %j, which holds a value the adapter rejects', async (stored) => {
      expect(validateReasoningEfforts([{ id: 'chat', reasoningEfforts: stored }]))
        .toEqual({ index: 0, key: 'modelReasoningValueRequired' })
    })

  it.each([[undefined], [false], [{ high: 'high' }], [{ off: null, max: 'ultra' }]])(
    'accepts %j', async (stored) => {
      expect(validateReasoningEfforts([{ id: 'chat', reasoningEfforts: stored }])).toBeUndefined()
    })

  it('accepts an inherited model list', async () => {
    expect(validateReasoningEfforts(undefined)).toBeUndefined()
  })

  it('stays out of the shared model checker that DeepSeek and catalog rows use', async () => {
    expect(validateDeepSeekModels([{ id: 'chat', reasoningEfforts: { off: null } }])).toBeUndefined()
  })
})

describe('reasoning levels in the model list', () => {
  const operations: ModelsOperations = {
    discoverModels: () => Promise.resolve({ kind: 'found', models: [] }),
    storeCredential: vi.fn(),
    removeCredential: vi.fn(),
    writeSettings: vi.fn(),
  }

  /** Render the list over a parent that owns the models, reporting every write. */
  async function renderList(
    initial: readonly DeepSeekModelDraft[],
    extra: Record<string, unknown> = {},
  ): Promise<{ writes: DeepSeekModelDraft[][] }> {
    const writes: DeepSeekModelDraft[][] = []
    await mount({
      component: ListHarness,
      props: {
        models: initial,
        extra: {
          reasoningLevels: LEVELS,
          probe: { settingsNs: 'llm-pi-ai' },
          operations,
          disabled: false,
          t,
          onBusyChange: () => {},
          ...extra,
        },
        onChanged: (models: readonly DeepSeekModelDraft[]) => { writes.push([...models]) },
      },
    })
    return { writes }
  }

  it('edits a hand-declared route row', async () => {
    const { writes } = await renderList([{ id: 'my-reasoner' }])
    await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
    await click(toggle())
    expect(writes.at(-1)).toEqual([{ id: 'my-reasoner', reasoningEfforts: DEFAULTS }])
  })

  it('writes only the surviving model\'s own levels after the row above it is deleted', async () => {
    // Rows are keyed by position, so the survivor reuses the deleted model's editor instance.
    const { writes } = await renderList([{ id: 'a' }, { id: 'b' }])
    await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
    await click(screen.getByRole('button', { name: `${en.modelAdvanced} 2` }))
    const first = within(screen.getByRole('group', { name: `${en.modelReasoning} 1` }))
    await click(first.getByRole('switch'))
    await click(first.getByRole('button', { name: `${en.modelReasoningRemove} medium` }))
    await change(first.getByRole('textbox', { name: `high ${en.modelReasoningValue}` }), { target: { value: 'deep' } })
    await click(first.getByRole('switch'))
    await click(screen.getByRole('button', { name: `${en.removeModel} 1` }))
    expect(writes.at(-1)).toEqual([{ id: 'b' }])

    await click(within(screen.getByRole('group', { name: `${en.modelReasoning} 1` })).getByRole('switch'))
    expect(writes.at(-1)).toEqual([{ id: 'b', reasoningEfforts: DEFAULTS }])
  })

  it('edits a catalog route row', async () => {
    const { writes } = await renderList([{ id: 'gpt-5' }], {
      catalogProvider: 'openai',
      probe: { settingsNs: 'llm-pi-ai', provider: 'openai' },
    })
    await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
    await click(toggle())
    expect(writes.at(-1)).toEqual([{ id: 'gpt-5', reasoningEfforts: DEFAULTS }])
  })

  it.each([
    ['without a level list', undefined],
    ['with an empty level list', []],
  ])(
    'shows no reasoning control %s', async (_label, reasoningLevels) => {
      await renderList([{ id: 'gpt-5' }], {
        catalogProvider: 'openai',
        reasoningLevels,
        probe: { settingsNs: 'llm-pi-ai', provider: 'openai' },
      })
      await click(screen.getByRole('button', { name: `${en.modelAdvanced} 1` }))
      expect(screen.getByRole('group', { name: `${en.modelInputTypes} 1` })).toBeTruthy()
      expect(screen.queryByRole('switch', { name: `${en.modelReasoning} 1` })).toBeNull()
    })
})
