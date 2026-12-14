/** Inline physical-key recording and revision-aware command editing. */
import { Command, Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { ShortcutKeys, focusWithoutRing, observeComposition } from '@deepseek-ai/dsh-client-ui-primitives'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  ShortcutBinding, ShortcutConfigSnapshot, ShortcutEdit, ShortcutRevision, ShortcutSaveResult,
} from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type {
  ShortcutCatalogEntry, ShortcutFixedCatalogEntry, ShortcutPlatform, Shortcuts,
} from '@deepseek-ai/dsh-client-shortcuts/client'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { shortcutFailure, shortcutReadFailure } from './feedback.ts'
import css from './Reference.module.css'

/** One editable command as the reference lists it. */
export interface ShortcutEditorTarget {
  readonly id: ShortcutCatalogEntry['id']
  readonly label: string
  readonly binding: ShortcutCatalogEntry['binding']
  readonly keys: readonly string[]
}

/** Data and commands the reference's inline editor uses. */
export interface ShortcutEditorProps {
  readonly target: ShortcutEditorTarget
  readonly catalog: readonly ShortcutCatalogEntry[]
  readonly fixed: readonly ShortcutFixedCatalogEntry[]
  readonly config: ShortcutConfigSnapshot
  readonly runtime: Shortcuts['runtime']
  readonly platform: ShortcutPlatform
  readonly edit: Shortcuts['edit']
  readonly recording: Shortcuts['recording']
  readonly describeBinding: Shortcuts['describeBinding']
  readonly t: Translate
}

/** The help line a platform needs: web tells a browser user which shortcuts still work, desktop explains recording. */
function helpKey(props: ShortcutEditorProps): 'windows-web-help' | 'macos-web-help' | 'web-help' | 'record-help' {
  if (props.runtime !== 'web') return 'record-help'
  if (props.platform === 'windows') return 'windows-web-help'
  return props.platform === 'macos' ? 'macos-web-help' : 'web-help'
}

/** What the editor reports to its owning reference. */
export const ShortcutEditorEvents = UiSchema.TaggedEnum({
  Close: {},
  Saved: {},
  Error: { message: Schema.String },
  Busy: { busy: Schema.Boolean },
})

const EditorModel = Schema.Struct({
  revision: Schema.String,
  candidate: Schema.NullOr(componentProps<ShortcutBinding>()),
  captured: Schema.Boolean,
  busy: Schema.Boolean,
  nativeReady: Schema.Boolean,
  message: Schema.String,
  retry: Schema.NullOr(componentProps<ShortcutBinding>()),
})

const EditorMessage = UiSchema.TaggedEnum({
  Recorded: { binding: componentProps<ShortcutBinding>() },
  Rejected: { reason: Schema.String },
  Ready: {},
  NativeFailed: {},
  Restart: {},
  Review: {},
  Save: { operation: componentProps<ShortcutEdit>() },
  Close: {},
  Settled: { result: componentProps<ShortcutSaveResult>(), operation: componentProps<ShortcutEdit>() },
  Retry: {},
})

