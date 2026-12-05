import { Mount, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Dismissal } from '@effect/ui-kit'
import { Effect, Queue, Schema, Stream } from 'effect'
import { componentProps } from './props.ts'
import { writeClipboard } from './clipboard.ts'
import { createPointerGrace } from './pointer-grace.ts'
import { overlayTopMargin } from './overlay-top-margin.ts'
import { HoverCardGroup, type HoverCardGroupState } from './HoverCardGroup.tsx'
import css from './HoverCard.module.css'

export type HoverCardProps = {
  inline?: boolean
  fitContent?: boolean
  openDelayMs?: number
  disabled?: boolean
  grouped?: boolean
  variant?: 'compact' | 'preview'
  widthAnchor?: () => HTMLElement | null
} & ({ copyText: string; copyLabel: string; copiedLabel: string } | {
  copyText?: undefined; copyLabel?: string; copiedLabel?: string
})

const Message = UiSchema.TaggedEnum({
  Phase: { phase: Schema.Literals(['closed', 'open', 'closing']) },
  Copied: { copied: Schema.Boolean },
})
const Args = Schema.Struct({
  props: componentProps<HoverCardProps>(),
  id: Schema.String,
  phase: Schema.Literals(['closed', 'open', 'closing']),
  group: Schema.UndefinedOr(componentProps<HoverCardGroupState>()),
})
const TrackAnchor = Mount.makeStream('HoverCard.Anchor', { args: Args }, (anchor: HTMLElement, initial, changes) => Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
  let current = initial
  let timer: number | undefined
  let fade: number | undefined
  const window = anchor.ownerDocument.defaultView!
  const cancelDwell = () => { window.clearTimeout(timer); timer = undefined }
  const phase = (value: 'closed' | 'open' | 'closing') => {
    if (value === 'open' && (current.props.disabled || !anchor.isConnected || anchor.closest('[inert],[hidden]') !== null)) return
    Queue.offerUnsafe(queue, Message.Phase({ phase: value }))
  }
  const immediate = () => { cancelDwell(); grace.cancel(); window.clearTimeout(fade); phase('closed') }
  const close = () => {
    cancelDwell(); grace.cancel()
    Queue.offerUnsafe(queue, Message.Copied({ copied: false }))
    if (current.props.variant === 'preview' && current.phase !== 'closed') {
      phase('closing')
      window.clearTimeout(fade)
      fade = window.setTimeout(() => { fade = undefined; phase('closed') }, 100)
    } else phase('closed')
  }
  const grace = createPointerGrace(close)
  const enter = (event?: PointerEvent) => {
    if (current.props.disabled || event?.pointerType === 'touch'
      || (event?.pointerType === 'mouse' && !window.matchMedia('(any-hover: hover)').matches)) return
    grace.cancel(); window.clearTimeout(fade)
    if (current.phase !== 'closed') { phase('open'); return }
    cancelDwell()
    if (current.group?.isWarm()) phase('open')
    else timer = window.setTimeout(() => { timer = undefined; phase('open') }, current.props.openDelayMs ?? 500)
  }
  const leave = () => { cancelDwell(); if (current.phase !== 'closed') grace.arm() }
  const focus = (event: FocusEvent) => {
    if (current.props.inline && event.target instanceof Element && event.target.matches(':focus-visible')) {
      grace.cancel(); window.clearTimeout(fade); phase('open')
    }
  }
  const blur = (event: FocusEvent) => {
    const target = event.relatedTarget
    if (current.props.inline && !(target instanceof Node && (anchor.contains(target) || anchor.ownerDocument.getElementById(current.id)?.contains(target)))) close()
  }
  const action = (event: Event) => {
    const kind = (event as CustomEvent<string>).detail
    if (kind === 'enter') enter()
    else if (kind === 'leave') leave()
    else if (kind === 'immediate') immediate()
    else close()
  }
  const down = () => close()
  anchor.addEventListener('pointerenter', enter)
  anchor.addEventListener('pointerleave', leave)
  anchor.addEventListener('focusin', focus)
  anchor.addEventListener('focusout', blur)
  anchor.addEventListener('pointerdown', down, true)
  anchor.addEventListener('click', down, true)
  anchor.addEventListener('dsh-hover-card', action)
  const visibility = new MutationObserver(() => {
    if (!anchor.isConnected || anchor.closest('[inert],[hidden]') !== null) immediate()
  })
  for (let node: HTMLElement | null = anchor; node !== null; node = node.parentElement) {
    visibility.observe(node, { attributes: true, attributeFilter: ['inert', 'hidden'], childList: true })
  }
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    cancelDwell(); grace.cancel(); window.clearTimeout(fade); visibility.disconnect()
    current.group?.release(current.id)
    anchor.style.removeProperty('anchor-name')
    anchor.removeEventListener('pointerenter', enter)
    anchor.removeEventListener('pointerleave', leave)
    anchor.removeEventListener('focusin', focus)
    anchor.removeEventListener('focusout', blur)
    anchor.removeEventListener('pointerdown', down, true)
    anchor.removeEventListener('click', down, true)
    anchor.removeEventListener('dsh-hover-card', action)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    const disabled = next.props.disabled && !current.props.disabled
    current = next
    if (next.phase !== 'closed' && !next.props.inline && next.props.variant !== 'preview') anchor.style.setProperty('anchor-name', `--${next.id}`)
    else anchor.style.removeProperty('anchor-name')
    if (disabled) close()
  })).pipe(Effect.forkScoped)
})))

