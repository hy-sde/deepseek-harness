/** The default composer body: the 'conversation.composer.bar' slot entry. */
import { Component, Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import type { LexicalEditor } from 'lexical'
import { atomRead, shallowEqual } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, focusWithoutRing, IconPlusOutlineMedium, IconTriangleRightFillRegular, IconWarningOutlineRegular,
  isMobileDevice, Toast, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: the `plan` projection key merge (the composer reads a host-computed value).
import type {} from '@deepseek-ai/dsh-plan-mode/client'
// Type-only: the `goal` projection key merge (hint disambiguation).
import type {} from '@deepseek-ai/dsh-goal/client'
import type { ComposerBarProps, inputBarChildren } from '../contract/slots.ts'
import type { ComposerAttachmentsOwnerProps } from '../contract/slots.ts'
import type { InputNotice, InputState } from '../contract/input.ts'
import type { DraftViewGate } from '../contract/draft-editor.ts'
import type { DraftFileUploads } from '../contract/slots.ts'
import { DraftEditor } from '../input/editor/DraftEditor.ts'
import {
  focusDraftEditor, installDraftFilePicker, installDraftKeyboardDismissal, installDraftKeymap, installDraftWheel,
  revealDraftSelection, type Live,
} from '../input/editor/view-binding.ts'
import { resolveSubmitMode } from '../input/submission-policy.ts'
import { attachmentErrorText, imageSizeText } from '../image-labels.ts'
import { isImageMediaType } from '../service.ts'
import { MessageBus } from '../message-bus.ts'
import { ContextMeter } from './ContextMeter.ts'
import { observeControlRow } from './control-row-layout.ts'
import css from './InputBar.module.css'

/** Full props of the resident composer bar. */
export type InputBarProps = ComposerBarProps<keyof typeof inputBarChildren>

type ToastState = { readonly seq: number; readonly text: string }

const Message = UiSchema.TaggedEnum({
  ShowToast: { text: Schema.String },
  DismissToast: {},
  SessionChanged: { sessionId: Schema.NullOr(Schema.String) },
  Activity: { active: Schema.Boolean },
})

type InputBarMessage = typeof Message.Type

type SessionFacts = Pick<SessionSnapshot, 'promptError' | 'running' | 'openState' | 'subagent' | 'removed'>
  & { readonly pendingSubmissions: boolean }

const SessionRead = atomRead('InputBar.session', (session: SessionSnapshot | undefined): SessionFacts | undefined =>
  session === undefined ? undefined : {
    promptError: session.promptError,
    running: session.running,
    openState: session.openState,
    subagent: session.subagent,
    removed: session.removed,
    pendingSubmissions: session.pendingSubmissions.length > 0,
  }, shallowEqual)
const InputRead = atomRead('InputBar.input', (input: InputState | undefined) => input)
const NoticeRead = atomRead('InputBar.notice', (notice: InputNotice | null) => notice)
const BusyEnterRead = atomRead('InputBar.busyEnter', (behavior: ComposerBarProps['sources']['busyEnter'] extends never ? never : string) => behavior)
const StopKeysRead = atomRead('InputBar.stopKeys', (keys: readonly string[]) => keys)
const UploadsRead = atomRead('InputBar.uploads', (uploads: DraftFileUploads) => uploads)
const MenuLauncherRead = atomRead('InputBar.menuLauncher', (launcher: string | null) => launcher)
const ContinuationRead = atomRead('InputBar.continuation', (failure: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['conversationContinuation'] | undefined) => failure ?? undefined)
const PendingHumanRead = atomRead('InputBar.pendingHuman', (inbox: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['inbox'] | undefined) => inbox?.['next-step'].some(message =>
  typeof message === 'object' && message !== null && 'source' in message
  && typeof message.source === 'object' && message.source !== null && 'kind' in message.source
  && message.source.kind === 'user') ?? false)
const PlanRead = atomRead('InputBar.plan', (plan: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['plan'] | undefined) =>
  plan !== undefined && (plan.pending ? !plan.active : plan.active))
const GoalRead = atomRead('InputBar.goal', (goal: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['goal'] | undefined) => goal != null)
const ImageLimitsRead = atomRead('InputBar.imageLimits', (limits: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['imageLimits'] | undefined) => limits)
const AccessPromptRead = atomRead('InputBar.accessPrompt', (allowed: boolean | undefined) => allowed)
const AccessCancelRead = atomRead('InputBar.accessCancel', (allowed: boolean | undefined) => allowed)
const AccessUploadRead = atomRead('InputBar.accessUpload', (allowed: boolean | undefined) => allowed)
const PressureRead = atomRead('InputBar.pressure', (value: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['contextPressure'] | undefined) => value)
const BreakdownRead = atomRead('InputBar.breakdown', (value: import('@deepseek-ai/dsh-session-projection/types').SessionProjectionMap['contextBreakdown'] | undefined) => value)

/** Mirror the React bar's prompt/notice toast effects, which rerun on identity change. */
interface LifecycleArgs {
  readonly sessionId: string | null
  readonly promptError: { readonly error: { readonly code: string; readonly message: string } } | null
  readonly notice: InputNotice | null
  readonly promptText: string | null
  readonly showToast: (text: string) => void
  readonly onSessionChange: () => void
}

const ComposerLifecycle = Mount.make('InputBar.Lifecycle', {
  args: { input: componentProps<LifecycleArgs>() },
}, (_node, initial, changes) => Effect.gen(function*() {
  let sessionId = initial.input.sessionId
  let promptError: LifecycleArgs['promptError'] = initial.input.promptError
  let notice: LifecycleArgs['notice'] = initial.input.notice
  const show = (args: LifecycleArgs, first: boolean): void => {
    if (!first && args.sessionId !== sessionId) {
      sessionId = args.sessionId
      args.onSessionChange()
    }
    if (args.promptError !== null && (first || args.promptError !== promptError)) {
      promptError = args.promptError
      if (args.promptText !== null) args.showToast(args.promptText)
    }
    if (args.notice !== null && args.notice.level === 'error' && (first || args.notice !== notice)) {
      notice = args.notice
      args.showToast(args.notice.text)
    }
  }
  show(initial.input, true)
  yield* Stream.runForEach(changes, next => Effect.sync(() => { show(next.input, false) }))
  return Component.noop
}))

/** Draft scrollport behavior: wheel chaining, focus restoration, and selection reveal. */
interface ScrollArgs {
  readonly editor: LexicalEditor | null
  readonly locked: boolean
  readonly sessionId: string | undefined
  readonly machineBusy: boolean
  readonly nonEmpty: boolean
  readonly card: Live<HTMLElement | null>
}

const ComposerScroll = Mount.make('InputBar.Scroll', {
  args: { input: componentProps<ScrollArgs>() },
}, (node: HTMLElement, initial, changes) => Effect.gen(function*() {
  let args = initial.input
  let busySeen = false
  let previousLocked = args.locked
  let previousSession = args.sessionId
  let previousEditor = args.editor
  let previousNonEmpty = args.nonEmpty
  const reveal = (): void => { revealDraftSelection(node) }
  const apply = (next: ScrollArgs): void => {
    const gatesChanged = next.locked !== previousLocked || next.sessionId !== previousSession || next.editor !== previousEditor
    previousLocked = next.locked
    previousSession = next.sessionId
    previousEditor = next.editor
    if (gatesChanged && !next.locked && next.editor !== null && !isMobileDevice()) focusDraftEditor(next.editor, reveal)
    if (next.machineBusy) busySeen = true
    else if (busySeen) {
      busySeen = false
      if (!next.locked && next.editor !== null) {
        const active = node.ownerDocument.activeElement
        if (active === null || active === node.ownerDocument.body) {
          if (isMobileDevice()) {
            if (next.card.current !== null) focusWithoutRing(next.card.current, { preventScroll: true })
          } else focusDraftEditor(next.editor, reveal)
        }
      }
    }
    if (next.nonEmpty !== previousNonEmpty) {
      previousNonEmpty = next.nonEmpty
      if (next.nonEmpty && !next.locked) reveal()
    }
    args = next
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => installDraftWheel(node)),
    dispose => Effect.sync(() => { dispose?.() }),
  )
  apply(args)
  yield* Stream.runForEach(changes, next => Effect.sync(() => { apply(next.input) }))
  return Component.noop
}))

