// @vitest-environment jsdom
/** Provider retry-policy fields of the Models editor card. */
import { Schema as EffectSchema } from 'effect'
import { Html } from '@effect/ui/html'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import { cleanupDom, fireEvent, renderNative, screen, settle, waitFor } from './native-render.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { ProviderEditor } from '../src/client/ProviderEditor.ts'
import type { ProviderEditorProps } from '../src/client/ProviderEditor.ts'
import type { ModelsOperations } from '../src/client/operations.ts'
import { en } from '../src/client/locales.ts'
import { settingsSchema } from './settings-schema.client.ts'

afterEach(cleanupDom)

interface EditorHarnessProps extends Omit<ProviderEditorProps, never> {
  onClose: (changed: boolean) => void
}

const EditorHarness = Html.component({
  name: 'ProviderEditorHarness',
  props: componentProps<EditorHarnessProps>(),
  model: EffectSchema.Null,
  message: EffectSchema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: h => ProviderEditor(h, {
    props: h.props,
    onEmit: {
      Closed: ({ changed }) => { h.props.onClose(changed); return undefined },
      Busy: () => undefined,
      Engaged: () => undefined,
    },
  }),
})

/** Set a control value and send both native edit events a controlled field may listen for. */
function change(element: Element, value: string): void {
  if (element instanceof HTMLSelectElement) {
    element.value = value
    element.dispatchEvent(new Event('change', { bubbles: true }))
    return
  }
  if (element instanceof HTMLInputElement) element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

// The `retryPolicy` schema both adapters embed (`RetryPolicySchema` in dsh-llm).
const backoff = Schema.object({
  initialDelayMs: Schema.number().min(Number.MIN_VALUE).max(2_147_483_647).default(500),
  maxDelayMs: Schema.number().min(Number.MIN_VALUE).max(2_147_483_647).default(10_000),
  jitterRatio: Schema.number().min(0).max(1).default(0.1),
})
const RetryPolicy = Schema.union([
  Schema.object({
    mode: Schema.const('normal').required(),
    maxRetries: Schema.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER).default(5),
    retryableCodes: Schema.array(Schema.union([
      ...['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'STREAM_CLOSED', 'MALFORMED_RESPONSE', 'QUOTA']
        .map(code => Schema.const(code)),
      Schema.string().min(1),
    ])).min(1).default(['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT']),
    backoff,
  }),
  Schema.object({ mode: Schema.const('always').required(), backoff }),
])

const json = (schema: Schema): JsonValue => JSON.parse(JSON.stringify(schema.toJSON())) as JsonValue

function deepSeekNamespace(layers: { base?: JsonValue; user?: JsonValue } = {}): SettingsNamespaceView {
  return {
    ns: 'llm-deepseek',
    schema: json(Schema.object({
      baseURL: Schema.string(),
      models: Schema.array(Schema.object({ id: Schema.string() })),
      retryPolicy: RetryPolicy,
    })),
    value: { models: [{ id: 'deepseek-v4-flash' }] },
    base: layers.base ?? {},
    user: layers.user ?? {},
    autoGenerate: true, applies: 'live', secrets: [], revision: 3,
  }
}

function piAiNamespace(): SettingsNamespaceView {
  const providers = { openai: { apiKeyEnv: 'OPENAI_API_KEY' } }
  return {
    ns: 'llm-pi-ai',
    schema: json(Schema.object({ providers: Schema.dict(Schema.object({ apiKeyEnv: Schema.string(), retryPolicy: RetryPolicy })) })),
    value: { providers }, user: { providers },
    autoGenerate: true, applies: 'live', secrets: [], revision: 0,
  }
}

async function setup(namespace: SettingsNamespaceView, settingsPath: string[] = []) {
  const writeSettings = vi.fn<ModelsOperations['writeSettings']>(() => Promise.resolve({ kind: 'written', view: namespace }))
  const operations: ModelsOperations = {
    storeCredential: vi.fn(() => Promise.resolve()),
    removeCredential: vi.fn(() => Promise.resolve()),
    writeSettings,
    discoverModels: vi.fn<ModelsOperations['discoverModels']>(() => Promise.resolve({ kind: 'found', models: [] })),
  }
  const onClose = vi.fn()
  const view = await renderNative(EditorHarness, {
    provider: 'route', displayName: 'Route', namespace, schema: settingsSchema,
    settingsPath, operations, t: (key: keyof typeof en) => en[key], readOnly: false, onClose,
  })
  return { writeSettings, onClose, view }
}

const mode = () => screen.getByRole<HTMLSelectElement>('combobox', { name: en.retryPolicy })
const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const CODE_LABELS: Record<string, string> = {
  EMPTY_RESPONSE: en.retryCodeEmptyResponse,
  RATE_LIMIT: en.retryCodeRateLimit,
  SERVER: en.retryCodeServer,
  TIMEOUT: en.retryCodeTimeout,
  TRANSPORT: en.retryCodeTransport,
  STREAM_CLOSED: en.retryCodeStreamClosed,
}
const customCode = () => screen.getByRole<HTMLInputElement>('textbox', { name: en.retryCodeCustom })
const addCode = () => screen.getByRole<HTMLButtonElement>('button', { name: en.retryCodeAdd })
const code_ = (code: string) => screen.getByRole<HTMLInputElement>('checkbox', { name: CODE_LABELS[code] ?? code })
const apply = () => screen.getByText<HTMLButtonElement>(en.apply)

describe('retry policy fields', () => {
  it('inherits by default and writes an explicitly chosen normal policy', async () => {
    const { writeSettings, onClose } = await setup(deepSeekNamespace())
    expect(mode().value).toBe('')
    expect(mode().selectedOptions[0]?.textContent).toBe(`Default (${en.retryModeNormal})`)
    expect(screen.queryByLabelText(en.retryMaxRetries)).toBeNull()

    change(mode(), { target: { value: 'normal' } })
    await settle()
    expect(input(en.retryMaxRetries).placeholder).toBe('5')
    expect(['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT'].every(code => code_(code).checked)).toBe(true)
    expect(code_('STREAM_CLOSED').checked).toBe(false)
    expect(input(en.retryInitialDelay).placeholder).toBe('500')
    expect(input(en.retryMaxDelay).placeholder).toBe('10000')
    expect(input(en.retryJitter).placeholder).toBe('0.1')

    change(input(en.retryMaxRetries), { target: { value: '3' } })
    await settle()
    for (const code of ['EMPTY_RESPONSE', 'TIMEOUT', 'TRANSPORT']) fireEvent.click(code_(code))
    await settle()
    change(input(en.retryJitter), { target: { value: '0.' } })
    await settle()
    expect(input(en.retryJitter).value).toBe('0.')
    change(input(en.retryJitter), { target: { value: '0.25' } })
    await settle()
    fireEvent.click(apply())
    await settle()

    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(writeSettings).toHaveBeenCalledWith('llm-deepseek', [
      { op: 'set', path: ['retryPolicy', 'mode'], value: 'normal' },
      { op: 'set', path: ['retryPolicy', 'maxRetries'], value: 3 },
      { op: 'set', path: ['retryPolicy', 'retryableCodes'], value: ['RATE_LIMIT', 'SERVER'] },
      { op: 'set', path: ['retryPolicy', 'backoff', 'jitterRatio'], value: 0.25 },
    ], 3)
  })

  it.each([
    [en.retryMaxRetries, '-1', en.retryValueMin.replace('{min}', '0')],
    [en.retryMaxRetries, '1.5', en.retryValueInteger],
    [en.retryMaxRetries, 'many', en.retryValueNumber],
    [en.retryInitialDelay, '0', en.retryValuePositive],
    [en.retryInitialDelay, '0x10', en.retryValueNumber],
    [en.retryMaxDelay, '3000000000', en.retryValueMax.replace('{max}', '2147483647')],
    [en.retryInitialDelay, '20000', en.retryDelayOrder],
    [en.retryJitter, '2', en.retryValueMax.replace('{max}', '1')],
  ])('refuses %s = %s', async (label, value, message) => {
    await setup(deepSeekNamespace())
    change(mode(), { target: { value: 'normal' } })
    await settle()
    change(input(label), { target: { value } })
    await settle()
    expect(screen.getByText(message)).toBeTruthy()
    expect(input(label).getAttribute('aria-invalid')).toBe('true')
    expect(input(label).getAttribute('aria-describedby')).toBe('route-retry-failure')
    const other = label === en.retryJitter ? en.retryMaxRetries : en.retryJitter
    expect(input(other).getAttribute('aria-invalid')).toBe('false')
    expect(apply().disabled).toBe(true)
    change(input(label), { target: { value: '' } })
    await settle()
    expect(screen.queryByText(message)).toBeNull()
    expect(apply().disabled).toBe(false)
  })

  it('explains a refused stored policy beside the fields, or outside the fold while it is closed', async () => {
    await setup(deepSeekNamespace({ user: { retryPolicy: { mode: 'sometimes' } } }))
    expect(apply().disabled).toBe(true)
    expect(mode().getAttribute('aria-describedby')).toBe('route-retry-failure')
    expect(document.getElementById('route-retry-failure')?.closest('details')).toBeNull()
    fireEvent.click(screen.getByText(en.customized))
    await settle()
    await waitFor(() => { expect(document.getElementById('route-retry-failure')?.closest('details')).not.toBeNull() })
  })

  it.each([
    ['the inherited mode', { mode: 'always' }, 'always'],
    ['normal mode when nothing is inherited', undefined, 'normal'],
  ])('names %s for a stored policy without a mode', async (_name, inherited, expected) => {
    const { writeSettings } = setup(deepSeekNamespace({
      ...inherited === undefined ? {} : { base: { retryPolicy: inherited } },
      user: { retryPolicy: { backoff: { maxDelayMs: 2_000 } } },
    }))
    expect(mode().value).toBe(expected)
    expect(input(en.retryMaxDelay).value).toBe('2000')
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([{ op: 'set', path: ['retryPolicy', 'mode'], value: expected }])
  })

  it('removes a stored policy without a mode when Default is chosen', async () => {
    const { writeSettings } = setup(deepSeekNamespace({ user: { retryPolicy: { backoff: { maxDelayMs: 2_000 } } } }))
    change(mode(), { target: { value: '' } })
    await settle()
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([{ op: 'unset', path: ['retryPolicy'] }])
  })

  it('unsets a cleared field so the inherited value applies again', async () => {
    const { writeSettings } = setup(deepSeekNamespace({
      base: { retryPolicy: { mode: 'normal', maxRetries: 7 } },
      user: { retryPolicy: { mode: 'normal', maxRetries: 1 } },
    }))
    change(input(en.retryMaxRetries), { target: { value: '' } })
    await settle()
    expect(input(en.retryMaxRetries).placeholder).toBe('7')
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([{ op: 'unset', path: ['retryPolicy', 'maxRetries'] }])
  })

  it.each([
    ['an empty code list', [], en.retryCodesInvalid],
    ['a blank code', [''], en.retryCodesInvalid],
    ['a numeric code', [500], en.retryCodesInvalid],
    ['a repeated code', ['SERVER', 'SERVER'], en.retryCodesDuplicate],
  ])('refuses a stored policy with %s', async (_name, codes, message) => {
    await setup(deepSeekNamespace({ user: { retryPolicy: { mode: 'normal', retryableCodes: codes } } }))
    expect(screen.getByText(message)).toBeTruthy()
    expect(screen.getByRole('group', { name: en.retryCodes }).getAttribute('aria-invalid')).toBe('true')
    expect(apply().disabled).toBe(true)
  })

  it('picks codes from a list, keeps stored custom codes, and inherits an unchanged selection', async () => {
    const { writeSettings } = setup(deepSeekNamespace({
      base: { retryPolicy: { mode: 'normal', retryableCodes: ['SERVER', 'CUSTOM'] } },
      user: { retryPolicy: { mode: 'normal' } },
    }))
    expect(code_('CUSTOM').checked).toBe(true)
    expect(code_('RATE_LIMIT').checked).toBe(false)
    fireEvent.click(code_('CUSTOM'))
    await settle()
    expect(code_('SERVER').disabled).toBe(true)
    fireEvent.click(code_('STREAM_CLOSED'))
    await settle()
    fireEvent.click(code_('STREAM_CLOSED'))
    await settle()
    fireEvent.click(code_('CUSTOM'))
    await settle()
    expect(apply().disabled).toBe(false)
    fireEvent.click(code_('RATE_LIMIT'))
    await settle()
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([
      { op: 'set', path: ['retryPolicy', 'retryableCodes'], value: ['RATE_LIMIT', 'SERVER', 'CUSTOM'] },
    ])
  })

  it('refuses a stored policy that is not an object', async () => {
    await setup(deepSeekNamespace({ user: { retryPolicy: 'sometimes' } }))
    expect(mode().value).toBe('')
    expect(apply().disabled).toBe(true)
  })

  it('treats a stored null policy as inheriting', async () => {
    await setup(deepSeekNamespace({ user: { retryPolicy: null } }))
    expect(mode().value).toBe('')
    expect(apply().disabled).toBe(false)
  })

  it('offers no retry fields on a namespace without a curated editor', async () => {
    const namespace = deepSeekNamespace({ user: { retryPolicy: { mode: 'sometimes' } } })
    await setup({ ...namespace, ns: 'llm-plain' })
    expect(screen.queryByRole('group', { name: en.retryPolicy })).toBeNull()
    expect(document.getElementById('route-retry-failure')).toBeNull()
  })

  it('drops an uncorrectable retry count when switching to always', async () => {
    const { writeSettings } = setup(deepSeekNamespace())
    change(mode(), { target: { value: 'normal' } })
    await settle()
    change(input(en.retryMaxRetries), { target: { value: 'many' } })
    await settle()
    change(input(en.retryJitter), { target: { value: '  ' } })
    await settle()
    expect(input(en.retryJitter).value).toBe('')
    change(mode(), { target: { value: 'always' } })
    await settle()
    expect(apply().disabled).toBe(false)
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([{ op: 'set', path: ['retryPolicy', 'mode'], value: 'always' }])
  })

  it('shows inherited values and removes the user policy when Default is chosen', async () => {
    const { writeSettings } = setup(deepSeekNamespace({
      base: { retryPolicy: { mode: 'always', backoff: { maxDelayMs: 2_000 } } },
      user: { retryPolicy: { mode: 'normal', maxRetries: 1 } },
    }))
    expect(mode().value).toBe('normal')
    expect(input(en.retryMaxRetries).value).toBe('1')
    expect(input(en.retryMaxDelay).placeholder).toBe('2000')
    expect(screen.getByRole('option', { name: `Default (${en.retryModeAlways})` })).toBeTruthy()

    change(mode(), { target: { value: 'always' } })
    await settle()
    expect(screen.getByText(en.retryAlwaysHint)).toBeTruthy()
    expect(screen.queryByLabelText(en.retryMaxRetries)).toBeNull()

    change(mode(), { target: { value: '' } })
    await settle()
    expect(screen.queryByLabelText(en.retryMaxDelay)).toBeNull()
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([{ op: 'unset', path: ['retryPolicy'] }])
  })

  it('writes a pi-ai route policy under its profile path', async () => {
    const { writeSettings } = setup(piAiNamespace(), ['providers', 'openai'])
    change(mode(), { target: { value: 'always' } })
    await settle()
    change(input(en.retryInitialDelay), { target: { value: '250' } })
    await settle()
    change(input(en.retryInitialDelay), { target: { value: '' } })
    await settle()
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([
      { op: 'set', path: ['providers', 'openai', 'retryPolicy', 'mode'], value: 'always' },
    ])
  })

  it('builds modes and fields from the schema the namespace publishes', async () => {
    const namespace = deepSeekNamespace()
    const policy = Schema.union([
      Schema.object({
        mode: Schema.const('patient').required(),
        attempts: Schema.number().step(1).min(1),
        codes: Schema.array(Schema.string()),
        note: Schema.string(),
        backoff: Schema.object({ maxDelayMs: Schema.number().max(100) }),
      }),
      Schema.object({ mode: Schema.const('always').required() }),
    ])
    const { writeSettings } = setup({ ...namespace, schema: json(Schema.object({ retryPolicy: policy })) })
    expect(mode().selectedOptions[0]?.textContent).toBe('Default (patient)')
    expect(screen.getByRole('option', { name: en.retryModeAlways })).toBeTruthy()
    change(mode(), { target: { value: 'patient' } })
    await settle()
    expect(input('attempts').inputMode).toBe('numeric')
    expect(input(en.retryMaxDelay).inputMode).toBe('decimal')
    expect(input(en.retryMaxDelay).placeholder).toBe('')
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(customCode()).toBeTruthy()
    expect(screen.queryByText('note')).toBeNull()
    expect(screen.queryByLabelText(en.retryInitialDelay)).toBeNull()
    change(input('attempts'), { target: { value: '0' } })
    await settle()
    expect(screen.getByText(en.retryValueMin.replace('{min}', '1'))).toBeTruthy()
    change(input('attempts'), { target: { value: '2' } })
    await settle()
    expect(document.getElementById('route-retry-failure')).toBeNull()
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([
      { op: 'set', path: ['retryPolicy', 'mode'], value: 'patient' },
      { op: 'set', path: ['retryPolicy', 'attempts'], value: 2 },
    ])
  })

  it('adds a custom code, ignores blanks and duplicates, keeps it after unchecking, and saves it', async () => {
    const { writeSettings, onClose } = await setup(deepSeekNamespace())
    change(mode(), { target: { value: 'normal' } })
    await settle()
    expect(code_('STREAM_CLOSED').checked).toBe(false)
    expect(addCode().disabled).toBe(true)
    change(customCode(), { target: { value: '   ' } })
    await settle()
    expect(addCode().disabled).toBe(true)
    fireEvent.keyDown(customCode(), { key: 'Enter' })
    expect(screen.getAllByRole('checkbox')).toHaveLength(8)
    change(customCode(), { target: { value: '  Overloaded_529 ' } })
    await settle()
    fireEvent.click(addCode())
    await settle()
    expect(customCode().value).toBe('')
    expect(code_('Overloaded_529').checked).toBe(true)
    expect(code_('SERVER').checked).toBe(true)
    change(customCode(), { target: { value: 'Overloaded_529' } })
    await settle()
    const enter = fireEvent.keyDown(customCode(), { key: 'Enter' })
    expect(enter).toBe(false)
    fireEvent.keyDown(customCode(), { key: 'a' })
    expect(screen.getAllByRole('checkbox', { name: 'Overloaded_529' })).toHaveLength(1)
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(code_('Overloaded_529'))
    await settle()
    expect(code_('Overloaded_529').checked).toBe(false)
    fireEvent.click(code_('Overloaded_529'))
    await settle()
    change(customCode(), { target: { value: 'COMPOSING' } })
    await settle()
    fireEvent.keyDown(customCode(), { key: 'Enter', isComposing: true })
    expect(screen.queryByRole('checkbox', { name: 'COMPOSING' })).toBeNull()
    change(customCode(), { target: { value: 'SERVER' } })
    await settle()
    fireEvent.keyDown(customCode(), { key: 'Enter' })
    expect(screen.getAllByRole('checkbox', { name: en.retryCodeServer })).toHaveLength(1)
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(onClose).toHaveBeenCalledWith(true) })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([
      { op: 'set', path: ['retryPolicy', 'mode'], value: 'normal' },
      { op: 'set', path: ['retryPolicy', 'retryableCodes'], value: ['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT', 'Overloaded_529'] },
    ])
  })

  it('lists a saved custom code when the editor reopens', async () => {
    await setup(deepSeekNamespace({ user: { retryPolicy: { mode: 'normal', retryableCodes: ['SERVER', 'Overloaded_529'] } } }))
    expect(code_('Overloaded_529').checked).toBe(true)
    expect(code_('RATE_LIMIT').checked).toBe(false)
  })

  it('offers only Default when the retry schema declares no mode branches', async () => {
    const namespace = deepSeekNamespace()
    const policy = Schema.union([Schema.object({ backoff: Schema.object({}) }), Schema.const(false)])
    await setup({ ...namespace, schema: json(Schema.object({ retryPolicy: policy })) })
    expect(mode().options).toHaveLength(1)
    cleanup()
    await setup({ ...namespace, schema: json(Schema.object({ retryPolicy: Schema.object({ mode: Schema.string() }) })) })
    expect(mode().options).toHaveLength(1)
  })

  it('lists no inherited codes when the inherited value is not a list', async () => {
    await setup(deepSeekNamespace({ base: { retryPolicy: { mode: 'normal', retryableCodes: 'SERVER' } } }))
    change(mode(), { target: { value: 'normal' } })
    await settle()
    expect(code_('SERVER').checked).toBe(false)
  })

  it('refuses a stored policy whose mode is not text', async () => {
    await setup(deepSeekNamespace({ user: { retryPolicy: { mode: 5 } } }))
    expect(mode().value).toBe('')
    expect(apply().disabled).toBe(true)
  })

  it('keeps only the fields the new mode declares when switching modes', async () => {
    const { writeSettings } = setup(deepSeekNamespace({
      user: { retryPolicy: { mode: 'normal', maxRetries: 2, backoff: { maxDelayMs: 2_000 } } },
    }))
    expect(input(en.retryMaxDelay).value).toBe('2000')
    change(mode(), { target: { value: 'always' } })
    await settle()
    fireEvent.click(apply())
    await settle()
    await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
    expect(writeSettings.mock.calls[0]?.[1]).toEqual([
      { op: 'set', path: ['retryPolicy', 'mode'], value: 'always' },
      { op: 'unset', path: ['retryPolicy', 'maxRetries'] },
    ])
  })

  it('renders no retry fields when the namespace schema has no retry policy', async () => {
    const namespace = deepSeekNamespace()
    await setup({ ...namespace, schema: json(Schema.object({ baseURL: Schema.string() })) })
    expect(screen.queryByRole('group', { name: en.retryPolicy })).toBeNull()
  })
})
