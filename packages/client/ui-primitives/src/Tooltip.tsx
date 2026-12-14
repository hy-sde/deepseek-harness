/** Native anchor-preserving tooltip parts with scoped interaction and layout work. */
import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dismissal } from '@effect/ui-kit'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import { pointerModality } from './input-modality.ts'
import { placeTooltip, type TooltipSide } from './tooltip-placement.ts'
import { listenForOutsidePointer } from './useDismissOnOutsidePointer.ts'
import css from './Tooltip.module.css'
import keysCss from './ShortcutKeys.module.css'

export type { TooltipSide } from './tooltip-placement.ts'

/** The text a label supplies, calling a function label afresh so it reflects current state. */
function resolvedLabel(label: TooltipProps['label']): string {
  return typeof label === 'function' ? label() : label
}

/**
 * How far the bubble shifts from the anchor along each axis for the side it opened on.
 * A vertical side centres the bubble on the anchor; a horizontal side aligns its edge.
 */
function bubbleOffset(
  side: TooltipSide,
  align: 'start' | 'center' | 'end',
  size: { readonly width: number; readonly height: number },
): { readonly left: number; readonly top: number } {
  if (side === 'right' || side === 'left') return { left: 0, top: size.height / 2 }
  return { left: align === 'end' ? size.width : size.width / 2, top: side === 'top' ? size.height : 0 }
}

export interface TooltipProps {
  label: string | (() => string)
  shortcutKeys?: readonly string[]
  side?: TooltipSide
  align?: 'center' | 'end'
  delayMs?: number
  focusDelayMs?: number
  gap?: number
  disabled?: boolean
  /** Render the bubble as a body child in the browser's top layer, above clipping ancestors and open dialogs. */
  portal?: boolean
  maxWidth?: number
  openOnClick?: boolean
  onlyWhenClipped?: boolean
}

const Message = UiSchema.TaggedEnum({
  Visibility: { open: Schema.Boolean, pinned: Schema.Boolean },
  Suppression: { suppressed: Schema.Boolean },
})
const Args = Schema.Struct({ props: componentProps<TooltipProps>(), id: Schema.String, open: Schema.Boolean, pinned: Schema.Boolean })

const TrackTrigger = Mount.makeStream('Tooltip.Trigger', { args: Args }, (anchor, initial, changes) =>
  Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial
    let timer: number | undefined
    let hover = false
    let focus = false
    const el = anchor as HTMLElement
    const document = el.ownerDocument
    const window = document.defaultView
    if (window === null) throw new Error('Tooltip requires a window')
    const cancel = () => { window.clearTimeout(timer); timer = undefined }
    const announce = (open: boolean) => {
      el.parentElement?.dispatchEvent(new CustomEvent('dsh-tooltip-suppression', { bubbles: true, detail: { owner: initial.id, open } }))
    }
    const send = (open: boolean, pinned = false) => {
      if (open && (current.props.disabled || el.closest('[inert],[hidden]') !== null)) return
      if (open && current.props.onlyWhenClipped && ![el, ...el.querySelectorAll<HTMLElement>('*')].some(el => el.scrollWidth > el.clientWidth)) return
      announce(open)
      Queue.offerUnsafe(queue, Message.Visibility({ open, pinned }))
    }
    const dismiss = () => { cancel(); hover = false; focus = false; send(false) }
    const show = (delay: number) => {
      cancel()
      if (delay <= 0) send(true)
      else timer = window.setTimeout(() => { timer = undefined; send(true) }, delay)
    }
    const enter = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || (event.pointerType === 'mouse' && !window.matchMedia('(any-hover: hover)').matches)) return
      hover = true
      show(current.props.delayMs ?? 0)
    }
    const leave = () => { hover = false; cancel(); if (!focus && !current.pinned) send(false) }
    const focused = () => { if (!pointerModality()) { focus = true; show(current.props.focusDelayMs ?? 0) } }
    const blurred = () => { focus = false; cancel(); if (!hover && !current.pinned) send(false) }
    const click = () => {
      cancel(); focus = false
      if (current.props.openOnClick && !current.pinned) send(true, true)
      else send(false)
    }
    const down = (event: PointerEvent) => { if (event.pointerType === 'touch' && !current.pinned) dismiss() }
    const key = (event: KeyboardEvent) => { if (event.key === 'Tab' && current.open && current.props.openOnClick) dismiss() }
    const suppressed = new Set<string>()
    const suppression = (event: Event) => {
      if (!(event instanceof CustomEvent)) return
      const detail = event.detail as { owner: string; open: boolean }
      if (detail.open) suppressed.add(detail.owner)
      else suppressed.delete(detail.owner)
      Queue.offerUnsafe(queue, Message.Suppression({ suppressed: suppressed.size > 0 }))
    }
    el.addEventListener('pointerenter', enter)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('focusin', focused)
    el.addEventListener('focusout', blurred)
    el.addEventListener('click', click)
    el.addEventListener('pointerdown', down)
    el.addEventListener('dsh-tooltip-suppression', suppression)
    document.addEventListener('keydown', key, true)
    const outside = listenForOutsidePointer(
      el,
      () => { if (current.open && current.props.openOnClick) dismiss() },
      () => document.getElementById(initial.id),
    )
    const originalDescription = el.getAttribute('aria-describedby')
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      cancel(); announce(false); outside()
      el.removeEventListener('pointerenter', enter)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('focusin', focused)
      el.removeEventListener('focusout', blurred)
      el.removeEventListener('click', click)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('dsh-tooltip-suppression', suppression)
      document.removeEventListener('keydown', key, true)
      if (originalDescription === null) el.removeAttribute('aria-describedby')
      else el.setAttribute('aria-describedby', originalDescription)
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      const disabled = next.props.disabled && !current.props.disabled
      current = next
      if (disabled) dismiss()
      if (next.open && next.props.openOnClick) el.setAttribute('aria-describedby', [originalDescription, next.id].filter(Boolean).join(' '))
      else if (originalDescription === null) el.removeAttribute('aria-describedby')
      else el.setAttribute('aria-describedby', originalDescription)
      if (next.pinned && !next.props.openOnClick) dismiss()
    })).pipe(Effect.forkScoped)
    yield* Effect.never
  }))),
)