/** Document-level physical recording; every key decision returns as a message. */
const Recorder = Mount.makeStream('ShortcutEditor.recorder', {
  args: Schema.Struct({
    writing: Schema.Boolean,
    runtime: Schema.Literals(['web', 'desktop']),
    platform: Schema.Literals(['macos', 'windows', 'linux']),
    desktopChords: Schema.Boolean,
    targetId: Schema.String,
    ready: Schema.Boolean,
    recording: Schema.declare<Shortcuts['recording']>((value): value is Shortcuts['recording'] => typeof value === 'function'),
    describeBinding: Schema.declare<Shortcuts['describeBinding']>((value): value is Shortcuts['describeBinding'] => typeof value === 'function'),
  }),
}, (node: HTMLElement, initial, changes) => Stream.callback<typeof EditorMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
  let current = initial
  let pending: ShortcutBinding | null = null
  let dead = false
  let blocked = false
  const held = new Set<string>()
  const document = node.ownerDocument
  const composition = observeComposition(document)
  const focusWhenReady = (ready: boolean): void => { if (ready) focusWithoutRing(node as HTMLButtonElement) }
  focusWhenReady(initial.ready)
  const reset = (): void => { pending = null; held.clear(); blocked = false; dead = false }
  const report = (reason: string): void => { Queue.offerUnsafe(queue, EditorMessage.Rejected({ reason })) }
  yield* Effect.acquireRelease(
    Effect.sync(() => { void current.recording(true).then(() => { Queue.offerUnsafe(queue, EditorMessage.Ready()) },
      () => { Queue.offerUnsafe(queue, EditorMessage.NativeFailed()) }) }),
    () => Effect.sync(() => {
      composition.dispose()
      void current.recording(false).catch(() => { /* The owning window may already be closed. */ })
    }),
  )
  const down = (event: KeyboardEvent): void => {
    const { runtime, platform, desktopChords } = current
    if (composition.guards(event) || event.getModifierState('AltGraph')) { if (desktopChords) reset(); return }
    if ((!desktopChords || document.activeElement !== node) && event.key === 'Escape'
      && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault(); event.stopPropagation()
      if (!event.repeat && !current.writing) Queue.offerUnsafe(queue, EditorMessage.Close())
      return
    }
    const commandDeadKey = runtime === 'web' && platform === 'macos' && document.activeElement === node
      && event.code === 'KeyN' && event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey
    if (event.key === 'Dead' && !commandDeadKey) { if (desktopChords) reset(); dead = true; return }
    if (dead) { dead = false; return }
    const modifiers = (['control', 'alt', 'shift', 'meta'] as const).filter(value => ({ control: event.ctrlKey,
      alt: event.altKey, shift: event.shiftKey, meta: event.metaKey })[value])
    const recordTab = desktopChords || (platform === 'macos' || platform === 'windows') && modifiers.length >= 3
    if (document.activeElement !== node || (event.key === 'Tab' && !recordTab)) return
    event.preventDefault(); event.stopPropagation()
    if (current.writing || event.repeat) return
    if (/^(Control|Alt|Shift|Meta)(Left|Right)$/u.test(event.code)) {
      if (desktopChords && pending !== null) reset()
      return
    }
    if (desktopChords) {
      held.add(event.code)
      if (blocked) return
      if (held.size > 2) { blocked = true; pending = null; report('too-many-keys'); return }
    }
    try {
      const codes: [string, ...string[]] = [event.code, ...desktopChords ? [...held].filter(value => value !== event.code) : []]
      const binding = current.describeBinding({ code: codes[0], ...(codes[1] === undefined ? {} : { secondCode: codes[1] }),
        modifiers }).binding
      pending = binding
      if (binding !== null) Queue.offerUnsafe(queue, EditorMessage.Recorded({ binding }))
    } catch {
      blocked = desktopChords
      pending = null
      report('unsupported-key')
    }
  }
  const up = (event: KeyboardEvent): void => {
    const { desktopChords, platform } = current
    held.delete(event.code)
    if (desktopChords && document.activeElement === node) { event.preventDefault(); event.stopPropagation() }
    const binding = pending !== null && (pending.code === event.code || pending.secondCode === event.code
      || pending.modifiers.some(modifier => modifier === event.code.replace(/(Left|Right)$/u, '').toLowerCase())) ? pending : null
    if (binding !== null) { pending = null; blocked = desktopChords }
    // macOS can omit the character keyup while Command is held.
    if (desktopChords && (held.size === 0 || platform === 'macos' && /^Meta(Left|Right)$/u.test(event.code))) {
      held.clear(); blocked = false
    }
  }
  const blur = (): void => { reset() }
  const focus = (): void => { if (document.activeElement !== node) blur() }
  document.addEventListener('keydown', down, true)
  document.addEventListener('keyup', up, true)
  node.ownerDocument.defaultView?.addEventListener('blur', blur)
  if (initial.desktopChords) {
    document.addEventListener('focusin', focus, true)
    document.addEventListener('compositionstart', blur, true)
  }
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    document.removeEventListener('keydown', down, true)
    document.removeEventListener('keyup', up, true)
    node.ownerDocument.defaultView?.removeEventListener('blur', blur)
    document.removeEventListener('focusin', focus, true)
    document.removeEventListener('compositionstart', blur, true)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; focusWhenReady(next.ready) }))
}))))

const SaveCommand = Command.make('ShortcutEditor.save', {
  args: Schema.Struct({
    operation: componentProps<ShortcutEdit>(),
    revision: Schema.String,
    edit: Schema.declare<Shortcuts['edit']>((value): value is Shortcuts['edit'] => typeof value === 'function'),
  }),
}, ({ operation, revision, edit }) =>
  Effect.promise(() => edit(operation, revision as ShortcutRevision)).pipe(
    Effect.map(result => EditorMessage.Settled({ result, operation })),
  ))

/**
 * Render one command's inline editor: reset, clear, physical recording, and revision review.
 * @param h - the owning view helper.
 * @param model - reviewed revision and the current recording/feedback state.
 * @returns inline controls for the edited command.
 */
