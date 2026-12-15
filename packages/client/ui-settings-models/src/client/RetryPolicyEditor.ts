/**
 * The provider retry-policy fields of an editor card, built from the
 * `retryPolicy` schema the owning namespace publishes: its union branches are
 * the modes, each branch's fields are the inputs, and the field bounds and
 * defaults come from the schema. Number fields render as inputs, string lists
 * as a code picker, and nested objects as a fold. An absent `retryPolicy`
 * keeps the inherited policy; choosing a mode writes a user-layer policy whose
 * empty fields keep the inherited values.
 */

import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import type { View } from '@effect/ui'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SettingsSchemaOperations } from './schema-operations.ts'
import type { ModelsKey } from './locales.ts'
import styles from './ModelsSection.module.css'

/** One schema node of the provider's settings form. */
type SchemaNode = NonNullable<ReturnType<SettingsSchemaOperations['nodeAtPath']>>

/** Labels of known modes and fields by schema key; any other key shows verbatim. */
const LABELS: ReadonlyMap<string, ModelsKey> = new Map([
  ['normal', 'retryModeNormal'],
  ['always', 'retryModeAlways'],
  ['maxRetries', 'retryMaxRetries'],
  ['retryableCodes', 'retryCodes'],
  ['backoff', 'retryBackoff'],
  ['initialDelayMs', 'retryInitialDelay'],
  ['maxDelayMs', 'retryMaxDelay'],
  ['jitterRatio', 'retryJitter'],
])

/** Hints shown under the mode select, by mode. */
const MODE_HINTS: ReadonlyMap<string, ModelsKey> = new Map([['always', 'retryAlwaysHint']])

/** Labels of known failure codes; a code without one shows verbatim. */
const CODE_LABELS: ReadonlyMap<string, ModelsKey> = new Map([
  ['EMPTY_RESPONSE', 'retryCodeEmptyResponse'],
  ['RATE_LIMIT', 'retryCodeRateLimit'],
  ['SERVER', 'retryCodeServer'],
  ['TIMEOUT', 'retryCodeTimeout'],
  ['TRANSPORT', 'retryCodeTransport'],
  ['STREAM_CLOSED', 'retryCodeStreamClosed'],
  ['MALFORMED_RESPONSE', 'retryCodeMalformedResponse'],
  ['QUOTA', 'retryCodeQuota'],
])

/** Plain decimal text; prefixed forms such as `0x10` stay invalid text. */
const DECIMAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu

/** The pair `resolveRetryPolicy` orders beyond any single field bound: initial delay at most the maximum. */
const DELAY_ORDER = [['backoff', 'initialDelayMs'], ['backoff', 'maxDelayMs']] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read a nested field of a plain policy object. */
function fieldAt(value: Record<string, unknown>, path: readonly string[]): unknown {
  return path.reduce<unknown>((node, key) => isRecord(node) ? node[key] : undefined, value)
}

/** The mode a union branch selects, read from its `mode` constant. */
function modeOf(branch: SchemaNode): string | undefined {
  const mode: unknown = branch.dict?.['mode']?.value
  return typeof mode === 'string' ? mode : undefined
}

/** The constant choices a list field's item schema publishes, in schema order. */
function choicesOf(node: SchemaNode): string[] {
  // A union item always carries `list`; any other item publishes no choices.
  return (node.inner?.list ?? []).flatMap((branch) => {
    const value: unknown = branch.type === 'const' ? branch.value : undefined
    return typeof value === 'string' ? [value] : []
  })
}

/** The editable fields of one object node, in schema order, without the `mode` discriminant. */
function fieldsOf(node: SchemaNode): [string, SchemaNode][] {
  /* v8 ignore next -- object schema nodes always carry `dict` */
  return Object.entries(node.dict ?? {}).filter(([key]) => key !== 'mode')
}

/** The inherited policy beneath the user layer, and the schema branch of each mode. */
export interface RetryPolicyDefaults {
  /** Modes in schema order. */
  modes: readonly string[]
  /** Mode in effect when the user layer names none. */
  mode: string
  /** Schema branch of a stored `mode` value, or undefined when no branch declares it. */
  branch: (mode: unknown) => SchemaNode | undefined
  /** Inherited value of one field of a branch: the composition layer, then the branch default. */
  value: (branch: SchemaNode, path: readonly string[]) => unknown
}

