/**
 * Effect UI port of the window-chrome controls for the fully hidden sidebar
 * (the frame's `shell.leading` seat). Same DOM shape as the React
 * {@link ./HeaderLeadingControls.tsx | HeaderLeadingControls} class-for-class
 * so both engines render identically.
 *
 * The frame mounts this seat for hidden sidebars and owns its placement; the
 * twin receives the derived facts the React hooks read (the access answer for
 * `session/create`, the platform flag, the two shortcut rows) as plain props,
 * with the owner callbacks and locale reader as opaque props.
 *
 * Interop contract: the React occupant stays registered on `shell.leading`
 * for the dual-runtime period; Effect trees (M6 close-out wiring) mount this
 * component with the same face. Tooltip bubbles stay React-side; this twin
 * renders the identical structure with title attributes carrying the label.
 *
 * @module
 */
import { Effect, Schema } from 'effect'
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import css from './HeaderLeadingControls.module.css'
import type { SidebarRead, SidebarShortcutRow } from './SidebarRoot.component.ts'

/** Face the view needs, resolved owner-side (mirrors HeaderLeadingControlsProps). */
export interface HeaderLeadingControlsEffectProps {
  readonly desktop: boolean
  readonly canStartSession: boolean
  readonly shortcut: SidebarShortcutRow | undefined
  readonly newShortcut: SidebarShortcutRow | undefined
  readonly startSession: () => void
  readonly toggleSidebar: () => void
  readonly trackEntryClick: (attributes: { readonly menu_name: string; readonly position: string }) => void
  readonly t: SidebarRead
}

export type HeaderLeadingControlsEffectMessage =
  | { readonly _tag: 'OpenSidebar' }
  | { readonly _tag: 'OpenNewSession' }

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

export const HeaderLeadingControlsEffect = Html.component({
  name: 'HeaderLeadingControls',
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(['OpenSidebar']) }),
    Schema.Struct({ _tag: Schema.Literals(['OpenNewSession']) }),
  ]),
  props: Schema.Struct({
    desktop: Schema.Boolean,
    canStartSession: Schema.Boolean,
    shortcut: Schema.Unknown,
    newShortcut: Schema.Unknown,
    startSession: Schema.Unknown,
    toggleSidebar: Schema.Unknown,
    trackEntryClick: Schema.Unknown,
    t: Schema.Unknown,
  }),
}).make({
  init: () => ({}),
  update: ($, message) => {
    const toggleSidebar = $.props.toggleSidebar as (() => void) | undefined
    if (message._tag === 'OpenSidebar') {
      if (toggleSidebar === undefined) return $.model
      return $.run(forwardVoid('ForwardOpenSidebar', toggleSidebar))
    }
    const startSession = $.props.startSession as (() => void) | undefined
    const trackEntryClick = $.props.trackEntryClick as
      | ((attributes: { readonly menu_name: string; readonly position: string }) => void)
      | undefined
    return $.run(forwardVoid('ForwardNewSession', () => {
      trackEntryClick?.({ menu_name: 'new_session', position: 'titlebar' })
      startSession?.()
    }))
  },
  view: (h) => {
    const props = h.props as unknown as HeaderLeadingControlsEffectProps
    const t = props.t
    const shortcut = props.shortcut
    const newShortcut = props.newShortcut
    const icon = (id: string) =>
      h.svg
        .attr('data-icon', id)
        .attr('aria-hidden', 'true')
        .attr('width', '16')
        .attr('height', '16')
        .children(h.use.attr('href', `#${id}`))
    return h.div.class(css.controls).children(
      h.button
        .class(css.iconButton)
        .attr('data-sidebar-opener', '')
        .attr('type', 'button')
        .attr('aria-label', t('toggle.open'))
        .attr('aria-keyshortcuts', shortcut?.aria)
        .attr('title', t('toggle.open'))
        .on('click', () => ({ _tag: 'OpenSidebar' }))
        .children(icon('dsw-icon-panel-left-outline-regular')),
      props.desktop && props.canStartSession
        ? h.button
          .class(css.iconButton)
          .attr('type', 'button')
          .attr('aria-label', t('session.new.label'))
          .attr('aria-keyshortcuts', newShortcut?.aria)
          .attr('title', t('session.new.label'))
          .on('click', () => ({ _tag: 'OpenNewSession' }))
          .children(icon('dsw-icon-new-chat-outline-regular'))
        : undefined,
    )
  },
})
