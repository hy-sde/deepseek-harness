/**
 * The way into a hidden panel: one button in the conversation header's corner
 * seat, visible only while the panel is collapsed.
 */
import { Command, Component, UiAtom } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { Atom } from 'effect/reactivity'
import { atomRead, propsFamily } from '@deepseek-ai/dsh-client-store'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import {
  Button, ButtonIcon, IconPanelLeftOutlineRegular, Tooltip, componentProps, isMobileDevice,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { createSidebarRightStore } from '../stores.ts'
import css from './ExpandButton.module.css'

/** The corner seat's own injected face. */
export interface ExpandButtonInjected {
  sources: { shortcuts: import('@deepseek-ai/dsh-client-store').ObservableSnapshot<readonly ShortcutCatalogEntry[]> }
}

/** The button's props: the header corner seat, the shared store, and copy. */
export type ExpandButtonProps =
  & PropsRuntime<'conversation.session.header.corner'>
  & PropsStore<ReturnType<typeof createSidebarRightStore>>
  & PropsLocale<'sidebarRight'>
  & PropsRenderFactories
  & PropsRenderSlots<never>
  & InjectFace<ExpandButtonInjected>

const shortcutsRead = atomRead('ExpandButton.shortcuts', (value: readonly ShortcutCatalogEntry[]) => value)

/** The owning session's expansion flag, derived from the shared store atom. */
const Expanded = UiAtom.family(propsFamily((props: ExpandButtonProps) => Atom.map(props.store,
  (state): boolean => state.bySession[props.sessionId]?.layout.expanded ?? false)), { name: 'ExpandButton.expanded' })

/** Runs a void owner callback as a silent side-effect Command. */
const forwardVoid = (name: string, run: () => void) =>
  Command.make(name, { args: {} }, () => Effect.as(Effect.sync(run), Component.noop)).make({})

/** Opens a collapsed panel; hidden and disabled on mobile while expanded, absent on desktop. */
export const ExpandButton = Html.component({
  name: 'ExpandButton',
  props: componentProps<ExpandButtonProps>(),
  model: Schema.Struct({}),
  message: Schema.Literal('Expand'),
  reads: {
    shortcuts: { owner: shortcutsRead, select: (_model, props) => props.sources.shortcuts },
    expanded: { owner: Expanded, select: (_model, props) => props },
  },
}).make({
  init: () => ({}),
  update: ($) => {
    const props = $.props
    return $.run(forwardVoid('ExpandButton.expand', () => { props.actions.setExpanded(props.sessionId, true) }))
  },
  view: (h) => {
    const expanded = h.reads.expanded
    if (expanded && !isMobileDevice()) return h.text('')
    const shortcut = h.reads.shortcuts.find(entry => entry.id === 'sidebar.right.toggle')
    return Tooltip(h, {
      props: { label: h.props.t('chrome.expand'), side: 'bottom', delayMs: 500, ...(shortcut?.keys === undefined ? {} : { shortcutKeys: shortcut.keys }), ...(expanded ? { disabled: true } : {}) },
      view: tip => h.span.style({ display: 'contents' }).children(
        tip.trigger(Button(h, { size: 'sm', className: expanded ? `${css.button} ${css.expanded}` : css.button })
          .attr('aria-label', h.props.t('chrome.expandAria'))
          .attr('aria-keyshortcuts', shortcut?.aria)
          .attr('data-sidebar-right-expand', '')
          .prop('disabled', expanded)
          .on('click', () => 'Expand')
          .children(ButtonIcon(h).children(IconPanelLeftOutlineRegular(h, { props: { className: css.icon } })))),
        tip.open ? tip.popup(h.span) : null,
      ),
    })
  },
})
