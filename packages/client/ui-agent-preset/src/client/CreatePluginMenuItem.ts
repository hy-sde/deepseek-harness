/** Create a plugin through the existing Creator flow from the Add plugin menu. */
import { Component, Mount } from '@effect/ui'
import { Effect, Schema } from 'effect'
import { Html } from '@effect/ui/html'
import { atomRead } from '@deepseek-ai/dsh-client-store'
import { componentProps, IconAgentPresetOutlineRegular, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComposedProps } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { AgentPresetSettingsState } from './settings-store.ts'
import css from './CreatePluginMenuItem.module.css'

/** Roster and navigation supplied by the preset plugin. */
export interface CreatePluginMenuItemInjected {
  sources: {
    agentPresets: { getSnapshot(): AgentPresetSettingsState; subscribe(listener: () => void): () => void }
  }
  load: () => Promise<void>
  startCreatorDraft: () => void
}

type CreatePluginMenuItemProps = ComposedProps<
  'plugins.add.actions', string, never, undefined, CreatePluginMenuItemInjected, never, 'settings.agentPreset'
>

const Roster = atomRead('CreatePluginMenuItem.roster', (value: AgentPresetSettingsState) => value)

const Load = Mount.make('CreatePluginMenuItem.load', {
  args: Schema.Struct({ load: Schema.declare<() => Promise<void>>((value): value is () => Promise<void> => typeof value === 'function') }),
}, (_node, args) => Effect.sync(() => { void args.load() }).pipe(Effect.as(Component.noop)))

/**
 * Close the Add plugin menu before opening Creator without sending a message.
 * @param h - the owning view helper.
 * @returns a stable menu item that explains why Creator is unavailable.
 */
export const CreatePluginMenuItem = Html.component({
  name: 'CreatePluginMenuItem',
  props: componentProps<CreatePluginMenuItemProps>(),
  model: Schema.Null,
  message: Schema.Never,
  reads: { roster: { owner: Roster, select: (_model, props) => props.sources.agentPresets } },
}).make({
  init: () => null,
  update: $ => $.model,
  view: (h) => {
    const { t } = h.props
    const roster = h.reads.roster
    const enabled = roster.status === 'ready' && roster.options.some(option => option.id === 'cordis')
    let description = t('createPluginDescription')
    if (roster.status === 'idle' || roster.status === 'loading') description = t('createPluginChecking')
    else if (roster.status === 'error' || roster.status === 'unavailable') description = t('createPluginUnavailable')
    else if (!enabled) description = t('createPluginMissing')
    const label = h.span.class(css.copy).children(
      h.span.children(t('createPlugin')),
      h.span.class(css.description).attr('title', description).children(description),
    )
    const icon = IconAgentPresetOutlineRegular(h, { props: { size: 14 } })
    return h.div.onMount(Load({ load: h.props.load })).children(
      MenuItemButton(h, {
        props: { label: t('createPlugin'), disabled: !enabled },
        slots: { label, icon },
        onEmit: (event: { _tag: string }) => {
          if (event._tag === 'Selected') {
            h.props.onDismiss()
            h.props.startCreatorDraft()
          }
          return undefined
        },
      } as never),
    )
  },
})