const TrackCard = Mount.makeStream('HoverCard.Popup', { args: Args }, (card: HTMLDivElement, initial, changes) => {
  const tracking = Stream.callback<typeof Message.Type>(queue => Effect.gen(function*() {
    let current = initial
    let live = true
    let copying = false
    let copied = false
    let epoch = 0
    let timer: number | undefined
    const document = card.ownerDocument
    const window = document.defaultView!
    const anchor = document.querySelector<HTMLElement>(`[data-hover-card-anchor="${CSS.escape(initial.id)}"]`)!
    const parent = card.parentNode
    const sibling = card.nextSibling
    const portal = document.createElement('span')
    portal.className = css.portal!
    document.body.appendChild(portal)
    portal.appendChild(card)
    const bridge = document.createElement('span')
    bridge.className = css.bridge!
    bridge.dataset.hovercardBridge = ''
    bridge.setAttribute('aria-hidden', 'true')
    if (initial.props.inline) portal.insertBefore(bridge, card)
    const dispatch = (action: string) => { anchor.dispatchEvent(new CustomEvent('dsh-hover-card', { detail: action })) }
    const place = () => {
      if (!anchor.isConnected || anchor.closest('[inert],[hidden]') !== null) { dispatch('immediate'); return }
      const { inline, fitContent, variant } = current.props
      if (!inline && variant !== 'preview') { card.style.setProperty('position-anchor', `--${initial.id}`); return }
      const r = anchor.getBoundingClientRect()
      const h = card.offsetHeight
      const topMargin = overlayTopMargin(8, r, 8)
      const belowTop = Math.max(topMargin, r.bottom + 8)
      const above = Math.max(0, r.top - 8 - topMargin)
      const below = Math.max(0, window.innerHeight - belowTop - 8)
      if (variant === 'preview') {
        const bounds = current.props.widthAnchor?.()?.getBoundingClientRect() ?? r
        const width = Math.max(0, Math.min(bounds.width - 48, window.innerWidth - 16))
        const onTop = above >= Math.min(420, below)
        const maxHeight = Math.min(420, onTop ? above : below)
        card.style.left = `${Math.max(8, Math.min(bounds.left + 24, window.innerWidth - width - 8))}px`
        card.style.top = `${onTop ? Math.max(topMargin, r.top - Math.min(h, maxHeight) - 8) : belowTop}px`
        card.style.width = `${width}px`
        card.style.maxHeight = `${maxHeight}px`
        return
      }
      const height = Math.max(h, card.scrollHeight)
      const maxWidth = Math.max(0, Math.min(300, window.innerWidth - 16))
      const width = fitContent ? Math.min(card.offsetWidth, maxWidth) : maxWidth
      const onTop = height > below && above > below
      const maxHeight = onTop ? above : below
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
      const top = onTop ? r.top - 8 - Math.min(height, maxHeight) : belowTop
      card.style.left = `${left}px`; card.style.top = `${top}px`
      if (!fitContent) card.style.width = `${width}px`
      card.style.maxWidth = `${maxWidth}px`; card.style.maxHeight = `${maxHeight}px`
      const bridgeTop = onTop ? top + Math.min(height, maxHeight) : r.bottom
      const bridgeLeft = Math.min(r.left, left)
      Object.assign(bridge.style, { left: `${bridgeLeft}px`, top: `${bridgeTop}px`, width: `${Math.max(r.right, left + width) - bridgeLeft}px`, height: `${Math.max(0, (onTop ? r.top : top) - bridgeTop)}px` })
    }
    const enter = (event: PointerEvent) => { if (event.pointerType !== 'touch') { current.group?.enter(true); dispatch('enter') } }
    const leave = (event: PointerEvent) => {
      if (event.relatedTarget instanceof Node && portal.contains(event.relatedTarget)) return
      if (!(event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) current.group?.leave()
      dispatch('leave')
    }
    const copy = async () => {
      const text = current.props.copyText
      if (text === undefined || copied || copying || current.phase !== 'open') return
      const selection = window.getSelection()
      if (selection !== null && !selection.isCollapsed) {
        for (let i = 0; i < selection.rangeCount; i += 1) if (selection.getRangeAt(i).intersectsNode(card)) return
      }
      copying = true
      const at = epoch
      const accepted = await writeClipboard(text)
      copying = false
      if (!accepted || !live || epoch !== at) return
      const height = card.offsetHeight
      if (height > 0) card.style.minHeight = `${height}px`
      copied = true
      Queue.offerUnsafe(queue, Message.Copied({ copied: true }))
      timer = window.setTimeout(() => {
        copied = false; card.style.minHeight = ''
        Queue.offerUnsafe(queue, Message.Copied({ copied: false }))
      }, 1000)
    }
    const click = () => { void copy() }
    const key = (event: KeyboardEvent) => {
      if (current.props.copyText !== undefined && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); void copy() }
    }
    portal.addEventListener('pointerover', enter)
    portal.addEventListener('pointerout', leave)
    card.addEventListener('click', click)
    card.addEventListener('keydown', key)
    current.group?.shown(initial.id, () => { card.style.visibility = 'hidden'; card.inert = true; dispatch('immediate') }, portal)
    place()
    const compact = !initial.props.inline && initial.props.variant !== 'preview'
    const observer = compact ? undefined : new ResizeObserver(place)
    observer?.observe(card); observer?.observe(anchor)
    const widthAnchor = initial.props.widthAnchor?.()
    if (widthAnchor != null) observer?.observe(widthAnchor)
    if (!compact) { window.addEventListener('scroll', place, true); window.addEventListener('resize', place) }
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      live = false; epoch += 1; window.clearTimeout(timer)
      observer?.disconnect(); current.group?.release(initial.id)
      window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place)
      portal.removeEventListener('pointerover', enter); portal.removeEventListener('pointerout', leave)
      card.removeEventListener('click', click); card.removeEventListener('keydown', key)
      if (parent?.isConnected) parent.insertBefore(card, sibling?.parentNode === parent ? sibling : null)
      portal.remove()
    }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      if (next.phase !== current.phase && next.phase !== 'open') {
        epoch += 1; copied = false; window.clearTimeout(timer); card.style.minHeight = ''
      }
      current = next
      place()
    })).pipe(Effect.forkScoped)
  }))
  return Stream.merge(tracking, Dismissal.trackDismissal(card, { reasons: ['escape-key'] }).pipe(Stream.map(() => {
    const anchor = card.ownerDocument.querySelector<HTMLElement>(`[data-hover-card-anchor="${CSS.escape(initial.id)}"]`)
    anchor?.dispatchEvent(new CustomEvent('dsh-hover-card', { detail: 'close' }))
    return Message.Copied({ copied: false })
  })))
})

