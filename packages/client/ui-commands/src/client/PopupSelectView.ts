/**
 * Official popupSelect shell: renders one session's PopupSelectController
 * store into the conversation.input.overlay anchor.
 */
import { Mount, type View } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema, Stream } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconCheckOutlineRegular, isMobileDevice, MenuGroup, menuSurface, observeStickyMenuGroups,
  RiskConfirmation,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import { filterOptions } from './popup.ts'
import type { SelectOption } from './contract.ts'
import { groupOptions } from './option-groups.ts'
import type { PopupSelectController, PopupState } from './popup.ts'
import css from './PopupSelectView.module.css'

/** Design cap on the card height (same MenuDropdown family as the slash menu). */
const MAX_HEIGHT = 320

/** Injected business face of the popupSelect overlay entry. */
export interface PopupSelectInjected {
  /** The session's shell controller (state store + verbs; the view never touches the open-context type). */
  popup: PopupSelectController
  sources: { popupState: HostObservable<PopupState> }
}

/** Full shell props: injected face + the locale seat. */
export type PopupSelectViewProps = ComposedProps<
  'conversation.input.overlay', string, never, undefined, PopupSelectInjected, never, 'command'
>

const StateRead = atomRead('PopupSelect.state', (state: PopupState) => state)

interface ShellArgs {
  readonly popup: PopupSelectController
  readonly signal: unknown
}

/** Imperative shell behaviors: key handling, focus, outside dismissal, sticky groups and row scrolling. */
const Shell = Mount.make('PopupSelect.shell', {
  args: { popup: componentProps<PopupSelectController>(), signal: Schema.Unknown },
}, (element: HTMLElement, initial: ShellArgs, changes: Stream.Stream<ShellArgs>) => Effect.gen(function*() {
  const popup = initial.popup
  let sticky: (() => void) | undefined
  let outside: ((event: PointerEvent) => void) | undefined
  let focusedOpen = false
  const stateOf = () => popup.state.getSnapshot()
  // The card is bottom-anchored above the composer, so its top edge is what
  // can collide with the viewport: clamp the design cap to the space above it.
  const fit = (): void => {
    const card = element.closest<HTMLElement>('[data-menu-material]')
    if (card === null) return
    const bottom = card.getBoundingClientRect().bottom
    card.style.maxHeight = `${Math.min(MAX_HEIGHT, Math.max(0, bottom - 12))}px`
  }

  const syncSticky = (): void => {
    sticky?.()
    sticky = observeStickyMenuGroups(element)
  }
  const keydown = (event: KeyboardEvent): void => {
    const state = stateOf()
    if (!state.open) return
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); popup.move(1); return
      case 'ArrowUp': event.preventDefault(); popup.move(-1); return
      case 'Enter': event.preventDefault(); void popup.select(state.active); return
      case 'Tab':
        if (!event.shiftKey && (state.status !== 'ready' || filterOptions(state.options, state.search).length === 0)) return
        event.preventDefault()
        if (event.shiftKey) popup.dismiss({ focusComposer: true })
        else void popup.select(state.active)
        return
      case 'Escape': event.preventDefault(); popup.dismiss({ focusComposer: true }); return
      default:
    }
  }
  const attachOutside = (): void => {
    if (outside !== undefined) return
    outside = (event: PointerEvent): void => {
      const card = element.closest<HTMLElement>('[data-popup-card]')
      if (card !== null && event.target instanceof Node && card.contains(event.target)) return
      popup.dismiss()
    }
    element.ownerDocument.addEventListener('pointerdown', outside, true)
  }
  const detachOutside = (): void => {
    if (outside === undefined) return
    element.ownerDocument.removeEventListener('pointerdown', outside, true)
    outside = undefined
  }
  const apply = (signal: unknown): void => {
    void signal
    const state = stateOf()
    if (!state.open) { detachOutside(); focusedOpen = false; return }
    if (state.confirming === null) attachOutside()
    else detachOutside()
    if (!focusedOpen && state.confirming === null && !isMobileDevice()) {
      element.querySelector<HTMLInputElement>('input')?.focus()
      focusedOpen = true
    }
    const active = state.open ? state.active : null
    if (active !== null) element.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }
  const window = element.ownerDocument.defaultView
  syncSticky()
  fit()
  apply(initial.signal)
  window?.addEventListener('resize', fit)
  window?.addEventListener('scroll', fit, true)
  element.addEventListener('keydown', keydown)
  yield* Effect.addFinalizer(() => Effect.sync(() => {
    element.removeEventListener('keydown', keydown)
    detachOutside()
    sticky?.()
    window?.removeEventListener('resize', fit)
    window?.removeEventListener('scroll', fit, true)
  }))
  yield* Stream.runForEach(changes, next => Effect.sync(() => {
    syncSticky()
    fit()
    apply(next.signal)
  }))
  return { name: 'noop' } as never
}))

