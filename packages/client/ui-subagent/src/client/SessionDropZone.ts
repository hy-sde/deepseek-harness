/** Drop target that opens a Session dragged from the Session list in the right Sidebar. */
import { Component, Mount } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconPanelLeftOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime, PropsRenderSlots, PropsRenderFactories } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionDragType } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { PaneId } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { NS } from './locales.ts'
import css from './SessionDropZone.module.css'

/** Drag data type the Session list sets to a dragged row's Session id. */
export const SESSION_DRAG_TYPE: SessionDragType = 'application/x-dsh-session'

/** Viewport rectangle, in px, where a dragged Session can land. */
export interface SessionDropTarget {
  /** Docked Sidebar pane the Session opens in; absent for the area a collapsed Sidebar would open in. */
  readonly paneId?: PaneId
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** A Session row in flight and where it can land. */
export interface SessionDrag {
  readonly sessionId: SessionId
  readonly targets: readonly SessionDropTarget[]
}

/** Session drag tracking and the open operation supplied by the plugin. */
export interface SessionDropZoneInjected {
  readonly sources: {
    /** Session dragged from the list that the on-screen Session's Sidebar can open; undefined otherwise. */
    readonly sessionDrag: HostObservable<SessionDrag | undefined>
  }
  /** Open the Session's Conversation in the on-screen Session's right Sidebar, in the named docked pane if any. */
  readonly openAside: (sessionId: SessionId, paneId?: PaneId) => void
}

/** Props of the `shell.overlay` drop target. */
export type SessionDropZoneProps =
  PropsRuntime<'shell.overlay'> & PropsRenderSlots<never> & PropsRenderFactories & PropsLocale<typeof NS> & InjectFace<SessionDropZoneInjected>

const DragRead = atomRead('ui-subagent/session-drag', (drag: SessionDrag | undefined) => drag)

/** One drop rectangle: native drag acceptance with its own hover indication. */
const AcceptDrop = Mount.make('SessionDropZone.accept', {
  args: { open: Schema.declare<() => void>((value): value is () => void => typeof value === 'function') },
}, (node, { open }) =>
  Effect.gen(function*() {
    const zone = node as HTMLElement
    const enter = (event: DragEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.dataTransfer !== null) event.dataTransfer.dropEffect = 'copy'
      zone.setAttribute('data-active', '')
    }
    const over = enter
    const leave = (event: DragEvent): void => {
      if (event.relatedTarget instanceof Node && zone.contains(event.relatedTarget)) return
      zone.removeAttribute('data-active')
    }
    const drop = (event: DragEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      zone.removeAttribute('data-active')
      open()
    }
    zone.addEventListener('dragenter', enter)
    zone.addEventListener('dragover', over)
    zone.addEventListener('dragleave', leave)
    zone.addEventListener('drop', drop)
    yield* Effect.addFinalizer(() => Effect.sync(() => {
      zone.removeEventListener('dragenter', enter)
      zone.removeEventListener('dragover', over)
      zone.removeEventListener('dragleave', leave)
      zone.removeEventListener('drop', drop)
    }))
    return Component.noop
  }))

/** One measured landing area. */
const DropTarget = Html.component({
  name: 'SessionDropTarget',
  props: componentProps<{
    readonly target: SessionDropTarget
    readonly quiet: boolean
    readonly label: string
    readonly open: () => void
  }>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { target, quiet, label, open } = h.props
    return h.div
      .class(css.zone)
      .style({
        left: `${String(target.left)}px`,
        top: `${String(target.top)}px`,
        width: `${String(target.width)}px`,
        height: `${String(target.height)}px`,
      })
      .attr('data-session-drop-zone', target.paneId ?? '')
      .attr('data-quiet', quiet ? '' : undefined)
      .popover('manual', true)
      .onMount(AcceptDrop({ open }))
      .children(
        h.div.class(css.card).children(
          IconPanelLeftOutlineRegular(h, { props: { className: css.icon } }),
          h.span.class(css.label).children(label),
        ),
      )
  },
})

/**
 * Show a drop target over each place in the right Sidebar a dragged Session row can open in.
 * @returns the drop targets, or nothing outside a Session drag.
 */
export const SessionDropZone = Html.component({
  name: 'SessionDropZone',
  props: componentProps<SessionDropZoneProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { drag: { owner: DragRead, select: (_model, props) => props.sources.sessionDrag } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const drag = h.reads.drag
    if (drag === undefined) return h.el('span').attr('style', 'display: contents')
    const { sessionId, targets } = drag
    return h.el('span').attr('style', 'display: contents').children(
      targets.map(target => DropTarget(h, {
        key: `${String(sessionId)}:${target.paneId ?? ''}`,
        props: {
          target,
          quiet: targets.length > 1,
          label: h.props.t('open.sidebar'),
          open: () => { h.props.openAside(sessionId, target.paneId) },
        },
      })),
    )
  },
})
