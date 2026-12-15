/** Desktop channel selection; persistence and updater transitions remain in Electron. */
import { UiSchema } from '@effect/ui'
import { Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconChevronDownOutlineRegular, IconLoadingOutlineRegular, IconWarningOutlineRegular, Menu, MenuPopup, Toast,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { DesktopChannelSource } from './desktop-channel-source.ts'
import type { DesktopUpdateChannel } from '../types.ts'
import css from './DesktopChannelRow.module.css'

/** Framework-bound shell state and explicit selection action. */
export interface DesktopChannelRowInjected {
  sources: { channel: DesktopChannelSource['store'] }
  select(channel: DesktopUpdateChannel): Promise<void>
}

/** Shell-owned operation feedback that survives closing Settings. */
export interface DesktopChannelToastInjected {
  sources: { channel: DesktopChannelSource['store'] }
  dismiss(sequence: number): void
  openConfiguration(): void
}

const Channel = atomRead('DesktopChannelRow.channel', (value: DesktopChannelSource['store'] extends { getSnapshot(): infer S } ? S : never) => value)

const ChannelMessage = UiSchema.TaggedEnum({
  Toggle: {},
  Close: {},
  Select: { channel: Schema.Literals(['stable', 'nightly']) },
  Dismiss: { sequence: Schema.Number },
})

type ChannelState = DesktopChannelSource['store'] extends { getSnapshot(): infer S } ? S : never

/**
 * Render the Desktop-only channel control.
 * @param h - the owning view helper.
 * @param model - menu open state.
 * @returns The General settings row.
 */
export const DesktopChannelRow = Html.component({
  name: 'DesktopChannelRow',
  props: componentProps<ComposedProps<
    'settings.general.item', string, never, undefined, DesktopChannelRowInjected, never, 'settings'
  >>(),
  model: Schema.Boolean,
  message: ChannelMessage,
  reads: { channel: { owner: Channel, select: (_model, props) => props.sources.channel } },
}).make({
  init: () => false,
  update: ($, message) => {
    const state = $.reads.channel
    if (message._tag === 'Toggle') return !$.model
    if (message._tag === 'Close') return false
    void state
    if (message._tag === 'Select') { void $.props.select(message.channel) }
    return false
  },
  view: (h, open) => {
    const { t } = h.props
    const state = h.reads.channel
    const busy = state.pending !== undefined || state.state?.changing === true
    const channel = state.pending ?? state.state?.channel
    return h.div.class(css.row).attr('role', 'group').attr('aria-label', t('desktop.channel.title')).children(
      h.div.class(css.rowText).children(
        h.div.class(css.title).children(t('desktop.channel.title')),
        h.div.class(css.description).children(t('desktop.channel.description')),
        (state.failed || state.state?.error !== undefined) && h.div.attr('role', 'alert')
          .children(t(state.failed ? 'desktop.channel.readError' : 'desktop.channel.error')),
      ),
      Menu(h, {
        props: {
          open,
          items: [{ id: 'stable', label: t('desktop.channel.stable') }, { id: 'nightly', label: t('desktop.channel.nightly') }],
          selectedId: channel ?? '',
          align: 'end',
          portal: true,
        },
        onEmit: events => events._tag === 'Selected' && (events.id === 'stable' || events.id === 'nightly')
          ? ChannelMessage.Select({ channel: events.id })
          : ChannelMessage.Close(),
        view: menu => h.span.style({ display: 'contents' }).children(
          menu.trigger(
            h.button.attr('type', 'button').class(css.selector)
              .prop('disabled', busy || state.state === undefined)
              .attr('aria-busy', busy ? 'true' as const : 'false' as const)
              .attr('aria-label', t('desktop.channel.title')).attr('aria-haspopup', 'menu')
              .attr('aria-expanded', open ? 'true' as const : 'false' as const)
              .on('click', ChannelMessage.Toggle())
              .children(
                (() => {
                  if (channel === undefined || channel === null) return t('desktop.channel.unavailable')
                  return t(channel === 'stable' ? 'desktop.channel.stable' : 'desktop.channel.nightly')
                })(),
                busy
                  ? IconLoadingOutlineRegular(h, { props: { className: css.spinner } })
                  : IconChevronDownOutlineRegular(h, { props: { className: css.chevron } }),
              ),
          ),
          MenuPopup(h, menu),
        ),
      }),
    )
  },
})

/**
 * Render the latest channel save result outside Settings.
 * @param h - the owning view helper.
 * @returns A transient toast, or nothing.
 */
export const DesktopChannelToast = Html.component({
  name: 'DesktopChannelToast',
  props: componentProps<ComposedProps<
    'shell.overlay', string, never, undefined, DesktopChannelToastInjected, never, 'settings'
  >>(),
  model: Schema.Null,
  message: ChannelMessage,
  reads: { channel: { owner: Channel, select: (_model, props) => props.sources.channel } },
}).make({
  init: () => null,
  update: ($, message) => {
    if (message._tag === 'Dismiss') $.props.dismiss(message.sequence)
    return $.model
  },
  view: (h) => {
    const { t } = h.props
    const state: ChannelState = h.reads.channel
    const notice = state.notice
    if (notice === undefined) return h.span.attr('hidden', '')
    return Toast(h, {
      key: String(notice.sequence),
      props: {
        text: t(`desktop.channel.result.${notice.outcome}`),
        ...notice.outcome === 'configuration'
          ? { holdMs: 10_000, actions: [{ label: t('desktop.channel.details'), onClick: h.props.openConfiguration }] }
          : {},
        ...notice.outcome === 'applied' ? { tone: 'success' as const } : {},
      },
      ...notice.outcome === 'applied' ? {} : { slots: { icon: IconWarningOutlineRegular(h, {}) } },
      onEmit: { Done: () => ChannelMessage.Dismiss({ sequence: notice.sequence }) },
    })
  },
})