/**
 * Resolve the modes and inherited policy beneath the user layer.
 * @param schema - settings schema operations.
 * @param node - the `retryPolicy` schema union.
 * @param inherited - the policy the composition layer sets, if any.
 * @returns the modes and the inherited mode and field values.
 */
export function retryPolicyDefaults(
  schema: SettingsSchemaOperations,
  node: SchemaNode,
  inherited: unknown,
): RetryPolicyDefaults {
  // A schema that is not a union of mode branches has no `list` and offers no mode.
  const branches = new Map((node.list ?? []).flatMap((branch) => {
    const mode = modeOf(branch)
    return mode === undefined ? [] : [[mode, branch] as const]
  }))
  const modes = [...branches.keys()]
  const stored = schema.getPath(inherited, ['mode'])
  return {
    modes,
    mode: typeof stored === 'string' && branches.has(stored) ? stored : modes[0] ?? '',
    branch: mode => typeof mode === 'string' ? branches.get(mode) : undefined,
    value: (branch, path) => {
      const value = schema.getPath(inherited, path)
      if (value !== undefined) return value
      const fallback: unknown = schema.nodeAtPath(branch, path)?.meta.default
      return fallback
    },
  }
}

/** A refused drafted policy: the message and, when one field causes it, that field. */
export interface RetryPolicyFailure {
  message: string
  path?: readonly string[]
}

/** The first bound of a number field's schema that `value` breaks, as copy. */
function numberFailure(node: SchemaNode, value: unknown, t: (key: ModelsKey) => string): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return t('retryValueNumber')
  const { min, max, step } = node.meta
  if (step === 1 && !Number.isInteger(value)) return t('retryValueInteger')
  // `Number.MIN_VALUE` is the schema idiom for a positive bound.
  if (min === Number.MIN_VALUE && value <= 0) return t('retryValuePositive')
  if (typeof min === 'number' && value < min) return t('retryValueMin').replace('{min}', () => String(min))
  if (typeof max === 'number' && value > max) return t('retryValueMax').replace('{max}', () => String(max))
  return undefined
}

/**
 * The first refused field of a drafted policy, checked against the selected
 * branch's field bounds with empty fields inherited, then against the
 * cross-field rules `resolveRetryPolicy` enforces beyond the schema, then
 * against the whole schema.
 * @param schema - settings schema operations.
 * @param node - the `retryPolicy` schema union.
 * @param policy - the drafted user-layer policy; undefined inherits.
 * @param defaults - the inherited policy beneath the draft.
 * @param t - section copy.
 * @returns the failure, or undefined when the policy is valid.
 */
export function retryPolicyFailure(
  schema: SettingsSchemaOperations,
  node: SchemaNode,
  policy: unknown,
  defaults: RetryPolicyDefaults,
  t: (key: ModelsKey) => string,
): RetryPolicyFailure | undefined {
  if (policy === undefined) return undefined
  const whole = (): RetryPolicyFailure | undefined => {
    const message = schema.validate(node, policy)
    return message === undefined ? undefined : { message }
  }
  if (!isRecord(policy)) return whole()
  const branch = defaults.branch(policy['mode'])
  if (branch === undefined) return whole()
  const read = (path: readonly string[]): unknown => schema.getPath(policy, path) ?? defaults.value(branch, path)
  const check = (owner: SchemaNode, base: readonly string[]): RetryPolicyFailure | undefined => {
    for (const [key, field] of fieldsOf(owner)) {
      const path = [...base, key]
      if (field.type === 'object') {
        const nested = check(field, path)
        if (nested !== undefined) return nested
      } else if (field.type === 'number') {
        const value = read(path)
        // A field with neither a value nor a default is left to the schema check below.
        const message = value === undefined ? undefined : numberFailure(field, value, t)
        if (message !== undefined) return { message, path }
      } else if (field.type === 'array') {
        const stored = schema.getPath(policy, path)
        if (stored === undefined) continue
        if (schema.validate(field, stored) !== undefined) return { message: t('retryCodesInvalid'), path }
        if (Array.isArray(stored) && new Set(stored).size !== stored.length) return { message: t('retryCodesDuplicate'), path }
      }
    }
    return undefined
  }
  const failure = check(branch, [])
  if (failure !== undefined) return failure
  const [lowerPath, upperPath] = DELAY_ORDER
  const lower = read(lowerPath)
  const upper = read(upperPath)
  if (typeof lower === 'number' && typeof upper === 'number' && lower > upper) {
    return { message: t('retryDelayOrder'), path: lowerPath }
  }
  return whole()
}

