/** Composer takeover for one pending question batch and its plan-review presentation. */
import { Command, Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, componentProps, IconCheckOutlineRegular, IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular, IconChevronUpOutlineRegular, IconCloseOutlineRegular, IconEditOutlineRegular,
  MarkdownText, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { QuestionDraftAnswer, QuestionDraftProgress } from './draft-store.ts'
import {
  planReviewOf, type PendingQuestion, type QuestionAnswer, type QuestionCardSnapshot, type QuestionComposerProps,
} from './contract/slots.ts'
import { PlanReviewPanel } from './PlanReviewPanel.ts'
import type { QuestionKey } from './locales.ts'
import css from './QuestionComposer.module.css'

/* ---- pure draft helpers (shared with the previous presentation) ---- */

type Feedback = { readonly key: QuestionKey } | { readonly text: string }

/** A removed card can remain mounted until the composer seat updates. */
const REMOVED_CARD: QuestionCardSnapshot = {
  state: 'open', waitState: 'counting', countdown: undefined, channel: 'none', closed: true,
}

/** Accept persisted progress only when it still describes this question batch. */
function isQuestionDraftProgress(value: unknown, questionCount: number): value is QuestionDraftProgress {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const progress = value as Record<string, unknown>
  if (typeof progress.index !== 'number' || !Number.isInteger(progress.index)
    || progress.index < 0 || progress.index >= questionCount
    || !Array.isArray(progress.drafts) || progress.drafts.length !== questionCount
    || (progress.wait !== undefined && progress.wait !== 'editing' && progress.wait !== 'waiting')) return false
  return progress.drafts.every((item: unknown) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
    const draft = item as Record<string, unknown>
    return Array.isArray(draft.selected) && draft.selected.every((label: unknown) => typeof label === 'string')
      && typeof draft.custom === 'string' && typeof draft.skipped === 'boolean'
  })
}

/**
 * Split the conventional recommendation suffix without changing the answer value.
 * @param label - Original option label returned if selected.
 * @returns Display label plus recommendation state.
 */
export function parseRecommendedLabel(label: string): { label: string; recommended: boolean } {
  const suffix = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i
  return suffix.test(label)
    ? { label: label.replace(suffix, ''), recommended: true }
    : { label, recommended: false }
}

/** Implicit draft selection the user still submits. */
function recommendedOptions(question: PendingQuestion['questions'][number]): string[] {
  const labels = (question.options ?? []).map(option => option.label)
  const candidates = question.multiSelect === true ? labels : labels.slice(0, 1)
  return candidates.filter(label => parseRecommendedLabel(label).recommended)
}

/** The reviewed and un-reviewed starting drafts for one batch. */
function initialDrafts(pending: PendingQuestion): QuestionDraftAnswer[] {
  const review = pending.review
  const recorded = new Map((review ?? []).map(answer => [answer.id, answer]))
  return pending.questions.map((item) => {
    const answer = recorded.get(item.id)
    const custom = answer?.custom ?? ''
    let selected: string[]
    if (answer !== undefined) selected = [...answer.selected]
    else if (review === undefined) selected = recommendedOptions(item)
    else selected = []
    return {
      selected,
      custom,
      skipped: answer !== undefined && answer.selected.length === 0 && custom === '',
    }
  })
}

/** Whether a draft has an answer to submit. */
const answered = (item: QuestionDraftAnswer): boolean => item.selected.length > 0 || item.custom.trim() !== ''

/** Whether a question may advance: answered or explicitly skipped. */
const completed = (item: QuestionDraftAnswer): boolean => answered(item) || item.skipped

/* ---- element mounts for the composer's lifetime behaviors ---- */

const RunOnce = Mount.make('QuestionComposer.once', {
  args: { active: Schema.Boolean, run: Schema.Unknown },
}, (_node, initial: { readonly active: boolean; readonly run: unknown },
  changes: Stream.Stream<{ readonly active: boolean; readonly run: unknown }>) =>
  Effect.gen(function*() {
    let active = false
    const apply = (args: { readonly active: boolean; readonly run: unknown }): void => {
      if (args.active && !active) (args.run as () => void)()
      active = args.active
    }
    apply(initial)
    yield* Stream.runForEach(changes, args => Effect.sync(() => { apply(args) }))
    return Component.noop
  }))

