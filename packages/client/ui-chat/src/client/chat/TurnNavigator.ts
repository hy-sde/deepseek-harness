/** Fixed-pitch virtual turn rail with hover/focus previews and active-mark following. */
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './TurnNavigator.module.css'
import type { TurnRailItem } from './turn-rail-items.ts'

/** Locale reader passed down from the owning view. */
type Translate = ChatViewSlotProps['t']

/** Props of the turn rail. */
export interface TurnNavigatorProps {
  /** Merged rail ladder (loaded window + host outline), ascending by turn. */
  readonly items: readonly TurnRailItem[]
  /** Turn currently being streamed (null when idle). */
  readonly activeTurn: number | null
  /** Turn waiting on a history page (null when none). */
  readonly busyTurn: number | null
  /** Jump to one known turn; unknown turns are ignored. */
  readonly onNavigate: (item: TurnRailItem) => void
  /** The owning view's locale seat. */
  readonly t: Translate
}

/** Fixed pitch between neighbouring marks; overflow scrolls inside the frame. */
const TURN_SPACING_PX = 10
/** Rail padding above the first mark and below the last one. */
const RAIL_INSET_PX = 1
/** Fade band the mask reserves at a scrollable end. */
const FADE_PX = 24
/** Rows rendered beyond the visible range on each side. */
const OVERSCAN = 3
/** Height of the fixed-pitch mark ladder. */
const ladderHeight = (count: number): number => count * TURN_SPACING_PX + 2 * RAIL_INSET_PX

function preferredScrollBehavior(): 'auto' | 'smooth' {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
}

/** Geometry and view state emitted by the rail's scroll mount. */
interface TurnRailState {
  readonly top: number
  readonly height: number
}

/** Instructions the rail's scroll mount follows on each render. */
interface TurnRailArgs {
  readonly count: number
  readonly activeIndex: number | undefined
  readonly pointerInside: boolean
}

const TurnRailScroll = Mount.makeStream(
  'TurnNavigator.Scroll',
  { args: { value: componentProps<TurnRailArgs>() } },
  (
    element: HTMLElement, initial: { readonly value: TurnRailArgs },
    changes: Stream.Stream<{ readonly value: TurnRailArgs }>,
  ) => Stream.callback<TurnRailState>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial.value
    let placed = false
    let followed: { index: number; count: number; height: number } | null = null
    const emit = (): void => {
      Queue.offerUnsafe(queue, { top: element.scrollTop, height: element.clientHeight })
    }
    const maxTop = (): number => Math.max(0, ladderHeight(current.count) - element.clientHeight)
    const place = (): void => {
      const height = element.clientHeight
      if (placed || height <= 0) return
      placed = true
      const index = current.activeIndex ?? 0
      const center = index * TURN_SPACING_PX + RAIL_INSET_PX
      element.scrollTop = Math.max(0, Math.min(maxTop(), center - height / 2))
      followed = { index, count: current.count, height }
      emit()
    }
    const follow = (): void => {
      const index = current.activeIndex
      const height = element.clientHeight
      if (!placed || index === undefined || current.pointerInside || height <= 0) return
      const previous = followed
      if (previous?.index === index && previous.count === current.count && previous.height === height) return
      followed = { index, count: current.count, height }
      const center = index * TURN_SPACING_PX + RAIL_INSET_PX
      const top = element.scrollTop
      if (center >= top + FADE_PX && center <= top + height - FADE_PX) return
      const target = Math.max(0, Math.min(maxTop(), center - height / 2))
      const behavior = previous?.count === current.count && previous.height === height
        ? preferredScrollBehavior()
        : 'instant'
      if (target !== top) element.scrollTo({ top: target, behavior })
    }
    const onScroll = (): void => { emit() }
    element.addEventListener('scroll', onScroll, { passive: true })
    let observer: ResizeObserver | undefined
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => { place(); emit() })
      observer.observe(element)
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      element.removeEventListener('scroll', onScroll)
      observer?.disconnect()
    }))
    place()
    emit()
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      current = next.value
      place()
      follow()
    }))
  }))),
)

/** Component model of the rail. */
const RailModel = Schema.Struct({
  previewTurn: Schema.NullOr(Schema.Number),
  focusedTurn: Schema.NullOr(Schema.Number),
  pointerInside: Schema.Boolean,
  top: Schema.Number,
  height: Schema.Number,
})

const RailMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('Preview'), turn: Schema.NullOr(Schema.Number) }),
  Schema.Struct({ _tag: Schema.Literal('Focus'), turn: Schema.NullOr(Schema.Number) }),
  Schema.Struct({ _tag: Schema.Literal('Pointer'), inside: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('Scrolled'), top: Schema.Number, height: Schema.Number }),
])

/**
 * Fixed-pitch rail of every known Turn — loaded marks scroll, unloaded marks
 * page history in first — with hover and focus previews. Overflow scrolls
 * inside the frame, gradient fades mark each scrollable end, and the active
 * mark centers only outside the fade-free band while the pointer is
 * elsewhere.
 */
