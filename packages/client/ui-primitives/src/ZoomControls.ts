/** Floating controls shared by every zoomable document renderer. */
import { Mount, Subscription, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Queue, Schema, Stream } from 'effect'
import { Button } from './Button.tsx'
import { IconChevronDownOutlineRegular, IconPlusOutlineRegular } from './icons/index.ts'
import { Menu, MenuPopup, type MenuEntry } from './Menu.tsx'
import { Tooltip } from './Tooltip.tsx'
import { DOCUMENT_ZOOM, type DocumentZoomLabels } from './document-zoom.ts'
import { componentProps } from './props.ts'
import css from './ZoomControls.module.css'

function steppedZoom(zoom: number, direction: -1 | 1): number {
  const step = direction === -1 ? Math.ceil(zoom / DOCUMENT_ZOOM.step) - 1 : Math.floor(zoom / DOCUMENT_ZOOM.step) + 1
  return Math.min(DOCUMENT_ZOOM.maximum, Math.max(DOCUMENT_ZOOM.minimum, step * DOCUMENT_ZOOM.step))
}

/** Owner-callable zoom display for gesture updates that bypass a document rerender. */
export interface ZoomControlsHandle {
  /** @param zoom - current gesture scale multiplier. */
  showZoom: (zoom: number) => void
}

const handleBindings = new WeakMap<ZoomControlsHandle, (zoom: number) => void>()

/**
 * Create the capability an owner keeps to show transient zoom.
 * @returns A handle whose `showZoom` updates the controls while they are mounted.
 */
export function createZoomControlsHandle(): ZoomControlsHandle {
  const handle: ZoomControlsHandle = {
    showZoom: (zoom) => { handleBindings.get(handle)?.(zoom) },
  }
  return handle
}

/** Owner inputs of one zoom toolbar. */
export interface ZoomControlsProps {
  readonly zoom: number
  readonly fit?: { readonly label: string; readonly selected: boolean; readonly onSelect: () => void } | undefined
  readonly className?: string | undefined
  readonly labels: DocumentZoomLabels
  readonly visible: boolean
  readonly onZoom: (zoom: number) => void
  readonly onActiveChange: (active: boolean) => void
  /** Optional gesture-display capability from {@link createZoomControlsHandle}. */
  readonly handle?: ZoomControlsHandle | undefined
}


const Message = UiSchema.TaggedEnum({
  Show: { zoom: Schema.Number },
  Reset: { zoom: Schema.Number },
  Toggle: {},
  Close: {},
  Select: { id: Schema.String },
  Step: { direction: Schema.Literals([-1, 1]) },
  Hover: { hovered: Schema.Boolean },
  Focus: { focused: Schema.Boolean },
  Activity: { active: Schema.Boolean },
})

const BindHandle = Mount.makeStream('ZoomControls.Handle', {
  args: { handle: Schema.UndefinedOr(componentProps<ZoomControlsHandle>()) },
}, (node: HTMLElement, initial, changes) =>
  Stream.callback<typeof Message.Type>(queue => Effect.scoped(Effect.gen(function*() {
    const bind = (handle: ZoomControlsHandle | undefined): (() => void) => {
      if (handle === undefined) return () => {}
      const notify = (zoom: number): void => { Queue.offerUnsafe(queue, Message.Show({ zoom })) }
      handleBindings.set(handle, notify)
      return () => { if (handleBindings.get(handle) === notify) handleBindings.delete(handle) }
    }
    let release = bind(initial.handle)
    yield* Effect.addFinalizer(() => Effect.sync(() => { release() }))
    yield* Stream.runForEach(changes, next => Effect.sync(() => {
      release()
      release = bind(next.handle)
    })).pipe(Effect.forkScoped)
    void node
    yield* Effect.never
  }))))

/**
 * Present optional fitting, fixed presets, and incremental controls.
 * Committed `zoom` changes clear any gesture-displayed scale.
 */
