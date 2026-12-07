/** General settings row for the switch that offers action cards. */
import { Command, UiSchema } from '@effect/ui'
import { Html } from '@effect/ui/html'
import { Effect, Schema } from 'effect'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import {
  Button, componentProps, IconInfoOutlineRegular, Switch, Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ComposedProps, HostObservable } from '@deepseek-ai/dsh-client-ui-slots'
import css from './SettingsRow.module.css'

/** The Host `action-cards` field this row edits. */
export interface CardSettings {
  enabled: boolean
}

/** Accepted settings and the writer supplied by the plugin. */
export interface SettingsRowInjected {
  sources: { cardSettings: HostObservable<ConfigFormSnapshot<CardSettings>> }
  /**
   * Write the switch.
   * @param enabled - requested value.
   * @returns whether the Host accepted it; transport failures reject.
   */
  setEnabled(enabled: boolean): Promise<boolean>
}

const SettingsRead = atomRead('ActionCardSettings.settings', (snapshot: ConfigFormSnapshot<CardSettings>) => snapshot)

const Message = UiSchema.TaggedEnum({
  Toggle: { enabled: Schema.Boolean },
  Settled: { failed: Schema.Boolean },
})

const RunSetEnabled = Command.make('ActionCardSettings.set', {
  args: {
    enabled: Schema.Boolean,
    setEnabled: componentProps<(enabled: boolean) => Promise<boolean>>(),
  },
}, ({ enabled, setEnabled }) => Effect.match(Effect.tryPromise(() => setEnabled(enabled)), {
  onFailure: (): typeof Message.Type => Message.Settled({ failed: true }),
  onSuccess: accepted => Message.Settled({ failed: !accepted }),
}))

/**
 * Render the accepted value; a refused or failed write keeps it and shows an error.
 */
export const SettingsRow = Html.component({
  name: 'ActionCardSettingsRow',
  props: componentProps<ComposedProps<'settings.general.item', string, never, undefined, SettingsRowInjected, never, 'actionCards'>>(),
  model: Schema.Struct({ busy: Schema.Boolean, failed: Schema.Boolean }),
  message: Message,
  reads: { settings: { owner: SettingsRead, select: (_model, props) => props.sources.cardSettings } },
}).make({
  init: () => ({ busy: false, failed: false }),
  update: ($, message) => {
    if (message._tag === 'Toggle') {
      if ($.model.busy) return $.model
      return $.set({ busy: true, failed: false }).run(RunSetEnabled.make({ enabled: message.enabled, setEnabled: $.props.setEnabled }))
    }
    return { busy: false, failed: message.failed }
  },
  view: (h, model) => {
    const { t } = h.props
    const settings = h.reads.settings
    const blocked = model.busy || settings.status !== 'ready' || !settings.writable
    return h.div.class(css.row).children(
      h.div.children(
        h.div.class(css.title).children(t('settings.title')),
        h.div.class(css.description).children(
          h.span.children(t('settings.description')),
          Tooltip(h, {
            props: { label: t('settings.details'), side: 'bottom', delayMs: 300, maxWidth: 300, portal: true, openOnClick: true },
            view: tip => h.span.style({ display: 'contents' }).children(
              tip.trigger(Button(h, { variant: 'ghost', size: 'sm', className: css.infoButton })
                .attr('aria-label', t('settings.detailsLabel'))
                .children(IconInfoOutlineRegular(h, { props: { size: 11 } }))),
              tip.open ? tip.popup(h.span) : null,
            ),
          }),
        ),
        model.failed ? h.div.attr('role', 'alert').children(t('settings.error')) : null,
      ),
      Switch(h, {
        checked: settings.value?.enabled === true,
        label: t('settings.title'),
        disabled: blocked,
      }).on('click', () => Message.Toggle({ enabled: settings.value?.enabled !== true })),
    )
  },
})