/** Props of {@link RetryPolicyEditor}. */
export interface RetryPolicyEditorProps {
  /** Drafted user-layer policy; undefined inherits. */
  policy: unknown
  /** Inherited policy and schema branches beneath the draft. */
  defaults: RetryPolicyDefaults
  /** Failure from {@link retryPolicyFailure}. */
  failure: RetryPolicyFailure | undefined
  /** Id of the element showing the failure message. */
  failureId: string
  /** Show the failure message below the fields; otherwise the owner shows it. */
  showFailure: boolean
  /** Section copy. */
  t: (key: ModelsKey) => string
  /** Disable edits. */
  disabled: boolean
}

function textOf(value: unknown): string {
  return typeof value === 'number' || typeof value === 'string' ? String(value) : ''
}

/** Set or remove one nested field of a plain policy object, dropping emptied parents. */
function withField(policy: Record<string, unknown>, path: readonly string[], value: unknown): Record<string, unknown> {
  const [key, ...rest] = path
  /* v8 ignore next -- paths come from schema fields and are never empty */
  if (key === undefined) return policy
  const result = { ...policy }
  const prior = result[key]
  const priorRecord = isRecord(prior) ? prior : {}
  const next = rest.length === 0 ? value : withField(priorRecord, rest, value)
  if (next === undefined || (isRecord(next) && Object.keys(next).length === 0)) Reflect.deleteProperty(result, key)
  else result[key] = next
  return result
}

/** Local draft text, added code spellings, and fold state of one retry editor. */
interface RetryState {
  readonly texts: Readonly<Record<string, string>>
  readonly added: Readonly<Record<string, readonly string[]>>
  readonly folds: Readonly<Record<string, boolean>>
}

const Events = UiSchema.TaggedEnum({
  Changed: { policy: componentProps<Record<string, unknown>>() },
  Cleared: {},
})

const Message = UiSchema.TaggedEnum({
  Text: { id: Schema.String, raw: Schema.String },
  AddCode: { id: Schema.String, path: componentProps<readonly string[]>() },
  Fold: { key: Schema.String, open: Schema.Boolean },
  Mode: { mode: Schema.String },
  Number: { id: Schema.String, path: componentProps<readonly string[]>() , raw: Schema.String },
  ToggleCode: { path: componentProps<readonly string[]>() , code: Schema.String, checked: Schema.Boolean },
})

/**
 * Render the retry mode and its policy fields.
 * @param h - the owning view helper.
 * @returns the retry-policy field group.
 */
