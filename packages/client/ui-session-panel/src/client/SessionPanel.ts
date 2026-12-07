/** Floating Session panel in the Chat View's aside: section titles and bodies. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { IconDragHandleOutlineRegular, componentProps, isBehindModal, observeComposition } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { panelElementId, toggleElementId } from './element-ids.ts'
import { ENVIRONMENT_SECTION_ID } from './sections.ts'
import type { SessionPanelPresentation, SessionPanelProps, SessionPanelSectionEntry, SessionPanelSectionOwnerProps } from './slots.ts'
import { presentationOf } from './visibility.ts'
import css from './SessionPanel.module.css'

const visibilityRead = atomRead('SessionPanel.visibility', (value: import('./slots.ts').SessionPanelVisibility) => value)
const sectionsRead = atomRead('SessionPanel.sections', (value: readonly SessionPanelSectionEntry[]) => value)
const probesRead = atomRead('SessionPanel.probes', (value: import('./slots.ts').SessionPanelProbes) => value)

interface PanelMotion {
  readonly presentation: SessionPanelPresentation | 'hidden'
  readonly fits: boolean
  readonly phase?: 'enter' | 'exit'
  readonly leaving?: SessionPanelPresentation
}

interface PanelModel {
  readonly dragged: string | undefined
  readonly target: { readonly id: string; readonly placement: 'before' | 'after' } | undefined
  readonly motion: PanelMotion
}

const PanelMessage = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal('DragStart'), id: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('DragOver'), id: Schema.String, placement: Schema.String, self: Schema.optional(Schema.Boolean) }),
  Schema.Struct({ _tag: Schema.Literal('DragLeave'), id: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('Drop'), id: Schema.String, placement: Schema.String }),
  Schema.Struct({ _tag: Schema.Literal('DragEnd') }),
  Schema.Struct({ _tag: Schema.Literal('Motion'), presentation: Schema.String, fits: Schema.Boolean }),
  Schema.Struct({ _tag: Schema.Literal('MotionEnd') }),
])

/** One stable probe ref per injected ref factory, session, and probe identity. */
const probeRefCache = new WeakMap<
  (sessionId: SessionId, probe: string) => (element: HTMLElement | null) => void,
  Map<string, (element: HTMLElement | null) => void>
>()
function stableProbeRef(
  create: (sessionId: SessionId, probe: string) => (element: HTMLElement | null) => void,
  sessionId: SessionId,
  probe: string,
): (element: HTMLElement | null) => void {
  const byProbe = probeRefCache.get(create) ?? new Map<string, (element: HTMLElement | null) => void>()
  if (!probeRefCache.has(create)) probeRefCache.set(create, byProbe)
  const key = `${sessionId}:${probe}`
  const cached = byProbe.get(key) ?? create(sessionId, probe)
  byProbe.set(key, cached)
  return cached
}

/** Register the mounted dock probe with its ref factory. */
const BindProbe = Mount.make('SessionPanelProbe', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    const bind = raw.config as (element: HTMLElement | null) => void
    bind(node)
    yield* Effect.addFinalizer(() => Effect.sync(() => { bind(null) }))
    yield* Effect.never.pipe(Effect.as(Component.noop))
    return Component.noop
  })))

/** Overlay dismissal on Escape and outside pointerdown. */
const OverlayDismissal = Mount.make('SessionPanelDismiss', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    const current = raw.config as { readonly open: boolean; readonly toggleId: string; readonly close: () => void }
    const document = node.ownerDocument
    const composition = observeComposition(document)
    const inside = (target: EventTarget | null): boolean => target instanceof Element && (
      node.contains(target) || document.getElementById(current.toggleId)?.contains(target) === true || target.closest('[role="menu"]') !== null)
    const pointer = (event: PointerEvent): void => { if (current.open && !inside(event.target)) current.close() }
    const key = (event: KeyboardEvent): void => {
      if (!current.open || event.key !== 'Escape' || composition.guards(event) || event.defaultPrevented || isBehindModal(node)) return
      event.preventDefault()
      const focused = node.contains(document.activeElement)
      current.close()
      if (focused) document.getElementById(current.toggleId)?.focus()
    }
    document.addEventListener('pointerdown', pointer)
    document.addEventListener('keydown', key)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      document.removeEventListener('pointerdown', pointer)
      document.removeEventListener('keydown', key)
      composition.dispose()
    }))
    yield* Effect.never.pipe(Effect.as(Component.noop))
    return Component.noop
  })))