export const ZoomControls = Html.component({
  name: 'ZoomControls',
  props: componentProps<ZoomControlsProps>(),
  model: Schema.Struct({
    committedZoom: Schema.Number,
    transient: Schema.optional(Schema.Number),
    open: Schema.Boolean,
    hovered: Schema.Boolean,
    focused: Schema.Boolean,
  }),
  message: Message,
}).make({
  init: $ => ({
    committedZoom: $.props.zoom,
    transient: undefined,
    open: false,
    hovered: false,
    focused: false,
  }),
  update: ($, message) => {
    const display = $.model.committedZoom === $.props.zoom
      ? $.model.transient ?? $.props.zoom
      : $.props.zoom
    switch (message._tag) {
      case 'Show': return $.evolve({ transient: message.zoom })
      case 'Reset': return $.set({ ...$.model, committedZoom: message.zoom, transient: undefined })
      case 'Toggle': return $.evolve({ open: !$.model.open })
      case 'Close': return $.evolve({ open: false })
      case 'Hover': return $.evolve({ hovered: message.hovered })
      case 'Focus': return $.evolve({ focused: message.focused })
      case 'Select':
        if (message.id === 'fit') $.props.fit?.onSelect()
        else $.props.onZoom(Number(message.id))
        return $.evolve({ open: false })
      case 'Step':
        $.props.onZoom(steppedZoom(display, message.direction))
        return $.model
      case 'Activity':
        $.props.onActiveChange(message.active)
        return $.model
    }
  },
  subscriptions: ($) => {
    const active = $.model.open || $.model.hovered || $.model.focused
    return [
      Subscription.make('committed', $.props.zoom, zoom => Stream.succeed(Message.Reset({ zoom }))),
      Subscription.make('active', active, value => Stream.succeed(Message.Activity({ active: value }))),
    ]
  },
  view: (h, model) => {
    const { zoom, fit, className, labels, visible } = h.props
    const displayZoom = model.committedZoom === zoom ? model.transient ?? zoom : zoom
    const items: readonly MenuEntry[] = [
      ...(fit === undefined ? [] : [{ id: 'fit', label: fit.label } as MenuEntry, { type: 'separator' as const, id: 'fit-scale' }]),
      ...DOCUMENT_ZOOM.presets.map(value => ({ id: String(value), label: labels.value(value * 100) })),
    ]
    const selectedId = ((): string | undefined => {
      if (fit?.selected === true) return 'fit'
      return DOCUMENT_ZOOM.presets.some(value => value === displayZoom) ? String(displayZoom) : undefined
    })()
    const tooltip = (key: string, label: string, control: Html.Element<typeof Message.Type, never, Html.EventsOf<'button'>, HTMLButtonElement, 'button'>) =>
      Tooltip(h, {
        key,
        props: { label, side: 'top' },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.span.class(css.controlAnchor).children(control)),
          tip.open ? tip.popup(h.span) : null,
        ),
      })
    return h.div.class(css.panel, visible && css.visible, className ?? false).attr('role', 'toolbar')
      .attr('aria-label', labels.controls)
      .attr('data-document-zoom-controls', '')
      .attr('data-document-zoom-visible', visible ? '' : undefined)
      .on('pointerenter', event => event.pointerType === 'touch' ? undefined : Message.Hover({ hovered: true }))
      .on('pointerleave', () => Message.Hover({ hovered: false }))
      .on('focusin', () => Message.Focus({ focused: true }))
      .on('focusout', event => event.within ? undefined : Message.Focus({ focused: false }))
      .onMount(BindHandle({ handle: h.props.handle }))
      .children(
        tooltip('zoom-out', labels.out,
          Button(h, { size: 'sm', className: css.zoomButton }).attr('aria-label', labels.out)
            .prop('disabled', displayZoom <= DOCUMENT_ZOOM.minimum)
            .on('mousedown', () => undefined, { preventDefault: 'always' })
            .on('click', Message.Step({ direction: -1 }))
            .children(
              h.svg.attr('width', '14').attr('height', '14').attr('viewBox', '0 0 16 16').attr('aria-hidden', 'true').children(
                h.path.attr('d', 'M2 8h12').attr('fill', 'none').attr('stroke', 'currentColor').attr('stroke-width', '1.5'),
              ),
            )),
        Menu(h, {
          key: 'zoom-menu',
          props: {
            open: model.open,
            side: 'top',
            align: 'start',
            portal: true,
            compact: true,
            listClassName: css.zoomMenu,
            items,
            selectedId,
          },
          onEmit: {
            Selected: ({ id }) => Message.Select({ id }),
            RequestedClose: () => Message.Close(),
            SearchChanged: () => undefined,
          },
          view: menu => h.span.style({ display: 'contents' }).children(
            menu.trigger(
              Button(h, { size: 'sm', className: css.percent }).attr('aria-label', labels.menu)
                .attr('aria-expanded', model.open ? 'true' : 'false')
                .on('mousedown', () => undefined, { preventDefault: 'always' })
                .on('click', Message.Toggle())
                .children(
                  h.span.children(labels.value(Math.round(displayZoom * 100))),
                  IconChevronDownOutlineRegular(h, { props: { size: 12 } }),
                ),
            ),
            MenuPopup(h, menu),
          ),
        }),
        tooltip('zoom-in', labels.into,
          Button(h, { size: 'sm', className: css.zoomButton }).attr('aria-label', labels.into)
            .prop('disabled', displayZoom >= DOCUMENT_ZOOM.maximum)
            .on('mousedown', () => undefined, { preventDefault: 'always' })
            .on('click', Message.Step({ direction: 1 }))
            .children(IconPlusOutlineRegular(h, { props: { size: 14 } }))),
      )
  },
})
