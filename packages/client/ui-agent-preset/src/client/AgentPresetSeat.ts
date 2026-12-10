/**
 * The agent-preset chip on the new-session screen, beside the workspace
 * picker. The menu opens on the staged choice; picking stages.
 */
import { Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconAgentPresetOutlineRegular, IconChevronDownOutlineRegular, IconWarningOutlineRegular, Menu, MenuPopup, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { AgentPresetSeatState } from './seat-store.ts'
import type { AgentPresetOption as AgentPresetStateOption } from './settings-store.ts'
import { presetDisplayText } from './locales.ts'
import { requiresCodingTools } from './settings-store.ts'
import css from './AgentPresetSeat.module.css'

/** Registration-side business face for the hero chip. */
export interface AgentPresetSeatInjected {
  sources: {
    developerTools: { getSnapshot(): boolean; subscribe(listener: () => void): () => void }
    agentPresetSeat: { getSnapshot(): AgentPresetSeatState; subscribe(listener: () => void): () => void }
  }
  load: () => Promise<void>
  select: (id: string) => Promise<string | undefined>
  dismissRefusal: (error: AgentPresetSeatState['error']) => void
  introduced: () => void
}

const INTRO_TEXT_DELAY_MS = 150
const INTRO_CHAR_STAGGER_MS = 40
const INTRO_TEXT_REVEAL_MS = 200
const INTRO_CHAR_FADE_MS = 400
const REFUSAL_HOLD_MS = 8000

function introStaggerMs(count: number): number {
  if (count <= 1) return 0
  return Math.min(INTRO_CHAR_STAGGER_MS, INTRO_TEXT_REVEAL_MS / (count - 1))
}

/** Full component props. */
export type AgentPresetSeatProps = ComposedProps<
  'conversation.hero.agentPreset', string, never, undefined, AgentPresetSeatInjected, never, 'settings.agentPreset'
>

type RefusalError = { readonly preset: AgentPresetStateOption; readonly reason: string }

const Seat = atomRead('AgentPresetSeat.seat', (value: AgentPresetSeatState) => value)
const DeveloperTools = atomRead('AgentPresetSeat.developerTools', (value: boolean) => value)
const Sessions = atomRead('AgentPresetSeat.sessions', (value: SessionListState) => value)

const SeatMessage = UiSchema.TaggedEnum({
  Toggle: {},
  Close: {},
  Dismissed: {},
  Select: { id: Schema.String },
  Refused: { error: componentProps<RefusalError>() },
  RefusalCleared: {},
  RefusalDismissed: { error: componentProps<RefusalError>() },
  IntroduceStart: { label: Schema.String },
  IntroduceEnd: {},
  Introduced: {},
})

const Load = Mount.make('AgentPresetSeat.load', {
  args: Schema.Struct({ load: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function') }),
}, (_node, args) => Effect.sync(() => { void args.load() }).pipe(Effect.as(Component.noop)))

const WatchRefusal = Mount.makeStream('AgentPresetSeat.refusal', {
  args: Schema.Struct({ error: Schema.Union([Schema.String, Schema.Null, componentProps<RefusalError>()]) }),
}, (_node, initial, changes) => Stream.callback<typeof SeatMessage.Type>(queue => Effect.gen(function*() {
  let previous = initial.error
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    if (next.error !== previous) {
      if (typeof next.error === 'object' && next.error !== null) {
        Queue.offerUnsafe(queue, SeatMessage.Refused({ error: next.error }))
      } else {
        Queue.offerUnsafe(queue, SeatMessage.RefusalCleared())
      }
      previous = next.error
    }
  }))
})))

/**
 * Report the roster the menu was opened over changing: a Developer tools
 * toggle or a roster refresh retires the open menu instead of leaving it.
 */