export const TurnNavigator = Html.component({
  name: 'TurnNavigator',
  props: componentProps<TurnNavigatorProps>(),
  model: RailModel,
  message: RailMessage,
}).make({
  init: () => ({ previewTurn: null, focusedTurn: null, pointerInside: false, top: 0, height: 0 }),
  update: ($, message) => {
    if (message._tag === 'Preview') return $.set({ ...$.model, previewTurn: message.turn })
    if (message._tag === 'Focus') return $.set({ ...$.model, focusedTurn: message.turn, previewTurn: message.turn })
    if (message._tag === 'Pointer') return $.set({ ...$.model, pointerInside: message.inside })
    return $.set({ ...$.model, top: message.top, height: message.height })
  },
  view: (h, model) => {
    const props = h.props
    const { items, activeTurn, busyTurn, t } = props
    if (items.length < 2) return h.span.attr('hidden', '')
    const indexes = new Map<number, number>()
    items.forEach((item, index) => { indexes.set(item.turn, index) })
    const activeIndex = activeTurn === null ? undefined : indexes.get(activeTurn)
    const focusedIndex = model.focusedTurn === null ? undefined : indexes.get(model.focusedTurn)
    const previewIndex = model.previewTurn === null ? undefined : indexes.get(model.previewTurn)
    const total = ladderHeight(items.length)
    const maxTop = Math.max(0, total - model.height)
    const top = Math.min(model.top, maxTop)
    const first = Math.max(0, Math.floor((top - OVERSCAN * TURN_SPACING_PX) / TURN_SPACING_PX))
    const last = Math.min(items.length - 1, Math.ceil((top + model.height + OVERSCAN * TURN_SPACING_PX) / TURN_SPACING_PX))
    const visible = new Set<number>()
    for (let index = first; index <= last; index++) visible.add(index)
    if (focusedIndex !== undefined) {
      for (let index = Math.max(0, focusedIndex - 1); index <= Math.min(items.length - 1, focusedIndex + 1); index++) visible.add(index)
    }
    const marks = [...visible].sort((left, right) => left - right).flatMap((index) => {
      const item = items[index]
      if (item === undefined) return []
      const unloaded = item.anchor.kind === 'unloaded'
      const previewed = item.turn === model.previewTurn
      const classes = [css.mark]
      if (unloaded) classes.push(css.markUnloaded)
      if (item.turn === activeTurn) classes.push(css.markActive)
      else if (previewed) classes.push(css.markPreview)
      if (item.turn === busyTurn) classes.push(css.markBusy)
      return [h.button
        .key(`turn-${String(item.turn)}`)
        .class(classes.join(' '))
        .attr('data-index', String(index))
        .style({ top: `${String(RAIL_INSET_PX + index * TURN_SPACING_PX)}px` })
        .attr('aria-label', t(unloaded ? 'chat.turnNavigation.jumpLoad' : 'chat.turnNavigation.jump', { turn: item.turn }))
        .attr('aria-current', item.turn === activeTurn ? 'true' : undefined)
        .attr('aria-busy', item.turn === busyTurn ? 'true' : undefined)
        .attr('aria-describedby', previewed ? 'turn-navigator-preview' : undefined)
        .on('click', () => { props.onNavigate(item); return undefined })
        .on('pointermove', { _tag: 'Preview', turn: item.turn })
        .on('focus', { _tag: 'Focus', turn: item.turn })
        .on('blur', { _tag: 'Focus', turn: null })
        .children('')]
    })
    const preview = previewIndex === undefined ? undefined : items[previewIndex]
    const previewTooltip = (() => {
      if (preview === undefined || previewIndex === undefined) return undefined
      const previewPrompt = preview.prompt === '' ? t('chat.turnNavigation.turn', { turn: preview.turn }) : preview.prompt
      const previewResponse = preview.response === ''
        ? undefined
        : h.div.class(css.previewResponse).children(preview.response)
      return h.div
        .key('preview')
        .attr('id', 'turn-navigator-preview')
        .class(css.preview)
        .attr('role', 'tooltip')
        .style({
          '--turn-preview-center': `${String(previewIndex * TURN_SPACING_PX + TURN_SPACING_PX / 2 + RAIL_INSET_PX - top)}px`,
        })
        .children(
          h.div.class(css.previewPrompt).children(previewPrompt),
          previewResponse,
        )
    })()
    const fadeClasses = [css.scroller]
    if (top > 1) fadeClasses.push(css.fadeTop)
    if (top < total - model.height - 1) fadeClasses.push(css.fadeBottom)
    return h.div.class(css.slot).children(
      h.nav
        .class(css.frame)
        .attr('aria-label', t('chat.turnNavigation.label'))
        .on('pointerenter', { _tag: 'Pointer', inside: true })
        .on('pointerleave', { _tag: 'Pointer', inside: false })
        .children(
          h.div
            .class(fadeClasses.join(' '))
            .onMount(TurnRailScroll({
              value: {
                count: items.length,
                activeIndex,
                pointerInside: model.pointerInside,
              },
            }).pipe(Mount.map((state: TurnRailState) => ({ _tag: 'Scrolled' as const, top: state.top, height: state.height }))))
            .children(
              h.div.class(css.marks).style({ height: `${String(total)}px` }).children(marks),
            ),
          previewTooltip,
        ),
    )
  },
})
