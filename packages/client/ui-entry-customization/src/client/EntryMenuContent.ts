/** Folded Conversation Views and Creator drafts. */
import { Html } from '@effect/ui/html'
import { Schema } from 'effect'
import {
  Button, IconCheckOutlineRegular, IconPinOutlineRegular, IconPlusOutlineRegular,
  MenuItemButton, Tooltip, componentProps,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import css from './EntryMenu.module.css'

/** Navigation region whose More menu hosts one registration. */
export type EntryRegion = 'sidebar' | 'conversation' | 'rightbar'

/** Region identity and footer actions injected into each registration. */
export interface EntryMenuInjected {
  /** Region of this registration; selects analytics attributes and the Creator prompt. */
  readonly region: EntryRegion
  /** Start a Creator draft with this region's prompt without sending it. */
  readonly createPlugin: () => void
}

// The three region owners declare the same fields; the sidebar's slot names them.
type EntryMenuContentProps = ComposedProps<
  'sidebar.panellist.actions', string, never, undefined, EntryMenuInjected, never, 'entryCustomization'
>

/**
 * Render unpinned sidebar entries or folded Conversation Views, followed by discovery and Creator actions.
 */
export const EntryMenuContent = Html.component({
  name: 'EntryMenuContent',
  props: componentProps<EntryMenuContentProps>(),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const {
      entries, onOpen, onPinnedChange, region, onDismiss, createPlugin, t, renderFactorySlot,
    } = h.props
    let moreEntries: typeof entries
    if (region === 'sidebar') moreEntries = entries.filter(entry => !entry.pinned)
    else if (region === 'conversation') moreEntries = entries
    else moreEntries = []
    return h.span.style({ display: 'contents' }).children(
      moreEntries.map(entry => h.div.key(entry.id)
        .class(region === 'sidebar' ? css.sidebarEntry : undefined)
        .children(
          MenuItemButton(h, {
            key: entry.id,
            props: { label: entry.label, current: entry.active === true },
            onEmit: (event: { _tag: string }) => {
              if (event._tag === 'Selected') {
                onDismiss()
                onOpen(entry.id)
              }
              return undefined
            },
            slots: {
              ...(region === 'sidebar'
                ? {
                  icon: h.span.class(css.entryIcon).attr('aria-hidden', 'true').children(
                    renderFactorySlot(h, 'sidebar.panel.icon', { id: entry.id, size: 16, active: entry.active === true }),
                  ),
                }
                : {}),
              label: h.span.class(css.entryName).children(
                h.span.class(css.entryTitle).children(entry.label),
                entry.active === true
                  ? IconCheckOutlineRegular(h, { key: `active-${entry.id}`, props: { size: 16, className: css.activeMark } })
                  : null,
              ),
            },
          } as never),
          region === 'sidebar'
            ? h.span.class(css.pinAnchor).children(
              Tooltip(h, {
                key: `pin-tooltip-${entry.id}`,
                props: { label: t('pinTooltip'), side: 'bottom', align: 'end', delayMs: 500, portal: true },
                view: tip => h.span.style({ display: 'contents' }).children(
                  tip.trigger(
                    Button(h, { size: 'sm', className: css.pinButton })
                      .attr('role', 'menuitem')
                      .attr('aria-label', t('pin', { name: entry.label }))
                      .on('click', () => {
                        onDismiss()
                        onPinnedChange(entry.id, true)
                        return undefined
                      })
                      .children(IconPinOutlineRegular(h, { key: `pin-${entry.id}`, props: { size: 14 } })),
                  ),
                  tip.open ? tip.popup(h.span) : null,
                ),
              }),
            )
            : null,
        )),
      MenuItemButton(h, {
        key: 'create',
        props: {
          label: t('create'),
          separatorBefore: moreEntries.length > 0,
        },
        onEmit: (event: { _tag: string }) => {
          if (event._tag === 'Selected') {
            onDismiss()
            createPlugin()
          }
          return undefined
        },
        slots: { label: t('create'), icon: IconPlusOutlineRegular(h, { key: 'create-icon', props: { size: 16 } }) },
      } as never),
    )
  },
})