const WatchSources = Mount.makeStream('AgentPresetSeat.sources', {
  args: Schema.Struct({ developerTools: Schema.Boolean, optionCount: Schema.Number }),
}, (_node: HTMLElement, initial: { readonly developerTools: boolean; readonly optionCount: number },
  changes: Stream.Stream<{ readonly developerTools: boolean; readonly optionCount: number }>) =>
  Stream.callback<typeof SeatMessage.Type>(queue => Effect.gen(function*() {
    let current = initial
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      if (next.developerTools === current.developerTools && next.optionCount === current.optionCount) return
      current = next
      Queue.offerUnsafe(queue, SeatMessage.Dismissed())
    }))
  })))

const Introduce = Mount.makeStream('AgentPresetSeat.introduce', {
  args: Schema.Struct({ introduce: Schema.Boolean, ready: Schema.Boolean, label: Schema.String }),
}, (node, initial, changes) => Stream.callback<typeof SeatMessage.Type>(queue => Effect.gen(function*() {
  const window = (node as HTMLElement).ownerDocument.defaultView ?? undefined
  let current = initial
  let timer: number | undefined
  const stop = (): void => { if (window !== undefined && timer !== undefined) window.clearTimeout(timer); timer = undefined }
  yield* Effect.addFinalizer(() => Effect.sync(stop))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const armed = next.introduce && !current.introduce
    current = next
    if (!armed || !next.ready) return
    const characters = Array.from(next.label)
    if (characters.length === 0 || window?.matchMedia('(prefers-reduced-motion: reduce)').matches === true) {
      Queue.offerUnsafe(queue, SeatMessage.Introduced())
      return
    }
    Queue.offerUnsafe(queue, SeatMessage.IntroduceStart({ label: next.label }))
    stop()
    timer = window?.setTimeout(() => {
      timer = undefined
      Queue.offerUnsafe(queue, SeatMessage.IntroduceEnd())
    }, INTRO_TEXT_DELAY_MS + (characters.length - 1) * introStaggerMs(characters.length) + INTRO_CHAR_FADE_MS)
  }))
})))

/**
 * Render the new-session agent-preset chip.
 * @param h - the owning view helper.
 * @param model - menu, introduction, and refusal state.
 * @returns the chip and any pending selection refusal, or null outside the main view.
 */