export const ShortcutEditor = Html.component({
  name: 'ShortcutEditor',
  props: componentProps<ShortcutEditorProps>(),
  model: EditorModel,
  message: EditorMessage,
  events: ShortcutEditorEvents,
}).make({
  init: $ => ({
    revision: $.props.config.revision,
    candidate: null,
    captured: false,
    busy: false,
    nativeReady: $.props.runtime === 'web',
    message: '',
    retry: null,
  }),
  update: ($, message) => {
    const props = $.props
    const { t } = props
    const config = props.config
    const stale = $.model.revision !== config.revision
    const report = (text: string) => $.evolve({ message: text }).emit(ShortcutEditorEvents.Error({ message: text }))
    const record = (binding: ShortcutBinding) => {
      const described = props.describeBinding(binding)
      const conflicts = described.conflicts.filter(value => value !== props.target.id)
        .map(value => [...props.catalog, ...props.fixed].find(row => row.id === value)?.label ?? value)
      if (described.issue !== null) return report(t(described.issue))
      if (conflicts.length > 0) return report(t('conflict', { commands: conflicts.join(', ') }))
      if (stale) {
        return $.evolve({ candidate: binding, captured: true, retry: binding })
          .emit(ShortcutEditorEvents.Error({ message: t('stale') }))
      }
      if (config.status !== 'ready') {
        return report(config.status === 'loading' ? t('not-ready') : shortcutReadFailure(config, props.runtime, t))
      }
      return $.evolve({ candidate: binding, captured: true, retry: null, busy: true })
        .emit(ShortcutEditorEvents.Busy({ busy: true }))
        .run(SaveCommand.make({ operation: { type: 'set', id: props.target.id, binding }, revision: $.model.revision, edit: props.edit }))
    }
    if (message._tag === 'Restart') return $.evolve({ candidate: null, captured: false, message: '', retry: null })
    if (message._tag === 'Review') return $.evolve({ revision: config.revision, message: '' })
    if (message._tag === 'Ready') return $.evolve({ nativeReady: true })
    if (message._tag === 'NativeFailed') return report(t('native-failed'))
    if (message._tag === 'Rejected') return report(t(message.reason))
    if (message._tag === 'Retry') return $.model.retry === null ? $.model : record($.model.retry)
    if (message._tag === 'Recorded') return record(message.binding)
    if (message._tag === 'Save') {
      return $.evolve({ busy: true, message: '', retry: null }).emit(ShortcutEditorEvents.Busy({ busy: true }))
        .run(SaveCommand.make({ operation: message.operation, revision: $.model.revision, edit: props.edit }))
    }
    if (message._tag === 'Close') return $.emit(ShortcutEditorEvents.Close())
    // Settled
    if (message.result.status === 'saved') {
      return $.evolve({ busy: false }).emit(ShortcutEditorEvents.Busy({ busy: false }), ShortcutEditorEvents.Saved())
    }
    const text = shortcutFailure(message.result, [...props.catalog, ...props.fixed], t, props.runtime)
    return $.evolve({
      busy: false,
      retry: message.operation.type === 'set' ? message.operation.binding : null,
      message: text,
    }).emit(ShortcutEditorEvents.Busy({ busy: false }), ShortcutEditorEvents.Error({ message: text }))
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const config = props.config
    const stale = model.revision !== config.revision
    const desktopChords = props.runtime === 'desktop' && (props.platform === 'macos' || props.platform === 'windows')
    const candidateKeys = model.candidate === null ? [] : props.describeBinding(model.candidate).keys
    const readonly = model.busy || stale || config.status !== 'ready'
    const descriptionId = `shortcut-editor-${props.target.id}`
    const recordedSlot = model.captured && model.message === ''
      ? ShortcutKeys(h, { keys: candidateKeys, className: css.recorded })
      : t('record')
    const description = model.message || (desktopChords ? '' : t(helpKey(props)))
    return h.div.class(css.inlineEditor).attr('role', 'group').attr('aria-label', props.target.label)
      .attr('data-shortcut-modal', 'shortcut-edit').attr('aria-busy', model.busy ? 'true' as const : 'false' as const).children(
        h.div.class(css.inlineControls).children(
          h.button.attr('type', 'button').class(css.inlineAction).prop('disabled', readonly)
            .on('click', EditorMessage.Save({ operation: { type: 'reset', id: props.target.id } }))
            .children(t('reset')),
          props.target.binding !== null && h.button.attr('type', 'button').class(css.inlineAction).prop('disabled', readonly)
            .on('click', EditorMessage.Save({ operation: { type: 'set', id: props.target.id, binding: null } }))
            .children(t('clear')),
          h.button.attr('type', 'button').class(css.recorder, model.message !== '' && css.invalid)
            .prop('disabled', !model.nativeReady).attr('aria-disabled', (model.busy || !model.nativeReady) ? 'true' as const : 'false' as const)
            .attr('aria-label', t('record')).attr('aria-invalid', model.message !== '' ? 'true' as const : 'false' as const)
            .attr('aria-describedby', descriptionId)
            .on('click', EditorMessage.Restart())
            .onMount(Recorder({
              writing: model.busy,
              runtime: props.runtime,
              platform: props.platform,
              desktopChords,
              targetId: props.target.id,
              ready: model.nativeReady,
              recording: props.recording,
              describeBinding: props.describeBinding,
            }))
            .children(recordedSlot),
        ),
        h.span.attr('id', descriptionId).class(css.srOnly).children(description),
        stale && h.div.class(css.review).children(
          h.span.children(t('stale')),
          h.button.attr('type', 'button').class(css.inlineAction).prop('disabled', model.busy)
            .on('click', EditorMessage.Review()).children(t('review')),
        ),
        model.retry !== null && !stale && h.button.attr('type', 'button').class(css.inlineAction)
          .prop('disabled', readonly).on('click', EditorMessage.Retry()).children(t('retry-save')),
      )
  },
})