/** Render the popupSelect shell overlay entry. */
export const PopupSelectView = Html.component({
  name: 'PopupSelectView',
  props: componentProps<PopupSelectViewProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { state: { owner: StateRead, select: (_model, props) => props.sources.popupState } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const state = h.reads.state
    if (!state.open) return h.span.attr('hidden', '')
    const confirmation = state.confirming?.confirmation
    if (confirmation !== undefined) {
      return RiskConfirmation(h, {
        open: true,
        title: confirmation.title,
        description: confirmation.description,
        acknowledgeLabel: confirmation.acknowledgeLabel,
        cancelLabel: confirmation.cancelLabel,
        closeLabel: h.props.t('close'),
        confirmLabel: confirmation.confirmLabel,
        acknowledged: state.acknowledged,
      }, {
        Acknowledged: (value) => { h.props.popup.acknowledge(value); return undefined },
        Cancel: () => { h.props.popup.cancelConfirmation(); return undefined },
        Confirm: () => { void h.props.popup.confirm(); return undefined },
      })
    }
    const rows = filterOptions(state.options, state.search)
    const groups = groupOptions(rows)
    const emptyLabel = (() => {
      if (state.searchLabels === null) return h.props.t('status.empty')
      if (state.options.length === 0) return state.searchLabels.empty
      return state.searchLabels.noResults
    })()
    const renderOption = (option: SelectOption, index: number) => h.div.key(option.id)
      .attr('role', 'option').attr('aria-selected', index === state.active ? 'true' : 'false')
      .attr('aria-label', option.badge === undefined ? undefined : `${option.label} ${option.badge}`)
      .class(css.row, index === state.active && css.rowActive)
      .on('click', () => { void h.props.popup.select(index); return undefined })
      .on('pointerenter', () => { h.props.popup.highlight(index); return undefined })
      .children(
        h.span.class(css.label).children(
          h.span.class(css.labelText).children(option.label),
          option.badge !== undefined ? h.sup.class(css.badge).children(option.badge) : null,
        ),
        option.detail !== undefined ? h.span.class(css.detail).children(option.detail) : null,
        option.active === true ? h.span.class(css.check).children(IconCheckOutlineRegular(h, { props: {} })) : null,
      )
    let optionIndex = 0
    const groupViews = groups.flatMap<View.Input<never>>(({ group, rows: groupRows }) => group === undefined
      ? groupRows.map(option => renderOption(option, optionIndex++))
      : [MenuGroup(h, {
        key: `group:${group.name}`,
        props: { label: group.label },
        slots: { rows: groupRows.map(option => renderOption(option, optionIndex++)) },
      })])
    const retryButton = state.status === 'failed'
      ? h.button.attr('type', 'button').class(css.retry)
        .on('click', () => { h.props.popup.retry(); return undefined }).children(h.props.t('retry'))
      : null
    const content = h.div.attr('data-popup-card', '')
      .onMount(Shell({ popup: h.props.popup, signal: state }))
      .children(
        h.input.class(css.search).attr('type', 'text')
          .attr('placeholder', state.searchLabels?.placeholder ?? h.props.t('search.placeholder'))
          .attr('aria-label', h.props.t('search.aria'))
          .value(state.search).prop('readOnly', state.submitting)
          .on('input', (payload) => { h.props.popup.setSearch(payload.value); return undefined }),
        state.error !== null ? h.div.class(css.error).attr('role', 'alert').children(
          h.span.class(css.errorText).children(state.error),
          retryButton,
        ) : null,
        state.status === 'pending' ? h.div.class(css.status).children(h.props.t('status.loading')) : null,
        state.submitting ? h.div.class(css.status).children(h.props.t('status.applying')) : null,
        state.status === 'ready' && rows.length === 0 ? h.div.class(css.status).children(emptyLabel) : null,
        state.status === 'ready'
          ? h.div.attr('role', 'listbox').attr('aria-label', h.props.t('listbox.aria', { command: String(state.command) }))
            .class(css.viewport).children(...groupViews)
          : null,
      )
    return menuSurface(h, { className: css.card, style: { maxHeight: `${MAX_HEIGHT}px` } })
      .attr('aria-label', h.props.t('overlay.aria', { command: String(state.command) }))
      .children(content)
  },
})