/** Section drag target and source behaviour. */
const SectionDrag = Mount.makeStream('SessionPanelSectionDrag', { args: { config: Schema.Unknown } },
  (node: HTMLElement,
    raw: { readonly config: unknown }) => Stream.callback<typeof PanelMessage.Type>(queue => Effect.scoped(Effect.gen(function*() {
    const { id, movable } = raw.config as { readonly id: string; readonly movable: boolean }
    const head = node.querySelector<HTMLElement>('[data-session-panel-head]')
    let dragged = false
    if (head !== null && movable && id !== ENVIRONMENT_SECTION_ID) {
      head.draggable = true
      head.addEventListener('dragstart', (event) => {
        const transfer = (event).dataTransfer
        transfer?.setData('application/x-dsh-session-panel-section', id)
        if (transfer !== null) transfer.effectAllowed = 'move'
        dragged = true
        Queue.offerUnsafe(queue, { _tag: 'DragStart' as const, id })
      })
      head.addEventListener('dragend', () => {
        dragged = false
        Queue.offerUnsafe(queue, { _tag: 'DragEnd' as const })
      })
    }
    const over = (event: DragEvent): void => {
      if (!dragged) return
      event.preventDefault()
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'move'
      const rect = node.getBoundingClientRect()
      const placement = id === ENVIRONMENT_SECTION_ID || event.clientY >= rect.top + rect.height / 2 ? 'after' as const : 'before' as const
      Queue.offerUnsafe(queue, { _tag: 'DragOver' as const, id, placement })
    }
    const leave = (event: DragEvent): void => {
      const rect = node.getBoundingClientRect()
      const inside = event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom
      if (!inside) Queue.offerUnsafe(queue, { _tag: 'DragLeave' as const, id })
    }
    const drop = (event: DragEvent): void => {
      if (!dragged) return
      event.preventDefault()
      const rect = node.getBoundingClientRect()
      const placement = id === ENVIRONMENT_SECTION_ID || event.clientY >= rect.top + rect.height / 2 ? 'after' as const : 'before' as const
      Queue.offerUnsafe(queue, { _tag: 'Drop' as const, id, placement })
    }
    node.addEventListener('dragover', over)
    node.addEventListener('dragleave', leave)
    node.addEventListener('drop', drop)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      node.removeEventListener('dragover', over)
      node.removeEventListener('dragleave', leave)
      node.removeEventListener('drop', drop)
    }))
    yield* Effect.never.pipe(Effect.as(Component.noop))
    return Component.noop
  }))))

/** Keep focus inside the panel and return it to the toggle when it hides. */
const FocusReturn = Mount.make('SessionPanelFocusReturn', { args: { config: Schema.Unknown } },
  (node: HTMLElement, raw: { readonly config: unknown }) => Effect.scoped(Effect.gen(function*() {
    const current = raw.config as { readonly hidden: boolean; readonly toggleId: string }
    let inside = false
    const onFocus = (): void => { inside = true }
    const onBlur = (event: FocusEvent): void => {
      if (event.relatedTarget instanceof Element && !node.contains(event.relatedTarget)) inside = false
    }
    node.addEventListener('focusin', onFocus)
    node.addEventListener('focusout', onBlur)
    if (current.hidden && inside) {
      inside = false
      node.ownerDocument.getElementById(current.toggleId)?.focus({ preventScroll: true })
    }
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      node.removeEventListener('focusin', onFocus)
      node.removeEventListener('focusout', onBlur)
    }))
    yield* Effect.never.pipe(Effect.as(Component.noop))
    return Component.noop
  })))

/** Report the current presentation so the panel can decide entrance/exit motion. */
const MotionSync = Mount.makeStream('SessionPanelMotionSync', { args: { config: Schema.Unknown } },
  (_node: HTMLElement, raw: { readonly config: unknown }) => Stream.fromEffect(Effect.sync(() => {
    const { presentation, fits } = raw.config as { readonly presentation: string; readonly fits: boolean }
    return { _tag: 'Motion' as const, presentation, fits }
  })))