const ApplyWait = Mount.make('QuestionComposer.wait', {
  args: { wait: Schema.optional(Schema.String), takeTime: Schema.Unknown, engage: Schema.Unknown },
}, (_node, initial: { readonly wait?: string | undefined; readonly takeTime: unknown; readonly engage: unknown },
  changes: Stream.Stream<{ readonly wait?: string | undefined; readonly takeTime: unknown; readonly engage: unknown }>) =>
  Effect.gen(function*() {
    let wait = initial.wait
    if (wait === 'waiting') (initial.takeTime as () => void)()
    if (wait === 'editing') (initial.engage as () => void)()
    yield* Stream.runForEach(changes, args => Effect.sync(() => {
      if (args.wait === wait) return
      wait = args.wait
      if (wait === 'waiting') (args.takeTime as () => void)()
      if (wait === 'editing') (args.engage as () => void)()
    }))
    return Component.noop
  }))

const WatchFocusLifecycle = Mount.make('QuestionComposer.lifecycle', {
  args: { wait: Schema.Unknown, engage: Schema.Unknown, release: Schema.Unknown, hold: Schema.Unknown, surfaceActive: Schema.Unknown },
}, (
  _node,
  initial: {
    readonly wait: unknown
    readonly engage: unknown
    readonly release: unknown
    readonly hold: unknown
    readonly surfaceActive: unknown
  },
  changes: Stream.Stream<{
    readonly wait: unknown
    readonly engage: unknown
    readonly release: unknown
    readonly hold: unknown
    readonly surfaceActive: unknown
  }>,
) =>
  Effect.gen(function*() {
    let current = initial
    const release = (): void => { (current.release as () => void)() }
    const refocus = (): void => {
      if ((current.wait as () => string | undefined)() === 'editing') { (current.engage as () => void)(); return }
      if ((current.surfaceActive as () => boolean)()) (current.hold as () => void)()
    }
    const visibility = (): void => { if (document.hidden) release(); else refocus() }
    window.addEventListener('blur', release)
    window.addEventListener('focus', refocus)
    document.addEventListener('visibilitychange', visibility)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      release()
      window.removeEventListener('blur', release)
      window.removeEventListener('focus', refocus)
      document.removeEventListener('visibilitychange', visibility)
    }))
    yield* Stream.runForEach(changes, args => Effect.sync(() => { current = args }))
    return Component.noop
  }))

const TrackSurfaceFocus = Mount.make('QuestionComposer.surface', {
  args: { hold: Schema.Unknown, release: Schema.Unknown },
}, (node, args: { readonly hold: unknown; readonly release: unknown }) =>
  Effect.gen(function*() {
    const surface = node as HTMLElement
    const focusIn = (event: FocusEvent): void => {
      if (!surface.contains(event.relatedTarget as Node | null)) (args.hold as () => void)()
    }
    const focusOut = (event: FocusEvent): void => {
      if (!surface.contains(event.relatedTarget as Node | null)) (args.release as () => void)()
    }
    surface.addEventListener('focusin', focusIn)
    surface.addEventListener('focusout', focusOut)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      surface.removeEventListener('focusin', focusIn)
      surface.removeEventListener('focusout', focusOut)
    }))
    return Component.noop
  }))

const FocusField = Mount.make('QuestionComposer.focus-field', {
  args: { active: Schema.Boolean },
}, (node, initial: { readonly active: boolean }, changes: Stream.Stream<{ readonly active: boolean }>) =>
  Effect.gen(function*() {
    let active = false
    const apply = (next: { readonly active: boolean }): void => {
      if (next.active && !active) (node as HTMLTextAreaElement).focus()
      active = next.active
    }
    apply(initial)
    yield* Stream.runForEach(changes, args => Effect.sync(() => { apply(args) }))
    return Component.noop
  }))

/* ---- component ---- */

interface ComposerModel {
  readonly minimized: boolean
  readonly busy?: 'answer' | 'cancel' | null
  readonly error?: Feedback | null
  readonly wait?: 'editing' | 'waiting'
  readonly sentViaWaterfall?: boolean
  readonly expandedQuestion?: boolean
  readonly expandedOptions?: readonly number[]
  readonly focusedIndexes?: readonly number[]
}

