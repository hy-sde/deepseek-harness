/**
 * Permission preference row: the default preset for subsequently created
 * sessions. Current-session switches remain on the composer `/permission`
 * control.
 */

import { Component, Mount, UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead, type ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import {
  componentProps, IconChevronDownOutlineRegular, Menu, MenuPopup, RiskConfirmation,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { PermissionSettingsState } from './settings-store.ts'
import type { PermissionSettingsKey } from './locales.ts'
import { displayPermissionPreset, FULL_ACCESS_PRESET } from './presentation.ts'
import css from './PermissionRow.module.css'

/** Permission row copy. */
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'settings.permission': PermissionSettingsKey
  }
}

/** Registration-side business face for the host-backed preference. */
export interface PermissionRowInjected {
  sources: {
    /** Permission settings snapshot bound by the renderer as the `permission` source atom. */
    permission: ObservableSnapshot<PermissionSettingsState>
  }
  /** Load the descriptor when the row first renders. */
  load: () => Promise<void>
  /** Persist one advertised preset. */
  select: (preset: string) => Promise<void>
}

/** Full component props. */
export type PermissionRowProps = ComposedProps<'settings.general.item', string, never, undefined, PermissionRowInjected, never, 'settings.permission'>

const SettingsState = atomRead('PermissionRow.state', (state: PermissionSettingsState) => state)

const Load = Mount.make('PermissionRow.load', {
  args: Schema.Struct({
    load: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function'),
  }),
}, (_element, args) => Effect.sync(() => { void args.load() }).pipe(Effect.as(Component.noop)))

const RowMessage = UiSchema.TaggedEnum({
  Toggle: {},
  Close: {},
  Select: { id: Schema.String },
  Acknowledged: { acknowledged: Schema.Boolean },
  CancelConfirmation: {},
  ConfirmFullAccess: {},
})

/**
 * Render the new-session Permission default selector.
 * @param h - the native view helper.
 * @param model - menu, confirmation, and acknowledgement state.
 * @returns the row, or null when the host does not expose permission settings.
 */
export const PermissionRow = Html.component({
  name: 'PermissionRow',
  props: componentProps<PermissionRowProps>(),
  model: Schema.Struct({ open: Schema.Boolean, confirming: Schema.Boolean, acknowledged: Schema.Boolean }),
  message: RowMessage,
  reads: { state: { owner: SettingsState, select: (_model, props) => props.sources.permission } },
}).make({
  init: () => ({ open: false, confirming: false, acknowledged: false }),
  update: ($, message) => {
    const state = $.reads.state
    const usable = state.writable && (state.status as string) !== 'unavailable'
    if (message._tag === 'Toggle') return usable ? { ...$.model, open: !$.model.open } : { ...$.model, open: false }
    if (message._tag === 'Close') return { ...$.model, open: false }
    if (message._tag === 'Acknowledged') return { ...$.model, acknowledged:  message.acknowledged }
    if (message._tag === 'CancelConfirmation') return { ...$.model, confirming: false, acknowledged: false }
    if (message._tag === 'ConfirmFullAccess') {
      void $.props.select(FULL_ACCESS_PRESET)
      return { ...$.model, confirming: false, acknowledged: false }
    }
    const id = message.id
    if (id === state.currentValue) return { ...$.model, open: false }
    if (id === FULL_ACCESS_PRESET) return { ...$.model, open: false, confirming: true, acknowledged: false }
    void $.props.select(id)
    return { ...$.model, open: false }
  },
  view: (h, model) => {
    const { t } = h.props
    const state = h.reads.state
    if ((state.status as string) === 'unavailable') return h.span.attr('hidden', '')
    const selected = state.options.find(option => option.id === state.currentValue)
    const open = model.open && state.writable
    const confirming = model.confirming && state.writable && (state.status as string) !== 'unavailable'
    const busy = state.status === 'loading' || state.status === 'saving' || confirming
    const optionLabel = (option: PermissionSettingsState['options'][number]): string =>
      displayPermissionPreset(option.id, option.label, t)
    const label = (() => {
      if (selected !== undefined) return optionLabel(selected)
      if (busy) return t('loading')
      return t('unavailable')
    })()
    const description: string = state.error ?? t('description')
    return h.div.class(css.row).children(
      h.div.class(css.rowText).children(
        h.div.class(css.title).children(t('title')),
        h.div.class(css.desc).attr('role', state.error === null ? undefined : 'alert').children(description),
      ),
      Menu(h, {
        props: {
          open,
          items: state.options.map(option => ({ id: option.id, label: optionLabel(option) })),
          selectedId: state.currentValue,
          align: 'end',
          portal: true,
        },
        onEmit: (events) => {
          if (events._tag === 'Selected') return RowMessage.Select({ id: events.id })
          if (events._tag === 'RequestedClose') return RowMessage.Close()
          return undefined
        },
        view: menu => h.span.style({ display: 'contents' }).children(
          menu.trigger(
            h.button.attr('type', 'button').class(css.selector)
              .attr('aria-haspopup', 'menu').attr('aria-expanded', open ? 'true' as const : 'false' as const)
              .prop('disabled', busy || !state.writable || state.options.length === 0)
              .on('click', RowMessage.Toggle())
              .children(label, IconChevronDownOutlineRegular(h, { props: { className: css.chevron } })),
          ),
          MenuPopup(h, menu),
        ),
      }),
      RiskConfirmation(h, {
        open: confirming,
        title: t('confirm.title'),
        description: t('confirm.description'),
        acknowledgeLabel: t('confirm.acknowledge'),
        cancelLabel: t('confirm.cancel'),
        closeLabel: t('close'),
        confirmLabel: t('confirm.enable'),
        acknowledged: model.acknowledged,
        disabled: !state.writable || state.status === 'saving',
      }, {
        Acknowledged: acknowledged => RowMessage.Acknowledged({ acknowledged }),
        Cancel: () => RowMessage.CancelConfirmation(),
        Confirm: () => RowMessage.ConfirmFullAccess(),
      }),
    ).onMount(Load({ load: h.props.load }))
  },
})