/** The Session panel. */
export const SessionPanel = Html.component({
  name: 'SessionPanel',
  props: componentProps<SessionPanelProps>(),
  model: componentProps<PanelModel>(),
  message: PanelMessage,
  reads: {
    visibility: { owner: visibilityRead, select: (_model, props) => props.sources.visibility },
    sections: { owner: sectionsRead, select: (_model, props) => props.sources.sections },
    probes: { owner: probesRead, select: (_model, props) => props.sources.probes },
  },
}).make({
  init: (): PanelModel => ({ dragged: undefined, target: undefined, motion: { presentation: 'hidden', fits: false } }),
  update: ($, message) => {
    switch (message._tag) {
      case 'DragStart': return { ...$.model, dragged: message.id, target: undefined }
      case 'DragOver': return message.self ? { ...$.model, target: undefined } : { ...$.model, target: { id: message.id, placement: message.placement as 'before' | 'after' } }
      case 'DragLeave': return $.model.target?.id === message.id ? { ...$.model, target: undefined } : $.model
      case 'Drop': {
        if ($.model.dragged !== undefined) $.props.moveSection($.model.dragged, message.id, message.placement as 'before' | 'after')
        return { ...$.model, dragged: undefined, target: undefined }
      }
      case 'DragEnd': return { ...$.model, dragged: undefined, target: undefined }
      case 'Motion': {
        const presentation = message.presentation as SessionPanelPresentation | 'hidden'
        const previous = $.model.motion
        if ((previous.presentation === 'hidden') === (presentation === 'hidden')) {
          return { ...$.model, motion: { ...previous, presentation, fits: message.fits } }
        }
        if (previous.fits !== message.fits || matchMedia('(prefers-reduced-motion: reduce)').matches) {
          return { ...$.model, motion: { presentation, fits: message.fits } }
        }
        return previous.presentation === 'hidden'
          ? { ...$.model, motion: { presentation, fits: message.fits, phase: 'enter' } }
          : { ...$.model, motion: { presentation, fits: message.fits, phase: 'exit', leaving: previous.presentation } }
      }
      case 'MotionEnd': return { ...$.model, motion: { presentation: $.model.motion.presentation, fits: $.model.motion.fits } }
    }
  },
  view: (h, model) => {
    const probe = h.id('probe')
    const fits = h.reads.probes.get(probe) === true
    const presentation = presentationOf(fits, h.reads.visibility, h.props.sessionId)
    const docks = h.reads.visibility.pinned
    const motion = model.motion
    const rendered = presentation === 'hidden' && motion.leaving !== undefined ? motion.leaving : presentation
    const probeRef = stableProbeRef(h.props.createProbeRef, h.props.sessionId, probe)
    const probeSpan = h.span.class(css.dockProbe).attr('data-session-panel-probe', '')
      .attr('data-session-panel-reserve', docks ? '' : undefined)
      .attr('data-session-panel-moving', motion.phase === undefined ? undefined : '')
      .onMount(BindProbe({ config: probeRef }))
    const motionSpan = h.span.attr('hidden', '').onMount(MotionSync({ config: { presentation, fits } }))
    if (rendered === 'hidden') return h.span.style({ display: 'contents' }).children(motionSpan, probeSpan)
    const owner: SessionPanelSectionOwnerProps = { presentation: rendered,
      dismissOverlay: () => { h.props.closeOverlay(h.props.sessionId) } }
    const movable = h.reads.sections.filter(section => section.id !== ENVIRONMENT_SECTION_ID).length
    return h.span.style({ display: 'contents' }).children(
      motionSpan,
      probeSpan,
      h.aside
        .attr('id', panelElementId(h.props.sessionId))
        .class(css.panel)
        .attr('aria-label', h.props.t('panel.name'))
        .attr('data-session-panel', rendered)
        .attr('data-session-panel-motion', motion.phase)
        .onMount(FocusReturn({ config: { hidden: presentation === 'hidden', toggleId: toggleElementId(h.props.sessionId) } }))
        .children(h.span.style({ display: 'contents' })
          .onMount(OverlayDismissal({ config: { open: presentation === 'overlay', toggleId: toggleElementId(h.props.sessionId), close: owner.dismissOverlay } }))
          .children(...h.reads.sections.map((section) => {
            const titleId = `${panelElementId(h.props.sessionId)}-${section.id}`
            return h.section
              .key(section.id)
              .class(css.section)
              .attr('aria-labelledby', titleId)
              .attr('data-session-panel-section', section.id)
              .attr('data-dragging', model.dragged === section.id ? '' : undefined)
              .attr('data-drop-target', model.target?.id === section.id ? model.target.placement : undefined)
              .onMount(SectionDrag({ config: { id: section.id, movable: movable >= 2 } }))
              .children(
                h.div.class(css.head).attr('data-session-panel-head', '').children(
                  h.h2.attr('id', titleId).class(css.title).children(section.label),
                  h.div.class(css.actions).children(h.props.renderSlot(h, 'conversation.session.panel.section.actions', {}, { entryKey: section.id })),
                  section.id === ENVIRONMENT_SECTION_ID
                    ? null
                    : h.span.class(css.grip).attr('aria-hidden', 'true').attr('data-session-panel-grip', '')
                      .children(IconDragHandleOutlineRegular(h, { props: { size: 14 } })),
                ),
                h.div.class(css.body).children(h.props.renderSlot(h, 'conversation.session.panel.section', owner, { only: section.id })),
              )
          })),
        ),
    )
  },
})