/** Card bindings: editor keymap, dismissal, file picker, paste route, and attachment pruning. */
interface CardArgs {
  readonly editor: LexicalEditor | null
  readonly keyboard: ComposerBarProps['keyboard']
  readonly gate: DraftViewGate
  readonly editable: boolean
  readonly occurrence: 'main' | 'embedded'
  readonly registerFileIntake: ComposerBarProps['registerFileIntake']
  readonly attachments: readonly string[]
  readonly attachmentIds: readonly string[]
  readonly prune: ((ids: readonly string[]) => void) | undefined
  readonly card: Live<HTMLElement | null>
}

const ComposerCard = Mount.make('InputBar.Card', {
  args: { input: componentProps<CardArgs>() },
}, (node: HTMLElement, mountArgs, changes) => Effect.gen(function*() {
  const initial = mountArgs.input
  const card = node
  const gate: Live<DraftViewGate> = { current: initial.gate }
  const cardHolder: Live<HTMLElement | null> = { current: card }
  initial.card.current = card
  const fileInput: Live<HTMLInputElement | null> = {
    get current() { return card.querySelector<HTMLInputElement>('[data-composer-file-input]') },
  }
  let args = initial
  let editor = initial.editor
  let keyboard = initial.keyboard
  let editable = initial.editable
  let disposeKeymap: (() => void) | undefined
  let disposeDismissal: (() => void) | undefined
  let disposePicker: (() => void) | undefined
  const cleanupEditors = (): void => {
    disposeKeymap?.(); disposeKeymap = undefined
    disposeDismissal?.(); disposeDismissal = undefined
    disposePicker?.(); disposePicker = undefined
  }
  const armEditors = (): void => {
    cleanupEditors()
    if (editor === null || keyboard === undefined) return
    disposeKeymap = installDraftKeymap(editor, keyboard, gate)
    disposeDismissal = installDraftKeyboardDismissal(editor, cardHolder)
    disposePicker = installDraftFilePicker(keyboard, gate, fileInput)
  }
  const onCardMouseDown = (event: MouseEvent): void => {
    if (!editable || editor === null || event.button !== 0 || event.defaultPrevented) return
    const target = event.target
    if (!(target instanceof Element) || !card.contains(target)) return
    if (target.closest('[data-composer-overlay]') !== null) return
    if (card.querySelector('[data-input-scroll]')?.contains(target) === true) return
    const control = target.closest('button, a, input, select, textarea, [role="button"], [contenteditable], [tabindex]')
    if (control !== null && control !== card && card.contains(control)) return
    event.preventDefault()
    if (editor.getRootElement() !== card.ownerDocument.activeElement) {
      focusDraftEditor(editor, () => { revealDraftSelection(card.querySelector<HTMLElement>('[data-input-scroll]')) })
    }
  }
  const disposeIntake = initial.registerFileIntake({
    card,
    occurrence: initial.occurrence,
    accepts: () => gate.current.canAcceptDrop,
    add: (files, directories) => { gate.current.intakeFiles(files, directories) },
  })
  card.addEventListener('mousedown', onCardMouseDown)
  armEditors()
  if (args.attachments.length !== args.attachmentIds.length) args.prune?.(args.attachmentIds)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    cleanupEditors()
    disposeIntake()
    card.removeEventListener('mousedown', onCardMouseDown)
    if (initial.card.current === card) initial.card.current = null
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const value = next.input
    gate.current = value.gate
    editable = value.editable
    const editorsChanged = value.editor !== editor || value.keyboard !== keyboard
    editor = value.editor
    keyboard = value.keyboard
    if (editorsChanged) armEditors()
    if (value.attachments.length !== value.attachmentIds.length) value.prune?.(value.attachmentIds)
    args = value
  }))
  return Component.noop
}))