const TrackBubble = Mount.makeStream('Tooltip.Bubble', { args: Schema.Struct({ props: componentProps<TooltipProps>(), anchorId: Schema.String }) }, (anchor, initial, changes) => {
  const bubble = anchor as HTMLSpanElement
  const layout = Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    let current = initial
    const document = bubble.ownerDocument
    const window = document.defaultView
    if (window === null) throw new Error('Tooltip requires a window')
    const parent = bubble.parentNode
    const nextSibling = bubble.nextSibling
    // An open modal dialog is a top-layer popover, so a bubble appended to the
    // body would paint beneath it. As a manual popover the portal bubble joins
    // that layer itself; a browser without the popover API keeps the old order.
    const popover = initial.props.portal === true && typeof bubble.showPopover === 'function'
    if (initial.props.portal) {
      document.body.appendChild(bubble)
      if (popover) {
        bubble.setAttribute('popover', 'manual')
        if (!bubble.matches(':popover-open')) bubble.showPopover()
      }
    }
    let size: { width: number; height: number } | undefined
    const fit = () => {
      const anchor = document.querySelector<HTMLElement>(`[data-tooltip-anchor="${CSS.escape(current.anchorId)}"]`)
      if (anchor === null || size === undefined) return
      const { side = 'right', align = 'center', gap = 8 } = current.props
      const placement = placeTooltip({
        anchor: anchor.getBoundingClientRect(), ...size,
        viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, side, align, gap,
      })
      const offset = bubbleOffset(placement.side, align, placement)
      bubble.style.left = `${placement.left + offset.left}px`
      bubble.style.top = `${placement.top + offset.top}px`
      bubble.dataset.side = placement.side
      bubble.style.visibility = 'visible'
    }
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize[0]
      if (box !== undefined) size = { width: box.inlineSize, height: box.blockSize }
      fit()
    })
    observer.observe(bubble, { box: 'border-box' })
    window.addEventListener('resize', fit)
    window.addEventListener('scroll', fit, true)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      observer.disconnect(); window.removeEventListener('resize', fit); window.removeEventListener('scroll', fit, true)
      if (popover) {
        if (bubble.matches(':popover-open')) bubble.hidePopover()
        bubble.removeAttribute('popover')
      }
      if (initial.props.portal && parent?.isConnected) parent.insertBefore(bubble, nextSibling?.parentNode === parent ? nextSibling : null)
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => { current = next; fit() })).pipe(Effect.forkScoped)
    void queue
    yield* Effect.never
  })))
  return Stream.merge(layout, Dismissal.trackDismissal(bubble, { reasons: ['escape-key'] }).pipe(Stream.map(() => Message.Visibility({ open: false, pinned: false }))))
})

/** Decorate one actual anchor and render `popup(h.span)` only while `open`; disabling never replaces the anchor. */
export const Tooltip = Html.component({
  name: 'Tooltip',
  props: componentProps<TooltipProps>(),
  model: Schema.Struct({ open: Schema.Boolean, pinned: Schema.Boolean, suppressed: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ open: false, pinned: false, suppressed: false }),
  update: ($, message) => message._tag === 'Visibility'
    ? { ...$.model, open: message.open && !$.props.disabled, pinned: message.pinned && !$.props.disabled }
    : { ...$.model, suppressed: message.suppressed },
  parts: (p, model) => {
    const id = p.id('bubble')
    const open = model.open && !model.suppressed && !p.props.disabled
    const label = open ? resolvedLabel(p.props.label) : ''
    const keys = p.props.shortcutKeys ?? []
    return {
      open,
      trigger: p.part(b => b.attr('data-tooltip-anchor', id).onMount(TrackTrigger({ props: p.props, id, open: model.open, pinned: model.pinned }))),
      popup: p.part('span', b => b.attr('id', id).attr('role', 'tooltip').class(css.bubble)
        .attr('data-side', p.props.side ?? 'right').attr('data-align', p.props.align ?? 'center')
        .attr('data-portal', p.props.portal ? '' : undefined).attr('data-pinned', model.pinned ? '' : undefined)
        .attr('data-has-shortcut', keys.length > 0 ? '' : undefined)
        .attr('aria-label', [label, keys.join(' ')].filter(Boolean).join(' ') || undefined)
        .style({ visibility: 'hidden', ...(p.props.maxWidth === undefined ? {} : { maxWidth: `min(${p.props.maxWidth}px, calc(100vw - 24px))` }) })
        .onMount(TrackBubble({ props: p.props, anchorId: id }))
        .children(
          label === '' ? null : (Html.tags.span as Html.Element<never, never, Html.Events, HTMLElement, 'span'>).class(css.label).children(label),
          keys.length === 0 ? null : (Html.tags.span as Html.Element<never, never, Html.Events, HTMLElement, 'span'>).class(keysCss.keys, keysCss.tooltip, keys.includes('+') && keysCss.joined)
            .children(...keys.map(key => (Html.tags.kbd as Html.Element<never, never, Html.Events, HTMLElement, 'kbd'>).class(key === '+' ? keysCss.separator : keysCss.key).children(key))),
        )),
    }
  },
})