export const AgentPresetSeat = Html.component({
  name: 'AgentPresetSeat',
  props: componentProps<AgentPresetSeatProps>(),
  model: Schema.Struct({
    open: Schema.Boolean,
    introducing: Schema.Boolean,
    introText: Schema.String,
    toast: Schema.NullOr(Schema.Struct({ seq: Schema.Number, error: componentProps<RefusalError>() })),
  }),
  message: SeatMessage,
  reads: {
    state: { owner: Seat, select: (_model, props) => props.sources.agentPresetSeat },
    developerTools: { owner: DeveloperTools, select: (_model, props) => props.sources.developerTools },
    sessions: { owner: Sessions, select: (_model, props) => props.sources.sessions },
  },
}).make({
  init: () => ({ open: false, introducing: false, introText: '', toast: null }),
  update: ($, message) => {
    const { t } = $.props
    if (message._tag === 'Toggle') return $.evolve({ open: !$.model.open })
    if (message._tag === 'Close') return $.evolve({ open: false })
    if (message._tag === 'Dismissed') return $.evolve({ open: false })
    if (message._tag === 'Select') {
      void $.props.select(message.id)
      return $.evolve({ open: false })
    }
    if (message._tag === 'Refused') {
      return $.evolve({ toast: { seq: ($.model.toast?.seq ?? 0) + 1, error: message.error } })
    }
    if (message._tag === 'RefusalCleared') return $.evolve({ toast: null })
    if (message._tag === 'RefusalDismissed') {
      $.props.dismissRefusal(message.error)
      return $.evolve({ toast: null })
    }
    if (message._tag === 'IntroduceStart') return $.evolve({ introducing: true, introText: message.label })
    if (message._tag === 'IntroduceEnd') {
      $.props.introduced()
      return $.evolve({ introducing: false, introText: '' })
    }
    if (message._tag === 'Introduced') {
      $.props.introduced()
      return $.model
    }
    void t
    return $.model
  },
  view: (h, model) => {
    const { t, sessionId } = h.props
    const state = h.reads.state
    const developerTools = h.reads.developerTools
    const summary = sessionId === undefined ? undefined : h.reads.sessions.byId[sessionId]
    const main = sessionId === undefined || (summary?.retainedBy.mainView ?? 0) > 0
    const options = state.options.filter(option => developerTools || !requiresCodingTools(option))
    const chosen = state.options.find(option => option.id === state.current)
    const chosenText = chosen === undefined ? undefined : presetDisplayText(chosen, t)
    const label = chosenText?.name ?? state.current
    const ready = state.options.length > 0 && state.current !== ''
    const open = model.open && options.length > 0
    const characters = Array.from(model.introText)
    const stagger = introStaggerMs(characters.length)
    const shownLabel = model.introducing
      ? h.span.class(css.introText).children(characters.map((character, index) =>
        h.span.key(String(index)).class(css.introChar).style({ animationDelay: `${INTRO_TEXT_DELAY_MS + index * stagger}ms` })
          .children(character)))
      : label
    const toast = model.toast ?? (typeof state.error === 'object' && state.error !== null
      ? { seq: 0, error: state.error }
      : null)
    if (!main) return h.span.attr('hidden', '')
    return h.div.children(
      h.span.key('watch-refusal').style({ display: 'contents' }).onMount(WatchRefusal({ error: state.error })),
      h.span.key('watch-sources').style({ display: 'contents' })
        .onMount(WatchSources({ developerTools, optionCount: options.length })),
      h.span.key('introduce').style({ display: 'contents' }).onMount(Introduce({ introduce: state.introduce, ready, label })),
      ready && Menu(h, {
        props: {
          open,
          items: options.map(option => ({ id: option.id, label: presetDisplayText(option, t).name })),
          selectedId: state.current,
          align: 'start',
          portal: true,
        },
        onEmit: events => events._tag === 'Selected'
          ? SeatMessage.Select({ id: events.id })
          : SeatMessage.Close(),
        view: menu => h.span.style({ display: 'contents' }).children(
          menu.trigger(
            h.button.attr('type', 'button').class(css.seat)
              .attr('aria-haspopup', 'menu').attr('aria-expanded', open ? 'true' as const : 'false' as const)
              .attr('title', (typeof state.error === 'object' ? state.error?.reason : state.error) ?? t('seatHint'))
              .prop('disabled', state.busy || options.length === 0)
              .on('click', SeatMessage.Toggle())
              .children(
                IconAgentPresetOutlineRegular(h, { props: { className: model.introducing ? `${css.seatIcon} ${css.introIcon}` : css.seatIcon } }),
                h.span.class(css.seatLabel).children(shownLabel),
                IconChevronDownOutlineRegular(h, { props: { className: css.chevron } }),
              ),
          ),
          MenuPopup(h, menu, {
            label: (labelH, item) => {
              const option = options.find(entry => entry.id === item.id)
              const text = option === undefined ? undefined : presetDisplayText(option, t)
              return labelH.span.class(css.item).children(
                labelH.span.class(css.itemName).children(text?.name ?? item.label),
                labelH.span.class(css.itemDesc).children(text?.description ?? t('noDescription')),
              )
            },
          }),
        ),
      }),
      toast !== null && Toast(h, {
        key: String(toast.seq),
        props: {
          text: t('switchRefused', { name: presetDisplayText(toast.error.preset, t).name, reason: toast.error.reason }),
          holdMs: REFUSAL_HOLD_MS,
          anchor: typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('[data-composer-card]'),
        },
        slots: { icon: IconWarningOutlineRegular(h, {}) },
        onEmit: { Done: () => SeatMessage.RefusalDismissed({ error: toast.error }) },
      }),
    ).onMount(Load({ load: h.props.load }))
  },
})
