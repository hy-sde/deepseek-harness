// @vitest-environment jsdom
/** Input-type defaults, nonempty selections, and hidden model metadata. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { ModelInputTypes } from '../src/client/ModelInputTypes.ts'
import { en } from '../src/client/locales.ts'
import { check, cleanupDom, renderNative, settle, within } from './native-render.ts'

afterEach(cleanupDom)

interface HarnessProps {
  model: Record<string, unknown>
  field: 'inputModalities' | 'input'
  position: number
  disabled: boolean
  fallback?: readonly string[]
  onChange: (model: Record<string, unknown>) => void
}

const Harness = Html.component({
  name: 'ModelInputTypesHarness',
  props: componentProps<HarnessProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => ModelInputTypes(h, {
    model: h.props.model,
    field: h.props.field,
    position: h.props.position,
    disabled: h.props.disabled,
    ...h.props.fallback === undefined ? {} : { fallback: h.props.fallback },
    t: key => en[key],
    onChange: (next) => { h.props.onChange(next); return undefined },
  }),
})

describe.each(['inputModalities', 'input'] as const)('%s input types', (field) => {
  it('edits the inherited selection without losing its image capability', async () => {
    const onChange = vi.fn()
    const view = await renderNative(Harness, {
      model: { id: 'vision' }, field, position: 1, fallback: ['text', 'image'], disabled: false, onChange,
    })
    const box = within(view.container)
    expect(box.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage }).checked).toBe(true)
    check(box.getByRole('checkbox', { name: en.modelInputText }), false)
    await settle()
    expect(onChange).toHaveBeenCalledWith({ id: 'vision', [field]: ['image'] })
  })

  it.each([
    [undefined, true, false],
    [[], true, false],
    [['text'], true, false],
    [['text', 'image'], true, true],
    [['image'], false, true],
  ] as const)('displays %j without materializing an override', async (modalities, text, image) => {
    const onChange = vi.fn()
    const view = await renderNative(Harness, {
      model: { id: 'preview', [field]: modalities }, field, position: 2, disabled: false, onChange,
    })
    const box = within(view.container)
    expect(box.getByRole('group', { name: `${en.modelInputTypes} 2` })).toBeTruthy()
    expect(box.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputText }).checked).toBe(text)
    expect(box.getByRole<HTMLInputElement>('checkbox', { name: en.modelInputImage }).checked).toBe(image)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('enables images and keeps unrelated metadata', async () => {
    const onChange = vi.fn()
    const model = { id: 'preview', contextWindow: 123456, systemPromptUpdate: 'in-history' }
    const view = await renderNative(Harness, { model, field, position: 1, disabled: false, onChange })
    check(within(view.container).getByRole('checkbox', { name: en.modelInputImage }), true)
    await settle()
    expect(onChange).toHaveBeenCalledWith({ ...model, [field]: ['text', 'image'] })
    expect(model).not.toHaveProperty(field)
  })

  it('removes DeepSeek image limits when images are unchecked', async () => {
    const onChange = vi.fn()
    const model = { id: 'vision', [field]: ['text', 'image'], description: 'kept', imagePixelBudget: 'low', imageTargetBytes: 12345 }
    const view = await renderNative(Harness, { model, field, position: 1, disabled: false, onChange })
    check(within(view.container).getByRole('checkbox', { name: en.modelInputImage }), false)
    await settle()
    expect(onChange).toHaveBeenCalledWith({
      id: 'vision', description: 'kept', [field]: ['text'],
      ...field === 'input' ? { imagePixelBudget: 'low', imageTargetBytes: 12345 } : {},
    })
    expect(model[field]).toEqual(['text', 'image'])
  })

  it('allows image-only input without discarding image limits', async () => {
    const onChange = vi.fn()
    const model = { id: 'vision', [field]: ['text', 'image'], imagePixelBudget: 'low' }
    const view = await renderNative(Harness, { model, field, position: 1, disabled: false, onChange })
    check(within(view.container).getByRole('checkbox', { name: en.modelInputText }), false)
    await settle()
    expect(onChange).toHaveBeenCalledWith({ ...model, [field]: ['image'] })
  })

  it.each(['text', 'image'])('keeps the last selected type %s', async (modality) => {
    const onChange = vi.fn()
    const view = await renderNative(Harness, {
      model: { id: 'preview', [field]: [modality] }, field, position: 1, disabled: false, onChange,
    })
    const selected = within(view.container).getByRole<HTMLInputElement>('checkbox', { checked: true })
    expect(selected.disabled).toBe(true)
    selected.click()
    await settle()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('disables both checkboxes while read-only or saving', async () => {
    const onChange = vi.fn()
    const view = await renderNative(Harness, {
      model: { id: 'preview', [field]: ['text', 'image'] }, field, position: 1, disabled: true, onChange,
    })
    for (const checkbox of within(view.container).getAllByRole<HTMLInputElement>('checkbox')) {
      expect(checkbox.disabled).toBe(true)
      checkbox.click()
    }
    await settle()
    expect(onChange).not.toHaveBeenCalled()
  })
})