type ComposerMessage =
  | { readonly _tag: 'SetProgress'; readonly index: number; readonly drafts: readonly QuestionDraftAnswer[]; readonly wait?: 'editing' | 'waiting' }
  | { readonly _tag: 'Choose'; readonly label: string; readonly nextIndex: number; readonly drafts: readonly QuestionDraftAnswer[] }
  | { readonly _tag: 'Custom'; readonly value: string; readonly drafts: readonly QuestionDraftAnswer[] }
  | { readonly _tag: 'Submit'; readonly answer: QuestionAnswer; readonly channel: 'waterfall' | 'rpc' }
  | { readonly _tag: 'Settle'; readonly failure: string | null; readonly channel: 'waterfall' | 'rpc' | 'cancel' }
  | { readonly _tag: 'Sent'; readonly failure: string | null }
  | { readonly _tag: 'SubmitMissing'; readonly index: number; readonly drafts: readonly QuestionDraftAnswer[] }
  | { readonly _tag: 'DismissFlow' }
  | { readonly _tag: 'Error'; readonly error: Feedback | null }
  | { readonly _tag: 'TakeTime'; readonly progress: QuestionDraftProgress }
  | { readonly _tag: 'Minimize' }
  | { readonly _tag: 'ToggleQuestion' }
  | { readonly _tag: 'ToggleOption'; readonly index: number }
  | { readonly _tag: 'Focused'; readonly index: number }
  | { readonly _tag: 'ClearError' }
  | { readonly _tag: 'CardChanged'; readonly card: QuestionCardSnapshot }

const ProgressRead = atomRead('question/composer-progress', (state: { progressByRequest: Record<string, QuestionDraftProgress> }) => state)
const CardRead = atomRead('question/composer-card', (snapshot: QuestionCardSnapshot | undefined) => snapshot)

/** Build one answer batch from the current drafts. */
function answerOf(pending: PendingQuestion, values: readonly QuestionDraftAnswer[]): QuestionAnswer {
  return {
    answers: pending.questions.map((item, index) => {
      const value = values[index] as QuestionDraftAnswer
      if (value.skipped) return { id: item.id, selected: [] }
      const custom = value.custom.trim()
      return {
        id: item.id,
        selected: custom === '' || item.multiSelect === true ? value.selected : [],
        ...(custom === '' ? {} : { custom }),
      }
    }),
  }
}

/** Resolve a rejection into localized-card text. */
function failureText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/**
 * Composer takeover router: the plan-review intent takes its own panel, every
 * other request takes the generic question flow.
 */