/** Control-row measurement for the responsive tool row. */
const ObserveRow = Mount.make('InputBar.ControlRow', {}, (node: HTMLDivElement) => Effect.gen(function*() {
  const dispose = observeControlRow(node)
  yield* Effect.addFinalizer(() => Effect.sync(dispose))
  return Component.noop
}))

/** Read the wire refusal reason carried by attachment-invalid failures. */
function refusalReason(details: unknown): string | undefined {
  if (typeof details !== 'object' || details === null || !('reason' in details)) return undefined
  return typeof details.reason === 'string' ? details.reason : undefined
}

/** Keeps a toolbar press from moving focus away from the draft. */
const KeepFocus = Mount.make('InputBar.KeepFocus', {
  args: { input: componentProps<{ readonly editor: LexicalEditor | null }>() },
}, (node: HTMLElement, initial) => Effect.gen(function*() {
  const onMouseDown = (event: MouseEvent): void => {
    event.preventDefault()
    initial.input.editor?.getRootElement()?.focus({ preventScroll: true })
  }
  node.addEventListener('mousedown', onMouseDown)
  yield* Effect.addFinalizer(() => Effect.sync(() => { node.removeEventListener('mousedown', onMouseDown) }))
  return Component.noop
}))

/** The resident composer bar. */
export const InputBar = Html.component({
  name: 'InputBar',
  props: componentProps<InputBarProps>(),
  model: componentProps<{
    readonly placeholderId: string
    readonly toast: ToastState | null
    readonly activity: boolean
    readonly sessionId: string | undefined
    readonly card: Live<HTMLElement | null>
    readonly bus: MessageBus<InputBarMessage>
  }>(),
  message: componentProps<InputBarMessage>(),
  reads: {
    session: { owner: SessionRead, select: (_model, props) => props.sources.session },
    input: { owner: InputRead, select: (_model, props) => props.sources.input },
    notice: { owner: NoticeRead, select: (_model, props) => props.sources.notices },
    busyEnter: { owner: BusyEnterRead, select: (_model, props) => props.sources.busyEnter },
    stopKeys: { owner: StopKeysRead, select: (_model, props) => props.sources.stopShortcut },
    uploads: { owner: UploadsRead, select: (_model, props) => props.sources.fileUploads },
    menuLauncher: { owner: MenuLauncherRead, select: (_model, props) => props.sources.menuLauncher },
    continuation: { owner: ContinuationRead, select: (_model, props) => props.keyedSources.projection('conversationContinuation') },
    pendingHuman: { owner: PendingHumanRead, select: (_model, props) => props.keyedSources.projection('inbox') },
    plan: { owner: PlanRead, select: (_model, props) => props.keyedSources.projection('plan') },
    goal: { owner: GoalRead, select: (_model, props) => props.keyedSources.projection('goal') },
    imageLimits: { owner: ImageLimitsRead, select: (_model, props) => props.keyedSources.projection('imageLimits') },
    promptAccess: { owner: AccessPromptRead, select: (_model, props) => props.keyedSources.access('session/prompt') },
    cancelAccess: { owner: AccessCancelRead, select: (_model, props) => props.keyedSources.access('session/cancel') },
    uploadAccess: { owner: AccessUploadRead, select: (_model, props) => props.keyedSources.access('fileUploads/upload') },
    pressure: { owner: PressureRead, select: (_model, props) => props.keyedSources.projection('contextPressure') },
    breakdown: { owner: BreakdownRead, select: (_model, props) => props.keyedSources.projection('contextBreakdown') },
  },
}).make({
  subscriptions: ({ model }) => [Subscription.make('owner-messages', model.bus.stream())],
  init: () => ({
    placeholderId: `dsh-composer-placeholder-${++placeholderSeq}`,
    toast: null,
    activity: false,
    sessionId: undefined,
    card: { current: null },
    bus: new MessageBus<InputBarMessage>(),
  }),
  update: ($, message) => {
    switch (message._tag) {
      case 'ShowToast': {
        const seq = ($.model.toast?.seq ?? 0) + 1
        return $.evolve({ toast: { seq, text: message.text } })
      }
      case 'DismissToast': return $.evolve({ toast: null })
      case 'SessionChanged': return $.evolve({
        sessionId: message.sessionId ?? undefined,
        toast: null,
        activity: false,
      })
      case 'Activity': return $.evolve({ activity: message.active })
    }
  },
  view: (h, model) => {
    const props = h.props
    const { t } = props
    const session = h.reads.session
    const input = h.reads.input
    const notice = h.reads.notice
    const busyEnter = h.reads.busyEnter as import('../contract/composer-submission.ts').BusyEnterBehavior
    const stopKeys = h.reads.stopKeys
    const uploads = h.reads.uploads
    const commandMenuOpen = h.reads.menuLauncher === 'command'
    const retryableFailure = h.reads.continuation
    const pendingHumanInput = h.reads.pendingHuman
    const planActive = h.reads.plan
    const hasGoal = h.reads.goal
    const imageLimits = h.reads.imageLimits
    const promptDenied = h.reads.promptAccess === false
    const cancelDenied = h.reads.cancelAccess === false
    const uploadDenied = h.reads.uploadAccess === false
    const stopAction = cancelDenied ? undefined : props.stop
    void busyEnter
    void model.placeholderId
    const showToast = (text: string): void => { model.bus.send(Message.ShowToast({ text })) }
    const promptError = session?.promptError ?? null
    const running = session?.running ?? false
    const historyOpen = session?.openState === 'open'
    const submissionPending = session?.pendingSubmissions ?? false
    const subagent = session?.subagent ?? null
    const removed = session?.removed ?? false
    const live = input !== undefined && props.keyboard !== undefined && props.inputActions !== undefined
    const draft = input?.draft ?? ''
    const editor = props.keyboard?.editor ?? null
    const attachments = input === undefined || props.resolveDraftAttachments === undefined
      ? []
      : props.resolveDraftAttachments(input.attachmentIds)
    const empty = draft.trim() === '' && attachments.length === 0
    const uploadsPending = attachments.some(attachment => attachment.kind === 'file'
      ? uploads[attachment.id]?.status !== 'ready'
      : uploads[attachment.id] !== undefined && uploads[attachment.id]?.status !== 'ready')
    const failedUpload = attachments.map(attachment => uploads[attachment.id]).find(upload => upload?.status === 'error')
    let uploadsHeldText: string
    if (failedUpload?.status !== 'error') uploadsHeldText = t('file.stillUploading')
    else if (failedUpload.reason === undefined) uploadsHeldText = t('file.uploadFailed')
    else uploadsHeldText = attachmentErrorText(t, failedUpload.reason, imageLimits)
    const promptToastText = ((): string | null => {
      if (promptError === null) return null
      const { error } = promptError
      if (error.code === 'session/writer-held') return t('error.sessionInUse')
      return error.code === 'session/attachment-invalid' || error.code === 'subagent/attachment-invalid'
        ? attachmentErrorText(t, refusalReason(error.details) ?? '', imageLimits)
        : `${error.message} (${error.code})`
    })()
    const continuable = subagent?.address.mode === 'continuable'
    const inert = props.disabled === true
    const blocked = props.blocked
    const disabled = removed || inert || !live || blocked !== undefined
    const locked = disabled
    const modelSeatLocked = removed || inert || !live
    const machineBusy = input?.phase === 'adjudicating' || input?.phase === 'submitting' || input?.phase === 'sending'
    const sending = input?.phase === 'sending'
    const workspaceTrigger = inert && !removed && props.onRequestWorkspace !== undefined
    const editorDisabled = removed || (locked && !workspaceTrigger)
    const editable = live && !locked && !machineBusy
    const steeringAvailable = subagent === null || subagent.address.mode === 'continuable'
    const canSteerQueue = !locked && !machineBusy && !commandMenuOpen && empty && running && steeringAvailable
      && (input?.queue.length ?? 0) > 0
    const intakeFiles = (files: readonly File[], directories?: ReadonlySet<File>): void => {
      if (uploadDenied || locked || machineBusy || (subagent !== null && !continuable)
        || props.addFiles === undefined || files.length === 0) return
      const rejected = ((): string | null => {
        if (continuable && files.some(file => directories?.has(file) || !isImageMediaType(file.type))) {
          return t('image.unsupportedType')
        }
        if (imageLimits !== undefined) {
          const mediaTypes: readonly string[] = imageLimits.mediaTypes
          const images = files.filter(file => mediaTypes.includes(file.type))
          const imageAttachments = attachments.filter(attachment => attachment.kind === 'image')
          if (imageAttachments.length + images.length > imageLimits.maxImagesPerMessage) {
            return t('image.tooMany', { count: imageLimits.maxImagesPerMessage })
          }
          if (images.some(file => file.size > imageLimits.maxImageBytes)) {
            return t('image.fileTooLarge', { size: imageSizeText(imageLimits.maxImageBytes) })
          }
          const total = imageAttachments.reduce((sum, attachment) => sum + attachment.file.size, 0)
            + images.reduce((sum, file) => sum + file.size, 0)
          if (total > imageLimits.maxMessageImageBytes) {
            return t('image.totalTooLarge', { size: imageSizeText(imageLimits.maxMessageImageBytes) })
          }
        }
        return props.addFiles(files, directories)
      })()
      if (rejected !== null) showToast(rejected)
    }
    const canAcceptDrop = !uploadDenied && (subagent === null || continuable) && !locked && !machineBusy && props.addFiles !== undefined
    const onWorkspaceKeyDown = (event: KeyboardEvent): void => {
      if (!workspaceTrigger) return
      if (event.key === 'Enter' || event.key === ' ') props.onRequestWorkspace?.()
    }
    const gate: DraftViewGate = {
      locked, machineBusy, canSteerQueue, running, steeringAvailable, busyEnter,
      intakeFiles, uploadsPending, uploadsHeldText, showToast, canAcceptDrop,
    }
    const primaryStops = running && subagent === null && !sending && (empty || blocked !== undefined)
    const primaryRetries = !running && subagent === null && empty && retryableFailure !== undefined
      && !pendingHumanInput && historyOpen && !submissionPending && !disabled && (input?.queue.length ?? 0) === 0
      && input?.phase === 'plain' && props.retry !== undefined
    const primaryDisabled = primaryStops ? stopAction === undefined
      : (!primaryRetries && empty) || disabled || machineBusy || uploadsPending
    const interruptible = running && (continuable || (sending && subagent === null))
    const primarySubmitMode = resolveSubmitMode(busyEnter, running, 'enter', steeringAvailable)
    const plainMessageDraft = !empty && input?.phase === 'plain' && !draft.trimStart().startsWith('/')
    let primaryLabel: string
    if (primaryStops) primaryLabel = t('input.stop')
    else if (sending) primaryLabel = t('input.sending')
    else if (primaryRetries) primaryLabel = t('input.continue')
    else if (running && steeringAvailable && !disabled && !uploadsPending && plainMessageDraft) {
      const submitKey = primarySubmitMode === 'steer' ? 'input.send.steer' : 'input.send.queue'
      primaryLabel = t(submitKey)
    } else primaryLabel = t('input.send')
    const onPrimary = (): void => {
      if (primaryStops) {
        stopAction?.()
        return
      }
      if (primaryRetries && retryableFailure !== undefined) {
        props.retry?.(retryableFailure)
        return
      }
      if (props.keyboard === undefined) return
      if (!empty && !disabled && !machineBusy && !uploadsPending) props.keyboard.submit(primarySubmitMode, 'click')
    }
    const claimActive = (input?.phase === 'claimed' || input?.phase === 'submitting')
      && input?.claim !== undefined && draft.startsWith(input.claim.token)
    const rawHint = claimActive && input?.claim?.hint !== undefined
      && draft.slice(input.claim.token.length).trim() === ''
      ? input.claim.hint
      : null
    const hint = ((): string | null => {
      if (rawHint === null) return null
      const commandName = input?.claim?.name ?? ''
      const hintKey = `hint.${commandName === 'goal' && hasGoal ? 'goal.active' : commandName}`
      const translated = (t as Translate)(hintKey)
      return translated !== hintKey ? translated : rawHint
    })()
    let computedPlaceholder: string
    if (disabled) computedPlaceholder = t('placeholder.unavailable')
    else if (canSteerQueue) computedPlaceholder = t('placeholder.steerQueue')
    else computedPlaceholder = planActive ? t('placeholder.plan') : t('placeholder.default')
    const placeholderText = props.placeholder ?? computedPlaceholder
    const onToggleCommandMenu = (): void => {
      if (props.keyboard === undefined) return
      if (editor !== null) {
        focusDraftEditor(editor, () => {
          const scroll = model.card.current?.querySelector<HTMLElement>('[data-input-scroll]')
          revealDraftSelection(scroll ?? null)
        })
      }
      props.toggleCommandMenu?.(props.keyboard.caretSpan())
    }
    const sendIcon = h.svg.attr('viewBox', '0 0 16 16').attr('width', '16').attr('height', '16').attr('aria-hidden', 'true').children(
      h.path.attr('d', 'M8.3125 0.980183C8.66767 1.0531 8.97902 1.20418 9.2627 1.43233C9.48724 1.61297 9.73029 1.85793 9.97949 2.10714L14.707 6.83468L13.293 8.24874L9 3.95577V15.0417H7V3.95577L2.70703 8.24874L1.29297 6.83468L6.02051 2.10714C6.26971 1.85793 6.51277 1.61297 6.7373 1.43233C6.97662 1.23986 7.28445 1.04402 7.6875 0.980183C7.8973 0.947006 8.1031 0.95516 8.3125 0.980183Z').attr('fill', 'currentColor'),
    )
    const stopIcon = h.svg.attr('viewBox', '0 0 16 16').attr('width', '16').attr('height', '16').attr('aria-hidden', 'true').children(
      h.rect.attr('x', '3').attr('y', '3').attr('width', '10').attr('height', '10').attr('rx', '3').attr('fill', 'currentColor'),
    )
    const spinnerIcon = h.svg.class(css.sendingSpinner).attr('viewBox', '0 0 16 16').attr('width', '16').attr('height', '16').attr('aria-hidden', 'true').children(
      h.circle.attr('cx', '8').attr('cy', '8').attr('r', '6').attr('fill', 'none').attr('stroke', 'currentColor').attr('stroke-opacity', '0.35').attr('stroke-width', '2'),
      h.path.attr('d', 'M8 2a6 6 0 0 1 6 6').attr('fill', 'none').attr('stroke', 'currentColor').attr('stroke-width', '2').attr('stroke-linecap', 'round'),
    )
    const attachmentsOwner: ComposerAttachmentsOwnerProps = {
      attachments,
      canAcceptDrop,
      onAddFiles: intakeFiles,
      onRemoveAttachment: (id) => { props.removeAttachment?.(id) },
      uploads,
      onRetryFile: (id) => { props.retryFileUpload?.(id) },
      uploadFailureText: reason => attachmentErrorText(t, reason, imageLimits),
      dropLimits: imageLimits === undefined ? undefined : {
        count: imageLimits.maxImagesPerMessage,
        size: imageSizeText(imageLimits.maxImageBytes),
      },
    }
    let primaryIcon
    if (primaryStops) primaryIcon = stopIcon
    else if (sending) primaryIcon = spinnerIcon
    else if (primaryRetries) primaryIcon = IconTriangleRightFillRegular(h, { props: { size: 16, className: css.continueIcon } })
    else primaryIcon = sendIcon
    const primary = h.button.class(css.primary).attr('type', 'button')
      .attr('aria-label', primaryLabel)
      .attr('aria-busy', sending ? 'true' : undefined)
      .attr('data-sending', sending ? '' : undefined)
      .attr('disabled', primaryDisabled ? 'true' : undefined)
      .onMount(KeepFocus({ input: { editor } }))
      .on('click', () => { onPrimary(); return undefined })
      .children(primaryIcon)
    const activityClass = model.activity ? css.activityExpanded : css.activity
    const primaryDenied = primaryStops ? cancelDenied : promptDenied
    const primaryTooltipLabel = primaryStops ? t('input.stop') : primaryLabel
    const primaryShortcut = primaryStops ? { shortcutKeys: stopKeys } : {}
    return h.div.class(css.root, props.variant === 'hero' && css.hero)
      .onMount(ComposerLifecycle({
        input: {
          sessionId: props.sessionId ?? null,
          promptError: promptError,
          notice,
          promptText: promptToastText,
          showToast,
          onSessionChange: () => { model.bus.send(Message.SessionChanged({ sessionId: props.sessionId ?? null })) },
        },
      }))
      .children(
        model.toast === null
          ? null
          : Toast(h, {
            key: String(model.toast.seq),
            props: { text: model.toast.text, anchor: model.card.current },
            slots: { icon: IconWarningOutlineRegular(h, { props: {} }) },
            onEmit: { Done: () => Message.DismissToast() },
          }),
        notice?.level === 'info'
          ? h.div.class(css.notice).attr('role', 'status').children(notice.text)
          : null,
        h.div.class(css.card, workspaceTrigger && css.cardWorkspaceTrigger)
          .attr('tabindex', '-1')
          .attr('data-composer-card', '')
          .on('click', () => {
            if (workspaceTrigger) props.onRequestWorkspace?.()
            return undefined
          })
          .onMount(ComposerCard({
            input: {
              editor,
              keyboard: props.keyboard,
              gate,
              editable,
              occurrence: props.occurrence,
              registerFileIntake: props.registerFileIntake,
              attachments: attachments.map(attachment => attachment.id),
              attachmentIds: input?.attachmentIds ?? [],
              prune: props.inputActions === undefined ? undefined : (ids) => { props.inputActions?.pruneAttachments(ids as never) },
              card: model.card,
            },
          }))
          .children(
            props.sessionId !== undefined && input !== undefined
              ? h.div.class(css.overlayAnchor).attr('data-composer-overlay', '').children(
                props.renderSlot(h, 'conversation.input.overlay', {}))
              : null,
            props.renderSlot(h, 'conversation.composer.accessory', {}),
            props.renderSlot(h, 'conversation.input.attachments', attachmentsOwner),
            DraftEditor(h, {
              classNames: css,
              editor,
              placeholderId: model.placeholderId,
              editable,
              editorDisabled,
              phase: input?.phase ?? 'inert',
              placeholderText,
              placeholderSessionId: editable && !canSteerQueue ? props.sessionId : undefined,
              renderSlotChain: props.renderSlotChain,
              ariaLabel: workspaceTrigger ? t('hero.chooseWorkspace') : placeholderText,
              workspaceTrigger,
              workspacePickerOpen: props.workspacePickerOpen === true,
              onWorkspaceKeyDown,
              hint,
              showPlaceholder: draft === '' && attachments.length === 0 && !claimActive,
            }).onMount(ComposerScroll({
              input: {
                editor: workspaceTrigger ? null : editor,
                locked,
                sessionId: props.sessionId,
                machineBusy,
                nonEmpty: draft !== '',
                card: model.card,
              },
            })),
            h.div.class(css.row).onMount(ObserveRow({})).children(
              h.div.class(css.tools).attr('hidden', model.activity ? '' : undefined).children(
                Tooltip(h, {
                  key: 'commands',
                  props: { label: t('input.commands'), side: 'top', delayMs: 500, portal: true },
                  view: tip => h.span.style({ display: 'contents' }).children(
                    tip.trigger(h.button.class(css.add).attr('type', 'button')
                      .attr('aria-label', t('input.commands')).attr('aria-haspopup', 'listbox')
                      .attr('aria-expanded', commandMenuOpen ? 'true' : 'false')
                      .attr('disabled', locked || props.toggleCommandMenu === undefined ? 'true' : undefined)
                      .onMount(KeepFocus({ input: { editor } }))
                      .on('click', () => { onToggleCommandMenu(); return undefined })
                      .children(IconPlusOutlineMedium(h, { props: { size: 14 } }))),
                    tip.open ? tip.popup(h.span) : null,
                  ),
                }),
                h.input.attr('type', 'file').attr('multiple', '').attr('hidden', '')
                  .attr('data-composer-file-input', '')
                  .attr('disabled', !canAcceptDrop || subagent !== null ? 'true' : undefined)
                  .on('change', (event) => {
                    if (event.files.length > 0) intakeFiles([...event.files])
                    return undefined
                  }),
                h.div.class(css.modes).children(
                  props.sessionId === undefined ? null : props.renderSlot(h, 'conversation.input.permission', { locked }),
                  props.sessionId === undefined ? null : props.renderSlot(h, 'conversation.input.plan', { locked }),
                ),
                input === undefined || props.sessionId === undefined
                  ? null
                  : props.renderSlot(h, 'conversation.input.left', {}),
              ),
              h.div.class(css.trailing, model.activity && css.trailingActive).children(
                h.div.class(css.standardControls).attr('hidden', model.activity ? '' : undefined).children(
                  input === undefined || props.sessionId === undefined
                    ? null
                    : props.renderSlot(h, 'conversation.input.right', {}),
                  props.sessionId === undefined ? null : props.renderSlot(h, 'conversation.input.model', { locked: modelSeatLocked }),
                ),
                input === undefined || props.sessionId === undefined
                  ? null
                  : h.div.class(activityClass).children(
                    props.renderSlot(h, 'conversation.input.activity', {
                      locked,
                      onActiveChange: (active) => { model.bus.send(Message.Activity({ active })) },
                    }),
                  ),
                interruptible && !cancelDenied
                  ? Tooltip(h, {
                    key: 'stop',
                    props: {
                      label: t('input.stop'), shortcutKeys: stopKeys, side: 'top', delayMs: 500,
                      disabled: stopAction === undefined, portal: true,
                    },
                    view: tip => h.span.style({ display: 'contents' }).children(
                      tip.trigger(h.button.class(css.primary).attr('type', 'button').attr('aria-label', t('input.stop'))
                        .attr('disabled', stopAction === undefined ? 'true' : undefined)
                        .onMount(KeepFocus({ input: { editor } }))
                        .on('click', () => { stopAction?.(); return undefined })
                        .children(stopIcon)),
                      tip.open ? tip.popup(h.span) : null,
                    ),
                  })
                  : null,
                primaryDenied
                  ? null
                  : Tooltip(h, {
                    key: 'primary',
                    props: {
                      label: primaryTooltipLabel,
                      ...primaryShortcut,
                      side: 'top', delayMs: 500, disabled: primaryDisabled, portal: true,
                    },
                    view: tip => h.span.style({ display: 'contents' }).children(
                      tip.trigger(primary),
                      tip.open ? tip.popup(h.span) : null,
                    ),
                  }),
              ),
            ),
          ),
        h.div.class(css.dock).attr('data-composer-dock', '').children(
          props.variant === 'composer' && input !== undefined && props.sessionId !== undefined
            ? props.renderSlot(h, 'conversation.composer.dock', {})
            : null,
          model.activity || props.sessionId === undefined ? null : ContextMeter(h, { props: {
            pressure: h.reads.pressure, breakdown: h.reads.breakdown, t,
          } }),
        ),
      )
  },
})

let placeholderSeq = 0