/** Decorate the actual anchor with `trigger`; render `popup(h.div).children(content)` while `open`. */
export const HoverCard = Html.component({
  name: 'HoverCard',
  props: componentProps<HoverCardProps>(),
  model: Schema.Struct({ phase: Schema.Literals(['closed', 'open', 'closing']), copied: Schema.Boolean }),
  message: Message,
  reads: { group: { owner: HoverCardGroup, optional: true } },
}).make({
  init: () => ({ phase: 'closed' as const, copied: false }),
  update: ($, message) => message._tag === 'Phase'
    ? { phase: message.phase, copied: message.phase === 'open' ? $.model.copied : false }
    : { ...$.model, copied: message.copied },
  parts: (p, model) => {
    const id = p.id('card')
    const args = { id, props: p.props, phase: model.phase, group: p.props.grouped ? p.reads.group : undefined }
    const compact = !p.props.inline && p.props.variant !== 'preview'
    return {
      open: model.phase !== 'closed',
      trigger: p.part(b => b.attr('data-hover-card-anchor', id).onMount(TrackAnchor(args))),
      popup: p.part('div', b => b.attr('id', id)
        .class(css.card, compact && css.compact, p.props.variant === 'preview' && css.preview,
          p.props.inline && css.media, p.props.inline && p.props.fitContent && css.fitContent,
          p.props.copyText !== undefined && css.copyable, model.copied && css.feedback)
        .attr('data-closing', model.phase === 'closing' ? '' : undefined)
        .attr('data-copied', model.copied ? '' : undefined)
        .attr('role', p.props.copyText === undefined ? undefined : 'button')
        .attr('aria-label', p.props.copyText === undefined ? undefined : `${p.props.copyLabel}: ${p.props.copyText}`)
        .attr('tabindex', p.props.copyText === undefined ? undefined : '0')
        .attr('inert', model.phase === 'closing' ? '' : undefined)
        .style({ '--dsh-hover-preview-fade': '100ms' })
        .onMount(TrackCard(args))
        .children(model.copied ? Html.tags.span!.class(css.copied).attr('aria-hidden', 'true').children(p.props.copiedLabel) : null,
          p.props.copyText === undefined ? null : Html.tags.span!.class(css.status).attr('role', 'status').children(model.copied ? p.props.copiedLabel : ''))),
    }
  },
})
