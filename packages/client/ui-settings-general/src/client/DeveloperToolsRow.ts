/** General Settings row for the shared Developer tools preference. */
import { Command, UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import styles from './DeveloperToolsRow.module.css'

/** The write face the row's owner binds. */
export interface DeveloperToolsRowInjected {
  sources: { developerTools: { getSnapshot(): boolean; subscribe(listener: () => void): () => void } }
  setEnabled: (enabled: boolean) => Promise<void>
}

/** Props the renderer binds for the Developer tools row. */
export type DeveloperToolsRowProps = ComposedProps<
  'settings.general.item', string, never, undefined, DeveloperToolsRowInjected, never, 'settings'
>

const Enabled = atomRead('DeveloperToolsRow.enabled', (value: boolean) => value)

const RowMessage = UiSchema.TaggedEnum({ Toggle: { next: Schema.Boolean }, Saved: {}, Failed: {} })

const SaveCommand = Command.make('DeveloperToolsRow.save', {
  args: Schema.Struct({
    next: Schema.Boolean,
    setEnabled: Schema.declare<DeveloperToolsRowInjected['setEnabled']>(
      (value): value is DeveloperToolsRowInjected['setEnabled'] => typeof value === 'function',
    ),
  }),
}, ({ next, setEnabled }) => Effect.promise(() => setEnabled(next).then(() => true).catch(() => false)).pipe(
  Effect.map(ok => ok ? RowMessage.Saved() : RowMessage.Failed()),
))

/**
 * Render the developer-tools switch with its busy and failure states.
 * @param h - the owning view helper.
 * @returns the General settings row.
 */
export const DeveloperToolsRow = Html.component({
  name: 'DeveloperToolsRow',
  props: componentProps<DeveloperToolsRowProps>(),
  model: Schema.Struct({ busy: Schema.Boolean, failed: Schema.Boolean }),
  message: RowMessage,
  reads: { enabled: { owner: Enabled, select: (_model, props) => props.sources.developerTools } },
}).make({
  init: () => ({ busy: false, failed: false }),
  update: ($, message) => {
    if (message._tag === 'Toggle') {
      return $.evolve({ busy: true, failed: false })
        .run(SaveCommand.make({ next: message.next, setEnabled: $.props.setEnabled }))
    }
    if (message._tag === 'Failed') return $.evolve({ busy: false, failed: true })
    return $.evolve({ busy: false, failed: false })
  },
  view: (h, model) => {
    const { t } = h.props
    return h.div.class(styles.row).children(
      h.div.children(
        h.div.class(styles.title).children(t('developerTools.title')),
        h.div.class(styles.description).children(t('developerTools.description')),
        model.failed && h.div.attr('role', 'alert').children(t('developerTools.error')),
      ),
      Switch(h, {
        checked: h.reads.enabled,
        disabled: model.busy,
        label: t('developerTools.title'),
      }).on('click', RowMessage.Toggle({ next: !h.reads.enabled })),
    )
  },
})