export const RetryPolicyEditor = Html.component({
  name: 'RetryPolicyEditor',
  props: componentProps<RetryPolicyEditorProps>(),
  model: componentProps<RetryState>(),
  message: Message,
  events: Events,
}).make({
  init: ($) => {
    const current = isRecord($.props.policy) ? $.props.policy : {}
    const folds: Record<string, boolean> = {}
    for (const key of Object.keys(current)) folds[key] = isRecord(current[key])
    return { texts: {}, added: {}, folds }
  },
  update: ($, message) => {
    const { defaults } = $.props
    const current = isRecord($.props.policy) ? $.props.policy : {}
    const branch = defaults.branch(current['mode'])
    const changed = (next: Record<string, unknown>) => $.emit(Events.Changed({ policy: next }))
    switch (message._tag) {
      case 'Text':
        return { ...$.model, texts: { ...$.model.texts, [message.id]: message.raw } }
      case 'Number': {
        const trimmed = message.raw.trim()
        const value = DECIMAL.test(trimmed) ? Number(trimmed) : trimmed
        return $.set({ ...$.model, texts: { ...$.model.texts, [message.id]: trimmed.length === 0 ? '' : message.raw } })
          .emit(Events.Changed({ policy: withField(current, message.path, value === '' ? undefined : value) }))
      }
      case 'ToggleCode': {
        if (branch === undefined) return $.model
        const strings = (value: unknown): string[] =>
          Array.isArray(value) ? value.filter(code => typeof code === 'string') : []
        const inherited = strings(defaults.value(branch, message.path))
        const stored = fieldAt(current, message.path)
        const selected = Array.isArray(stored) ? strings(stored) : inherited
        const node = message.path.reduce<SchemaNode | undefined>((owner, key) => owner?.dict?.[key], branch)
        const id = message.path.join('.')
        const choices = [...new Set([...choicesOf(node ?? branch), ...inherited, ...selected, ...$.model.added[id] ?? []])]
        const next = choices.filter(value => value === message.code ? message.checked : selected.includes(value))
        // Selecting exactly the inherited codes keeps the field inherited.
        const inherits = next.length === inherited.length && next.every(value => inherited.includes(value))
        return changed(withField(current, message.path, inherits ? undefined : [...next]))
      }
      case 'AddCode': {
        const id = message.path.join('.')
        const draft = ($.model.texts[id] ?? '').trim()
        if (draft.length === 0 || branch === undefined) return $.model
        const node = message.path.reduce<SchemaNode | undefined>((owner, key) => owner?.dict?.[key], branch)
        const strings = (value: unknown): string[] =>
          Array.isArray(value) ? value.filter(code => typeof code === 'string') : []
        const inherited = strings(defaults.value(branch, message.path))
        const stored = fieldAt(current, message.path)
        const selected = Array.isArray(stored) ? strings(stored) : inherited
        void node
        const next = selected.includes(draft) ? selected : [...selected, draft]
        // `emit` is a step builder: discarding its result never reaches the parent, so the
        // new code would show in the list without joining the saved policy.
        return $.set({
          ...$.model,
          texts: { ...$.model.texts, [id]: '' },
          added: { ...$.model.added, [id]: [...new Set([...$.model.added[id] ?? [], draft])] },
        }).emit(Events.Changed({ policy: withField(current, message.path, next) }))
      }
      case 'Fold':
        return { ...$.model, folds: { ...$.model.folds, [message.key]: message.open } }
      case 'Mode': {
        const next = defaults.branch(message.mode)
        if (next === undefined) return $.set({ ...$.model, texts: {} }).emit(Events.Cleared())
        // A switched policy keeps only the fields its new mode declares.
        const declared = new Set(fieldsOf(next).map(([key]) => key))
        const kept = Object.fromEntries(Object.entries(current).filter(([key]) => declared.has(key)))
        return $.set({ ...$.model, texts: {} }).emit(Events.Changed({ policy: { ...kept, mode: message.mode } }))
      }
    }
  },
  view: (h, model) => {
    const { t, disabled, defaults, failure } = h.props
    const current = isRecord(h.props.policy) ? h.props.policy : {}
    const branch = defaults.branch(current['mode'])
    const mode = branch === undefined ? undefined : String(current['mode'])
    const label = (key: string): string => {
      const labelKey = LABELS.get(key)
      return labelKey === undefined ? key : t(labelKey)
    }
    const invalidAt = (path: readonly string[]): boolean => failure?.path?.join('.') === path.join('.')
    const numberField = (root: SchemaNode, path: readonly string[], node: SchemaNode, className: string | undefined) => {
      const id = path.join('.')
      const invalid = invalidAt(path)
      const storedValue = fieldAt(current, path)
      return h.label.key(id).class(className).children(
        h.span.class(styles['modelFieldLabel']).children(label(path[path.length - 1] as string)),
        h.input.class(styles['input'])
          .attr('type', 'text')
          .attr('inputmode', node.meta.step === 1 ? 'numeric' : 'decimal')
          .value(model.texts[id] ?? textOf(storedValue))
          .attr('placeholder', textOf(defaults.value(root, path)))
          .attr('aria-invalid', invalid ? 'true' : undefined)
          .attr('aria-describedby', invalid ? h.props.failureId : undefined)
          .prop('disabled', disabled)
          .on('input', ({ value }) => Message.Number({ id, path, raw: value })),
      )
    }
    const codesField = (root: SchemaNode, path: readonly string[], node: SchemaNode) => {
      const id = path.join('.')
      const strings = (value: unknown): string[] =>
        Array.isArray(value) ? value.filter(code => typeof code === 'string') : []
      const inherited = strings(defaults.value(root, path))
      const storedCodes = fieldAt(current, path)
      const selected = Array.isArray(storedCodes) ? strings(storedCodes) : inherited
      // Codes added during this edit stay listed after they are unchecked.
      const choices = [...new Set([...choicesOf(node), ...inherited, ...selected, ...model.added[id] ?? []])]
      const invalid = invalidAt(path)
      const draftCode = (model.texts[id] ?? '').trim()
      return h.fieldset.key(id).class(styles['modelInputTypes'])
        .attr('aria-invalid', invalid ? 'true' : undefined)
        .attr('aria-describedby', invalid ? h.props.failureId : undefined)
        .children(
          h.legend.class(styles['modelFieldLabel']).children(label(path[path.length - 1] as string)),
          h.div.class(styles['retryCodeChoices']).children(choices.map((code) => {
            const labelKey = CODE_LABELS.get(code)
            return h.label.key(code).class(styles['modelInputChoice']).children(
              h.input.attr('type', 'checkbox')
                .checked(selected.includes(code))
                .prop('disabled', disabled || (selected.length === 1 && selected.includes(code)))
                .on('change', ({ checked }) => Message.ToggleCode({ path, code, checked })),
              // A code the list does not name shows verbatim.
              h.span.children(labelKey === undefined ? code : t(labelKey)),
            )
          })),
          h.div.class(styles['retryCodeAdd']).children(
            h.input.class(styles['input'])
              .attr('type', 'text')
              .value(model.texts[id] ?? '')
              .attr('placeholder', t('retryCodeCustom'))
              .attr('aria-label', t('retryCodeCustom'))
              .prop('disabled', disabled)
              .on('input', ({ value }) => Message.Text({ id, raw: value }))
              .on('keydown', ({ key, composing }) => {
                // Enter that confirms an IME composition belongs to the composition.
                if (key !== 'Enter' || composing) return undefined
                // Enter adds the code; it never submits the settings form.
                return Message.AddCode({ id, path })
              }, { preventDefault: true }),
            h.button.attr('type', 'button').class(styles['secondaryButton'])
              .prop('disabled', disabled || draftCode.length === 0)
              .on('click', Message.AddCode({ id, path }))
              .children(t('retryCodeAdd')),
          ),
        )
    }
    // Top-level number fields share the width of one nested column so they line up with it.
    const fields = (root: SchemaNode, owner: SchemaNode, base: readonly string[]): View.Content<typeof Message.Type>[] =>
      fieldsOf(owner).map(([key, node]) => {
        const path = [...base, key]
        if (node.type === 'number') {
          return numberField(root, path, node, base.length === 0 ? `${styles['modelField']} ${styles['retryCount']}` : styles['modelField'])
        }
        if (node.type === 'array') return codesField(root, path, node)
        if (node.type === 'object') {
          return h.details.key(key).class(styles['retryFold'])
            .prop('open', model.folds[key] === true)
            .on('toggle', ({ open }) => Message.Fold({ key, open }))
            .children(
              h.summary.class(styles['customizedSummary']).children(label(key)),
              h.div.class(styles['retryBackoff']).children(fields(root, node, path)),
            )
        }
        return h.span.attr('hidden', '')
      })
    const labelId = `${h.props.failureId}-label`
    const hint = mode === undefined ? undefined : MODE_HINTS.get(mode)
    return h.div.class(styles['field']).attr('role', 'group').attr('aria-labelledby', labelId).children(
      h.span.attr('id', labelId).class(styles['fieldLabel']).children(t('retryPolicy')),
      h.select.class(styles['input'], styles['selectInput'])
        .value(mode ?? '')
        .attr('aria-labelledby', labelId)
        .attr('aria-describedby', failure !== undefined && failure.path === undefined ? h.props.failureId : undefined)
        .prop('disabled', disabled)
        .on('change', ({ value }) => Message.Mode({ mode: value }))
        .children(
          h.option.attr('value', '').children(t('retryModeDefault').replace('{mode}', () => label(defaults.mode))),
          defaults.modes.map(value => h.option.key(value).attr('value', value).children(label(value))),
        ),
      hint === undefined ? null : h.span.class(styles['advancedHint']).children(t(hint)),
      branch === undefined ? null : h.div.class(styles['retryBody']).children(fields(branch, branch, [])),
      failure === undefined || !h.props.showFailure
        ? null
        : h.p.attr('id', h.props.failureId).class(styles['error']).children(failure.message),
    )
  },
})
