/** Window-chrome controls for the fully hidden sidebar (frame shell.leading seat). */
import { Command, Component } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  IconNewChatOutlineRegular, IconPanelLeftOutlineRegular, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the frame's shell.leading slot declaration.
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { SidebarRootInjected } from './contract/slots.ts'
import css from './HeaderLeadingControls.module.css'

/** Full props of the shell.leading occupant. */
export type HeaderLeadingControlsProps =
  PropsRuntime<'shell.leading'>
  & InjectFace<SidebarRootInjected>
  & PropsRenderFactories
  & PropsRenderSlots<never>
  & PropsLocale<'sidebar'>

const shortcutsRead = atomRead('HeaderLeadingControls.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)
const accessRead = atomRead('HeaderLeadingControls.access', (value: boolean) => value)

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/**
 * Sidebar-open and New Session controls in the frame's window-chrome seat.
 * Web shows only the sidebar opener; Desktop also retains New Session while the
 * access snapshot allows `session/create`.
 */
export const HeaderLeadingControls = Html.component({
  name: 'HeaderLeadingControls',
  props: componentProps<HeaderLeadingControlsProps>(),
  model: Schema.Struct({}),
  message: Schema.Union([
    Schema.Struct({ _tag: Schema.Literal('OpenSidebar') }),
    Schema.Struct({ _tag: Schema.Literal('OpenNewSession') }),
  ]),
  reads: {
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    canStartSession: { owner: accessRead, select: (_model, props) => props.sources.canStartSession },
  },
}).make({
  init: () => ({}),
  update: ($, message) => {
    if (message._tag === 'OpenSidebar') return $.run(forwardVoid('HeaderLeading.openSidebar', () => { $.props.toggleSidebar() }))
    const props = $.props
    return $.run(forwardVoid('HeaderLeading.newSession', () => {
      props.trackEntryClick({ menu_name: 'new_session', position: 'titlebar' })
      props.startSession()
    }))
  },
  view: (h) => {
    const props = h.props
    const desktop = document.documentElement.hasAttribute('data-platform')
    const shortcut = h.reads.shortcuts.find(row => row.id === 'sidebar.left.toggle')
    const newShortcut = h.reads.shortcuts.find(row => row.id === 'session.new')
    const newShortcutProp = newShortcut?.keys === undefined ? {} : { shortcutKeys: newShortcut.keys }
    return h.div.class(css.controls).children(
      Tooltip(h, {
        key: 'open-sidebar',
        props: { label: props.t('toggle.open'), delayMs: 500, ...(shortcut?.keys === undefined ? {} : { shortcutKeys: shortcut.keys }) },
        view: tip => h.span.style({ display: 'contents' }).children(
          tip.trigger(h.button
            .attr('data-sidebar-opener', '')
            .attr('type', 'button')
            .class(css.iconButton)
            .attr('aria-label', props.t('toggle.open'))
            .attr('aria-keyshortcuts', shortcut?.aria)
            .on('click', () => ({ _tag: 'OpenSidebar' as const }))
            .children(IconPanelLeftOutlineRegular(h, { props: { size: 16 } }))),
          tip.open ? tip.popup(h.span) : null,
        ),
      }),
      desktop && h.reads.canStartSession
        ? Tooltip(h, {
          key: 'new-session',
          props: { label: props.t('session.new.label'), delayMs: 500, ...newShortcutProp },
          view: tip => h.span.style({ display: 'contents' }).children(
            tip.trigger(h.button
              .attr('type', 'button')
              .class(css.iconButton)
              .attr('aria-label', props.t('session.new.label'))
              .attr('aria-keyshortcuts', newShortcut?.aria)
              .on('click', () => ({ _tag: 'OpenNewSession' as const }))
              .children(IconNewChatOutlineRegular(h, { props: { size: 16 } }))),
            tip.open ? tip.popup(h.span) : null,
          ),
        })
        : null,
    )
  },
})