export const QuestionComposer = Html.component({
  name: 'QuestionComposer',
  props: componentProps<QuestionComposerProps>(),
  model: componentProps<ComposerModel>(),
  message: componentProps<ComposerMessage>(),
  reads: {
    progress: { owner: ProgressRead, select: (_model, props) => props.store },
    card: {
      owner: CardRead,
      select: (_model, props) => props.keyedSources.questionCard(props.matched.key),
      onChange: (card): ComposerMessage => ({ _tag: 'CardChanged', card: card ?? REMOVED_CARD }),
    },
  },
}).make({
  init: () => ({
    minimized: false,
    busy: null,
    error: null,
    sentViaWaterfall: false,
    expandedQuestion: false,
    expandedOptions: [],
    focusedIndexes: [],
  }),
  update: ($, message: ComposerMessage) => {
    const { matched: pending, actions, t } = $.props
    switch (message._tag) {
      case 'SetProgress':
        actions.replace(pending.key, {
          index: message.index,
          drafts: [...message.drafts],
          ...(message.wait === undefined ? {} : { wait: message.wait }),
        })
        return { ...$.model, error: null, ...(message.wait === undefined ? {} : { wait: message.wait }) }
      case 'Choose': {
        const drafts = [...message.drafts]
        actions.replace(pending.key, { index: message.nextIndex, drafts })
        return { ...$.model, error: null }
      }
      case 'Custom': {
        const progress = $.reads.progress.progressByRequest[pending.key]
        actions.replace(pending.key, {
          index: progress?.index ?? 0,
          drafts: [...message.drafts],
          ...(progress?.wait === undefined ? {} : { wait: progress.wait }),
        })
        return { ...$.model, error: null }
      }
      case 'Submit': {
        const answer = message.answer
        const channel = message.channel
        const Answer = Command.make('question/answer', { args: {} }, () =>
          Effect.match(Effect.tryPromise({ try: () => pending.answer(answer), catch: cause => cause }), {
            onFailure: (cause): ComposerMessage => ({ _tag: 'Settle', failure: failureText(cause), channel }),
            onSuccess: (): ComposerMessage => ({ _tag: 'Settle', failure: null, channel }),
          }))
        return $.set({
          minimized: $.model.minimized,
          busy: 'answer',
          error: null,
          sentViaWaterfall: channel === 'waterfall',
        }).run(Answer.make({}))
      }
      case 'SubmitMissing':
        actions.replace(pending.key, { index: message.index, drafts: [...message.drafts] })
        return { ...$.model, error: { key: 'error.incomplete' } }
      case 'DismissFlow': {
        if (pending.dismissal === 'hide') {
          const Dismiss = Command.make('question/hide', { args: {} }, () =>
            Effect.match(Effect.tryPromise({ try: () => pending.dismiss(), catch: cause => cause }), {
              onFailure: (cause): ComposerMessage => ({ _tag: 'Sent', failure: failureText(cause) }),
              onSuccess: (): ComposerMessage => ({ _tag: 'Sent', failure: null }),
            }))
          return $.run(Dismiss.make({}))
        }
        if (pending.snapshot().channel === 'none') {
          return { ...$.model, error: { key: 'error.unavailable' } }
        }
        const Dismiss = Command.make('question/cancel', { args: {} }, () =>
          Effect.match(Effect.tryPromise({ try: () => pending.dismiss(), catch: cause => cause }), {
            onFailure: (cause): ComposerMessage => ({ _tag: 'Settle', failure: failureText(cause), channel: 'cancel' }),
            onSuccess: (): ComposerMessage => ({ _tag: 'Settle', failure: null, channel: 'cancel' }),
          }))
        return $.set({ minimized: $.model.minimized, busy: 'cancel', error: null }).run(Dismiss.make({}))
      }
      case 'Sent':
        return { ...$.model, busy: null, error: message.failure === null ? null : { text: message.failure } }
      case 'Settle':
        if (message.failure !== null) {
          return { ...$.model, busy: null, error: { text: message.failure }, sentViaWaterfall: false }
        }
        if (message.channel === 'cancel') return { ...$.model, busy: null, sentViaWaterfall: false }
        if (message.channel === 'waterfall') {
          // A waterfall submission is only "sent": the gateway drops an outcome
          // another Client settled first. The draft outlives it and the card stays
          // locked until the projection closes it or flips it to continued.
          return { ...$.model, sentViaWaterfall: true }
        }
        {
          const Dismiss = Command.make('question/sent-dismiss', { args: {} }, () =>
            Effect.match(Effect.tryPromise({ try: () => pending.dismiss(), catch: cause => cause }), {
              onFailure: (): ComposerMessage => ({ _tag: 'Sent', failure: t('status.sent') }),
              onSuccess: (): ComposerMessage => ({ _tag: 'Sent', failure: null }),
            }))
          return $.set({ minimized: $.model.minimized, busy: null }).run(Dismiss.make({}))
        }
      case 'Error':
        return { ...$.model, error: message.error }
      case 'TakeTime':
        pending.takeTime()
        actions.replace(pending.key, message.progress)
        return { ...$.model, wait: 'waiting' }
      case 'Minimize':
        return { ...$.model, minimized: !$.model.minimized }
      case 'ToggleQuestion':
        return { ...$.model, expandedQuestion: !$.model.expandedQuestion }
      case 'ToggleOption': {
        const index = message.index
        const copies = $.model.expandedOptions ?? []
        return {
          ...$.model,
          expandedOptions: copies.includes(index) ? copies.filter(item => item !== index) : [...copies, index],
        }
      }
      case 'Focused':
        const focused = $.model.focusedIndexes ?? []
        return focused.includes(message.index)
          ? $.model
          : { ...$.model, focusedIndexes: [...focused, message.index] }
      case 'ClearError':
        return { ...$.model, error: null }
      case 'CardChanged': {
        const snapshot = message.card
        if (snapshot.closed) actions.clear(pending.key)
        if (snapshot.state === 'continued' && $.model.sentViaWaterfall) {
          return { ...$.model, busy: null, sentViaWaterfall: false, error: { key: 'error.resubmit' } }
        }
        return $.model
      }
    }
    /* v8 ignore next -- exhaustive message union. */
  },
  view: (h, model) => {
    const props = h.props
    const pending = props.matched
    const review = planReviewOf(pending.questions)
    if (review !== undefined) {
      return PlanReviewPanel(h, {
        key: pending.key,
        props: { pending, review, t: props.t, renderSlot: props.renderSlot },
      })
    }
    const card = h.reads.card ?? REMOVED_CARD
    const storedRaw = h.reads.progress.progressByRequest[pending.key]
    const valid = isQuestionDraftProgress(storedRaw, pending.questions.length) ? storedRaw : undefined
    const initial = initialDrafts(pending)
    const storedProgress = pending.review === undefined ? valid : undefined
    const index = valid?.index ?? 0
    const drafts = storedProgress?.drafts ?? initial
    const dirty = drafts.some((item, itemIndex) =>
      item.selected.length !== initial[itemIndex]?.selected.length
      || item.selected.some((label, labelIndex) => label !== initial[itemIndex]?.selected[labelIndex])
      || item.custom !== '' || item.skipped)
    const restoredWait = storedProgress?.wait ?? (dirty ? 'editing' : undefined)
    const wait = model.wait ?? restoredWait
    const question = pending.questions[index] as PendingQuestion['questions'][number]
    const draft = drafts[index] as QuestionDraftAnswer
    const busy = model.busy ?? null
    const locked = busy !== null || pending.review !== undefined
    const questions = pending.questions
    const hasOptions = (question.options?.length ?? 0) > 0
    const canSubmit = card.channel !== 'none'
    const expanded = model.expandedQuestion === true
    const descriptionIdPrefix = `question-${pending.key}-${String(index)}`
    const markdownLabels = {
      code: {
        copyLabel: props.t('copy'),
        copiedLabel: props.t('copied'),
        toolbarLabels: {
          codeLabel: props.t('codeBlock.title'),
          wrapLabel: props.t('codeBlock.wrap'),
          unwrapLabel: props.t('codeBlock.unwrap'),
        },
      },
      footnotes: props.t('markdown.footnotes'),
    }
    const submit = (values: readonly QuestionDraftAnswer[]): ComposerMessage => {
      const missing = values.findIndex(item => !completed(item))
      if (missing >= 0) {
        return { _tag: 'SubmitMissing', index: missing, drafts: values }
      }
      if (!canSubmit) return { _tag: 'Error', error: { key: 'error.unavailable' } }
      return { _tag: 'Submit', answer: answerOf(pending, values), channel: pending.snapshot().channel === 'rpc' ? 'rpc' : 'waterfall' }
    }
    const replaceProgress = (nextIndex: number, nextDrafts: readonly QuestionDraftAnswer[]): ComposerMessage => ({
      _tag: 'SetProgress', index: nextIndex, drafts: nextDrafts, ...(wait === undefined ? {} : { wait }),
    })
    const choose = (label: string): ComposerMessage => {
      const updated = drafts.map((item, itemIndex) => {
        if (itemIndex !== index) return item
        if (question.multiSelect === true) {
          const selected = item.selected.includes(label)
            ? item.selected.filter(value => value !== label)
            : [...item.selected, label]
          return { ...item, selected, skipped: false }
        }
        return { selected: [label], custom: '', skipped: false }
      })
      const nextIndex = question.multiSelect !== true && index < questions.length - 1 ? index + 1 : index
      return { _tag: 'Choose', label, nextIndex, drafts: updated }
    }
    const changeCustom = (value: string): ComposerMessage => ({
      _tag: 'Custom',
      value,
      drafts: drafts.map((item, itemIndex) => {
        if (itemIndex !== index) return item
        const selected = question.multiSelect === true ? item.selected : []
        return {
          ...item,
          selected,
          custom: value,
          skipped: false,
        }
      }),
    })
    const continueFlow = (): ComposerMessage => {
      if (!answered(draft)) return { _tag: 'Error', error: { key: 'error.unanswered' } }
      if (index < questions.length - 1) return replaceProgress(index + 1, drafts)
      return submit(drafts)
    }
    // The submit control stays disabled for a draft that is only skipped, so
    // declining the final question has to be the batch's way out.
    const skip = (): ComposerMessage => {
      const skipped = drafts.map((item, itemIndex) => itemIndex === index
        ? { selected: [], custom: '', skipped: true }
        : item)
      return index < questions.length - 1 ? replaceProgress(index + 1, skipped) : submit(skipped)
    }
    const countdown = card.countdown
    const surfaceActive = false
    const field = (variant: 'inline' | 'block', autoFocus: boolean) => h.div
      .class(css.field, variant === 'inline' ? css.customInline : css.customBlock)
      .children(
        h.div.class(css.fieldMirror).attr('aria-hidden', 'true').children(`${draft.custom}\n`),
        h.textarea
          .class(css.fieldInput)
          .value(draft.custom)
          .attr('rows', '1')
          .attr('placeholder', props.t('custom.placeholder'))
          .attr('disabled', locked ? 'true' : undefined)
          .onMount(FocusField({ active: autoFocus && canSubmit && countdown === undefined && !locked
              && !(model.focusedIndexes ?? []).includes(index) }))
          .on('input', ({ value }) => changeCustom(value))
          .on('keydown', ({ key, shift, composing }) => {
            if (key !== 'Enter' || shift || composing) return undefined
            return continueFlow()
          }),
      )
    const optionRows = (question.options ?? []).map((option, optionIndex) => {
      const selected = draft.selected.includes(option.label)
      const display = parseRecommendedLabel(option.label)
      const descriptionExpanded = (model.expandedOptions ?? []).includes(optionIndex)
      const descriptionId = `${descriptionIdPrefix}-option-${String(optionIndex)}-description`
      const hasDescription = option.description !== undefined && option.description.trim() !== ''
      const toggleLabel = props.t(descriptionExpanded ? 'text.collapse' : 'text.expand')
      const selectedCheck = selected
        ? IconCheckOutlineRegular(h, { key: `option-${String(optionIndex)}-check`, props: { size: 12 } })
        : undefined
      return h.div
        .key(`${option.label}-${String(optionIndex)}`)
        .class(
          css.optionRow,
          !locked && css.optionRowInteractive,
          selected && question.multiSelect !== true && css.optionSelected,
        )
        .attr('data-option-row', '')
        .attr('data-expanded', descriptionExpanded ? '' : undefined)
        .children(
          h.button
            .class(css.option)
            .attr('type', 'button')
            .attr('role', question.multiSelect === true ? 'checkbox' : 'radio')
            .attr('aria-checked', selected ? 'true' : 'false')
            .attr('aria-label', display.label)
            .attr('aria-describedby', hasDescription ? descriptionId : undefined)
            .attr('disabled', locked ? 'true' : undefined)
            .on('click', () => choose(option.label))
            .on('keydown', ({ key }) => key === 'Enter' ? submit(drafts) : undefined)
            .children(
              question.multiSelect === true
                ? h.span
                  .class(css.checkbox, selected && css.checkboxChecked)
                  .attr('aria-hidden', 'true')
                  .children(selectedCheck)
                : h.span.class(css.number).children(String(optionIndex + 1)),
              h.span.class(css.optionCopy).children(
                h.span.class(css.optionLine).attr('data-option-line', '').children(
                  h.span.class(css.optionLabel).children(display.label),
                  display.recommended ? h.span.class(css.badge).children(props.t('option.recommended')) : undefined,
                ),
                hasDescription ? h.span.id(descriptionId).class(css.description).attr('data-option-description', '').children(option.description) : undefined,
              ),
            ),
          hasDescription
            ? Tooltip(h, {
              key: `option-${String(optionIndex)}-copy`,
              props: { label: toggleLabel, side: 'top', portal: true },
              view: tip => h.span.style({ display: 'contents' }).children(
                tip.trigger(h.button
                  .class(css.iconButton, css.copyToggle, css.descriptionToggle)
                  .attr('type', 'button')
                  .attr('aria-label', toggleLabel)
                  .attr('aria-expanded', descriptionExpanded ? 'true' : 'false')
                  .attr('aria-controls', descriptionId)
                  .attr('aria-describedby', descriptionId)
                  .on('click', () => ({ _tag: 'ToggleOption', index: optionIndex })))
                  .children(descriptionExpanded
                    ? IconChevronUpOutlineRegular(h, { key: `option-${String(optionIndex)}-copy-open` })
                    : IconChevronDownOutlineRegular(h, { key: `option-${String(optionIndex)}-copy-shut` })),
                tip.open ? tip.popup(h.span) : null,
              ),
            })
            : undefined,
        )
    })
    const questionToggleLabel = props.t(expanded ? 'text.collapse' : 'text.expand')
    const errorState = model.error ?? null
    let footerError: string | undefined
    if (errorState !== null) footerError = 'key' in errorState ? props.t(errorState.key) : errorState.text
    const customRow = (() => {
      if (!(pending.review === undefined || draft.custom !== '')) return undefined
      if (!hasOptions) return field('block', !(model.focusedIndexes ?? []).includes(index))
      const customCheck = draft.custom !== ''
        ? IconCheckOutlineRegular(h, { key: 'custom-check', props: { size: 12 } })
        : undefined
      const indicator = question.multiSelect === true
        ? h.span.class(css.checkbox, draft.custom !== '' && css.checkboxChecked).attr('aria-hidden', 'true').children(customCheck)
        : h.span.class(css.number).attr('aria-hidden', 'true').children(IconEditOutlineRegular(h, { key: 'custom-edit', props: { size: 12 } }))
      return h.div.class(
        css.customRow,
        draft.custom !== '' && css.customRowActive,
        question.multiSelect !== true && draft.selected.length > 0 && css.customRowYielded,
      ).children(indicator, field('inline', false))
    })()
    const answerSurface = h.div
      .class(css.body)
      .attr('data-question-scroll', '')
      .onMount(TrackSurfaceFocus({
        hold: () => { pending.holdFocus() },
        release: () => { pending.releaseFocus() },
      }))
      .children(
        h.div.class(css.questionTitle).attr('data-expanded', expanded ? '' : undefined).children(
          h.h2.class(css.title, css.titlePreview).id(descriptionIdPrefix).children(question.question),
          Tooltip(h, {
            key: 'question-copy',
            props: { label: questionToggleLabel, side: 'top', portal: true },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(h.button
                .class(css.iconButton, css.copyToggle, css.questionToggle)
                .attr('type', 'button')
                .attr('aria-label', questionToggleLabel)
                .attr('aria-expanded', expanded ? 'true' : 'false')
                .attr('aria-controls', descriptionIdPrefix)
                .attr('aria-describedby', descriptionIdPrefix)
                .on('click', () => ({ _tag: 'ToggleQuestion' })))
                .children(expanded
                  ? IconChevronUpOutlineRegular(h, { key: 'question-copy-open' })
                  : IconChevronDownOutlineRegular(h, { key: 'question-copy-shut' })),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
        question.detail === undefined
          ? undefined
          : h.div.class(css.detail).children(MarkdownText(h, { props: { text: question.detail, labels: markdownLabels } })),
        h.div.class(css.options).attr('role', question.multiSelect === true ? 'group' : 'radiogroup').children(
          ...optionRows,
          pending.review !== undefined && draft.skipped
            ? h.p.class(css.reviewNote).children(props.t('review.skipped'))
            : undefined,
          customRow,
        ),
      )
    const headingBlock = (() => {
      if (!(question.header !== undefined || model.minimized)) return undefined
      const eyebrow = question.header !== undefined ? h.div.class(css.eyebrow).children(question.header) : undefined
      const minimizedTitle = model.minimized
        ? h.h2.class(css.title).id(descriptionIdPrefix).children(question.question)
        : undefined
      return h.div.class(css.headingBlock).children(eyebrow, minimizedTitle)
    })()
    const countdownLabel = countdown?.running ? 'wait.countdown' : 'wait.paused'
    const header = h.header.class(css.header).children(
      headingBlock,
      h.div.class(css.headerActions).children(
        countdown !== undefined && card.waitState !== 'waiting' && card.waitState !== 'editing' && card.waitState !== 'continued'
          ? h.span.class(css.waitStatus).children(props.t(countdownLabel, {
            seconds: Math.ceil(countdown.remainingMs / 1000),
          }))
          : undefined,
        countdown !== undefined && card.waitState !== 'waiting' && card.waitState !== 'editing' && card.waitState !== 'continued'
          ? Button(h, { variant: 'outline', className: css.waitButton })
            .on('click', () => ({
              _tag: 'TakeTime',
              progress: { index, drafts: [...drafts], wait: 'waiting' },
            }))
            .children(props.t('wait.takeTime'))
          : undefined,
        card.state === 'continued' ? h.span.class(css.waitStatus).children(props.t('wait.continued')) : undefined,
        countdown !== undefined && (card.waitState === 'waiting' || card.waitState === 'editing')
          ? h.span.class(css.waitStatus).children(props.t('wait.held'))
          : undefined,
        pending.review !== undefined ? h.span.class(css.waitStatus).children(props.t('review.status')) : undefined,
        h.button
          .class(css.iconButton)
          .attr('type', 'button')
          .attr('aria-label', props.t(model.minimized ? 'nav.maximize' : 'nav.minimize'))
          .attr('title', props.t(model.minimized ? 'nav.maximize' : 'nav.minimize'))
          .attr('aria-expanded',  model.minimized ? 'false' : 'true')
          .attr('disabled', busy !== null ? 'true' : undefined)
          .on('click', () => ({ _tag: 'Minimize' }))
          .children(model.minimized
            ? IconChevronUpOutlineRegular(h, { key: 'header-minimize', props: { size: 18 } })
            : IconChevronDownOutlineRegular(h, { key: 'header-minimize', props: { size: 18 } })),
        h.button
          .class(css.iconButton)
          .attr('type', 'button')
          .attr('aria-label', props.t(pending.dismissal === 'hide' ? 'nav.close' : 'nav.cancel'))
          .attr('title', props.t(pending.dismissal === 'hide' ? 'nav.close' : 'nav.cancel'))
          .attr('disabled', busy !== null ? 'true' : undefined)
          .on('click', () => ({ _tag: 'DismissFlow' }))
          .children(IconCloseOutlineRegular(h, { key: 'header-close', props: { size: 15 } })),
      ),
    )
    const prevDisabledAttr = index === 0 || busy !== null ? 'true' : undefined
    const nextDisabledAttr = index === questions.length - 1 || busy !== null ? 'true' : undefined
    const skipDisabledAttr = busy !== null || (index === questions.length - 1 && !canSubmit) ? 'true' : undefined
    const continueDisabledAttr = busy !== null || !answered(draft) || (index === questions.length - 1 && !canSubmit) ? 'true' : undefined
    let submitLabel: string
    if (busy === 'answer') submitLabel = props.t('submitting')
    else if (index === questions.length - 1) submitLabel = props.t('submit')
    else submitLabel = props.t('action.next')
    const body = (() => {
      if (model.minimized) return undefined
      return [
        answerSurface,
        h.footer.class(css.footer).children(
          h.div.class(css.pager).children(
            h.button
              .class(css.iconButton)
              .attr('type', 'button')
              .attr('aria-label', props.t('nav.prev'))
              .attr('disabled', prevDisabledAttr)
              .on('click', () => replaceProgress(index - 1, drafts))
              .children(IconChevronLeftOutlineRegular(h, { key: 'pager-prev' })),
            h.span.class(css.progress).children(`${index + 1} / ${questions.length}`),
            h.button
              .class(css.iconButton)
              .attr('type', 'button')
              .attr('aria-label', props.t('nav.next'))
              .attr('disabled', nextDisabledAttr)
              .on('click', () => replaceProgress(index + 1, drafts))
              .children(IconChevronRightOutlineRegular(h, { key: 'pager-next' })),
          ),
          h.div.class(css.feedback).attr('role', 'status').children(footerError),
          pending.review === undefined
            ? h.div.class(css.footerActions).children(
              Button(h, { variant: 'outline' })
                .attr('disabled', skipDisabledAttr)
                .on('click', () => skip())
                .children(props.t('action.skip')),
              Button(h, { variant: 'primary' })
                .attr('disabled', continueDisabledAttr)
                .on('click', () => continueFlow())
                .children(submitLabel),
            )
            : undefined,
        ),
      ]
    })()
    return h.div
      .class(css.frame)
      .attr('data-question-key', pending.key)
      .onMount(RunOnce({ active: true, run: () => { props.actions.prune(pending.liveKeys()) } }))
      .children(
        h.span.style({ display: 'contents' }).onMount(ApplyWait({
          wait,
          takeTime: () => { pending.takeTime() },
          engage: () => { pending.engage() },
        })),
        h.span.style({ display: 'contents' }).onMount(WatchFocusLifecycle({
          wait: () => wait,
          engage: () => { pending.engage() },
          release: () => { pending.releaseFocus() },
          hold: () => { pending.holdFocus() },
          surfaceActive: () => surfaceActive,
        })),
        h.section
          .class(css.card,  model.minimized && css.cardMinimized)
          .attr('aria-labelledby', descriptionIdPrefix)
          .children(
            header,

            body,
          ),
      )
  },
})
